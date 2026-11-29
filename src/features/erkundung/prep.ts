/**
 * Hexkarten vorbereiten (Wunsch des Spielleiters, 17. 11.: „Wir brauchen einen Unterschied
 * zwischen Hexkarten vorbereiten und Hexkarten spielen“ – „Wir brauchen ne richtige
 * Editor-Ansicht“). Reine Rechnung für die Editor-Ansicht: mehrere Felder auf einmal ändern,
 * Rückgängig und Wiederholen über viele Schritte, und was auf der Karte schon vorbereitet ist.
 */
import { hexKey, type HexCoord } from '../../domain/hex';
import { isRock } from '../../domain/passages';
import type { Area, Hex } from '../../domain/schema';
import { partLabel } from './proposals';

/** Was sich an mehreren Feldern zugleich ändern lässt. */
export type ManyChange = Partial<
  Pick<
    Hex,
    | 'terrain'
    | 'kind'
    | 'landscapeId'
    | 'regionId'
    | 'road'
    | 'river'
    | 'discovered'
    | 'searched'
    | 'feature'
    | 'afar'
    | 'sign'
    | 'hidden'
    | 'prepared'
    | 'note'
  >
>;

/** Alles, was an einem Feld steht, wegnehmen – Gelände und Lage bleiben. */
export const CLEAR_CONTENT: ManyChange = {
  feature: '',
  afar: '',
  sign: '',
  hidden: '',
  prepared: '',
  note: '',
};

/** Die Felder mit der Änderung; sie gelten danach als von Hand gemacht. */
export function patchMany(
  hexes: readonly Hex[],
  coords: readonly HexCoord[],
  change: ManyChange,
): Hex[] {
  const keys = new Set(coords.map((coord) => hexKey(coord)));
  return hexes.map((hex) => (keys.has(hexKey(hex)) ? withChange(hex, change) : hex));
}

/**
 * Ein Feld mit einer Änderung, von Hand gemacht. Ändert sich das Grundgelände ohne eigene Art,
 * gilt wieder das Grundgelände selbst (eine „Wiese“ wird nicht zum „Wald“ mit Wiesen-Namen).
 */
export function withChange(hex: Hex, change: ManyChange): Hex {
  const next = { ...hex, ...change, manual: true };
  if (change.terrain !== undefined && change.kind === undefined && change.terrain !== hex.terrain)
    next.kind = null;
  // Ändert sich das Grundgelände ohne Landschaft, ist das Feld keine Landschaft mehr.
  if (
    change.terrain !== undefined &&
    change.landscapeId === undefined &&
    change.terrain !== hex.terrain
  )
    next.landscapeId = null;
  return next;
}

/** Was nur sagt, dass ein Feld von Hand berührt wurde – keine Änderung, die man sieht. */
const BOOKKEEPING: ReadonlySet<string> = new Set(['manual', 'dug']);

/** Zwei Stände eines Feldes sind gleich: alles außer der Buchführung (`manual`, `dug`) stimmt. */
export function hexUnchanged(a: Hex, b: Hex): boolean {
  if (a === b) return true;
  const left = a as unknown as Record<string, unknown>;
  const right = b as unknown as Record<string, unknown>;
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
    if (BOOKKEEPING.has(key) || left[key] === right[key]) continue;
    if (JSON.stringify(left[key]) !== JSON.stringify(right[key])) return false;
  }
  return true;
}

/**
 * Hat sich an den Feldern etwas geändert, das man sieht? Ein Strich, ein Klick, der nichts
 * geändert hat (dasselbe Gelände noch einmal, der Radierer auf einem leeren Feld), ist kein
 * Schritt für „Rückgängig“.
 */
export function hexesUnchanged(a: readonly Hex[], b: readonly Hex[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  const byKey = new Map(a.map((hex) => [hexKey(hex), hex]));
  return b.every((hex) => {
    const before = byKey.get(hexKey(hex));
    return !!before && hexUnchanged(before, hex);
  });
}

/**
 * Nimmt einen Schritt zurück, ohne spätere Arbeit zu überschreiben: Ein Feld, das der Schritt
 * geändert hat (`before` → `after`) und das seitdem so geblieben ist, bekommt seinen Stand davor;
 * jedes andere Feld bleibt, wie es jetzt ist (`current`) – auch eines, das später angenommen,
 * gegraben oder beschrieben wurde.
 */
export function revertStep(
  before: readonly Hex[],
  after: readonly Hex[],
  current: readonly Hex[],
): Hex[] {
  const was = new Map(before.map((hex) => [hexKey(hex), hex]));
  const made = new Map(after.map((hex) => [hexKey(hex), hex]));
  return current.map((hex) => {
    const old = was.get(hexKey(hex));
    const done = made.get(hexKey(hex));
    if (!old || !done || hexUnchanged(old, done)) return hex;
    return hexUnchanged(done, hex) ? old : hex;
  });
}

/**
 * Der leere Rand während eines Strichs: der vom Beginn des Strichs, ohne die Plätze, die der Strich
 * schon zu Feldern gemacht hat. Zusammen mit den Feldern ergibt er immer dieselbe Fläche – so
 * bleibt der Rahmen der Karte stehen, bis die Maus losgelassen wird.
 */
export function slotsDuringStroke(
  frozen: readonly HexCoord[],
  hexes: readonly Pick<Hex, 'q' | 'r' | 'level'>[],
): HexCoord[] {
  const taken = new Set(hexes.map((hex) => hexKey(hex)));
  return frozen.filter((slot) => !taken.has(hexKey(slot)));
}

/**
 * Die zuletzt bearbeitete Karte (jüngstes `updated`) – mit ihr beginnt „Hexkarten“, wenn keine
 * Karte in der Adresse steht, etwa nach einem Neustart.
 */
export function latestArea(areas: readonly Area[]): Area | undefined {
  return areas.reduce<Area | undefined>(
    (best, area) => (!best || area.updated > best.updated ? area : best),
    undefined,
  );
}

/** Wählt ein Feld (allein) oder nimmt es zur Auswahl dazu bzw. heraus (`add`). */
export function toggleSelection(
  current: readonly HexCoord[],
  coord: HexCoord,
  add: boolean,
): HexCoord[] {
  const key = hexKey(coord);
  if (!add) return [coord];
  return current.some((entry) => hexKey(entry) === key)
    ? current.filter((entry) => hexKey(entry) !== key)
    : [...current, coord];
}

/**
 * Umschalt + Ziehen (Bauplan Schritt 3): Die Felder unter dem Pinsel kommen zur Auswahl dazu – oder,
 * wenn der Strich auf einem gewählten Feld begann (`add` = false), heraus. Die Reihenfolge der
 * Auswahl bleibt; nichts steht doppelt darin.
 */
export function markSelection(
  current: readonly HexCoord[],
  coords: readonly HexCoord[],
  add: boolean,
): HexCoord[] {
  const keys = new Set(coords.map((coord) => hexKey(coord)));
  if (!add) return current.filter((entry) => !keys.has(hexKey(entry)));
  const have = new Set(current.map((entry) => hexKey(entry)));
  const out = [...current];
  for (const coord of coords) {
    const key = hexKey(coord);
    if (have.has(key)) continue;
    have.add(key);
    out.push(coord);
  }
  return out;
}

// ── Rückgängig und Wiederholen ─────────────────────────────────────────────

/**
 * Ein Schritt, der mehr ändert als die Felder – Baue im Bestiarium („Karte füllen“, Vorschläge
 * annehmen oder verwerfen, Bewohner vorschlagen): Er nimmt sich über sein eigenes `undo` zurück,
 * Felder und Bestände zusammen. Wiederholen lässt er sich nicht.
 */
export interface HexAction {
  undo: () => void;
}

/** Ein Schritt im Verlauf: der Stand der Felder davor oder ein Schritt mit eigenem Rückgängig. */
export type HexStep = Hex[] | HexAction;

export const isHexAction = (step: HexStep): step is HexAction => !Array.isArray(step);

/** Die Schritte vor jedem Zurücknehmen (`past`) und die Stände nach jedem Zurücknehmen (`future`). */
export interface HexHistory {
  past: HexStep[];
  future: Hex[][];
}

export const EMPTY_HISTORY: HexHistory = { past: [], future: [] };
/** So viele Schritte lassen sich zurücknehmen. */
export const HISTORY_STEPS = 60;

/** Ein neuer Schritt: der Stand davor (oder ein eigener Schritt) kommt auf den Stapel, Wiederholen verfällt. */
export function recordStep(history: HexHistory, before: HexStep): HexHistory {
  return { past: [...history.past, before].slice(-HISTORY_STEPS), future: [] };
}

/**
 * Zurücknehmen: liefert den Stand, der wieder gilt (`restore`) – und merkt den jetzigen zum
 * Wiederholen. Ist der Schritt einer mit eigenem Rückgängig, kommt er als `action` zurück; danach
 * verfällt Wiederholen (die späteren Stände kennen seine Bestände nicht).
 */
export function undoHistory(
  history: HexHistory,
  current: Hex[],
): { history: HexHistory; restore: Hex[] | null; action: HexAction | null } | null {
  const step = history.past[history.past.length - 1];
  if (!step) return null;
  const past = history.past.slice(0, -1);
  if (isHexAction(step)) return { restore: null, action: step, history: { past, future: [] } };
  return { restore: step, action: null, history: { past, future: [...history.future, current] } };
}

/** Wiederholen: das Gegenstück zu `undoHistory`. */
export function redoHistory(
  history: HexHistory,
  current: Hex[],
): { history: HexHistory; restore: Hex[] } | null {
  const restore = history.future[history.future.length - 1];
  if (!restore) return null;
  return {
    restore,
    history: { past: [...history.past, current], future: history.future.slice(0, -1) },
  };
}

// ── Was schon vorbereitet ist ──────────────────────────────────────────────

export interface PrepRow {
  key: string;
  label: string;
  /** Die Felder dazu – zum Anzeigen auf der Karte. */
  coords: HexCoord[];
}

/**
 * Was auf der Karte steht, je Sorte mit den Feldern – Orte, von fern zu sehen, Besonderheiten,
 * Vorbereitetes, Verborgenes, Notizen, Gegenden. Nur gezählt, nie bewertet; leere Sorten fehlen.
 * Was an einem Feld eingetragen ist, zählt auch auf Fels (ein Ort, zu dem noch kein Gang führt);
 * nur „Ganz leer“ lässt den Fels aus – leerer Fels ist kein leeres Feld.
 */
export function prepOverview(area: Pick<Area, 'hexes'>): PrepRow[] {
  const rows: { key: string; label: string; test: (hex: Hex) => boolean }[] = [
    { key: 'place', label: 'Orte', test: (hex) => !!hex.placeId },
    { key: 'afar', label: 'Von fern zu sehen', test: (hex) => !!hex.afar.trim() },
    { key: 'sign', label: 'Von nebenan zu merken', test: (hex) => !!hex.sign.trim() },
    // Dasselbe Wort wie am Feld (`partLabel`): unter der Erde in Gängen und Kreuzungen Fundstellen.
    {
      key: 'feature',
      label: 'Besonderheiten',
      test: (hex) => !!hex.feature.trim() && partLabel(hex, 'site') === 'Besonderheit',
    },
    {
      key: 'site',
      label: 'Fundstellen',
      test: (hex) => !!hex.feature.trim() && partLabel(hex, 'site') === 'Fundstelle',
    },
    { key: 'prepared', label: 'Was dort wartet', test: (hex) => !!hex.prepared.trim() },
    { key: 'hidden', label: 'Verborgenes', test: (hex) => !!hex.hidden.trim() },
    { key: 'note', label: 'Notizen', test: (hex) => !!hex.note.trim() },
    { key: 'region', label: 'Felder mit Gebiet', test: (hex) => !!hex.regionId },
    { key: 'road', label: 'Straße oder Pfad', test: (hex) => hex.road !== 'none' },
    { key: 'river', label: 'Fluss', test: (hex) => !!hex.river && hex.exits === null },
    { key: 'empty', label: 'Ganz leer', test: (hex) => !isRock(hex) && isEmpty(hex) },
  ];
  return rows
    .map((row) => ({
      key: row.key,
      label: row.label,
      coords: area.hexes.filter(row.test).map(({ q, r, level }) => ({ q, r, level })),
    }))
    .filter((row) => row.coords.length > 0);
}

/** Ein Feld, an dem nichts steht – leere Felder sind gewollt, nur gezählt. */
export const isEmpty = (hex: Hex): boolean =>
  !hex.placeId &&
  !hex.feature.trim() &&
  !hex.afar.trim() &&
  !hex.sign.trim() &&
  !hex.prepared.trim() &&
  !hex.hidden.trim() &&
  !hex.note.trim();

// ── Was die Karte sich merkt, bis zum Neustart ─────────────────────────────

/**
 * Wie eine Hexkarte zuletzt dastand: Größe, Rollstelle, Ebene, gewählte Felder – und im Editor
 * Werkzeug, Pinsel und der Verlauf (Vision 5.4: „Hinein- und zurückzoomen, Strg+Z geht noch“).
 * Nur Ansicht, nie Spielstand; gilt je Karte bis zum Neustart der App.
 */
export interface MapView<Tool extends string = string> {
  zoom: number;
  /** Selbst vergrößert oder verkleinert – dann passt sich die Karte nicht mehr von selbst ein. */
  handZoom: boolean;
  /** Die Rollstelle und die Größe, bei der sie galt. */
  scroll: { left: number; top: number; zoom: number };
  level: number;
  picked: HexCoord[];
  tool: Tool;
  kind: string;
  recent: string[];
  radius: number;
  history: HexHistory;
  /**
   * Die Felder, wie sie beim Verlassen des Editors dastanden – der Verlauf gilt nur für genau
   * diesen Stand (`keptHistory`).
   */
  historyOf: readonly Hex[];
  /** Die Ebene der Gruppe, als `level` gemerkt wurde (`keptLevel`). */
  partyLevel: number | null;
}

/** Ein Merker auf Modulebene: je Karte, was von ihrer Ansicht bekannt ist. */
export function viewMemory<V extends object>() {
  const views = new Map<string, Partial<V>>();
  return {
    get: (id: string): Partial<V> => views.get(id) ?? {},
    keep: (id: string, patch: Partial<V>): void => {
      views.set(id, { ...views.get(id), ...patch });
    },
    forget: (): void => views.clear(),
  };
}

/**
 * Der gemerkte Verlauf – nur, wenn die Felder noch genau so dastehen wie beim Verlassen. Haben
 * Reise, Durchsuchen oder Abgleich sie inzwischen geändert, setzte Strg+Z sonst Entdecktes, das
 * Feld der Gruppe und fremde Änderungen ohne Hinweis auf einen alten Stand zurück.
 */
export function keptHistory(
  kept: Partial<Pick<MapView, 'history' | 'historyOf'>>,
  hexes: readonly Hex[],
): HexHistory {
  if (!kept.history || !kept.historyOf) return EMPTY_HISTORY;
  const same =
    kept.historyOf === hexes || JSON.stringify(kept.historyOf) === JSON.stringify(hexes);
  return same ? kept.history : EMPTY_HISTORY;
}

/**
 * Die Ebene beim Öffnen: Hat die Gruppe seit dem Merken die Ebene gewechselt (ein Schacht auf
 * einer Reise am Spieltisch), gilt ihre Ebene – die gezeigte Ebene folgt der Gruppe. Sonst die
 * gemerkte, und ohne beides die der Gruppe.
 */
export function keptLevel(
  kept: Partial<Pick<MapView, 'level' | 'partyLevel'>>,
  partyLevel: number | null,
): number {
  if (kept.level === undefined) return partyLevel ?? 0;
  if (partyLevel !== null && (kept.partyLevel ?? null) !== partyLevel) return partyLevel;
  return kept.level;
}

/** Der Merker der Hexkarten. */
export const mapViews = viewMemory<MapView>();

/**
 * Die Rollstelle bei einer anderen Größe: Die Stelle bleibt dieselbe, nur größer oder kleiner
 * (`sizes` – Pixel je Feld nach Stufe).
 */
export function scrollAt(
  scroll: MapView['scroll'],
  zoom: number,
  sizes: readonly number[],
): { left: number; top: number } {
  const from = sizes[scroll.zoom];
  const to = sizes[zoom];
  const ratio = from && to ? to / from : 1;
  return { left: Math.round(scroll.left * ratio), top: Math.round(scroll.top * ratio) };
}

/** Die gemerkten Felder, die es auf der Karte noch gibt. */
export function keptPicked(area: Pick<Area, 'hexes'>, picked: readonly HexCoord[]): HexCoord[] {
  const keys = new Set(area.hexes.map((hex) => hexKey(hex)));
  return picked.filter((coord) => keys.has(hexKey(coord)));
}
