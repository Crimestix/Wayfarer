/**
 * Hexkarten bearbeiten (Wunsch des Spielleiters, 17. 11.: „Wir müssen in der Vorbereitung
 * Hexkarten perfekt vorbereiten können“ – „Wir brauchen ne richtige Editor-Ansicht“): die
 * Werkzeugleiste links der Karte in der Ansicht „Vorbereiten“ – Auswählen (Umschalt + Ziehen wählt
 * mehrere Felder, rechts bekommen sie ein Gebiet), Gelände malen (mit Pinselgröße), Wege und Flüsse von Feld zu Feld ziehen und
 * ihnen einen Eintrag geben, radieren, die Karte am Rand wachsen lassen, unter der Erde Gänge, Fels
 * und Schächte. Jeder Schritt lässt sich mit Strg+Z zurücknehmen und mit Strg+Y wiederholen
 * (`prep.ts`); Neu würfeln behält, was von Hand gemacht ist.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDownToLine,
  Brush,
  ChevronDown,
  ChevronRight,
  MousePointer2,
  Redo2,
  Undo2,
  Eraser,
  Grid2x2Plus,
  Mountain,
  Route,
  Spline,
  Waves,
} from 'lucide-react';
import { PASSAGE_LABEL, levelCount } from '../../domain/passages';
import { useData, useDb } from '../../data/hooks';
import { hexDistance, hexKey, hexLine, type HexCoord } from '../../domain/hex';
import {
  PASSAGE_KINDS,
  type Area,
  type CampaignData,
  type Hex,
  type PassageKind,
} from '../../domain/schema';
import {
  landscapeLook,
  landscapeOfHex,
  landscapeOfKind,
  landscapesOf,
  paintOfLandscape,
} from '../../domain/landscape';
import {
  KIND_GROUP_LABEL,
  SOLID_ROCK,
  WIDE_CAVE_KINDS,
  hexKind,
  kindKeyOf,
  kindsByGroup,
  paintOfKind,
} from '../../domain/hexKinds';
import {
  connectLine,
  eraseLine,
  hasLine,
  lineEntityId,
  lineRun,
  markLine,
  setLineEntity,
  type LineKind,
  type LineValue,
} from '../../domain/hexLines';
import { TERRAIN_LABEL } from '../../domain/terrain';
import { GLYPH, KIND_GLYPH } from './HexMap';
import {
  Button,
  EntityPicker,
  IconButton,
  Input,
  Panel,
  Select,
  toast,
  useHoldDraft,
} from '../../ui';
import { addFromWriting } from '../welt/writing';
import { KEEP_FIELDS, rememberBeforeCreated, withoutMissingRefs } from './created';
import { digCave, joinTunnelEnd } from './dig';
import { isBlankMap } from './freeMap';
import { placeOnHex } from './inspect';
import {
  PLACE_PROBLEM_TEXT,
  fieldAfterStroke,
  placeProblem,
  pressOf,
  type PressKeys,
} from './press';
import { CAVE_GROUND } from './HexLayers';
import { LAND_GROUND } from './HexGround';
import { CAVE_SYMBOLS, LAND_SYMBOLS } from './HexSymbols';
import {
  EMPTY_HISTORY,
  hexesUnchanged,
  keptHistory,
  recordStep,
  redoHistory,
  slotsDuringStroke,
  undoHistory,
  viewMemory,
  type HexHistory,
  type MapView,
} from './prep';
import type { CampaignDb } from '../../data/db';
import {
  addHex,
  clearStrandedLairs,
  digBetween,
  fillRim,
  fillRock,
  mapExtent,
  rimSlots,
  toggleShaft,
  paintHexes,
  removeHex,
  restoreHexes,
  type HexPaint,
} from './actions';

export type HexTool =
  'select' | 'tunnel' | 'rock' | 'shaft' | 'terrain' | 'road' | 'river' | 'erase' | 'cells';

const TOOL_LABEL: Record<HexTool, string> = {
  select: 'Kein Pinsel',
  tunnel: 'Gang',
  rock: 'Fels',
  shaft: 'Schacht',
  terrain: 'Gelände',
  road: 'Weg',
  river: 'Fluss',
  erase: 'Radierer',
  cells: 'Größe',
};

const TOOL_HINT: Record<HexTool, string> = {
  select:
    'Ein Klick öffnet ein Feld, Strg-Klick nimmt eins dazu, Umschalt + Ziehen wählt viele – rechts bekommen sie zusammen ein Gebiet, Gelände oder Inhalt. Mit einem Pinsel malt der Klick und öffnet das Feld zugleich.',
  tunnel:
    'Mit gedrückter Maus von Feld zu Feld einen Gang ziehen – die Seiten dazwischen gehen auf. Hier wählst du die Art: eng, Kletterei, unter Wasser, verborgen.',
  rock: 'Felder zu Fels machen: kein Ausgang mehr, auch nicht von den Nachbarn.',
  shaft:
    'Klick auf ein Feld: Schacht hinab zur Ebene darunter öffnen oder schließen. Nur auf Karten mit mehreren Ebenen.',
  terrain:
    'Mit gedrückter Maus Gelände malen – auch auf die leeren Felder am Rand: So wächst die Karte.',
  road: 'Von Feld zu Feld ziehen. Auf Straße und Pfad reist die Gruppe im Tempo offenen Landes – auch durch Wald und Sumpf –, und ein Fluss hält sie dort nicht auf. Ein Klick auf einen Weg wählt ihn.',
  river:
    'Von Feld zu Feld ziehen. Wo keine Straße und kein Pfad hinüberführt, hält die Reise am Fluss: Die Gruppe muss ihn überqueren. Ein Klick auf einen Fluss wählt ihn.',
  erase: 'Weg, Fluss und Gebiet von Feldern nehmen.',
  cells:
    'Die leeren Felder mit dem Plus gehören noch nicht zur Karte. Ein Klick fügt eines an, der Gelände-Pinsel malt direkt darauf. Hier: ein Klick auf ein Feld der Karte nimmt es weg.',
};

/** Der Pinsel unter der Erde: er gräbt (`dig.ts`). */
const CAVE_TERRAIN_HINT =
  'Mit gedrückter Maus graben – auch in die leeren Felder am Rand: So wächst die Karte. Ein Gang (Ganggeflecht, Bergwerk) folgt deinem Strich von Feld zu Feld und ist immer ein Feld breit. Höhlen wachsen mit ihren Nachbarn zusammen; führt ein Gang durch eine Höhle, bleibt sie Höhle – wer aus ihr einen Gang machen will, schüttet sie erst mit Massivfels zu.';

/** Was ein Werkzeug sagt – der Gelände-Pinsel unter der Erde etwas anderes als oben. */
export const toolHint = (tool: HexTool, caves: boolean): string =>
  tool === 'terrain' && caves ? CAVE_TERRAIN_HINT : TOOL_HINT[tool];

/** Die Zeile unten über der Karte: was die Maus und die Tasten mit diesem Werkzeug tun. */
export const TOOL_KEYS_LINE: Record<HexTool, string> = {
  select:
    'Klick: Feld öffnen · Umschalt + Ziehen: mehrere · „,“ und „.“: Pinselgröße · Entf: Ort vom Feld · N: nächster Vorschlag · Escape: Auswahl aufheben',
  terrain:
    'Klick malt und öffnet das Feld · Strich malt · Umschalt + Ziehen: mehrere wählen · Strg-Klick: Gelände aufnehmen · „,“ und „.“: Pinselgröße',
  road: 'Von Feld zu Feld ziehen · Klick auf eine Linie wählt sie · Strg+Z: zurück · V: kein Pinsel',
  river:
    'Von Feld zu Feld ziehen · Klick auf eine Linie wählt sie · Strg+Z: zurück · V: kein Pinsel',
  erase:
    'Mit gedrückter Maus über Felder fahren · „,“ und „.“: Pinselgröße · Strg+Z: zurück · V: kein Pinsel',
  cells:
    'Klick auf + fügt ein Feld an · Klick auf ein Feld nimmt es weg · Strg+Z: zurück · V: kein Pinsel',
  tunnel: 'Mit gedrückter Maus von Feld zu Feld ziehen · Strg+Z: zurück · V: kein Pinsel',
  rock: 'Klick oder Strich macht Felder zu Fels · Strg+Z: zurück · V: kein Pinsel',
  shaft: 'Klick aufs Feld öffnet oder schließt den Schacht · Strg+Z: zurück · V: kein Pinsel',
};

/** Die Zeile für das gewählte Werkzeug – ein Gang hat keine Pinselgröße. */
export const toolKeysLine = (tool: HexTool, tunnelBrush: boolean): string =>
  tool === 'terrain' && tunnelBrush
    ? 'Klick gräbt und öffnet das Feld · ein Gang ist ein Feld breit · Strg-Klick: Gelände aufnehmen · V: kein Pinsel'
    : TOOL_KEYS_LINE[tool];

/** Statt „Rückgängig“ in einer Meldung: Zurück geht es im Editor nur über den Verlauf. */
const UNDO_HINT = 'Strg+Z nimmt es zurück.';

/** Die Felder unter dem Pinsel: das Feld selbst und bei größerem Pinsel die Nachbarn. */
const under = (area: Area, at: HexCoord, radius: number): HexCoord[] =>
  area.hexes
    .filter((hex) => hex.level === (at.level ?? 0) && hexDistance(hex, at) <= radius - 1)
    .map(({ q, r, level }) => ({ q, r, level }));

/** Was gerade gewählt ist, wenn mit „Weg“ oder „Fluss“ gearbeitet wird: eine zusammenhängende Linie. */
export interface LineSelection {
  kind: LineKind;
  coords: HexCoord[];
}

const coordOf = (hex: Hex): HexCoord => ({ q: hex.q, r: hex.r, level: hex.level });

export interface HexEditorOptions {
  /**
   * Ein Feld öffnen (rechts im Inspektor): nach einem Klick oder Strich mit einem Pinsel das
   * zuletzt berührte Feld; `add` – mit Umschalt- oder Strg-Klick zur Auswahl dazu.
   */
  onOpen?: (coord: HexCoord, add: boolean) => void;
  /**
   * Umschalt + Ziehen: die Felder unter dem Pinsel (`coords`, um das Feld `at`) zur Auswahl.
   * `start` beim Drücken – dort entscheidet die Auswahl, ob der Strich dazunimmt oder herausnimmt.
   */
  onMark?: (at: HexCoord, coords: HexCoord[], start: boolean) => void;
}

/**
 * Werkzeug, Pinsel und Verlauf je Karte bis zum Neustart (Vision 5.4): Wer in ein Feld
 * hineinzoomt und zurückkommt, findet sie vor – Strg+Z geht noch. Der Verlauf nur, solange die
 * Felder unverändert sind (`keptHistory`, `historyOf`).
 */
const editorViews =
  viewMemory<
    Pick<MapView<HexTool>, 'tool' | 'kind' | 'recent' | 'radius' | 'history' | 'historyOf'>
  >();

export function useHexEditor(area: Area, options: HexEditorOptions = {}) {
  const db = useDb();
  const kept = editorViews.get(area.id);
  const onOpen = useRef(options.onOpen);
  onOpen.current = options.onOpen;
  const onMark = useRef(options.onMark);
  onMark.current = options.onMark;
  /** Ein Strich mit Umschalt läuft: Er wählt Felder, er malt nicht. */
  const marking = useRef(false);
  const caves = area.hexes.some((hex) => hex.exits !== null);
  const levels = levelCount(area.hexes);
  // Vorgabe ist „Kein Pinsel“ (V). Eine Karte, auf der noch nichts gemalt ist, beginnt gleich mit
  // dem Gelände-Pinsel – dort gibt es noch nichts zu öffnen.
  const [tool, setToolState] = useState<HexTool>(
    () => kept.tool ?? (isBlankMap(area) ? 'terrain' : 'select'),
  );
  /** Rückgängig und Wiederholen über viele Schritte (`prep.ts`). */
  const current = () => db.getSnapshot().areas[area.id]?.hexes ?? area.hexes;
  // Haben Reise, Durchsuchen oder Abgleich die Felder seit dem Verlassen geändert, beginnt der
  // Verlauf leer – Strg+Z setzte sonst ihre Änderungen still auf einen alten Stand zurück.
  const [history, setHistory] = useState<HexHistory>(() => keptHistory(kept, current()));
  /** Merkt den Stand der Felder vor einem Schritt. */
  /**
   * Der Eintrag, der eben an Ort und Stelle angelegt wurde (`noteCreated`, `takeFresh`). Jeder
   * Schritt im Verlauf vergisst ihn – sonst bliebe eine spätere Meldung still.
   */
  const fresh = useRef<string | null>(null);
  const record = useCallback((before: Hex[]) => {
    fresh.current = null;
    setHistory((h) => recordStep(h, before));
  }, []);
  /**
   * Merkt einen Schritt, der auch Baue ändert („Karte füllen“, Vorschläge annehmen oder verwerfen,
   * Bewohner vorschlagen): Strg+Z nimmt ihn über sein eigenes `undo` zurück – Felder und Bestände
   * zusammen, nie nur die Hälfte.
   */
  const recordAction = useCallback(
    (undo: () => void) => setHistory((h) => recordStep(h, { undo })),
    [],
  );
  /**
   * Vergisst den Verlauf – beim Wechsel nach „Spielen“: Dort schreiben Aufstellen, Reisen und
   * Durchsuchen in dieselben Felder, ohne dass der Verlauf davon weiß. Ein späteres Strg+Z beim
   * Vorbereiten setzte sonst Entdecktes und das Feld der Gruppe auf einen alten Stand.
   */
  const clearHistory = useCallback(() => setHistory(EMPTY_HISTORY), []);
  /**
   * Nach einem Schritt: merkt den Stand davor – nur, wenn sich etwas geändert hat, das man sieht.
   * Ein Klick ohne Wirkung ist kein Schritt für „Rückgängig“. Gibt zurück, ob gemerkt wurde.
   */
  const commit = (before: Hex[]): boolean => {
    if (hexesUnchanged(before, current())) return false;
    // Liegt danach ein vorgeschlagener Bau im Fels oder auf einem Feld, das es nicht mehr gibt,
    // räumt Wayfarer ihn weg – Strg+Z holt beides zusammen zurück. Angenommene meldet es nur.
    const cleared = clearStrandedLairs(db, area.id, before);
    if (cleared?.removed) {
      recordAction(() => {
        cleared.undo();
        restoreHexes(db, area.id, living(before));
      });
    } else record(before);
    if (cleared?.stranded)
      toast({
        slot: 'hexkarte-bau',
        title:
          cleared.stranded === 1
            ? 'Ein Bau liegt jetzt im Fels'
            : `${cleared.stranded} Baue liegen jetzt im Fels`,
        body: 'Grab einen Gang zu ihm oder nimm ihn am Feld weg. Strg+Z nimmt den Schritt zurück.',
      });
    return true;
  };
  /** Schreibt die Felder nur, wenn sich etwas geändert hat. */
  const writeIfChanged = (hexes: Hex[]) => {
    if (!hexesUnchanged(current(), hexes)) write(hexes);
  };
  /**
   * Ein älterer Stand kann einen Eintrag tragen, der inzwischen zurückgenommen wurde (an Ort und
   * Stelle angelegt, dann „Rückgängig“) – den holt Strg+Z nie aufs Feld zurück.
   */
  const living = (hexes: Hex[]) => {
    const entities = db.getSnapshot().entities;
    return withoutMissingRefs(hexes, (id) => !!entities[id]);
  };
  const undo = () => {
    const step = undoHistory(history, current());
    if (!step) return false;
    if (step.action) step.action.undo();
    else if (step.restore) restoreHexes(db, area.id, living(step.restore));
    setHistory(step.history);
    return true;
  };
  const redo = () => {
    const step = redoHistory(history, current());
    if (!step) return false;
    restoreHexes(db, area.id, living(step.restore));
    setHistory(step.history);
    return true;
  };
  /**
   * Ein Eintrag entsteht an Ort und Stelle (Ort, Gegend, Linie, Landschaft): Die Karte merkt sich
   * den Stand ihrer Felder davor – „Rückgängig“ in der Meldung holt ihn zurück (`created.ts`).
   */
  const noteCreated = (entity: { id: string }) => {
    fresh.current = entity.id;
    rememberBeforeCreated(entity.id, area.id, current());
  };
  /**
   * Der Eintrag, der eben an Ort und Stelle angelegt (oder unter seinem Namen gefunden) wurde – die
   * Auswahl hat das schon gemeldet. Wird er gleich gesetzt oder zugeordnet, kommt keine zweite
   * Meldung: eine Meldung je Handgriff.
   */
  const takeFresh = (id: string | null): boolean => {
    const was = !!id && fresh.current === id;
    fresh.current = null;
    return was;
  };
  const [passage, setPassageKind] = useState<PassageKind>('open');
  /** Das Feld, an dem der Gang oder die Linie gerade angekommen ist. */
  const lastCell = useRef<HexCoord | null>(null);
  /** Die Geländeart des Pinsels (`domain/hexKinds.ts`) und die zuletzt benutzten. */
  const [kind, setKindState] = useState<string>(
    () => kept.kind ?? (caves ? 'cave-floor' : 'forest'),
  );
  const [recent, setRecent] = useState<string[]>(() => kept.recent ?? []);
  const setKind = (key: string) => {
    setKindState(key);
    setRecent((list) => [key, ...list.filter((entry) => entry !== key)].slice(0, 8));
  };
  /** Werkzeug „Weg“: Straße oder Pfad; „Fluss“: der Name für einen neuen Fluss. */
  const [roadKind, setRoadKind] = useState<'road' | 'trail'>('road');
  const [river, setRiver] = useState('');
  const [lineSel, setLineSel] = useState<LineSelection | null>(null);
  const strokeStart = useRef<HexCoord | null>(null);
  const [radius, setRadius] = useState(() => kept.radius ?? 1);
  // Gemerkt wird beim Ändern, ohne neu zu zeichnen – der Merker liegt außerhalb der Seite.
  useEffect(() => {
    editorViews.keep(area.id, { tool, kind, recent, radius, history });
  }, [area.id, tool, kind, recent, radius, history]);
  // Beim Verlassen: für welchen Stand der Felder der Verlauf gilt.
  useEffect(() => {
    const id = area.id;
    return () => editorViews.keep(id, { historyOf: db.getSnapshot().areas[id]?.hexes ?? [] });
  }, [db, area.id]);
  /** Wie viele Felder weit der leere Rand um die Karte reicht (nur Ansicht). */
  const [rim, setRim] = useState(1);
  /**
   * Der leere Rand, wie er zu Beginn eines Strichs mit dem Gelände-Pinsel war. Solange der Strich
   * läuft, wächst er nicht mit: Sonst wüchse der Rahmen der Karte nach oben oder links, die Karte
   * rutschte unter der Maus weg, und unter dem Zeiger läge gleich wieder ein leeres Feld.
   */
  const [frozenRim, setFrozenRim] = useState<HexCoord[] | null>(null);
  const freezeRim = () => setFrozenRim(rimSlots(db.getSnapshot().areas[area.id] ?? area, rim));
  /** Der Stand der Felder vor dem laufenden Strich – zum Zurücknehmen. */
  const before = useRef<Hex[] | null>(null);
  const touched = useRef(0);
  /** Das zuletzt berührte Feld des laufenden Strichs – danach steht es rechts. */
  const lastTouched = useRef<HexCoord | null>(null);
  /** Der Strich begann mit einem Klick auf eine vorhandene Linie (Weg, Fluss): Er wählt sie nur. */
  const onLine = useRef(false);

  const setTool = (next: HexTool) => {
    setToolState(next);
    setLineSel(null);
  };
  const write = (hexes: Hex[]) => db.patch('areas', area.id, { hexes });
  const lineValue = (): LineValue =>
    tool === 'river' ? { kind: 'river', name: river } : { kind: 'road', road: roadKind };

  const change = (): HexPaint | null =>
    tool === 'terrain' ? brushPaint(db.getSnapshot(), kind) : null;
  const apply = (at: HexCoord) => {
    lastTouched.current = at;
    if (tool === 'tunnel') {
      const last = lastCell.current;
      lastCell.current = at;
      if (!last || (last.level ?? 0) !== (at.level ?? 0)) return;
      // Fährt die Maus schnell, liegen Felder dazwischen: Der Gang geht durch alle.
      const path = hexLine(last, at).map((c) => ({ ...c, level: at.level ?? 0 }));
      for (let i = 1; i < path.length; i++)
        if (digBetween(db, area.id, path[i - 1]!, path[i]!, passage)) touched.current++;
      return;
    }
    if (tool === 'rock') {
      if (fillRock(db, area.id, at)) touched.current++;
      return;
    }
    if (tool === 'road' || tool === 'river') {
      const value = lineValue();
      const last = lastCell.current;
      lastCell.current = at;
      let hexes = current();
      if (!last) hexes = markLine(hexes, at, value);
      else if (hexKey(last) !== hexKey(at)) {
        // Von Feld zu Feld – auch wenn die Maus schnell über mehrere hinwegfährt.
        const path = hexLine(last, at).map((c) => ({ ...c, level: at.level ?? 0 }));
        for (let i = 1; i < path.length; i++)
          hexes = connectLine(hexes, path[i - 1]!, path[i]!, value);
        touched.current += path.length - 1;
      } else return;
      write(hexes);
      return;
    }
    if (tool === 'erase') {
      const coords = under(area, at, radius);
      const keys = new Set(coords.map(hexKey));
      const cleared = eraseLine(eraseLine(current(), coords, 'road'), coords, 'river').map((hex) =>
        keys.has(hexKey(hex)) && hex.regionId ? { ...hex, regionId: null, manual: true } : hex,
      );
      writeIfChanged(cleared);
      touched.current += coords.length;
      return;
    }
    const paint = change();
    if (!paint) return;
    // Unter der Erde gräbt der Pinsel (`dig.ts`): Gänge folgen dem Strich, Höhlen wachsen zusammen.
    if (caves && hexKind(kind)?.group === 'underdark') {
      const from = lastCell.current;
      lastCell.current = at;
      const wide = WIDE_CAVE_KINDS.has(kind) || kind === SOLID_ROCK;
      writeIfChanged(
        digCave(current(), { at, coords: under(area, at, wide ? radius : 1), kind, paint, from }),
      );
      touched.current++;
      return;
    }
    const coords = under(area, at, radius);
    paintHexes(db, area.id, coords, paint);
    touched.current += coords.length;
  };
  const onStart = (at: HexCoord, keys: PressKeys = {}) => {
    const press = pressOf(tool, keys);
    // Umschalt + Ziehen: Felder in der Pinselgröße wählen – gemalt wird dabei nicht.
    if (press === 'mark') {
      marking.current = true;
      onMark.current?.(at, under(area, at, radius), true);
      return;
    }
    // Strg-Klick: das Feld zur Auswahl dazu – gemalt wird dabei nicht.
    if (press === 'add') {
      onOpen.current?.(at, true);
      return;
    }
    // Pipette: Strg- oder Alt-Klick nimmt die Geländeart eines Feldes auf.
    if (press === 'pick') {
      const hex = current().find((entry) => hexKey(entry) === hexKey(at));
      const land = hex ? landscapeOfHex(db.getSnapshot(), hex) : undefined;
      const key = land ? `landscape:${land.id}` : hex ? kindKeyOf(hex) : null;
      if (key) {
        setKind(key);
        toast({
          slot: 'hexkarte',
          title: `Aufgenommen: ${land?.name ?? hexKind(key)?.label ?? key}`,
        });
      }
      return;
    }
    if (tool === 'shaft') {
      const old = current();
      const open = toggleShaft(db, area.id, at);
      if (open !== null) commit(old);
      toast({
        slot: 'hexkarte',
        title:
          open === null
            ? 'Darunter liegt keine Ebene'
            : open
              ? 'Schacht hinab geöffnet'
              : 'Schacht geschlossen',
        body:
          open === null
            ? 'Ein Schacht verbindet zwei Ebenen – unter diesem Feld liegt keine.'
            : open && lowerIsPocket(current(), at)
              ? `Unten ist noch Fels – zieh dort einen Gang weiter. ${UNDO_HINT}`
              : UNDO_HINT,
      });
      return;
    }
    if (tool === 'cells') {
      const fresh = current();
      if (removeHex(db, area.id, at)) {
        commit(fresh);
        toast({ slot: 'hexkarte', title: 'Feld weggenommen', body: UNDO_HINT });
      } else
        toast({
          slot: 'hexkarte',
          title: 'Dieses Feld bleibt',
          body: 'Start, Ziel und das Feld der Gruppe lassen sich nicht wegnehmen.',
        });
      return;
    }
    // Ohne Pinsel öffnet der Klick nur das Feld.
    if (press === 'open') {
      onOpen.current?.(at, false);
      return;
    }
    before.current = current();
    touched.current = 0;
    lastCell.current = null;
    lastTouched.current = null;
    onLine.current = false;
    strokeStart.current = at;
    if (tool === 'terrain') freezeRim();
    if (tool === 'road' || tool === 'river') {
      // Ein Klick auf eine Linie, die es schon gibt, wählt sie nur – gezogen wird erst mit der Maus.
      const hex = before.current.find((entry) => hexKey(entry) === hexKey(at));
      if (hex && hasLine(hex, tool)) {
        lastCell.current = at;
        onLine.current = true;
        return;
      }
      touched.current = 1;
    }
    apply(at);
  };
  const onMove = (at: HexCoord) => {
    if (marking.current) {
      onMark.current?.(at, under(area, at, radius), false);
      return;
    }
    if (before.current && tool !== 'cells') apply(at);
  };
  const onEnd = () => {
    marking.current = false;
    const old = before.current;
    before.current = null;
    const start = strokeStart.current;
    strokeStart.current = null;
    const end = lastCell.current;
    lastCell.current = null;
    // Nach dem Loslassen darf die Karte wieder mit ihrem Rand wachsen.
    setFrozenRim(null);
    if (!old) return;
    // Klick malt und öffnet: Rechts steht danach das zuletzt berührte Feld (Entscheidung 28. 11.).
    const shown = fieldAfterStroke({
      tool,
      start,
      last: lastTouched.current,
      onLine: onLine.current,
      touched: touched.current > 0,
    });
    lastTouched.current = null;
    onLine.current = false;
    if (shown && current().some((hex) => hexKey(hex) === hexKey(shown)))
      onOpen.current?.(shown, false);
    if (tool === 'road' || tool === 'river') {
      // Danach ist die Linie gewählt, zu der der Strich gehört: So bekommt sie gleich ihren Eintrag.
      const at = end ?? start;
      const run = at ? lineRun(current(), at, tool) : [];
      setLineSel(run.length ? { kind: tool, coords: run.map(coordOf) } : null);
    }
    if (!touched.current) return;
    // Ein Gang, der vor einer Höhle endet, führt hinein.
    if (
      tool === 'terrain' &&
      caves &&
      end &&
      hexKind(kind)?.group === 'underdark' &&
      !WIDE_CAVE_KINDS.has(kind) &&
      kind !== SOLID_ROCK
    ) {
      const now = current();
      const joined = joinTunnelEnd(now, end);
      if (joined !== now) write([...joined]);
    }
    // Ein Strich ist ein Schritt für „Rückgängig“ (Leiste links, Strg+Z) – aber nur, wenn er etwas
    // geändert hat. Keine Meldung: Wer malt, setzt Strich an Strich – eine Meldung nach jedem
    // stört nur.
    commit(old);
  };
  /** Ein leeres Feld am Rand: Klick fügt es an; der Gelände-Pinsel malt im Strich darüber hinweg. */
  const onSlot = (at: HexCoord, phase: 'down' | 'move') => {
    const painting = tool === 'terrain';
    if (phase === 'move' && !(painting && before.current)) return;
    const old = current();
    if (phase === 'down' && painting) {
      before.current = old;
      touched.current = 0;
      lastCell.current = null;
      lastTouched.current = null;
      onLine.current = false;
      strokeStart.current = null;
      freezeRim();
    }
    const paint = painting ? brushPaint(db.getSnapshot(), kind) : null;
    if (!addHex(db, area.id, at, paint)) return;
    if (before.current) lastTouched.current = at;
    // Unter der Erde gräbt der Pinsel auch ins neue Feld hinein.
    if (caves && paint && hexKind(kind)?.group === 'underdark') {
      const from = lastCell.current;
      lastCell.current = at;
      write(digCave(current(), { at, coords: [at], kind, paint, from }));
    }
    if (before.current) {
      touched.current++;
      return;
    }
    commit(old);
    toast({ slot: 'hexkarte', title: 'Feld angefügt', body: UNDO_HINT });
  };

  /**
   * Gibt den gewählten Feldern ein Gebiet (einen Ort der Welt) – oder löst es. Ein Schritt für
   * Strg+Z; eine Meldung, außer der Ort wurde eben angelegt (die hat er schon).
   */
  const assignRegion = (coords: readonly HexCoord[], regionId: string | null) => {
    if (!coords.length) return;
    const old = current();
    paintHexes(db, area.id, [...coords], { regionId });
    const justMade = takeFresh(regionId);
    if (!commit(old) || justMade) return;
    const name = regionId ? db.getSnapshot().entities[regionId]?.name : null;
    toast({
      slot: 'hexkarte',
      title: name
        ? `${coords.length === 1 ? 'Ein Feld gehört' : `${coords.length} Felder gehören`} jetzt zum Gebiet „${name}“`
        : 'Gebiet gelöst',
      body: UNDO_HINT,
    });
  };

  /** Gibt der gewählten Linie ihren Eintrag der Welt (oder nimmt ihn weg). */
  const setLineEntry = (entityId: string | null) => {
    if (!lineSel) return;
    const old = current();
    const name = entityId ? (db.getSnapshot().entities[entityId]?.name ?? '') : '';
    write(setLineEntity(old, lineSel.coords, lineSel.kind, entityId, name));
    const justMade = takeFresh(entityId);
    if (!commit(old) || justMade) return;
    toast({
      slot: 'hexkarte',
      title: entityId
        ? `${lineSel.kind === 'river' ? 'Der Fluss' : 'Der Weg'} ist jetzt „${name}“`
        : 'Eintrag gelöst',
      body: UNDO_HINT,
    });
  };
  /** Ändert die gewählte Linie: Straße oder Pfad, bzw. den Namen des Flusses. */
  const patchLine = (patch: { road?: 'road' | 'trail'; river?: string }) => {
    if (!lineSel) return;
    const keys = new Set(lineSel.coords.map(hexKey));
    const old = current();
    write(
      old.map((hex) =>
        keys.has(hexKey(hex))
          ? {
              ...hex,
              ...(patch.road && hex.road !== 'none' ? { road: patch.road } : {}),
              ...(patch.river !== undefined && hex.river
                ? { river: patch.river.trim() || 'Fluss' }
                : {}),
              manual: true,
            }
          : hex,
      ),
    );
    commit(old);
  };
  const removeLine = () => {
    if (!lineSel) return;
    const old = current();
    write(eraseLine(old, lineSel.coords, lineSel.kind));
    commit(old);
    setLineSel(null);
    toast({
      slot: 'hexkarte',
      title: lineSel.kind === 'river' ? 'Fluss entfernt' : 'Weg entfernt',
      body: UNDO_HINT,
    });
  };
  /**
   * Entf am geöffneten Feld: Der Ort kommt vom Feld – er bleibt in der Welt. Start und Ziel bleiben
   * stehen (ein Hinweis statt eines stillen Wegnehmens). Ein Schritt für Strg+Z.
   */
  const removePlaceAt = (at: HexCoord) => {
    const now = db.getSnapshot().areas[area.id] ?? area;
    const hex = now.hexes.find((entry) => hexKey(entry) === hexKey(at));
    if (!hex?.placeId) return;
    const problem = placeProblem(now, at, null);
    if (problem) {
      toast({
        slot: 'hexkarte',
        title: problem === 'start' ? 'Der Start bleibt' : 'Das Ziel bleibt',
        body: PLACE_PROBLEM_TEXT[problem],
      });
      return;
    }
    const name = db.getSnapshot().entities[hex.placeId]?.name ?? 'Der Ort';
    const old = now.hexes;
    restoreHexes(db, area.id, placeOnHex(old, at, null));
    if (!commit(old)) return;
    toast({
      slot: 'hexkarte',
      title: `„${name}“ vom Feld genommen`,
      body: `Der Ort bleibt in der Welt. ${UNDO_HINT}`,
    });
  };
  /** Womit „Rand füllen“ füllt (`rimKindOf`). */
  const rimKind = rimKindOf(caves, kind);
  /** Füllt den ganzen leeren Rand mit dem Gelände des Pinsels – die Karte wächst ringsum. */
  const growRim = () => {
    const old = current();
    const added = growRimWith(db, area.id, rim, kind);
    if (!added) return;
    commit(old);
    toast({ slot: 'hexkarte', title: `${added} Felder angefügt`, body: UNDO_HINT });
  };

  /** Was auf der Karte hervorgehoben ist, solange dieses Werkzeug gewählt ist. */
  const marks: HexCoord[] | null =
    (tool === 'road' || tool === 'river') && lineSel?.kind === tool ? lineSel.coords : null;
  /** Der Pinsel gräbt gerade einen Gang – der ist immer ein Feld breit, die Pinselgröße wirkt nicht. */
  const tunnelBrush =
    tool === 'terrain' &&
    caves &&
    hexKind(kind)?.group === 'underdark' &&
    !(WIDE_CAVE_KINDS.has(kind) || kind === SOLID_ROCK);
  /**
   * Die leeren Felder am Rand – zu sehen, solange vorbereitet wird. Nicht auf Karten mit mehreren
   * Ebenen: Dort müsste jede Ebene mitwachsen. Während eines Strichs der Rand von seinem Beginn,
   * ohne die Felder, die der Strich schon angefügt hat – so bleibt der Rahmen der Karte stehen.
   */
  const multiLevel = levels > 1;
  const slots = useMemo(() => {
    if (multiLevel) return undefined;
    return frozenRim ? slotsDuringStroke(frozenRim, area.hexes) : rimSlots(area, rim);
  }, [area, rim, frozenRim, multiLevel]);
  return {
    area,
    clearHistory,
    noteCreated,
    caves,
    levels,
    tool,
    setTool,
    passage,
    setPassageKind,
    kind,
    setKind,
    recent,
    assignRegion,
    roadKind,
    setRoadKind,
    river,
    setRiver,
    lineSel: lineSel?.kind === tool ? lineSel : null,
    setLineEntry,
    patchLine,
    removeLine,
    radius,
    setRadius,
    rim,
    setRim,
    rimKind,
    growRim,
    marks,
    record,
    recordAction,
    commit,
    removePlaceAt,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    slots,
    onSlot,
    tunnelBrush,
    /**
     * Wie viele Felder weit der Pinsel gerade reicht – für die Vorschau unter dem Zeiger. Ein Gang
     * ist immer ein Feld breit; Werkzeuge ohne Pinsel haben keine.
     */
    brush: tool === 'terrain' ? (tunnelBrush ? 1 : radius) : tool === 'erase' ? radius : null,
    /**
     * Die Karte nimmt beim Vorbereiten jeden Druck selbst – auch ohne Pinsel: Ein Klick öffnet das
     * Feld, Umschalt + Ziehen wählt mehrere (`press.ts`).
     */
    paint: { onStart, onMove, onEnd },
  };
}

export type HexEditor = ReturnType<typeof useHexEditor>;

/**
 * Womit „Rand füllen“ füllt: das Gelände des Pinsels. Auf einer Karte mit Gängen nur eine Höhle,
 * die mit ihren Nachbarn zusammenwächst – alles andere als Massivfels: Ein Gang ringsum ergäbe
 * keinen Sinn, und ein Feld, das nur wie eine Höhle aussieht, wäre doch Fels.
 */
export const rimKindOf = (caves: boolean, kind: string): string =>
  caves && !WIDE_CAVE_KINDS.has(kind) ? SOLID_ROCK : kind;

/**
 * Füllt den leeren Rand der Karte, `rings` Felder weit (`fillRim`) – unter der Erde so, wie der
 * Pinsel gräbt (`dig.ts`): Die neuen Höhlen wachsen zusammen und mit den Höhlen am alten Rand,
 * sonst wird der Rand Massivfels. Gibt zurück, wie viele Felder dazukamen.
 */
export function growRimWith(db: CampaignDb, areaId: string, rings: number, kind: string): number {
  const area = db.getSnapshot().areas[areaId];
  if (!area) return 0;
  const caves = area.hexes.some((hex) => hex.exits !== null);
  const fill = rimKindOf(caves, kind);
  const slots = rimSlots(area, rings);
  const paint = brushPaint(db.getSnapshot(), fill);
  const added = fillRim(db, areaId, rings, paint);
  if (!added || !caves || !paint || fill === SOLID_ROCK || !slots.length) return added;
  const hexes = db.getSnapshot().areas[areaId]?.hexes ?? [];
  const dug = digCave(hexes, { at: slots[0]!, coords: slots, kind: fill, paint, from: null });
  if (!hexesUnchanged(hexes, dug)) db.patch('areas', areaId, { hexes: dug });
  return added;
}

/** Tastenkürzel der Werkzeuge (Ansicht „Vorbereiten“). */
export const TOOL_KEY: Record<HexTool, string> = {
  select: 'V',
  terrain: 'B',
  road: 'S',
  river: 'F',
  erase: 'E',
  cells: 'X',
  tunnel: 'T',
  rock: 'K',
  shaft: 'H',
};

const TOOL_ICON: Record<HexTool, ReactNode> = {
  select: <MousePointer2 aria-hidden />,
  terrain: <Brush aria-hidden />,
  road: <Route aria-hidden />,
  river: <Waves aria-hidden />,
  erase: <Eraser aria-hidden />,
  cells: <Grid2x2Plus aria-hidden />,
  tunnel: <Spline aria-hidden />,
  rock: <Mountain aria-hidden />,
  shaft: <ArrowDownToLine aria-hidden />,
};

/**
 * Die Werkzeuge einer Karte in Gruppen: oben, unter der Erde. Den Schacht gibt es nur, wo er wirken
 * kann – auf einer Karte mit mehreren Ebenen.
 */
export function toolsOf(caves: boolean, levels = 1): HexTool[][] {
  return caves
    ? [
        ['select'],
        ['terrain', 'tunnel', 'rock', ...(levels > 1 ? (['shaft'] as const) : [])],
        ['cells'],
      ]
    : [['select'], ['terrain'], ['road', 'river', 'erase'], ['cells']];
}

/** Das Werkzeug zu einer Taste – nur, wenn es auf dieser Karte eins gibt. */
export function toolOfKey(key: string, caves: boolean, levels = 1): HexTool | null {
  const tools = toolsOf(caves, levels).flat();
  return tools.find((tool) => TOOL_KEY[tool] === key.toUpperCase()) ?? null;
}

/** Mit Pinselgröße: Gelände, Radierer – und ohne Pinsel die Breite von Umschalt + Ziehen. */
export const brushTool = (tool: HexTool) =>
  tool === 'terrain' || tool === 'erase' || tool === 'select';

/** Die schmale Werkzeugleiste links der Karte: Symbole mit Tastenkürzel, oben Rückgängig. */
export function HexToolRail({ editor }: { editor: HexEditor }) {
  return (
    <div className="wf-erk-rail">
      <IconButton
        label="Rückgängig (Strg+Z)"
        size="sm"
        disabled={!editor.canUndo}
        onClick={() => editor.undo()}
      >
        <Undo2 />
      </IconButton>
      <IconButton
        label="Wiederholen (Strg+Y)"
        size="sm"
        disabled={!editor.canRedo}
        onClick={() => editor.redo()}
      >
        <Redo2 />
      </IconButton>
      {toolsOf(editor.caves, editor.levels).map((group, index) => (
        <div key={index} className="wf-erk-rail__group" role="group">
          {group.map((tool) => (
            <button
              key={tool}
              type="button"
              className="wf-erk-rail__tool"
              aria-pressed={editor.tool === tool}
              aria-label={`${TOOL_LABEL[tool]} (${TOOL_KEY[tool]})`}
              title={`${TOOL_LABEL[tool]} (${TOOL_KEY[tool]}) – ${toolHint(tool, editor.caves)}`}
              onClick={() => editor.setTool(tool)}
            >
              {TOOL_ICON[tool]}
              <kbd>{TOOL_KEY[tool]}</kbd>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Mal-Pinsel, deren Tafel unter einem geöffneten Feld zugeklappt sein darf. */
const FOLDABLE_TOOLS: ReadonlySet<HexTool> = new Set<HexTool>([
  'terrain',
  'tunnel',
  'rock',
  'erase',
]);

/**
 * Ob die Tafel des Pinsels unter einem Feld zugeklappt ist – gilt, solange die App läuft. Zu Beginn
 * zugeklappt: Wer ein Feld geöffnet hat, will es füllen. Nur Ansicht, nie Spielstand.
 */
const toolPanelFolded = { value: true };

/** Eine Zeile für die zugeklappte Tafel: was der Pinsel malt und wie weit. */
function toolSummary(editor: HexEditor, data: CampaignData): string {
  const size = editor.brush && editor.brush > 1 ? ` · Pinselgröße ${editor.brush}` : '';
  if (editor.tool === 'terrain') {
    const kind = editor.kind;
    const label = kind.startsWith('landscape:')
      ? (data.entities[kind.slice('landscape:'.length)]?.name ?? 'Landschaft')
      : (hexKind(kind)?.label ?? kind);
    return `Malt „${label}“${size}`;
  }
  if (editor.tool === 'tunnel') return `Gräbt: ${PASSAGE_LABEL[editor.passage]}`;
  return `${TOOL_LABEL[editor.tool]}${size}`;
}

/** Rechts neben der Karte, wenn ein Werkzeug gewählt ist: was es braucht. */
export function HexToolPanel({
  editor,
  foldable = false,
}: {
  editor: HexEditor;
  /**
   * Unter einem geöffneten Feld: Die Tafel eines Mal-Pinsels lässt sich zuklappen – dann steht nur
   * eine Zeile da, was der Pinsel malt, und das Feld darüber bleibt im Blick. Werkzeuge, die ihre
   * Tafel zum Arbeiten brauchen (Ort, Gebiet, Weg, Fluss, Größe), bleiben offen.
   */
  foldable?: boolean;
}) {
  const tool = editor.tool;
  const [folded, setFoldedState] = useState(() => toolPanelFolded.value);
  const setFolded = (next: boolean) => {
    toolPanelFolded.value = next;
    setFoldedState(next);
  };
  const canFold = foldable && FOLDABLE_TOOLS.has(tool);
  const data = useData();
  if (canFold && folded)
    return (
      <Panel
        title={
          <button
            type="button"
            className="wf-erk-palette__fold"
            aria-expanded={false}
            title="Die Tafel des Pinsels aufklappen"
            onClick={() => setFolded(false)}
          >
            <ChevronRight aria-hidden /> {TOOL_LABEL[tool]}
          </button>
        }
      >
        <p className="wf-erk-tools__caption">{toolSummary(editor, data)}</p>
        {/* Zuletzt Gemaltes bleibt einen Klick entfernt – Wechseln der Art braucht kein Aufklappen. */}
        {tool === 'terrain' && editor.recent.length > 1 && (
          <div className="wf-erk-palette__kinds">
            {editor.recent.map((key) => (
              <KindButton key={key} editor={editor} kindKey={key} />
            ))}
          </div>
        )}
      </Panel>
    );
  return (
    <Panel
      title={
        canFold ? (
          <button
            type="button"
            className="wf-erk-palette__fold"
            aria-expanded
            title="Die Tafel des Pinsels zuklappen – das Feld darüber bleibt im Blick"
            onClick={() => setFolded(true)}
          >
            <ChevronDown aria-hidden /> {TOOL_LABEL[tool]}
          </button>
        ) : (
          TOOL_LABEL[tool]
        )
      }
      actions={
        // Ein Gang ist immer ein Feld breit – dann gibt es keine Pinselgröße zu wählen.
        brushTool(tool) && !editor.tunnelBrush ? (
          <span className="wf-erk-size" role="group" aria-label="Pinselgröße">
            {[1, 2, 3, 4, 5].map((size) => (
              <button
                key={size}
                type="button"
                aria-pressed={editor.radius === size}
                title={
                  size === 1 ? 'Ein Feld' : `Bis ${size - 1} ${size === 2 ? 'Feld' : 'Felder'} weit`
                }
                onClick={() => editor.setRadius(size)}
              >
                {size}
              </button>
            ))}
          </span>
        ) : undefined
      }
    >
      <div className="wf-erk-toolpanel">
        {tool === 'terrain' && <KindPalette editor={editor} />}
        {(tool === 'road' || tool === 'river') && <LineTool editor={editor} kind={tool} />}
        {tool === 'cells' && <SizeTool editor={editor} />}
        {tool === 'tunnel' && (
          <Select
            value={editor.passage}
            aria-label="Art des Gangs"
            onChange={(event) => editor.setPassageKind(event.target.value as PassageKind)}
          >
            {PASSAGE_KINDS.filter((kind) => kind !== 'drop').map((kind) => (
              <option key={kind} value={kind}>
                {PASSAGE_LABEL[kind]}
              </option>
            ))}
          </Select>
        )}
        <p className="wf-erk-tools__hint">{toolHint(tool, editor.caves)}</p>
      </div>
    </Panel>
  );
}

/**
 * Werkzeug „Weg“ und „Fluss“: Straße oder Pfad ist eine Wahl im selben Werkzeug; die gewählte
 * Linie bekommt einen Eintrag der Welt – gesucht oder an Ort und Stelle angelegt.
 */
function LineTool({ editor, kind }: { editor: HexEditor; kind: LineKind }) {
  const data = useData();
  const area = data.areas[editor.area.id] ?? editor.area;
  const sel = editor.lineSel;
  const keys = new Set((sel?.coords ?? []).map(hexKey));
  const run = area.hexes.filter((hex) => keys.has(hexKey(hex)) && hasLine(hex, kind));
  const entryId = lineEntityId(run, kind);
  const trail = run.length > 0 && run.every((hex) => hex.road === 'trail');
  const riverName = run.find((hex) => hex.river)?.river ?? '';
  return (
    <div className="wf-erk-tools__region">
      {kind === 'road' ? (
        <div className="wf-btn-group" role="group" aria-label="Art des Weges">
          {(['road', 'trail'] as const).map((value) => (
            <Button
              key={value}
              size="sm"
              aria-pressed={(run.length ? (trail ? 'trail' : 'road') : editor.roadKind) === value}
              onClick={() => {
                editor.setRoadKind(value);
                if (run.length) editor.patchLine({ road: value });
              }}
            >
              {value === 'road' ? 'Straße' : 'Pfad'}
            </Button>
          ))}
        </div>
      ) : (
        !run.length && (
          <Input
            value={editor.river}
            aria-label="Name eines neuen Flusses"
            placeholder="Name für einen neuen Fluss (kann leer bleiben)"
            onChange={(event) => editor.setRiver(event.target.value)}
          />
        )
      )}
      {run.length > 0 ? (
        <>
          <span className="wf-erk-tools__caption">
            {kind === 'road' ? (trail ? 'Gewählter Pfad' : 'Gewählte Straße') : 'Gewählter Fluss'} ·{' '}
            {run.length === 1 ? 'ein Feld' : `${run.length} Felder`}
          </span>
          <EntityPicker
            value={entryId}
            onChange={(id) => editor.setLineEntry(id)}
            kinds={['place']}
            create={{ onlyKinds: true, onCreated: editor.noteCreated }}
            onRevert={KEEP_FIELDS}
            placeholder={
              kind === 'road'
                ? 'Eintrag der Welt – suchen oder neu anlegen'
                : 'Eintrag der Welt – suchen oder neu anlegen'
            }
          />
          {kind === 'river' && !entryId && (
            <RiverName
              key={sel!.coords.length}
              name={riverName}
              onSave={(river) => editor.patchLine({ river })}
            />
          )}
          <Button size="sm" onClick={() => editor.removeLine()}>
            {kind === 'road' ? 'Diesen Weg entfernen' : 'Diesen Fluss entfernen'}
          </Button>
        </>
      ) : (
        <span className="wf-erk-tools__caption">
          {kind === 'road' ? 'Kein Weg gewählt' : 'Kein Fluss gewählt'}
        </span>
      )}
    </div>
  );
}

/**
 * Der Name eines Flusses ohne Eintrag der Welt: geschrieben beim Verlassen – und vor dem Schließen
 * der App, auch wenn das Feld noch nicht verlassen ist (`useHoldDraft`). „Fluss“ ist der Name
 * ohne eigenen Namen.
 */
function RiverName({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  // Gekürzt vergleichen: Ein Name mit Leerzeichen am Rand (etwa aus dem Inspektor) hielte sonst
  // dauerhaft einen offenen Entwurf.
  const shown = name.trim() === 'Fluss' ? '' : name.trim();
  const [text, setText] = useState(shown);
  // Ändert sich der Name woanders, gilt der neue – außer das Feld zeigt ihn schon.
  useEffect(() => setText((typed) => (typed.trim() === shown ? typed : shown)), [shown]);
  const commit = () => {
    if ((text.trim() || 'Fluss') !== name) onSave(text);
  };
  useHoldDraft(text.trim() !== shown, 'hexkarte-fluss', commit);
  return (
    <Input
      value={text}
      aria-label="Name des Flusses"
      placeholder="Name des Flusses, ohne Eintrag"
      onChange={(event) => setText(event.target.value)}
      onBlur={() => {
        commit();
        if (text.trim() === shown) setText(shown);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}

/**
 * Werkzeug „Größe“ (Rückmeldung 20. 11. 2026: „Man sollte im Editor bestimmen können, wie groß man
 * die Karte macht“): wie weit der leere Rand reicht, und ein Handgriff, der ihn ganz füllt.
 */
function SizeTool({ editor }: { editor: HexEditor }) {
  const data = useData();
  const area = data.areas[editor.area.id] ?? editor.area;
  const extent = mapExtent(area);
  // Unter der Erde füllt der Rand als Höhle oder als Fels (`rimKind`) – so steht es auch auf dem Knopf.
  const fill = editor.rimKind;
  const label = fill.startsWith('landscape:')
    ? (data.entities[fill.slice('landscape:'.length)]?.name ?? 'Gelände')
    : (hexKind(fill)?.label ?? 'Gelände');
  return (
    <div className="wf-erk-tools__region">
      <span className="wf-erk-tools__caption">
        Die Karte: {extent.cells} Felder · {extent.width} breit, {extent.height} hoch
      </span>
      {!editor.slots && <em>Diese Karte hat mehrere Ebenen – sie wächst noch nicht am Rand.</em>}
      <span className="wf-erk-tools__caption">Leerer Rand, so viele Felder weit</span>
      <span className="wf-erk-size" role="group" aria-label="Breite des leeren Randes">
        {[1, 2, 3, 4, 6, 8].map((rings) => (
          <button
            key={rings}
            type="button"
            aria-pressed={editor.rim === rings}
            onClick={() => editor.setRim(rings)}
          >
            {rings}
          </button>
        ))}
      </span>
      <Button
        size="sm"
        title={
          editor.caves && fill === SOLID_ROCK
            ? 'Alle leeren Felder am Rand werden Fels – Gänge und Höhlen gräbst du danach hinein'
            : `Alle leeren Felder am Rand werden Felder der Karte – als „${label}“`
        }
        onClick={() => editor.growRim()}
      >
        Rand füllen mit „{label}“
      </Button>
    </div>
  );
}

/**
 * Was der Gelände-Pinsel malt: eine Landschaft deiner Welt (`landscape:<id>`) – oder eine
 * Geländeart. Gibt es eine Landschaft gleichen Namens wie die Art, malt der Pinsel sie; sonst ist
 * das Feld danach keine Landschaft mehr.
 */
export function brushPaint(data: CampaignData, key: string): HexPaint | null {
  if (key.startsWith('landscape:')) {
    const land = data.entities[key.slice('landscape:'.length)];
    return land?.kind === 'landscape' ? paintOfLandscape(land) : null;
  }
  const same = landscapeOfKind(data, key);
  if (same) return paintOfLandscape(same);
  const paint = paintOfKind(key);
  return paint ? { ...paint, landscapeId: null } : null;
}

const SWATCH_POINTS = '0,-0.55 0.48,-0.27 0.48,0.27 0,0.55 -0.48,0.27 -0.48,-0.27';

/**
 * Ein Feld im Kleinen: Farbe und Zeichen einer Geländeart – oder ihr gemalter Boden, wenn sie
 * unter der Erde einen eigenen hat (so sieht die Palette aus wie die Karte).
 */
export function KindSwatch({ kind }: { kind: string }) {
  const base = hexKind(kind)?.base;
  const land = LAND_GROUND[kind];
  const ground = CAVE_GROUND[kind] ?? land?.src;
  const symbol = land
    ? LAND_SYMBOLS[kind]?.[0]
    : CAVE_GROUND[kind]
      ? CAVE_SYMBOLS[kind]?.[0]
      : undefined;
  const clip = useId();
  return (
    <svg className="wf-kind-swatch" data-kind={kind} viewBox="-0.55 -0.6 1.1 1.2" aria-hidden>
      <polygon points={SWATCH_POINTS} />
      {ground ? (
        <>
          <clipPath id={clip}>
            <polygon points={SWATCH_POINTS} />
          </clipPath>
          <image
            href={ground}
            x={-0.6}
            y={-0.6}
            width={1.2}
            height={1.2}
            preserveAspectRatio="xMidYMid slice"
            clipPath={`url(#${clip})`}
          />
          {land && land.tint > 0 && (
            <polygon
              points={SWATCH_POINTS}
              opacity={land.tint}
              style={{ fill: `var(--terrain-${kind})` }}
            />
          )}
          {symbol && (
            // Das gemalte Zeichen der Art – so sieht die Palette aus wie die Karte.
            <image
              href={symbol}
              x={-0.5}
              y={-0.52}
              width={1}
              height={1}
              preserveAspectRatio="xMidYMid meet"
            />
          )}
        </>
      ) : (
        <g className="wf-hex__glyph">{KIND_GLYPH[kind] ?? (base ? GLYPH[base] : null)}</g>
      )}
    </svg>
  );
}

/**
 * Die Palette des Gelände-Pinsels: Suche, zuletzt benutzt, die Landschaften deiner Welt und die
 * Geländearten nach Gruppen. Eine neue Landschaft entsteht hier, ohne die Karte zu verlassen
 * (Wunsch 17. 11.: „neues Gelände direkt aus der Palette – es wird zugleich Artikel“): Name genügt,
 * Gelände und Aussehen nimmt sie von der gewählten Geländeart; geschrieben wird sie später.
 */
/**
 * Welche Gruppen der Palette zugeklappt sind – gilt, solange die App läuft, je Kartenart (oben,
 * unter der Erde). Nur Ansicht, nie Spielstand.
 */
const foldedGroups: { surface: Set<string> | null; caves: Set<string> | null } = {
  surface: null,
  caves: null,
};

/** Eine Geländeart oder Landschaft in der Palette – ein Klick wählt sie für den Pinsel. */
function KindButton({ editor, kindKey: key }: { editor: HexEditor; kindKey: string }) {
  const data = useData();
  if (key.startsWith('landscape:')) {
    const land = data.entities[key.slice('landscape:'.length)];
    if (land?.kind !== 'landscape') return null;
    return (
      <button
        key={key}
        type="button"
        className="wf-erk-kind wf-erk-kind--land"
        aria-pressed={editor.kind === key}
        title={`${land.name} – Landschaft deiner Welt, zählt als ${TERRAIN_LABEL[land.landscape.base]}`}
        onClick={() => editor.setKind(key)}
      >
        <KindSwatch kind={landscapeLook(land)} />
        <span>{land.name}</span>
      </button>
    );
  }
  const kind = hexKind(key);
  if (!kind) return null;
  const same = landscapeOfKind(data, key);
  return (
    <button
      key={key}
      type="button"
      className="wf-erk-kind"
      aria-pressed={editor.kind === key}
      title={
        same
          ? `${kind.label} – malt deine Landschaft „${same.name}“`
          : `${kind.label} – zählt als ${TERRAIN_LABEL[kind.base]}`
      }
      onClick={() => editor.setKind(key)}
    >
      <KindSwatch kind={key} />
      <span>{kind.label}</span>
    </button>
  );
}

function KindPalette({ editor }: { editor: HexEditor }) {
  const db = useDb();
  /** Was der Pinsel gerade malt – auch noch, wenn „Rückgängig“ später in der Meldung geklickt wird. */
  const editorKind = useRef(editor.kind);
  editorKind.current = editor.kind;
  const data = useData();
  const [query, setQuery] = useState('');
  const [naming, setNaming] = useState<string | null>(null);
  const groups = kindsByGroup(query, editor.caves ? 'underdark' : null);
  const memory = editor.caves ? 'caves' : 'surface';
  // Zu Beginn ist zugeklappt, was nicht zur Karte passt: unter der Erde die Oberwelt und umgekehrt.
  const [folded, setFoldedState] = useState<Set<string>>(() => {
    foldedGroups[memory] ??= new Set(
      (Object.keys(KIND_GROUP_LABEL) as string[]).filter(
        (group) => (group === 'underdark') !== editor.caves,
      ),
    );
    return foldedGroups[memory]!;
  });
  const toggleFold = (group: string) =>
    setFoldedState((current) => {
      const next = new Set(current);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      foldedGroups[memory] = next;
      return next;
    });
  /** Beim Suchen ist alles offen – sonst fände man nichts. */
  const isOpen = (group: string) => !!query.trim() || !folded.has(group);
  const caption = (group: string, label: string, count: number) => (
    <button
      type="button"
      className="wf-erk-palette__fold"
      aria-expanded={isOpen(group)}
      onClick={() => toggleFold(group)}
    >
      {isOpen(group) ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
      <span>{label}</span>
      <span className="wf-erk-palette__count">{count}</span>
    </button>
  );
  const lands = landscapesOf(data).filter(
    (land) =>
      !query.trim() ||
      land.name.toLocaleLowerCase('de').includes(query.trim().toLocaleLowerCase('de')),
  );
  const button = (key: string) => <KindButton key={key} editor={editor} kindKey={key} />;
  /** Legt eine Landschaft an – mit Gelände und Aussehen der gerade gewählten Geländeart. */
  const create = (raw: string) => {
    const name = raw.trim();
    if (!name) return;
    const result = addFromWriting(db, { name, kind: 'landscape' });
    setNaming(null);
    setQuery('');
    if (!result) return;
    if (!result.created) {
      if (result.entity.kind === 'landscape') editor.setKind(`landscape:${result.entity.id}`);
      toast({
        slot: 'hexkarte',
        title: result.otherKind ? `„${name}“ gibt es schon` : `„${name}“ ist schon eine Landschaft`,
        body: result.otherKind ? 'Als andere Kategorie – such dir einen anderen Namen.' : undefined,
      });
      return;
    }
    const from = editor.kind.startsWith('landscape:') ? undefined : hexKind(editor.kind);
    const land = db.getSnapshot().entities[result.entity.id];
    if (land?.kind === 'landscape' && from)
      db.put('entities', {
        ...land,
        landscape: {
          ...land.landscape,
          base: from.base,
          look: from.key === from.base ? null : from.key,
        },
      });
    editor.noteCreated(result.entity);
    const brush = `landscape:${result.entity.id}`;
    const back = editor.kind;
    editor.setKind(brush);
    toast({
      slot: 'hexkarte',
      title: `Landschaft „${name}“ angelegt`,
      body: 'Sie steht als Platzhalter in der Welt – schreib dort später, wer hier lebt.',
      action: {
        label: 'Rückgängig',
        run: () => {
          result.undo();
          // Der Pinsel malt danach wieder, was er vorher malte – nie eine gelöschte Landschaft.
          if (editorKind.current === brush) editor.setKind(back);
        },
      },
    });
  };
  return (
    <div className="wf-erk-palette">
      <Input
        value={query}
        type="search"
        aria-label="Landschaft oder Geländeart suchen"
        placeholder="Landschaft oder Geländeart suchen …"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && query.trim() && !lands.length && !groups.length)
            create(query);
        }}
      />
      {!query && editor.recent.length > 1 && (
        <div className="wf-erk-palette__group">
          <span className="wf-erk-tools__caption">Zuletzt</span>
          <div className="wf-erk-palette__kinds">{editor.recent.map(button)}</div>
        </div>
      )}
      <div className="wf-erk-palette__group">
        {caption('lands', 'Landschaften deiner Welt', lands.length)}
        {isOpen('lands') && (
          <div className="wf-erk-palette__kinds">
            {lands.map((land) => button(`landscape:${land.id}`))}
          </div>
        )}
        {!isOpen('lands') ? null : naming === null ? (
          <button
            type="button"
            className="wf-erk-palette__new"
            onClick={() => setNaming(query.trim())}
            title="Eine Landschaft deiner Welt – sie wird zugleich ein Eintrag in der Welt"
          >
            {query.trim() && !lands.some((land) => land.name === query.trim())
              ? `+ „${query.trim()}“ als neue Landschaft`
              : '+ Neue Landschaft'}
          </button>
        ) : (
          <Input
            autoFocus
            value={naming}
            aria-label="Name der neuen Landschaft"
            placeholder="Name, z. B. Nebelwald – Eingabe legt an"
            onChange={(event) => setNaming(event.target.value)}
            onBlur={() => !naming.trim() && setNaming(null)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') create(naming);
              if (event.key === 'Escape') setNaming(null);
            }}
          />
        )}
      </div>
      {groups.map(({ group, kinds }) => (
        <div key={group} className="wf-erk-palette__group">
          {caption(group, KIND_GROUP_LABEL[group], kinds.length)}
          {isOpen(group) && (
            <div className="wf-erk-palette__kinds">{kinds.map((kind) => button(kind.key))}</div>
          )}
        </div>
      ))}
      {groups.length === 0 && !lands.length && (
        <p className="wf-erk-tools__hint">
          Keine Geländeart mit diesem Wort – Eingabe legt „{query.trim()}“ als Landschaft an.
        </p>
      )}
    </div>
  );
}

export { hexKey };

/** Führt aus dem Feld unter einem Schacht nur der Schacht selbst hinaus? */
function lowerIsPocket(hexes: readonly Hex[], at: HexCoord): boolean {
  const below = hexes.find(
    (hex) => hex.q === at.q && hex.r === at.r && hex.level === (at.level ?? 0) + 1,
  );
  return !!below && (below.exits ?? []).every((exit) => exit.dir === 6);
}
