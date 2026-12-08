/**
 * Werkzeuge (Entscheidung des Spielleiters, 7. 12. 2026: „das Ein- und Ausschalten von Werkzeugen
 * find ich mega“ – „Beim ersten Start darf ruhig alles aus sein und ich schalte ein, was ich
 * brauche. Ganz modular.“). Bauplan: `docs/WERKZEUGE.md`.
 *
 * Der **Kern** ist immer an: Spieltisch mit Ort, Mitschrift und Chronik, Kalender und Zeit,
 * Gefährten, Welt, Einstellungen und Abgleich. Alles andere ist ein **Werkzeug**, einzeln
 * schaltbar. Ausgeschaltet heißt: nirgends in der Oberfläche – Daten und Rechnungen bleiben.
 *
 * Hier steht die ganze Rechnung: welche Werkzeuge es gibt, was wovon abhängt, und je Fundort eine
 * Tabelle, welches Werkzeug ein Stück braucht (`null` = Kern). Komponenten fragen `useTool` oder
 * filtern mit diesen Tabellen – sie entscheiden nie selbst.
 *
 * Gespeichert in der Konfiguration dieses Rechners (`tools`, neben `railWide` und `face`): Welche
 * Werkzeuge an sind, ist eine Arbeitsweise, kein Stück Welt. Ohne Eintrag ist alles aus.
 */
import { useSyncExternalStore } from 'react';
import { inConfigStep, type ConfigPort } from '../data/platform';
import type { Area } from '../features/registry';
import type { SettingsSectionId } from '../features/einstellungen/sections';
import type { AddKey, MainBlock, SideBlock } from '../features/welt/page';
import type { FoldKey } from '../features/tisch/folds';
import type { StageKey } from '../features/tisch/stagePlan';
import type { QuickChoice } from '../features/tisch/quick';
import type { AgendaSource } from '../features/tisch/model';
import type { SearchSort } from './search';
import type { ShellRequest } from './commands';

export const TOOL_KEYS = [
  'geschichten',
  'abend',
  'offen',
  'ki',
  'reisen',
  'hexkarten',
  'wegenetze',
  'atlas',
  'fortbewegung',
  'dungeons',
  'wetter',
  'bestiarium',
  'kampf',
  'beute',
  'laden',
  'gegenstaende',
  'natur',
  'getrennt',
  'fortschritt',
  'bastion',
  'spielerbuch',
  'zeitleiste',
  'weltgeschehen',
  'nachtragen',
  'netz',
] as const;
export type ToolKey = (typeof TOOL_KEYS)[number];
export type ToolSet = ReadonlySet<ToolKey>;

export type ToolGroupId = 'geschichten' | 'unterwegs' | 'dinge' | 'gruppe';

export interface ToolGroup {
  id: ToolGroupId;
  title: string;
}

export const TOOL_GROUPS: readonly ToolGroup[] = [
  { id: 'geschichten', title: 'Geschichten und Vorbereitung' },
  { id: 'unterwegs', title: 'Unterwegs und Karten' },
  { id: 'dinge', title: 'Kampf, Wesen und Dinge' },
  { id: 'gruppe', title: 'Gruppe und Welt im Großen' },
];

export interface ToolInfo {
  key: ToolKey;
  label: string;
  /** Ein Satz: was es bringt. */
  line: string;
  group: ToolGroupId;
  /** Werkzeuge, die beim Einschalten mit angehen. */
  needs?: readonly ToolKey[];
}

export const TOOLS: readonly ToolInfo[] = [
  {
    key: 'geschichten',
    label: 'Fadenbrett und Geschichten',
    line: 'Geschichten schreiben und am Brett verbinden – mit Fäden, Uhren und Vorhaben.',
    group: 'geschichten',
  },
  {
    key: 'abend',
    label: 'Abend vorbereiten und Handouts',
    line: 'Ein Blatt je Abend, „Letztes Mal“ und Handouts zum Zeigen und Drucken.',
    group: 'geschichten',
  },
  {
    key: 'offen',
    label: 'Noch offen',
    line: 'Was die Gruppe angestoßen und nie beendet hat – und was nicht zusammenpasst.',
    group: 'geschichten',
  },
  {
    key: 'nachtragen',
    label: 'Nachtragen',
    line: 'Alte Sessions aus deinen Notizen lesen und einordnen.',
    group: 'geschichten',
  },
  {
    key: 'ki',
    label: 'KI-Leser',
    line: 'Claude liest deine Artikel und schlägt vor, was daraus folgt.',
    group: 'geschichten',
  },
  {
    key: 'reisen',
    label: 'Reisen unterwegs',
    line: 'Längere Reisen mit Halten, Begegnungen, Vorräten und Regeln für Marsch, Kälte und Hunger.',
    group: 'unterwegs',
  },
  {
    key: 'hexkarten',
    label: 'Hexkarten',
    line: 'Gelände zwischen Orten als Hexkarte – erzeugen, bemalen, bereisen.',
    group: 'unterwegs',
  },
  {
    key: 'wegenetze',
    label: 'Wegenetze',
    line: 'Strecken und Gegenden auf einem Blatt vorbereiten.',
    group: 'unterwegs',
  },
  {
    key: 'atlas',
    label: 'Weltkarte',
    line: 'Der ganze Planet, Landmassen und wo die Orte liegen.',
    group: 'unterwegs',
  },
  {
    key: 'fortbewegung',
    label: 'Reittiere, Fahrzeuge, Schiffe',
    line: 'Womit die Gruppe reist, Überfahrten nach Fahrplan.',
    group: 'unterwegs',
  },
  {
    key: 'dungeons',
    label: 'Dungeons',
    line: 'Räume und Ebenen auf dem Raster bauen und spielen.',
    group: 'unterwegs',
  },
  {
    key: 'wetter',
    label: 'Wetter und Licht',
    line: 'Wetter am Ort und im Kopf, unter der Erde Licht und Sicht.',
    group: 'unterwegs',
  },
  {
    key: 'bestiarium',
    label: 'Bestiarium',
    line: 'Wesen bauen, Begegnungen zusammenstellen, Baue und Horte führen.',
    group: 'dinge',
  },
  {
    key: 'kampf',
    label: 'Kampf',
    line: 'Initiative, Züge, Schaden und Zauber am Tisch.',
    group: 'dinge',
    needs: ['bestiarium'],
  },
  {
    key: 'beute',
    label: 'Beute-Buch',
    line: 'Was die Gruppe bekommen hat und was bereitliegt.',
    group: 'dinge',
  },
  {
    key: 'laden',
    label: 'Läden und Handel',
    line: 'Läden an Orten und bei Händlern, kaufen und verkaufen am Tisch.',
    group: 'dinge',
  },
  {
    key: 'gegenstaende',
    label: 'Gegenstände genauer',
    line: 'Magie, Bücher und der Lebenslauf von Gegenständen.',
    group: 'dinge',
  },
  {
    key: 'natur',
    label: 'Natur und Handwerk',
    line: 'Was wo wächst und lebt, Berufe, Rezepte und Herstellung.',
    group: 'dinge',
  },
  {
    key: 'getrennt',
    label: 'Getrennte Wege',
    line: 'Die Gruppe teilt sich – jede Teilgruppe mit eigener Zeit.',
    group: 'gruppe',
  },
  {
    key: 'fortschritt',
    label: 'Fortschrittsleisten',
    line: 'Ausbildungswege, Ruf, Schulden und Studien als Leisten.',
    group: 'gruppe',
  },
  {
    key: 'bastion',
    label: 'Bastion',
    line: 'Einrichtungen, Befehle und Bastionszüge nach den Regeln.',
    group: 'gruppe',
  },
  {
    key: 'spielerbuch',
    label: 'Spielerbuch und Vermutungen',
    line: 'Was die Gruppe weiß und vermutet.',
    group: 'gruppe',
  },
  {
    key: 'zeitleiste',
    label: 'Zeitleiste',
    line: 'Was war und was kommt in Bahnen – und die Welt an einem Tag.',
    group: 'gruppe',
  },
  {
    key: 'weltgeschehen',
    label: 'Weltgeschehen und Abläufe',
    line: 'Was abseits der Gruppe geschieht, regelmäßige Fahrten nach Fahrplan.',
    group: 'gruppe',
  },
  {
    key: 'netz',
    label: 'Stammbaum und Fraktionsnetz',
    line: 'Familien als Stammbaum, Fraktionen und ihre Leute als Netz.',
    group: 'gruppe',
  },
];

/** Was immer dabei ist – in Worten, für die Einstellungen. */
export const CORE_LINE =
  'Immer dabei: Spieltisch mit Ort und Wegen, Mitschrift und Chronik, Kalender und Zeit, Gefährten, Welt.';

export const NO_TOOLS: ToolSet = new Set<ToolKey>();
export const ALL_TOOLS: ToolSet = new Set<ToolKey>(TOOL_KEYS);

const isToolKey = (value: unknown): value is ToolKey =>
  typeof value === 'string' && (TOOL_KEYS as readonly string[]).includes(value);

export const toolInfo = (key: ToolKey): ToolInfo => TOOLS.find((tool) => tool.key === key)!;

/** Aus der Konfiguration: fehlt, leer oder kaputt = nichts an; unbekannte Wörter fallen weg. */
export function toolsOfConfig(value: unknown): ToolSet {
  if (!Array.isArray(value)) return NO_TOOLS;
  return new Set(value.filter(isToolKey));
}

/** Hat die Konfiguration überhaupt einen Eintrag? (Sonst zeigt der Spieltisch einen Hinweis.) */
export const toolsChosenInConfig = (value: unknown): boolean => Array.isArray(value);

/**
 * Ein Werkzeug an- oder ausschalten. Einschalten nimmt mit, was es braucht; Ausschalten nimmt
 * nichts mit – nie schaltet Wayfarer von selbst etwas aus.
 */
export function withTool(set: ToolSet, key: ToolKey, on: boolean): ToolSet {
  const next = new Set(set);
  if (on) {
    next.add(key);
    for (const need of toolInfo(key).needs ?? []) next.add(need);
  } else next.delete(key);
  return next;
}

/** Ist das Stück an? `null` = Kern, immer an. */
export const allows = (set: ToolSet, tool: ToolKey | null | undefined): boolean =>
  !tool || set.has(tool);

/** Die eingeschalteten Werkzeuge in fester Reihenfolge – so stehen sie in der Konfiguration. */
export const toolList = (set: ToolSet): ToolKey[] => TOOL_KEYS.filter((key) => set.has(key));

// ── Adressen, Leiste, Reiter ────────────────────────────────────────────────────────────────

/** Adresse → Werkzeug. Was hier fehlt, ist Kern. */
export const TOOL_OF_PATH: Readonly<Record<string, ToolKey>> = {
  '/abend': 'abend',
  '/handouts': 'abend',
  '/offen': 'offen',
  '/faeden': 'geschichten',
  '/geschichte': 'geschichten',
  '/wegenetze': 'wegenetze',
  '/atlas': 'atlas',
  '/karten': 'atlas',
  '/erkundung': 'hexkarten',
  '/dungeons': 'dungeons',
  '/beute': 'beute',
  '/fortschritt': 'fortschritt',
  '/bastion': 'bastion',
  '/spielerbuch': 'spielerbuch',
  '/zeitleiste': 'zeitleiste',
  '/damals': 'zeitleiste',
  '/geschehen': 'weltgeschehen',
  '/nachtragen': 'nachtragen',
  '/bestiarium': 'bestiarium',
  '/begegnungen': 'bestiarium',
  '/bestaende': 'bestiarium',
};

/** Welches Werkzeug eine Adresse braucht – null = Kern (auch unbekannte Adressen). */
export function toolOfPath(path: string): ToolKey | null {
  const clean = path.split(/[?#]/)[0] ?? path;
  for (const [prefix, tool] of Object.entries(TOOL_OF_PATH))
    if (clean === prefix || clean.startsWith(prefix + '/')) return tool;
  return null;
}

export const pathAllowed = (set: ToolSet, path: string): boolean => allows(set, toolOfPath(path));

/**
 * Die Bereiche der Leiste mit nur den eingeschalteten Reitern. Ein Bereich ohne sichtbaren Reiter
 * fällt weg; sonst führt er zu seinem ersten sichtbaren Reiter.
 */
export function visibleAreas(areas: readonly Area[], set: ToolSet): Area[] {
  const out: Area[] = [];
  for (const area of areas) {
    if (!area.tabs) {
      if (pathAllowed(set, area.path)) out.push(area);
      continue;
    }
    const tabs = area.tabs.filter((tab) => pathAllowed(set, tab.path));
    if (!tabs.length) continue;
    const path = pathAllowed(set, area.path) ? area.path : tabs[0]!.path;
    // Fehlt ein Reiter, nennt der Hinweis nur, was dasteht.
    const hint =
      tabs.length === area.tabs.length ? area.hint : tabs.map((tab) => tab.label).join(', ');
    out.push({
      ...area,
      path,
      hint,
      tabs,
      also: area.also?.filter((also) => pathAllowed(set, also)),
    });
  }
  return out;
}

// ── Spieltisch ──────────────────────────────────────────────────────────────────────────────

export const TOOL_OF_STAGE: Readonly<Record<StageKey, ToolKey | null>> = {
  place: null,
  hex: 'hexkarten',
  net: 'wegenetze',
  board: 'geschichten',
  dungeon: 'dungeons',
  fight: 'kampf',
};

/** Die Reiter der Bühne, die ausgeschaltet sind. */
export const stagesOff = (set: ToolSet): StageKey[] =>
  (Object.keys(TOOL_OF_STAGE) as StageKey[]).filter((key) => !allows(set, TOOL_OF_STAGE[key]));

export const TOOL_OF_FOLD: Readonly<Record<FoldKey, ToolKey | null>> = {
  fight: 'kampf',
  play: 'geschichten',
  here: null,
  evening: 'abend',
  agenda: null,
  log: null,
};

/** Die Fächer der rechten Spalte, die ausgeschaltet sind. */
export const foldsOff = (set: ToolSet): FoldKey[] =>
  (Object.keys(TOOL_OF_FOLD) as FoldKey[]).filter((key) => !allows(set, TOOL_OF_FOLD[key]));

/** „Sonst noch“: Schritte von Uhren gehören zu Geschichten, fällige Züge zur Bastion. */
export const TOOL_OF_AGENDA: Readonly<Record<AgendaSource, ToolKey | null>> = {
  event: null,
  promise: null,
  timer: null,
  clock: 'geschichten',
  bastion: 'bastion',
};

/** „Was hier passieren kann“: Szenen vom Blatt des Abends, aus Geschichten, offene Punkte. */
export const TOOL_OF_SCENE: Readonly<Record<'prep' | 'story' | 'loose', ToolKey>> = {
  prep: 'abend',
  story: 'geschichten',
  loose: 'offen',
};

// ── Seite eines Dings ───────────────────────────────────────────────────────────────────────

export const TOOL_OF_MAIN: Readonly<Record<MainBlock, ToolKey | null>> = {
  shop: 'laden',
  box: null,
  members: null,
  people: null,
  facility: 'bastion',
  places: null,
  inside: null,
  shopsHere: 'laden',
  rooms: null,
  travel: 'reisen',
  rest: null,
  items: null,
  magic: 'gegenstaende',
  recipe: 'natur',
  book: 'gegenstaende',
  madeBy: 'natur',
  combat: 'bestiarium',
  landscape: 'hexkarten',
  belongings: null,
  notes: null,
  secret: null,
  text: null,
};

export const TOOL_OF_SIDE: Readonly<Record<SideBlock, ToolKey | null>> = {
  party: null,
  // Felder und Dungeons eines Ortes: der Abschnitt fragt beide Werkzeuge selbst.
  hexmaps: null,
  changes: null,
  cast: null,
  whereabouts: null,
  attitude: null,
  schemes: 'geschichten',
  promises: null,
  seat: null,
  holder: null,
  life: 'gegenstaende',
  usedIn: 'natur',
  script: null,
  nature: 'natur',
  relations: null,
  stories: 'geschichten',
  knows: 'spielerbuch',
  tracks: 'fortschritt',
  upcoming: null,
  recent: null,
};

export const TOOL_OF_ADD: Readonly<Record<AddKey, ToolKey | null>> = {
  shop: 'laden',
  place: null,
  rooms: null,
  magic: 'gegenstaende',
  recipe: 'natur',
  book: 'gegenstaende',
  life: 'gegenstaende',
  scheme: 'geschichten',
  promise: null,
  combat: 'bestiarium',
  travel: 'reisen',
  rest: null,
  notes: null,
  secret: null,
};

/** Die Gestalt einer Seite ohne die Abschnitte ausgeschalteter Werkzeuge. */
export function planWithTools<P extends { main: MainBlock[]; side: SideBlock[]; add: AddKey[] }>(
  plan: P,
  set: ToolSet,
): P {
  return {
    ...plan,
    main: plan.main.filter((block) => allows(set, TOOL_OF_MAIN[block])),
    side: plan.side.filter((block) => allows(set, TOOL_OF_SIDE[block])),
    add: plan.add.filter((key) => allows(set, TOOL_OF_ADD[key])),
  };
}

// ── Mitschrift und Festhalten ───────────────────────────────────────────────────────────────

/** Arten der Mitschrift, die zu einem Werkzeug gehören; alle übrigen sind Kern. */
export const TOOL_OF_QUICK: Readonly<Partial<Record<QuickChoice, ToolKey>>> = {
  loot: 'beute',
  trade: 'laden',
  guess: 'spielerbuch',
  fight: 'kampf',
  spell: 'kampf',
};

export const quickAllowed = (set: ToolSet, choice: QuickChoice | string): boolean =>
  allows(set, TOOL_OF_QUICK[choice as QuickChoice]);

// ── Suche, Handgriffe, Fenster ──────────────────────────────────────────────────────────────

export const TOOL_OF_SORT: Readonly<Record<SearchSort, ToolKey | null>> = {
  entity: null,
  article: null,
  story: 'geschichten',
  thread: 'geschichten',
  clock: 'geschichten',
  run: 'weltgeschehen',
  event: null,
  creature: 'bestiarium',
  encounter: 'bestiarium',
  stock: 'bestiarium',
  map: 'atlas',
  net: 'wegenetze',
  dungeon: 'dungeons',
  hexmap: 'hexkarten',
  track: 'fortschritt',
  handout: 'abend',
  bastion: 'bastion',
  loot: 'beute',
  guess: 'spielerbuch',
  shop: 'laden',
  mount: 'fortbewegung',
  prep: 'abend',
  rules: null,
  chronicle: null,
  session: null,
};

/** Treffer der Suche ohne die Sorten ausgeschalteter Werkzeuge. */
export const hitsWithTools = <H extends { sort: SearchSort }>(
  hits: readonly H[],
  set: ToolSet,
): H[] => hits.filter((hit) => allows(set, TOOL_OF_SORT[hit.sort]));

export const TOOL_OF_SETTINGS: Readonly<Record<SettingsSectionId, ToolKey | null>> = {
  tools: null,
  look: null,
  campaign: null,
  calendar: null,
  rules: null,
  scaffold: null,
  tables: 'hexkarten',
  dismissed: null,
  trash: null,
  backup: null,
  sync: null,
  testmode: null,
  legacy: null,
  wikiImport: null,
  atlas: 'atlas',
  legendkeeper: null,
  ai: 'ki',
  sources: null,
};

/** Die festen Handgriffe der Suche (`HANDGRIPS`, Schlüssel) → Werkzeug. */
export const TOOL_OF_GRIP: Readonly<Record<string, ToolKey | null>> = {
  log: null,
  note: null,
  promise: null,
  change: null,
  loot: 'beute',
  trade: 'laden',
  guess: 'spielerbuch',
  spell: 'kampf',
  move: null,
  journey: 'reisen',
  time: null,
  shortRest: null,
  campRest: null,
  longRest: null,
  downtime: null,
  rules: null,
  newEntry: null,
  newStory: 'geschichten',
  prep: 'abend',
  hexmap: 'hexkarten',
  net: 'wegenetze',
  creature: 'bestiarium',
  encounter: 'bestiarium',
  handout: 'abend',
  backfill: 'nachtragen',
};

/** Ist ein Handgriff der Suche an? Auch die aus dem Suchwort („nach …“) und die Einstellungen. */
export function gripAllowed(set: ToolSet, key: string): boolean {
  if (key.startsWith('settings:'))
    return allows(set, TOOL_OF_SETTINGS[key.slice('settings:'.length) as SettingsSectionId]);
  if (key.startsWith('journey:')) return allows(set, 'reisen');
  const base = key.split(':')[0]!;
  return allows(set, TOOL_OF_GRIP[base]);
}

/** Welches Werkzeug ein Fenster des Gerüsts braucht – null = Kern. */
export function toolOfRequest(request: ShellRequest): ToolKey | null {
  if (!request) return null;
  switch (request.type) {
    case 'spell':
    case 'fightLog':
      return 'kampf';
    case 'journey':
      return 'reisen';
    case 'shop':
      return 'laden';
    case 'log':
      return request.request.own === 'loot'
        ? 'beute'
        : request.request.own === 'guess'
          ? 'spielerbuch'
          : request.request.own === 'trade'
            ? 'laden'
            : null;
    default:
      return null;
  }
}

// ── Speicher: welche Werkzeuge an sind (Konfiguration dieses Rechners) ──────────────────────

/**
 * Merkt die Werkzeuge in der Konfiguration – der Reihe nach mit allem anderen, das sie liest und
 * schreibt (`inConfigStep`). Ordner und zuletzt offene Adresse bleiben, wie sie dastehen.
 */
export function toolsMemory(port: ConfigPort) {
  return (set: ToolSet): Promise<void> =>
    inConfigStep(async () => {
      const config = await port.get();
      await port.set({
        campaignDir: config.campaignDir,
        lastRoute: config.lastRoute ?? null,
        tools: toolList(set),
      });
    }).catch(() => undefined);
}

/** null = noch nicht geladen (in Tests): dann gilt alles als an. */
let current: ToolSet | null = null;
/** Hat der Spielleiter je gewählt? (Ohne Wahl steht am Spieltisch ein Hinweis.) */
let chosen = true;
let remember: ((set: ToolSet) => Promise<void>) | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Beim Start: was an ist, ob je gewählt wurde, und wohin eine neue Wahl geschrieben wird. */
export function loadTools(
  set: ToolSet,
  wasChosen: boolean,
  memory: ((set: ToolSet) => Promise<void>) | null = null,
): void {
  remember = memory;
  current = set;
  chosen = wasChosen;
  emit();
}

/** Schaltet ein Werkzeug an oder aus – sofort, ohne Neustart. */
export function setTool(key: ToolKey, on: boolean): void {
  const next = withTool(currentTools(), key, on);
  current = next;
  chosen = true;
  emit();
  void remember?.(next);
}

/** Der Hinweis am Spieltisch ist weggeklickt: Die Wahl „nichts“ gilt als getroffen. */
export function keepTools(): void {
  chosen = true;
  emit();
  void remember?.(currentTools());
}

/** Was an ist, ohne React (Befehle, Tastenkürzel). */
export function currentTools(): ToolSet {
  return current ?? ALL_TOOLS;
}

/** Was an ist. */
export function useTools(): ToolSet {
  return useSyncExternalStore(subscribe, currentTools);
}

/** Ist dieses Werkzeug an? */
export function useTool(key: ToolKey): boolean {
  return useTools().has(key);
}

/** Wurde je gewählt? */
export function useToolsChosen(): boolean {
  return useSyncExternalStore(subscribe, () => chosen);
}

/** Nur für Tests: zurück zum Ungeladenen (alles an), ohne Merken. */
export function resetTools(): void {
  current = null;
  chosen = true;
  remember = null;
  emit();
}
