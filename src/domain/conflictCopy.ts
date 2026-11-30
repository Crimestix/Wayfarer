/**
 * Konfliktkopien (Plan `docs/CLOUD-ORDNER.md`, Schritt C6): Schreiben zwei Rechner zugleich in den
 * Kampagnenordner, legt das Cloud-Laufwerk eine zweite Datei daneben – bei Google Drive
 * „x (1).json“, bei Dropbox „x (Konfliktkopie von …).json“, im Explorer „x - Kopie.json“, im
 * Finder „x Kopie.json“, in iCloud „x 2.json“, bei OneDrive „x-RECHNERNAME.json“. Wayfarer lädt
 * solche Dateien nie, sondern meldet sie (`db.problems`); hier steht die reine Rechnung: welche
 * Datei die geltende Fassung ist, was sich unterscheidet, und die Worte dazu.
 *
 * Verworfene Kopien werden nie gelöscht, sondern in den Ordner `DISCARD_FOLDER` gelegt: Dort
 * liest Wayfarer sie nicht (zwei Ebenen tief, kein Ordner einer Sammlung), der Abgleich lässt sie
 * aus (`isSyncedPath`), und der Spielleiter findet sie im Kampagnenordner wieder.
 */
import { isMachineFile } from './cloudFolder';
import {
  COLLECTION_SCHEMAS,
  CampaignMetaSchema,
  PlayStateSchema,
  type CollectionName,
} from './schema';
import { isSyncedPath } from './sync';

export const CAMPAIGN_FILE = 'campaign.json';
export const STATE_FILE = 'state.json';

/** Hierhin legt „Kopie verwerfen“ die Datei – sichtbar im Kampagnenordner, nie geladen. */
export const DISCARD_FOLDER = 'Verworfene Kopien';

/** Wie Cloud-Laufwerke und Kopierprogramme den Namen einer Kopie bilden (am Namen ohne „.json“). */
const COPY_SUFFIXES: readonly RegExp[] = [
  // Google Drive, Windows beim Herunterladen: „x (1)“, „x(2)“
  /^(.+?) ?\(\d{1,3}\)$/,
  // Dropbox: „x (Konfliktkopie von PC 2026-11-29)“, „x (conflicted copy)“
  /^(.+?) \([^()]*(?:konflikt|conflict|kopie|copy)[^()]*\)$/i,
  // Explorer: „x - Kopie“, „x - Copy (2)“
  /^(.+?) - (?:kopie|copy)(?: \(\d{1,3}\))?$/i,
  // Finder: „x Kopie“, „x copy 2“
  /^(.+?) (?:kopie|copy)(?: \d{1,3})?$/i,
  // iCloud Drive: „x 2“
  /^(.+?) \d{1,3}$/,
  // sonst ein Wort „Konflikt“ am Ende: „x-conflict-PC“, „x_Konflikt“
  /^(.+?)[-_ ](?:konflikt|conflict).*$/i,
];

/** Der Name ohne alle Zusätze einer Kopie; null, wenn er keinen trägt. */
function strippedStem(stem: string): string | null {
  let current = stem;
  for (let round = 0; round < 4; round++) {
    const hit = COPY_SUFFIXES.map((pattern) => pattern.exec(current)).find(Boolean);
    if (!hit) break;
    current = hit[1]!.trim();
  }
  return current && current !== stem ? current : null;
}

const splitPath = (path: string) => {
  const cut = path.lastIndexOf('/');
  return { dir: cut < 0 ? '' : path.slice(0, cut + 1), name: cut < 0 ? path : path.slice(cut + 1) };
};

/** Liegt die Datei bei den verworfenen Kopien? */
export const isDiscarded = (path: string): boolean => path.startsWith(`${DISCARD_FOLDER}/`);

/**
 * Die Datei, von der diese eine Kopie ist – allein nach dem Namen („entities/abc (1).json“ →
 * „entities/abc.json“). null, wenn der Name keinen Zusatz einer Kopie trägt, bei den Zeichen der
 * Rechner und bei schon verworfenen Kopien.
 */
export function conflictOriginal(path: string): string | null {
  if (isMachineFile(path) || isDiscarded(path)) return null;
  const { dir, name } = splitPath(path);
  const match = /^(.+)\.json$/i.exec(name);
  if (!match) return null;
  const stem = strippedStem(match[1]!);
  return stem ? `${dir}${stem}.json` : null;
}

/**
 * Der Name ohne den Zusatz einer Kopie, für einen Dateinamen mit beliebiger Endung
 * („Elaris (1).wayfarer“ → „Elaris.wayfarer“, Abgleich über eine Datei); null ohne Zusatz.
 */
export function copiedName(name: string, extension: string): string | null {
  if (!name.toLowerCase().endsWith(extension.toLowerCase())) return null;
  const stem = strippedStem(name.slice(0, name.length - extension.length));
  return stem ? `${stem}${extension}` : null;
}

/** Eine Kopie von „campaign.json“ oder „state.json“ oben im Ordner? Dann deren Pfad. */
export function coreCopyOf(path: string): typeof CAMPAIGN_FILE | typeof STATE_FILE | null {
  if (path.includes('/')) return null;
  const original = conflictOriginal(path);
  return original === CAMPAIGN_FILE || original === STATE_FILE ? original : null;
}

/** Was eine Kopie ist: zu welcher geltenden Datei sie gehört und welcher Sammlung. */
export interface CopyTarget {
  /** Pfad der geltenden Fassung. */
  original: string;
  /** Sammlung der geltenden Fassung; `campaign` / `state` für die beiden Dateien oben. */
  kind: CollectionName | 'campaign' | 'state';
  /** Kennung des Eintrags (bei Sammlungen). */
  id: string | null;
}

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Zu welcher geltenden Datei gehört diese Kopie? Bei einer Sammlung zählt zuerst die Kennung im
 * Inhalt (so wird auch „x-RECHNERNAME.json“ von OneDrive erkannt), sonst der Name. null, wenn
 * sich keine geltende Datei bestimmen lässt.
 */
export function copyTarget(path: string, content: string | null): CopyTarget | null {
  const core = coreCopyOf(path);
  if (core)
    return { original: core, kind: core === CAMPAIGN_FILE ? 'campaign' : 'state', id: null };
  const match = /^([a-z]+)\/[^/]+\.json$/.exec(path);
  if (!match || !(match[1]! in COLLECTION_SCHEMAS)) return null;
  const collection = match[1] as CollectionName;
  const doc = content === null ? undefined : parsedJson(content);
  if (isRecord(doc) && typeof doc.id === 'string') {
    const original = `${collection}/${doc.id}.json`;
    if (original !== path && isSyncedPath(original))
      return { original, kind: collection, id: doc.id };
  }
  const byName = conflictOriginal(path);
  if (!byName || !isSyncedPath(byName)) return null;
  return { original: byName, kind: collection, id: byName.slice(collection.length + 1, -5) };
}

/**
 * Ist diese Datei eine Kopie (und nie eine Datei des Spielstands selbst)? Ja bei einem Zusatz einer
 * Kopie im Namen und bei einer Datei einer Sammlung, deren Inhalt eine andere Kennung trägt als ihr
 * Name. Eine beschädigte oder unlesbare Datei ohne solchen Zusatz ist nie eine Kopie – auch wenn
 * ihre Kennung Bindestriche trägt („relations/lk-a1b2-ally-c3d4.json“): Sie bleibt, wo sie ist.
 */
export function isCopyFile(path: string, content: string | null): boolean {
  if (isMachineFile(path) || isDiscarded(path)) return false;
  if (conflictOriginal(path) !== null) return true;
  const match = /^([a-z]+)\/([^/]+)\.json$/.exec(path);
  if (!match || !(match[1]! in COLLECTION_SCHEMAS)) return false;
  const doc = content === null ? undefined : parsedJson(content);
  return isRecord(doc) && typeof doc.id === 'string' && doc.id !== match[2];
}

/**
 * Angaben des Spielstands, die „Diese Fassung nehmen“ nie aus einer Kopie übernimmt: Weltzeit,
 * Ort der Gruppe, Teilgruppen und laufender Abend ändern sich nur über ihre Befehle (Zeit
 * vorstellen, Ortswechsel, Abend beginnen) – sonst träten Termine und Schritte der Uhren nicht oder
 * doppelt ein.
 */
export const STATE_KEPT: readonly string[] = [
  'now',
  'previousNow',
  'placeId',
  'groups',
  'leadId',
  'sessionId',
];

/**
 * Sammlungen, deren Kopie sich nur ansehen und verwerfen lässt: Ein Eintrag der Chronik hat
 * Wirkungen (Ortswechsel, Haltung, Schicksal …), die nur `recordEntry` / `removeRecorded` setzen.
 */
const VIEW_ONLY: ReadonlySet<CopyTarget['kind']> = new Set(['chronicle']);

/** Lässt sich eine Kopie dieser Art übernehmen? */
export const takeableKind = (kind: CopyTarget['kind']): boolean => !VIEW_ONLY.has(kind);

/** Was „Diese Fassung nehmen“ bei dieser Art aus der Kopie nicht übernimmt. */
export const keptOnTake = (kind: CopyTarget['kind']): readonly string[] =>
  kind === 'state' ? STATE_KEPT : [];

/** Wohin „Kopie verwerfen“ die Datei legt; `round` > 1, wenn dort schon eine gleichen Namens liegt. */
export function discardPath(path: string, round = 1): string {
  if (round <= 1) return `${DISCARD_FOLDER}/${path}`;
  const { dir, name } = splitPath(path);
  return `${DISCARD_FOLDER}/${dir}${name.replace(/\.json$/i, '')} ${round}.json`;
}

/**
 * Die Kopie, so wie Wayfarer sie übernehmen könnte – geprüft gegen die Form ihrer Sammlung und mit
 * der Kennung der geltenden Fassung. null, wenn sie unvollständig, beschädigt oder von anderer
 * Form ist (dann lässt sie sich nur ansehen und verwerfen).
 */
export function parsedCopy(target: CopyTarget, content: string | null): unknown {
  const raw = content === null ? undefined : parsedJson(content);
  if (raw === undefined) return null;
  const schema =
    target.kind === 'campaign'
      ? CampaignMetaSchema
      : target.kind === 'state'
        ? PlayStateSchema
        : COLLECTION_SCHEMAS[target.kind];
  const result = schema.safeParse(raw);
  if (!result.success) return null;
  if (target.id !== null && (result.data as { id: string }).id !== target.id) return null;
  return result.data;
}

/** Der Inhalt einer Kopie als Daten – auch wenn er nicht in Form ist; undefined, wenn unlesbar. */
export const copyContent = (content: string | null): unknown =>
  content === null ? undefined : parsedJson(content);

// ── Ansehen ─────────────────────────────────────────────────────────────────

/** Bezeichnungen der häufigsten Angaben – nur zum Ansehen; alles Übrige zählt zusammen. */
const FIELD_WORDS: Record<string, string> = {
  name: 'Name',
  title: 'Titel',
  tagline: 'Ein Satz',
  text: 'Text',
  notes: 'Notizen',
  secret: 'Geheimnis',
  summary: 'Worum es geht',
  category: 'Eigenes Wort',
  kind: 'Kategorie',
  aliases: 'Beinamen',
  tags: 'Schlagworte',
  placeId: 'Ort',
  parentId: 'Liegt in',
  now: 'Weltzeit',
  steps: 'Schritte',
  scenes: 'Szenen',
  done: 'Erledigt',
  at: 'Zeitpunkt',
  calendar: 'Kalender',
};

/** Angaben, die jede Fassung hat und die nichts über den Inhalt sagen. */
const BOOKKEEPING = new Set(['id', 'rev', 'created', 'updated', 'schema']);

export interface CopyDifference {
  label: string;
  /** In der geltenden Fassung. */
  now: string;
  /** In der Kopie. */
  copy: string;
}

const LONG = 240;

function valueWords(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'string') return value.length > LONG ? `${value.slice(0, LONG)} …` : value;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'ja' : 'nein';
  if (Array.isArray(value))
    return value.length === 0
      ? '—'
      : value.length === 1
        ? 'ein Eintrag'
        : `${value.length} Einträge`;
  return 'mehrere Angaben';
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Was sich zwischen geltender Fassung und Kopie unterscheidet – benannte Angaben einzeln, alles
 * Übrige als eine Zeile „Weitere Angaben“. Leer, wenn beide inhaltlich gleich sind.
 */
export function copyDifferences(
  now: unknown,
  copy: unknown,
  ignore: readonly string[] = [],
): CopyDifference[] {
  const a = isRecord(now) ? now : {};
  const b = isRecord(copy) ? copy : {};
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    (key) => !BOOKKEEPING.has(key) && !ignore.includes(key) && !same(a[key], b[key]),
  );
  const named = keys.filter((key) => key in FIELD_WORDS);
  const rest = keys.length - named.length;
  const rows = named.map((key) => ({
    label: FIELD_WORDS[key]!,
    now: valueWords(a[key]),
    copy: valueWords(b[key]),
  }));
  if (rest > 0)
    rows.push({
      label: rest === 1 ? 'Eine weitere Angabe' : `${rest} weitere Angaben`,
      now: 'anders',
      copy: 'anders',
    });
  return rows;
}

/** Wie der Eintrag heißt – für die Überschrift beim Ansehen. */
export function copyTitle(doc: unknown, fallback: string): string {
  if (!isRecord(doc)) return fallback;
  for (const key of ['name', 'title']) {
    const value = doc[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  const text = doc.text;
  if (typeof text === 'string' && text.trim()) {
    const line = text.trim().split('\n')[0]!;
    return line.length > 60 ? `${line.slice(0, 60)} …` : line;
  }
  return fallback;
}

/** Wann eine Fassung zuletzt geändert wurde (ISO); null, wenn sie es nicht sagt. */
export function changedAt(doc: unknown): string | null {
  if (!isRecord(doc)) return null;
  const value = doc.updated;
  return typeof value === 'string' && value && !Number.isNaN(Date.parse(value)) ? value : null;
}

export type CopyAge = 'same' | 'newer' | 'older' | 'unknown';

/** Ist die Kopie gleich, jünger oder älter als die geltende Fassung? */
export function copyAge(now: unknown, copy: unknown, ignore: readonly string[] = []): CopyAge {
  if (now !== undefined && copyDifferences(now, copy, ignore).length === 0) return 'same';
  const a = changedAt(now);
  const b = changedAt(copy);
  if (!a || !b || a === b) return 'unknown';
  return b > a ? 'newer' : 'older';
}

/** Ein Satz zur Lage – was die beiden Fassungen zueinander stehen. */
export function copyAgeText(age: CopyAge, hasCurrent: boolean): string {
  if (!hasCurrent)
    return 'Eine geltende Fassung gibt es nicht (mehr) – die Kopie ist das Einzige, was davon da ist.';
  switch (age) {
    case 'same':
      return 'Die Kopie ist inhaltlich gleich der geltenden Fassung – du kannst sie ohne Sorge verwerfen.';
    case 'newer':
      return 'Die Kopie wurde später geändert als die geltende Fassung.';
    case 'older':
      return 'Die Kopie ist älter als die geltende Fassung.';
    default:
      return 'Welche Fassung jünger ist, lässt sich nicht sagen.';
  }
}

/** Die Worte des Zeichens in der Leiste; null ohne Kopien. */
export function copySign(count: number): { label: string; detail: string } | null {
  if (count <= 0) return null;
  return {
    label: count === 1 ? 'Eine Konfliktkopie' : `${count} Konfliktkopien`,
    detail:
      'Google Drive (oder eine andere Cloud) hat eine zweite Fassung neben eine Datei gelegt. Wayfarer lädt sie nicht. Klick: ansehen und entscheiden, welche gilt.',
  };
}

/** Die Meldung, mit der die Datenbank eine Kopie von `campaign.json` / `state.json` führt. */
export const CORE_COPY_MESSAGE =
  'Eine Konfliktkopie der Kampagne oder des Spielstands – sie wird nicht geladen.';

/** Ist dieses Ladeproblem eine Konfliktkopie (nach Meldung der Datenbank oder nach dem Namen)? */
export function isConflictProblem(problem: { path: string; message: string }): boolean {
  if (isDiscarded(problem.path) || isMachineFile(problem.path)) return false;
  return /Konfliktkopie/.test(problem.message) || conflictOriginal(problem.path) !== null;
}
