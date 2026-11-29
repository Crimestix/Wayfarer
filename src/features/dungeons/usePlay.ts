/**
 * Der Zustand des Spielens: wer gewählt ist, was rechts gezeigt wird, der letzte Halt – und die
 * Handgriffe, die den Stand des Dungeons (`dungeon.play`) schreiben. Gerechnet wird in
 * `domain/dungeonPlay.ts`; hier wird nur ausgelöst und gespeichert.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CampaignDb } from '../../data/db';
import { edgeRun, thingAt, type DungeonPick } from '../../domain/dungeon';
import {
  addToken,
  breachCell,
  inTrial,
  playerRoute,
  setLevelLit,
  breachEdge,
  fireZone,
  makeNoise,
  setMarkerLit,
  edgeFoundKey,
  endRounds,
  foeTurn,
  hiddenNear,
  moveTokens,
  nextTurn,
  passTime,
  patchToken,
  placeToken,
  playLevel,
  playerLevel,
  removeToken,
  rollInits,
  routeBetween,
  setDoor,
  setFound,
  setLight,
  setTrapDisarmed,
  startPlay,
  startRounds,
  useMarker as pullMarker,
  useStair as takeStair,
  visibleCells,
  LIGHT_LABEL,
  SEARCH_SECONDS,
  type Halt,
  type Hidden,
} from '../../domain/dungeonPlay';
import type {
  Dungeon,
  DungeonCell,
  DungeonLight,
  DungeonPlay,
  DungeonToken,
} from '../../domain/schema';
import { advanceAndReport } from '../../shell/dialogs';
import { fairDie } from '../bestiarium/model';
import type { PlayControl } from './DungeonCanvas';
import type { DungeonEditor } from './editor';
import { hasPast, rememberPast, takePast } from './pasts';
import { enterDungeon, heroesOf, syncDungeon, writeHeroHp } from './playWorld';
import { toast } from '../../ui';
import { boardBackInFight, boardEditInFight, fightOnBoard } from '../../domain/fightLinks';
import { holdHpHere, nextFightTurn, setFightInit } from '../kampf/actions';
import { SELF } from '../../domain/fight';
import { report } from '../kampf/report';

export { heroesOf } from './playWorld';

export function usePlay(db: CampaignDb, dungeon: Dungeon, editor: DungeonEditor) {
  const play = dungeon.play;
  const level = editor.level;
  const levelId = level?.id ?? '';
  const [selected, setSelected] = useState<string[]>([]);
  const [pick, setPick] = useState<DungeonPick | null>(null);
  const [halt, setHalt] = useState<Halt | null>(null);
  const [playerView, setPlayerView] = useState(false);
  /** Der nächste Klick auf die Karte stellt einen Gegner oder eine Figur hin. */
  const [placing, setPlacing] = useState<'foe' | 'hero' | null>(null);
  const [search, setSearch] = useState<{ tokenId: string; found: Hidden[] } | null>(null);
  /** Der nächste Klick auf eine Wand oder in den Fels bricht dort durch. */
  const [breaching, setBreaching] = useState(false);
  const [, bump] = useState(0);

  const latest = useRef(dungeon);
  latest.current = dungeon;

  const write = useCallback(
    (next: DungeonPlay | null, remember = true) => {
      const before = latest.current.play;
      if (next === before) return;
      if (remember) rememberPast(dungeon.id, before);
      const was = latest.current;
      latest.current = { ...latest.current, play: next };
      db.batch(() => {
        db.patch('dungeons', dungeon.id, { play: next });
        // Schaden an einer Figur eines Gefährten sind seine Trefferpunkte.
        writeHeroHp(db, was, before, next);
      });
      bump((n) => n + 1);
    },
    [db, dungeon.id],
  );

  const back = useCallback(() => {
    const past = takePast(dungeon.id);
    if (past === undefined) return;
    // Schon übernommene Minuten bleiben übernommen – die Weltzeit dreht sich nicht zurück. Läuft
    // ein Kampf auf dem Brett, bleiben Trefferpunkte, Initiative und Zug die des Kampfes.
    const data = db.getSnapshot();
    const fight = fightOnBoard(data, 'dungeon', dungeon.id);
    write(boardBackInFight(data, past, latest.current.play, fight), false);
    setHalt(null);
    setSearch(null);
  }, [db, dungeon.id, write]);

  // Was gewählt war, gibt es nicht mehr.
  useEffect(() => {
    const ids = new Set(play?.tokens.map((t) => t.id));
    if (selected.some((id) => !ids.has(id))) setSelected(selected.filter((id) => ids.has(id)));
  }, [play, selected]);

  const tokensHere = useMemo(
    () => (play ? play.tokens.filter((t) => t.levelId === levelId) : []),
    [play, levelId],
  );

  /**
   * Wer sich bewegt: in Runden, wer am Zug ist; sonst die Gewählten – ohne Auswahl alle Gefährten
   * dieser Ebene, in ihrer Reihenfolge.
   */
  const movers = useMemo((): DungeonToken[] => {
    if (!play) return [];
    // In Runden zieht nur, wer am Zug ist – und nur auf seiner eigenen Ebene.
    if (play.rounds)
      return play.tokens.filter((t) => t.id === play.rounds!.turn && t.levelId === levelId);
    const chosen = play.tokens.filter((t) => selected.includes(t.id) && t.levelId === levelId);
    return chosen.length > 0 ? chosen : tokensHere.filter((t) => t.kind === 'hero');
  }, [play, selected, levelId, tokensHere]);

  const visible = useMemo(() => visibleCells(dungeon, levelId), [dungeon, levelId]);
  const seen = useMemo(() => new Set(play?.seen[levelId] ?? []), [play, levelId]);

  /** Nach einem Schritt: der Halt, und was er meint, steht rechts. */
  const settle = useCallback(
    (next: DungeonPlay, stop: Halt | null) => {
      write(next);
      setHalt(stop);
      setSearch(null);
      if (stop?.pick) setPick(stop.pick);
    },
    [write],
  );

  const moveTo = useCallback(
    (cell: DungeonCell) => {
      const result = moveTokens(
        latest.current,
        movers.map((t) => t.id),
        cell,
      );
      if (result) settle(result.play, result.halt);
    },
    [movers, settle],
  );

  const control: PlayControl | null = useMemo(() => {
    if (!level) return null;
    if (!play)
      return {
        level,
        overlay: {
          visible: new Set(),
          seen: new Set(),
          playerView: false,
          tokens: [],
          unlit: new Set(),
          switched: new Set(),
        },
        pick: null,
        tokenAt: () => null,
        preview: () => null,
        onToken: () => {},
        onPlace: () => {},
        // Noch nicht begonnen: Der erste Klick stellt die Gruppe auf.
        onCell: (cell) => {
          const started = startPlay(latest.current, heroesOf(db.getSnapshot()), level.id, cell);
          if (!started) return;
          write(started);
          // Die Gruppe steht jetzt dort, wo der Dungeon liegt.
          const entered = enterDungeon(db, latest.current);
          if (entered)
            toast({
              title: `Die Gruppe ist jetzt in ${db.getSnapshot().entities[entered.placeId]?.name ?? 'diesem Ort'}`,
              action: { label: 'Rückgängig', run: entered.undo },
              slot: 'dungeon',
            });
        },
      };
    const shown = playerView ? playerLevel(level, play) : playLevel(level, play);
    return {
      level: shown,
      pick,
      overlay: {
        visible,
        seen,
        playerView,
        unlit: new Set(
          Object.entries(play.lights)
            .filter(([, lit]) => !lit)
            .map(([id]) => id),
        ),
        switched: new Set(
          Object.entries(play.switches)
            .filter(([, state]) => state.on)
            .map(([id]) => id),
        ),
        tokens: tokensHere
          // In der Sicht der Spieler steht ein Gegner nur da, wenn ihn gerade jemand sieht.
          .filter((t) => !playerView || t.kind === 'hero' || visible.has(`${t.x},${t.y}`))
          .map((t) => ({
            id: t.id,
            x: t.x,
            y: t.y,
            name: t.name,
            kind: t.kind,
            selected: movers.some((m) => m.id === t.id),
            turn: play.rounds?.turn === t.id,
            light: t.light !== 'none',
            down: t.hp === 0,
            alert: t.kind === 'foe' && t.alert && !playerView,
          })),
      },
      tokenAt: (cell) => tokensHere.find((t) => t.x === cell.x && t.y === cell.y)?.id ?? null,
      preview: (cell) => {
        const first = movers[0];
        if (!first || placing) return null;
        const from = { x: first.x, y: first.y };
        const route = (playerView ? playerRoute : routeBetween)(
          latest.current,
          level.id,
          from,
          cell,
        );
        return route && route.cells.length > 1 ? route : null;
      },
      onToken: (id, add) => {
        setSelected((now) =>
          add ? (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]) : [id],
        );
        setPick(null);
      },
      onPlace: (id, cell) => {
        const next = placeToken(latest.current, id, level.id, cell);
        if (next) write(next);
      },
      onCell: (cell, edge) => {
        if (placing) {
          const made = addToken(latest.current.play!, placing, level.id, cell);
          write(made.play);
          setSelected([made.token.id]);
          setPlacing(null);
          return;
        }
        if (breaching) {
          const built = latest.current.levels.find((l) => l.id === level.id);
          const rock =
            built &&
            playLevel(built, latest.current.play).tiles[`${cell.x},${cell.y}`] === undefined;
          const next =
            edge && !rock
              ? breachEdge(latest.current, level.id, edge)
              : rock
                ? breachCell(latest.current, level.id, cell)
                : null;
          if (next) write(next);
          setBreaching(false);
          return;
        }
        // Eine Tür, ein Gitter, eine Geheimtür: anklicken zeigt sie rechts.
        const here = playLevel(level, latest.current.play);
        const hit = edge ? here.edges[edge] : undefined;
        if (edge && hit && hit.kind !== 'wall' && hit.kind !== 'open') {
          setPick({ type: 'edge', key: edge });
          setHalt(null);
          return;
        }
        const thing = thingAt(here, cell);
        setPick(thing);
        moveTo(cell);
      },
    };
  }, [
    level,
    play,
    playerView,
    pick,
    visible,
    seen,
    tokensHere,
    movers,
    placing,
    breaching,
    db,
    write,
    moveTo,
  ]);

  // ── Handgriffe ───────────────────────────────────────────────────────────

  const door = useCallback(
    (key: string, change: { opened?: boolean; locked?: boolean }) => {
      const next = setDoor(latest.current, levelId, key, change);
      if (next) write(next);
      setHalt(null);
    },
    [levelId, write],
  );

  const found = useCallback(
    (keys: string[], on: boolean) => {
      const now = latest.current.play;
      if (!now) return;
      write(setFound(now, keys, on));
      setSearch((s) => (s ? { ...s, found: s.found.filter((h) => h.keys[0] !== keys[0]) } : s));
    },
    [write],
  );

  /** Eine Geheimtür auf ganzer Breite als gefunden merken. */
  const foundEdge = useCallback(
    (key: string, on: boolean) => {
      const lv = latest.current.levels.find((l) => l.id === levelId);
      if (!lv) return;
      found(
        edgeRun(lv, key).map((k) => edgeFoundKey(levelId, k)),
        on,
      );
    },
    [levelId, found],
  );

  const disarm = useCallback(
    (trapId: string, on: boolean) => {
      const now = latest.current.play;
      if (now) write(setTrapDisarmed(now, trapId, on));
      setHalt(null);
    },
    [write],
  );

  const stairs = useCallback(
    (stairId: string) => {
      const result = takeStair(
        latest.current,
        movers.map((t) => t.id),
        levelId,
        stairId,
      );
      if (!result) return;
      settle(result.play, result.halt);
      if (result.levelId !== levelId) editor.openLevel(result.levelId);
    },
    [movers, levelId, settle, editor],
  );

  const wait = useCallback(
    (seconds: number, why: string) => {
      const result = passTime(latest.current, seconds, why);
      if (result) settle(result.play, result.halt);
    },
    [settle],
  );

  const searchAround = useCallback(() => {
    const who = movers[0];
    if (!who) return;
    const result = passTime(
      latest.current,
      SEARCH_SECONDS,
      `${who.name.trim() || 'Jemand'} durchsucht die Umgebung`,
    );
    if (!result) return;
    write(result.play);
    setHalt(result.halt);
    setSearch({
      tokenId: who.id,
      found: hiddenNear({ ...latest.current, play: result.play }, who.id),
    });
  }, [movers, write]);

  const token = useCallback(
    (id: string, change: Partial<Omit<DungeonToken, 'id'>>) => {
      // Läuft ein Kampf auf dem Brett, gehen Trefferpunkte und Initiative seiner Figuren über ihn.
      const fight = fightOnBoard(db.getSnapshot(), 'dungeon', dungeon.id);
      const tok = latest.current.play?.tokens.find((t) => t.id === id);
      const edit = tok ? boardEditInFight(fight, tok, change) : { rest: change };
      if (Object.keys(edit.rest).length) {
        const next = patchToken(latest.current, id, edit.rest);
        if (next) write(next);
      }
      if (fight && edit.init)
        report(setFightInit(db, fight.id, edit.init.combatantId, edit.init.value));
      if (fight && edit.hp)
        report(holdHpHere(db, fight.id, edit.hp.combatantId, SELF, edit.hp.value));
    },
    [db, dungeon.id, write],
  );

  const light = useCallback(
    (id: string, kind: DungeonLight) => {
      const next = setLight(latest.current, id, kind);
      if (next) write(next);
    },
    [write],
  );

  const remove = useCallback(
    (id: string) => {
      const now = latest.current.play;
      if (now) write(removeToken(now, id));
    },
    [write],
  );

  const rounds = useCallback(
    (on: boolean) => {
      const now = latest.current.play;
      if (!now) return;
      const levelIds = new Set(latest.current.levels.map((l) => l.id));
      const next = on ? startRounds(now, levelIds) : endRounds(now);
      write(next);
      setHalt(null);
      // Wer als Erster am Zug ist, steht im Bild.
      const turn = next.tokens.find((t) => t.id === next.rounds?.turn);
      if (turn && turn.levelId !== levelId) editor.openLevel(turn.levelId);
    },
    [write, levelId, editor],
  );

  const endTurn = useCallback(() => {
    const now = latest.current.play;
    if (!now) return;
    // Läuft ein Kampf auf diesem Brett, führt er: der nächste Zug ist der des Kampfes.
    const fight = fightOnBoard(db.getSnapshot(), 'dungeon', dungeon.id);
    if (fight) {
      report(nextFightTurn(db, fight.id));
      return;
    }
    const result = nextTurn(now, new Set(latest.current.levels.map((l) => l.id)));
    write(result.play);
    setHalt(
      result.out
        ? {
            type: 'light',
            title: `${LIGHT_LABEL[result.out.light]} von ${result.out.name.trim() || 'jemandem'} erlischt`,
            text: '',
            levelId: result.out.levelId,
            pick: null,
            cell: null,
          }
        : null,
    );
    // Wer am Zug ist, steht im Bild.
    const turn = result.play.tokens.find((t) => t.id === result.play.rounds?.turn);
    if (turn && turn.levelId !== levelId) editor.openLevel(turn.levelId);
  }, [db, dungeon.id, write, levelId, editor]);

  /** Jemand benutzt einen Hebel oder ein anderes Ding mit Wirkung. */
  const useThing = useCallback(
    (markerId: string) => {
      const next = pullMarker(latest.current, levelId, markerId);
      if (next) write(next);
      setHalt(null);
    },
    [levelId, write],
  );

  /** Ein Feuer oder einen Fackelhalter der Karte löschen oder entzünden. */
  const mapLight = useCallback(
    (markerId: string, lit: boolean) => {
      const next = setMarkerLit(latest.current, markerId, lit);
      if (next) write(next);
    },
    [write],
  );

  /** Einen Auslöser von Hand auslösen. */
  const trigger = useCallback(
    (zoneId: string) => {
      const now = latest.current.play;
      if (!now) return;
      const result = fireZone(latest.current, now, levelId, zoneId);
      settle(result.play, result.halt);
    },
    [levelId, settle],
  );

  /** Lärm dort, wo die Vorderste steht: Wer ihn hört, kommt nachsehen. */
  const noise = useCallback(
    (feet: number) => {
      const now = latest.current.play;
      const who = movers[0];
      if (!now || !who) return;
      const next = makeNoise(latest.current, now, who.levelId, { x: who.x, y: who.y }, feet);
      write({
        ...next,
        log: [
          ...next.log,
          { at: next.seconds, text: `Lärm bei ${who.name.trim() || 'der Gruppe'}` },
        ].slice(-60),
      });
    },
    [movers, write],
  );

  /** Eine Tür mit Gewalt öffnen: Sie steht offen, und man hört es. */
  const forceDoor = useCallback(
    (key: string) => {
      const opened = setDoor(latest.current, levelId, key, { locked: false, opened: true });
      if (!opened) return;
      const lv = latest.current.levels.find((l) => l.id === levelId);
      const at = movers[0] ?? null;
      const loud =
        lv && at
          ? makeNoise(
              { ...latest.current, play: opened },
              opened,
              levelId,
              { x: at.x, y: at.y },
              60,
            )
          : opened;
      write(loud);
      setHalt(null);
    },
    [levelId, movers, write],
  );

  /** Würfelt Initiative, wo noch keine steht: W20 plus Bonus des Gefährten oder Bewohners. */
  const rollInit = useCallback(() => {
    const now = latest.current.play;
    if (!now) return;
    const data = db.getSnapshot();
    const dwellers = new Map(
      latest.current.levels.flatMap((l) => l.dwellers.map((d) => [d.id, d.initBonus] as const)),
    );
    write(
      rollInits(now, fairDie, (token) => {
        if (token.dwellerId) return dwellers.get(token.dwellerId) ?? 0;
        const hero = token.characterId ? data.entities[token.characterId] : undefined;
        return hero?.kind === 'character' ? (hero.character.initiative ?? 0) : 0;
      }),
    );
  }, [db, write]);

  /** In Runden: Der Gegner am Zug geht auf den nächsten Gefährten zu. */
  const foeMove = useCallback(
    (tokenId: string) => {
      const result = foeTurn(latest.current, tokenId);
      if (result) settle(result.play, result.halt);
    },
    [settle],
  );

  /** Übernimmt die im Dungeon vergangenen Minuten in die Weltzeit – nur auf Klick. */
  const syncTime = useCallback(() => {
    // Ein Probelauf rührt die Weltzeit nicht an; die Zeile in der Chronik ist geheim.
    if (inTrial(latest.current)) return;
    syncDungeon(db, dungeon.id, (to) => advanceAndReport(db, to));
    const stored = db.getSnapshot().dungeons[dungeon.id];
    if (stored) latest.current = { ...latest.current, play: stored.play };
    bump((n) => n + 1);
  }, [db, dungeon.id]);

  /** Am Tisch wird es auf der gezeigten Ebene hell oder dunkel – das Gebaute bleibt. */
  const setLit = useCallback(
    (lit: boolean) => {
      const now = latest.current.play;
      if (now && levelId) write(setLevelLit(now, levelId, lit));
    },
    [levelId, write],
  );

  const restart = useCallback(() => {
    write(null);
    setSelected([]);
    setPick(null);
    setHalt(null);
    setSearch(null);
  }, [write]);

  return {
    play,
    control,
    selected,
    setSelected,
    movers,
    tokensHere,
    pick,
    setPick,
    halt,
    setHalt,
    playerView,
    setPlayerView,
    placing,
    setPlacing,
    search,
    setSearch,
    canBack: hasPast(dungeon.id),
    back,
    door,
    found,
    foundEdge,
    disarm,
    stairs,
    wait,
    searchAround,
    token,
    light,
    remove,
    rounds,
    endTurn,
    useThing,
    mapLight,
    trigger,
    noise,
    forceDoor,
    breaching,
    setBreaching,
    rollInit,
    foeMove,
    syncTime,
    setLit,
    restart,
  };
}

export type DungeonPlayer = ReturnType<typeof usePlay>;
