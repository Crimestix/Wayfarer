/**
 * Befehle für den Kampf (`domain/fight.ts`, `domain/fightTurn.ts`): Jeder ist ein `db.batch` –
 * die reine Rechnung sagt, was sich ändert, hier wird es geschrieben: Trefferpunkte dorthin, wo
 * sie stehen (`setFoeHp`, `character.hp`), beendete Wirkungen an die Wirkung, der Kampf mit
 * seinem Schritt im Logbuch. „Zurück“ (`undoFightStep`) nimmt den jüngsten Schritt zurück.
 */
import type { CampaignDb } from '../../data/db';
import type { DamageType } from '../../domain/damage';
import {
  addCondition,
  addConditions,
  combatantOfCharacter,
  combatantOfFoes,
  concentrationCheck,
  dismissPending,
  editCombatant,
  formTroop,
  freeCombatant,
  joinFight,
  keepCondition,
  markFightSynced,
  noteLine,
  planDamage,
  planDeathSave,
  planHeal,
  planTemp,
  removeCombatant,
  removeCondition,
  rollInitiative,
  runningFight,
  setConcentration,
  setDeath,
  setInit,
  setLair,
  setLegendary,
  setOwnHp,
  setOwnHps,
  setRecharge,
  splitTroop,
  startFight,
  undoPlan,
  unsyncedFightMinutes,
  useLegendary,
  withStep,
  type Die,
  type FightNote,
  type FightResult,
  type HpTarget,
  type StartOptions,
} from '../../domain/fight';
import { delay, nextTurn, resumeHere } from '../../domain/fightTurn';
import {
  dungeonAfterFight,
  fightFromDungeon,
  fightLine,
  fightLineTitle,
  joinFromBoard,
  type FightLineGroup,
  type LingeringCondition,
} from '../../domain/fightLinks';
import { recordEntry } from '../../data/record';
import { sessionAt } from '../../domain/history';
import {
  createCreature,
  createEncounter,
  type CampaignData,
  type Combatant,
  type Fight,
  type FightCondition,
  type FightEnds,
  type FightWorld,
} from '../../domain/schema';
import { encounterStoryId, fairDie } from '../bestiarium/model';
import { addFoes, setFoeHp } from '../bestiarium/encounterActions';
import { creatureByName } from '../erkundung/dwellers';
import { patchCharacter } from '../gruppe/actions';

export type FightOutcomeOf = { notes: FightNote[]; text: string } | { problem: string };

/** Schreibt, was ein Schritt außerhalb des Kampfes ändert. */
function applyWorld(db: CampaignDb, encounterId: string, world: FightWorld): void {
  for (const [foeId, hp] of Object.entries(world.foes)) setFoeHp(db, encounterId, foeId, hp);
  for (const [id, hp] of Object.entries(world.characters)) patchCharacter(db, id, { hp });
  for (const [id, done] of Object.entries(world.timers))
    if (db.getSnapshot().timers[id]) db.patch('timers', id, { done });
}

/** Rechnet über den gespeicherten Stand und schreibt Kampf, Schritt und Trefferpunkte zusammen. */
function commit(
  db: CampaignDb,
  fightId: string,
  plan: (data: CampaignData, fight: Fight) => FightResult,
): FightOutcomeOf {
  const data = db.getSnapshot();
  const fight = data.fights[fightId];
  if (!fight) return { problem: 'Diesen Kampf gibt es nicht mehr.' };
  const result = plan(data, fight);
  if ('problem' in result) return result;
  const next = withStep(data, fight, result);
  db.batch(() => {
    applyWorld(db, fight.encounterId, result.world);
    db.put('fights', next);
    followBoard(db, fightId);
  });
  return { notes: result.notes, text: result.text };
}

/**
 * Das Brett folgt dem Kampf (`dungeonAfterFight`): wer am Zug ist, Runde, Initiative und
 * Trefferpunkte der Figuren. Nur in diese Richtung – der Kampf führt.
 */
export function followBoard(db: CampaignDb, fightId: string): void {
  const data = db.getSnapshot();
  const fight = data.fights[fightId];
  if (fight?.board?.kind !== 'dungeon') return;
  const dungeon = data.dungeons[fight.board.id];
  if (!dungeon?.play) return;
  const play = dungeonAfterFight(data, dungeon.play, fight);
  if (play !== dungeon.play) db.patch('dungeons', dungeon.id, { play });
}

/**
 * Beginnt einen Kampf aus einer Begegnung – läuft für sie schon einer, ist es dieser. Am Ort der
 * Begegnung (sonst der Gruppe), bei ihrer Geschichte, im laufenden Abend.
 */
export function beginFight(
  db: CampaignDb,
  encounterId: string,
  options: Omit<StartOptions, 'at'> = {},
): Fight | { problem: string } {
  const data = db.getSnapshot();
  const already = Object.values(data.fights).find(
    (fight) => fight.status === 'running' && fight.encounterId === encounterId,
  );
  if (already) return already;
  const fight = startFight(data, encounterId, {
    placeId: data.encounters[encounterId]?.placeId ?? data.state.placeId,
    storyId: encounterStoryId(data, encounterId),
    sessionId: sessionAt(data, data.state.now)?.id ?? null,
    ...options,
    at: data.state.now,
  });
  if ('problem' in fight) return fight;
  return db.put('fights', fight);
}

/** Wer dazukommt: ein Gefährte, Exemplare der Begegnung (auch als Truppe) oder eine freie Figur. */
export function addCombatant(
  db: CampaignDb,
  fightId: string,
  who:
    | { kind: 'character'; id: string }
    | { kind: 'foes'; foeIds: readonly string[] }
    | { kind: 'free'; name: string; side?: Combatant['side']; hp?: number | null },
): FightOutcomeOf {
  return commit(db, fightId, (data, fight) => {
    let c: Combatant | null = null;
    if (who.kind === 'character') {
      const entity = data.entities[who.id];
      if (entity?.kind === 'character') c = combatantOfCharacter(entity);
    } else if (who.kind === 'foes') {
      const encounter = data.encounters[fight.encounterId];
      if (encounter) c = combatantOfFoes(data, encounter, who.foeIds);
    } else c = freeCombatant(who.name, { side: who.side ?? 'ally', hp: who.hp ?? null });
    return c ? joinFight(fight, c) : { problem: 'Wer soll dazukommen?' };
  });
}

export const removeFromFight = (db: CampaignDb, fightId: string, id: string) =>
  commit(db, fightId, (_, fight) => removeCombatant(fight, id));

export const editFightRow = (
  db: CampaignDb,
  fightId: string,
  id: string,
  patch: Parameters<typeof editCombatant>[2],
) => commit(db, fightId, (_, fight) => editCombatant(fight, id, patch));

export const setFightInit = (db: CampaignDb, fightId: string, id: string, value: number | null) =>
  commit(db, fightId, (_, fight) => setInit(fight, id, value));

export const rollFightInits = (db: CampaignDb, fightId: string, die: Die = fairDie) =>
  commit(db, fightId, (data, fight) => rollInitiative(data, fight, die));

/** Nächster Zug – würfelt dabei Aufladen (`fairDie`). */
export const nextFightTurn = (db: CampaignDb, fightId: string, die: Die = fairDie) =>
  commit(db, fightId, (data, fight) => nextTurn(data, fight, die));

export const delayFightTurn = (db: CampaignDb, fightId: string, id: string, die: Die = fairDie) =>
  commit(db, fightId, (data, fight) => delay(data, fight, id, die));

export const resumeFightTurn = (db: CampaignDb, fightId: string, id: string) =>
  commit(db, fightId, (_, fight) => resumeHere(fight, id));

export const applyDamageTo = (
  db: CampaignDb,
  fightId: string,
  input: {
    amount: number;
    type: DamageType | null;
    crit?: boolean;
    targets: readonly HpTarget[];
    by?: string;
  },
) => commit(db, fightId, (data, fight) => planDamage(data, fight, input));

export const healTo = (
  db: CampaignDb,
  fightId: string,
  input: { amount: number; targets: readonly HpTarget[]; force?: boolean },
) => commit(db, fightId, (data, fight) => planHeal(data, fight, input));

export const giveTempHp = (
  db: CampaignDb,
  fightId: string,
  input: { amount: number; targets: readonly HpTarget[]; force?: boolean },
) => commit(db, fightId, (data, fight) => planTemp(data, fight, input));

export const holdHpHere = (
  db: CampaignDb,
  fightId: string,
  id: string,
  head: string,
  value: { hp: number; max: number } | null,
) => commit(db, fightId, (_, fight) => setOwnHp(fight, id, head, value));

/** Mehrere Köpfe auf einmal – ein Schritt im Logbuch, ein „Zurück“. */
export const holdHpsHere = (
  db: CampaignDb,
  fightId: string,
  items: readonly { id: string; head: string; value: { hp: number; max: number } | null }[],
) => commit(db, fightId, (_, fight) => setOwnHps(fight, items));

export const setFightCondition = (
  db: CampaignDb,
  fightId: string,
  id: string,
  input: { label: string; who?: string | null; ends?: FightEnds | null },
) => commit(db, fightId, (_, fight) => addCondition(fight, id, input));

export const setFightConditions = (
  db: CampaignDb,
  fightId: string,
  items: readonly { id: string; label: string; who?: string | null; ends?: FightEnds | null }[],
) => commit(db, fightId, (_, fight) => addConditions(fight, items));

export const endFightCondition = (
  db: CampaignDb,
  fightId: string,
  id: string,
  conditionId: string,
) => commit(db, fightId, (_, fight) => removeCondition(fight, id, conditionId));

export const keepFightCondition = (
  db: CampaignDb,
  fightId: string,
  id: string,
  condition: FightCondition,
) => commit(db, fightId, (_, fight) => keepCondition(fight, id, condition));

export const recordDeathSave = (db: CampaignDb, fightId: string, id: string, roll: number) =>
  commit(db, fightId, (data, fight) => planDeathSave(data, fight, id, roll));

export const setDeathSaves = (
  db: CampaignDb,
  fightId: string,
  id: string,
  death: { ok: number; fail: number; stable: boolean } | null,
) => commit(db, fightId, (_, fight) => setDeath(fight, id, death));

export const setFightConcentration = (
  db: CampaignDb,
  fightId: string,
  id: string,
  value: { label: string; timerId?: string | null } | null,
) => commit(db, fightId, (_, fight) => setConcentration(fight, id, value));

/** Einen offenen Hinweis wegklicken (am Tisch entschieden). */
export const dismissFightHint = (db: CampaignDb, fightId: string, pendingId: string) =>
  commit(db, fightId, (_, fight) => dismissPending(fight, pendingId));

/** „Gehalten“ / „Verloren“ am Hinweis zur Konzentration. */
export const concentrationResult = (db: CampaignDb, fightId: string, id: string, kept: boolean) =>
  commit(db, fightId, (data, fight) => concentrationCheck(data, fight, id, kept));

export const spendLegendary = (db: CampaignDb, fightId: string, id: string, cost = 1) =>
  commit(db, fightId, (_, fight) => useLegendary(fight, id, cost));

export const setFightLegendary = (
  db: CampaignDb,
  fightId: string,
  id: string,
  value: { max: number; left: number } | null,
) => commit(db, fightId, (_, fight) => setLegendary(fight, id, value));

export const setFightRecharge = (
  db: CampaignDb,
  fightId: string,
  id: string,
  featureId: string,
  ready: boolean,
) => commit(db, fightId, (data, fight) => setRecharge(data, fight, id, featureId, ready));

export const setFightLair = (db: CampaignDb, fightId: string, text: string | null) =>
  commit(db, fightId, (_, fight) => setLair(fight, text));

export const groupTroop = (db: CampaignDb, fightId: string, ids: readonly string[]) =>
  commit(db, fightId, (data, fight) => formTroop(data, fight, ids));

export const ungroupTroop = (
  db: CampaignDb,
  fightId: string,
  id: string,
  foeIds: readonly string[],
) => commit(db, fightId, (_, fight) => splitTroop(fight, id, foeIds));

export const writeFightNote = (db: CampaignDb, fightId: string, text: string) =>
  commit(db, fightId, (_, fight) => noteLine(fight, text));

/**
 * „Zurück“: nimmt den jüngsten Schritt zurück – den Kampf und was er draußen schrieb. Steht
 * draußen inzwischen etwas anderes, bleibt alles stehen (`problem`).
 */
export function undoFightStep(
  db: CampaignDb,
  fightId: string,
): { text: string } | { problem: string } {
  const data = db.getSnapshot();
  const fight = data.fights[fightId];
  if (!fight) return { problem: 'Diesen Kampf gibt es nicht mehr.' };
  const plan = undoPlan(data, fight);
  if ('problem' in plan) return plan;
  db.batch(() => {
    applyWorld(db, fight.encounterId, plan.world);
    db.put('fights', plan.fight);
    followBoard(db, fightId);
  });
  return { text: plan.text };
}

/**
 * Merkt, dass die Minuten des Kampfes in der Weltzeit stehen, und gibt sie zurück – vorgestellt
 * wird die Weltzeit von der Oberfläche (`advanceAndReport`), nur auf Klick, wie beim Dungeon.
 */
export function takeFightTime(db: CampaignDb, fightId: string): number {
  const fight = db.getSnapshot().fights[fightId];
  if (!fight) return 0;
  const minutes = unsyncedFightMinutes(fight);
  if (minutes > 0) db.put('fights', markFightSynced(fight, minutes));
  return minutes;
}

/** Beendet den Kampf (das Logbuch bleibt). Festgehalten wird über „Begegnung beenden“. */
export function endFight(db: CampaignDb, fightId: string): void {
  const fight = db.getSnapshot().fights[fightId];
  if (!fight || fight.status !== 'running') return;
  db.batch(() => {
    db.patch('fights', fightId, { status: 'ended' });
    followBoard(db, fightId);
  });
}

/**
 * „Kampf beenden“ am Spieltisch: auf Wunsch erst die Zeit des Kampfes in die Weltzeit (`advance`
 * stellt sie vor – die Oberfläche meldet es mit eigenem Rückgängig), dann ist der Kampf zu Ende.
 * `undo` lässt ihn wieder laufen und nimmt die Zeile der Chronik (`undoLine`) mit zurück; die
 * Minuten bleiben als übernommen gemerkt, denn die Weltzeit nimmt nur ihr eigenes Rückgängig zurück.
 */
export function finishFight(
  db: CampaignDb,
  fightId: string,
  options: {
    takeTime: boolean;
    advance: (minutes: number) => void;
    undoLine?: (() => void) | null;
  },
): { taken: number; undo: () => void } {
  const taken = options.takeTime ? takeFightTime(db, fightId) : 0;
  if (taken > 0) options.advance(taken);
  endFight(db, fightId);
  return {
    taken,
    undo: () =>
      db.batch(() => {
        options.undoLine?.();
        if (db.getSnapshot().fights[fightId]?.status === 'ended') {
          db.patch('fights', fightId, { status: 'running' });
          followBoard(db, fightId);
        }
      }),
  };
}

/** Ein anderer Kampf, der noch läuft – bevor einer zu einer anderen Begegnung beginnt. */
export function otherRunningFight(data: CampaignData, encounterId: string): Fight | null {
  return (
    Object.values(data.fights).find(
      (fight) => fight.status === 'running' && fight.encounterId !== encounterId,
    ) ?? null
  );
}

/** Der laufende Kampf einer Begegnung (für „Kampf festhalten“ auf ihrer Seite). */
export function runningFightOf(data: CampaignData, encounterId: string): Fight | null {
  return (
    Object.values(data.fights).find(
      (fight) => fight.status === 'running' && fight.encounterId === encounterId,
    ) ?? null
  );
}

/** Der laufende Kampf (für Bühne und Fach). */
export const currentFight = (data: CampaignData): Fight | null => runningFight(data);

// ── Anschlüsse (K3) ────────────────────────────────────────────────────────

/**
 * Ein Kampf auf dem Brett eines Dungeons: eine Begegnung „Kampf in …“ (ohne Exemplare – die
 * Figuren stehen als freie Zeilen oder Gefährten im Kampf, `fightFromDungeon`), der Kampf mit
 * `board`, danach folgt das Brett. Läuft dort schon einer, ist es dieser. Mit Rückgängig.
 */
export function beginDungeonFight(
  db: CampaignDb,
  dungeonId: string,
): { fight: Fight; undo: () => void } | { problem: string } {
  const data = db.getSnapshot();
  const dungeon = data.dungeons[dungeonId];
  if (!dungeon) return { problem: 'Diesen Dungeon gibt es nicht mehr.' };
  const already = Object.values(data.fights).find(
    (fight) =>
      fight.status === 'running' && fight.board?.kind === 'dungeon' && fight.board.id === dungeonId,
  );
  if (already) return { fight: already, undo: () => undefined };
  const name = `Kampf in ${dungeon.name.trim() || 'dem Dungeon'}`;
  const placeId = dungeon.placeId ?? data.state.placeId;
  // Eine leere Begegnung gleichen Namens von einem früheren Kampf hier wird wieder genommen – so
  // sammeln sich über die Abende keine leeren „Kampf in …“ im Bestiarium.
  const reused =
    Object.values(data.encounters).find(
      (e) => e.name === name && e.placeId === placeId && e.foes.length === 0 && !e.notes.trim(),
    ) ?? null;
  const encounter = reused ?? createEncounter({ name, placeId });
  const fight = fightFromDungeon(data, dungeon, {
    encounterId: encounter.id,
    at: data.state.now,
    sessionId: sessionAt(data, data.state.now)?.id ?? null,
  });
  if ('problem' in fight) return fight;
  const before = dungeon.play;
  db.batch(() => {
    if (!reused) db.put('encounters', encounter);
    db.put('fights', fight);
    followBoard(db, fight.id);
  });
  return {
    fight,
    undo: () =>
      db.batch(() => {
        const now = db.getSnapshot();
        if (now.fights[fight.id]) db.remove('fights', fight.id);
        if (!reused && now.encounters[encounter.id]) db.remove('encounters', encounter.id);
        if (now.dungeons[dungeonId]) db.patch('dungeons', dungeonId, { play: before });
      }),
  };
}

/** Holt Figuren des Bretts in den laufenden Kampf (`joinFromBoard`) – ein Schritt im Logbuch. */
export function addBoardFoes(
  db: CampaignDb,
  fightId: string,
  tokenIds: readonly string[],
): FightOutcomeOf {
  return commit(db, fightId, (data, fight) => {
    const dungeon = fight.board?.kind === 'dungeon' ? data.dungeons[fight.board.id] : undefined;
    return dungeon
      ? joinFromBoard(data, dungeon, fight, tokenIds)
      : { problem: 'Dieser Kampf steht auf keinem Brett.' };
  });
}

/**
 * Liest eine Zeile „/kampf …“ (`fightLine`) mit dem Bestiarium: Ein Wesen, das es gibt, darf
 * heißen, wie es heißt; ein neues nur wie ein Name (höchstens zwei Wörter, groß geschrieben).
 */
export const fightLineIn = (
  data: Pick<CampaignData, 'creatures'>,
  text: string,
): FightLineGroup[] | null => fightLine(text, (name) => creatureByName(data, name) !== null);

/**
 * „/kampf 3 Duergar und 1 Basilisk“: Wesen gleichen Namens aus dem Bestiarium (auch in der
 * Mehrzahl), sonst ein neues Platzhalter-Wesen nur mit Namen (im Kampf erlaubt, Trefferpunkte frei);
 * daraus eine Begegnung am Ort der Gruppe und der Kampf. Null, wenn die Zeile keine Anzahl nennt –
 * dann bleibt „/kampf“ das gewöhnliche Festhalten. Rückgängig nimmt alles Neue wieder weg.
 */
export function fightFromLine(
  db: CampaignDb,
  text: string,
): { fight: Fight; created: string[]; undo: () => void } | { problem: string } | null {
  const data = db.getSnapshot();
  const groups = fightLineIn(data, text);
  if (!groups) return null;
  const made: string[] = [];
  return db.batch(() => {
    const encounter = db.put(
      'encounters',
      createEncounter({ name: fightLineTitle(groups), placeId: data.state.placeId }),
    );
    for (const group of groups) {
      let creature = creatureByName(db.getSnapshot(), group.name);
      if (!creature) {
        creature = db.put('creatures', createCreature({ name: group.name }));
        made.push(creature.id);
      }
      addFoes(db, encounter.id, creature.id, group.count);
    }
    const undoMade = () =>
      db.batch(() => {
        if (db.getSnapshot().encounters[encounter.id]) db.remove('encounters', encounter.id);
        for (const id of made) if (db.getSnapshot().creatures[id]) db.remove('creatures', id);
      });
    const fight = beginFight(db, encounter.id);
    if ('problem' in fight) {
      undoMade();
      return fight;
    }
    return {
      fight,
      created: made.map((id) => db.getSnapshot().creatures[id]?.name ?? '').filter(Boolean),
      undo: () =>
        db.batch(() => {
          if (db.getSnapshot().fights[fight.id]) db.remove('fights', fight.id);
          undoMade();
        }),
    };
  });
}

/**
 * Hält Zustände fest, die über den Kampf hinaus bleiben („Neil bleibt vergiftet“) – je einer ein
 * Eintrag der Art „Zustand“ über `recordEntry`, nur die angekreuzten. Mit Rückgängig.
 */
export function recordLingering(
  db: CampaignDb,
  fightId: string,
  conditions: readonly LingeringCondition[],
): { count: number; undo: () => void } {
  const fight = db.getSnapshot().fights[fightId];
  const undos: (() => void)[] = [];
  db.batch(() => {
    for (const condition of conditions) {
      const done = recordEntry(db, {
        kind: 'condition',
        text: condition.label,
        refs: [condition.characterId],
        storyId: fight?.storyId ?? null,
        condition: { entityId: condition.characterId },
      });
      if (!('problem' in done)) undos.push(done.undo);
    }
  });
  return {
    count: undos.length,
    undo: () => db.batch(() => [...undos].reverse().forEach((undo) => undo())),
  };
}
