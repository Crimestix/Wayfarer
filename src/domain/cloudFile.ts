/**
 * Abgleich über eine Datei im Cloud-Ordner (Plan `docs/ABGLEICH-EINE-DATEI.md`, Schritt A1): Die
 * Kampagne liegt lokal; im Cloud-Ordner (etwa „G:\Meine Ablage\Wayfarer-Cloud“) liegt sie als
 * **eine** gepackte Datei `<Kampagne>.wayfarer`, daneben `<Kampagne>.rechner/` (die Zeichen der
 * Rechner) und `<Kampagne>.bilder/` (Bilder aus `media/`). Das Netz macht der Cloud-Dienst.
 *
 * Die Datei ist ein zweiter Bote hinter denselben Befehlen wie der GitHub-Abgleich
 * (`SyncLink.kind === 'datei'`); Plan, Zusammenführen und Ablauf bleiben dieselben.
 *
 * Format (Gzip, Zeilen JSON): 1. Kopf (`PackageHead`), 2. Verzeichnis `{ pfad: kennung }`,
 * 3. je Datei `{ "p": pfad, "t": text wörtlich }`. Gepackt und gelesen wird in Rust
 * (`src-tauri/src/sync/cloudfile.rs`); hier steht nur die Rechnung.
 */
import { z } from 'zod';
import { CLOUD_NAMES, cloudOf, whenWords } from './cloudFolder';
import { copiedName } from './conflictCopy';
import { blobSha, isSyncedPath, type Sha } from './sync';

export const PACKAGE_FORMAT = 'wayfarer-ablage';
export const PACKAGE_VERSION = 1;
export const PACKAGE_EXT = '.wayfarer';
/** Ordner der Zeichen der Rechner neben der Datei. */
export const MACHINES_EXT = '.rechner';
/** Ordner der Bilder neben der Datei. */
export const MEDIA_EXT = '.bilder';
/** So heißt der vorgeschlagene Ordner im Cloud-Laufwerk. */
export const CLOUD_FOLDER_NAME = 'Wayfarer-Cloud';
/** Der gemeinsame Stand als Inhalte, in `.abgleich/` (nie im Cloud-Ordner). */
export const BASIS_FILE = 'basis.wayfarer';

/** Wartezeiten des Boten Datei (ms) – kürzer als bei GitHub: Lesen kostet nichts. */
export const FILE_TIMING = {
  /** Nach der letzten Änderung (jede neue schiebt). */
  quiet: 25_000,
  /** Bei Dauerarbeit spätestens so lange nach der ersten Änderung. */
  cap: 5 * 60_000,
  /** Regelmäßig nachsehen (erst nur Größe und Änderungszeit der Datei). */
  every: 45_000,
  /** Zurück ins Fenster: nachsehen, wenn der letzte Blick älter ist. */
  look: 5_000,
  /** Bilder spiegeln höchstens so oft. */
  media: 5 * 60_000,
  /** Nicht erreichbar oder noch nicht ganz da: 15 s, 30 s, 1, dann alle 2 Minuten. */
  backoff: [15_000, 30_000, 60_000, 120_000],
};

/** So viele Vorgänger nennt der Kopf (`lineage`) – genug für viele Abende ohne Netz. */
export const LINEAGE_MAX = 1000;

const FILE_ID = /^[0-9a-f]{32}$/;
const SHA = /^[0-9a-f]{40}$/;

/** Gilt die Kennung als Kennung einer Datei im Cloud-Ordner? */
export const isFileId = (id: string): boolean => FILE_ID.test(id);

/** Eine neue Kennung der Datei aus 16 Zufallsbytes (beim Einrichten, dann fest). */
export function newFileId(bytes: ArrayLike<number>): string {
  if (bytes.length < 16) throw new Error('Zu wenige Zufallsbytes für die Kennung der Datei.');
  let id = '';
  for (let index = 0; index < 16; index++)
    id += (bytes[index]! & 0xff).toString(16).padStart(2, '0');
  return id;
}

const HeadSchema = z.object({
  format: z.literal(PACKAGE_FORMAT),
  version: z.number().int().min(1),
  fileId: z.string().regex(FILE_ID),
  campaign: z.string(),
  machine: z.object({ id: z.string(), name: z.string() }),
  dataVersion: z.number().int().min(0),
  dataShape: z.string(),
  savedAt: z.string(),
  stand: z.string().regex(SHA),
  basedOn: z.string().regex(SHA).nullable(),
  /** Die Stände davor, der älteste zuerst, der letzte ist `basedOn` (ältere Dateien: leer). */
  lineage: z.array(z.string().regex(SHA)).default([]),
  files: z.number().int().min(0),
  bytes: z.number().int().min(0),
});

/** Der Kopf der Datei (erste Zeile) – lesbar, ohne den Rest auszupacken. */
export type PackageHead = z.infer<typeof HeadSchema>;

/**
 * Liest den Kopf (als Text der ersten Zeile oder schon geparst). null, wenn er fehlt, beschädigt
 * ist oder eine Fassung des Formats hat, die dieses Programm nicht kennt.
 */
export function readPackageHead(raw: unknown): PackageHead | null {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw.split('\n', 1)[0]!);
    } catch {
      return null;
    }
  }
  const parsed = HeadSchema.safeParse(value);
  if (!parsed.success || parsed.data.version > PACKAGE_VERSION) return null;
  return parsed.data;
}

// ── Namen ────────────────────────────────────────────────────────────────────

/** Der Name der Kampagne, wie er als Dateiname taugt (auf allen Systemen). */
export function packageStem(campaign: string): string {
  const cleaned = campaign
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  const short = [...cleaned].slice(0, 60).join('').trim();
  return short || 'Kampagne';
}

/**
 * Der Dateiname für eine Kampagne im Cloud-Ordner: „Elaris.wayfarer“. Liegt dort schon eine
 * Datei dieses Namens von einer anderen Kampagne (andere Kennung oder unlesbar), kommt „-2“,
 * „-3“ … dazu – nie überschreiben. (Nicht „ (2)“: So benennen Cloud-Dienste ihre Kopien.)
 */
export function packageName(
  campaign: string,
  present: readonly { name: string; fileId: string | null }[],
  fileId: string,
): string {
  const stem = packageStem(campaign);
  const taken = new Map(present.map((p) => [p.name.toLowerCase(), p.fileId]));
  for (let round = 1; round < 1000; round++) {
    const name = `${stem}${round === 1 ? '' : `-${round}`}${PACKAGE_EXT}`;
    const there = taken.get(name.toLowerCase());
    if (there === undefined || there === fileId) return name;
  }
  return `${stem}-${fileId.slice(0, 8)}${PACKAGE_EXT}`;
}

const swapExt = (file: string, ext: string) =>
  file.toLowerCase().endsWith(PACKAGE_EXT)
    ? `${file.slice(0, file.length - PACKAGE_EXT.length)}${ext}`
    : `${file}${ext}`;

/** Der Ordner der Zeichen der Rechner neben der Datei („…/Elaris.rechner“). */
export const machinesDirOf = (file: string): string => swapExt(file, MACHINES_EXT);
/** Der Ordner der Bilder neben der Datei („…/Elaris.bilder“). */
export const mediaDirOf = (file: string): string => swapExt(file, MEDIA_EXT);

/** Die Zwischendatei eines Rechners beim Schreiben (wie `temp_path` in `cloudfile.rs`). */
export const tempNameOf = (file: string, machineId: string): string => `${file}.${machineId}.tmp`;

/** Eine liegengebliebene Zwischendatei – nie gelesen. */
export const isTempName = (name: string): boolean => /\.wayfarer\.[a-z0-9]{6,32}\.tmp$/i.test(name);

/** Ist die Datei eine Kopie des Cloud-Dienstes („Elaris (1).wayfarer“)? Dann der Name des Originals. */
export function packageCopyOf(name: string, names: readonly string[]): string | null {
  const original = copiedName(name, PACKAGE_EXT);
  if (!original) return null;
  const hit = names.find((n) => n.toLowerCase() === original.toLowerCase());
  return hit ?? null;
}

/** Eine Datei im Cloud-Ordner, wie `cloud_list` sie meldet. */
export interface PackageEntry {
  name: string;
  /** null = Kopf unlesbar oder noch nicht ganz da. */
  head: PackageHead | null;
  size: number;
  modified: string | null;
}

/** Was im Cloud-Ordner liegt: Kampagnen und Kopien (mit dem Original, zu dem sie gehören). */
export function sortPackages(entries: readonly PackageEntry[]): {
  packages: PackageEntry[];
  copies: (PackageEntry & { original: string })[];
} {
  const names = entries.map((e) => e.name);
  const packages: PackageEntry[] = [];
  const copies: (PackageEntry & { original: string })[] = [];
  for (const entry of entries) {
    if (isTempName(entry.name)) continue;
    const original = packageCopyOf(entry.name, names);
    const originalHead = original ? entries.find((e) => e.name === original)?.head : undefined;
    // Eine Kopie gehört zu ihrem Original, wenn beide dieselbe Kampagne sind (oder es offen ist).
    const sameCampaign = !entry.head || !originalHead || entry.head.fileId === originalHead.fileId;
    if (original && sameCampaign) copies.push({ ...entry, original });
    else packages.push(entry);
  }
  const byName = (a: PackageEntry, b: PackageEntry) => a.name.localeCompare(b.name, 'de');
  return { packages: packages.sort(byName), copies: copies.sort(byName) };
}

// ── Kennung des Stands ───────────────────────────────────────────────────────

/** Die Zeilen „pfad kennung“, nach Pfad sortiert – Grundlage der Kennung des Stands. */
export function standText(dir: Readonly<Record<string, Sha>> | ReadonlyMap<string, Sha>): string {
  const entries = dir instanceof Map ? [...dir] : Object.entries(dir);
  return entries
    .filter(([path]) => isSyncedPath(path))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, sha]) => `${path} ${sha}\n`)
    .join('');
}

/**
 * Die Kennung eines Stands: die Git-Kennung über die sortierten Zeilen „pfad kennung“ (wie ein
 * Baum bei Git) – gleicher Inhalt, gleiche Kennung. Dasselbe rechnet `stand_of` in Rust.
 */
export function standOf(
  dir: Readonly<Record<string, Sha>> | ReadonlyMap<string, Sha>,
): Promise<Sha> {
  return blobSha(standText(dir));
}

// ── Urteil über den Kopf ─────────────────────────────────────────────────────

export type PackageVerdict =
  /** Noch keine Datei im Cloud-Ordner. */
  | { kind: 'none' }
  /** Da, aber (noch) nicht lesbar – etwa noch nicht ganz heruntergeladen. */
  | { kind: 'unreadable' }
  /** Eine andere Kampagne gleichen Namens. */
  | { kind: 'foreign'; head: PackageHead }
  /** Mit einer neueren Wayfarer-Version gespeichert: nichts übernehmen, nichts schreiben. */
  | { kind: 'newerVersion'; head: PackageHead }
  /** Derselbe Stand wie zuletzt gesehen. */
  | { kind: 'same'; head: PackageHead }
  /** Dort steht ein anderer Stand: ein ganzer Lauf. */
  | { kind: 'changed'; head: PackageHead };

/**
 * Was der Kopf der Datei für diesen Rechner heißt. `seen` ist die Kennung des Stands, die hier
 * zuletzt gesehen oder geschrieben wurde (null = noch nie).
 */
export function packageVerdict(
  head: PackageHead | null | 'missing',
  here: { fileId: string; seen: Sha | null; dataVersion: number },
): PackageVerdict {
  if (head === 'missing') return { kind: 'none' };
  if (!head) return { kind: 'unreadable' };
  if (head.fileId !== here.fileId) return { kind: 'foreign', head };
  if (head.dataVersion > here.dataVersion) return { kind: 'newerVersion', head };
  if (here.seen !== null && head.stand === here.seen) return { kind: 'same', head };
  return { kind: 'changed', head };
}

// ── Auseinandergelaufen? ─────────────────────────────────────────────────────

/**
 * Die Vorgänger eines neuen Stands, der auf `previous` aufbaut, dazu eingearbeitete Stände
 * (`merged`) vor dem letzten – der letzte ist immer `basedOn` (wie `lineage_after` in Rust).
 */
export function lineageAfter(
  previous: Pick<PackageHead, 'stand' | 'lineage'> | null,
  merged: readonly Sha[] = [],
): Sha[] {
  const out = [...(previous?.lineage ?? [])];
  for (const s of merged) if (s !== previous?.stand && !out.includes(s)) out.push(s);
  if (previous) out.push(previous.stand);
  return out.slice(-LINEAGE_MAX);
}

/**
 * Was dieser Rechner seit dem letzten fremden Stand selbst geschrieben hat (`.abgleich/kette`):
 * der Stand, auf dem er damit begann (`anchor`, null = leer), und seine eigenen Stände danach.
 */
export interface OwnChain {
  anchor: Sha | null;
  stands: readonly Sha[];
}

export type ChainVerdict =
  /** Nichts zu tun (keine eigene Kette, oder dort steht der eigene letzte Stand). */
  | { kind: 'none' }
  /** Die Kette gilt nicht mehr (hier wurde inzwischen ein anderer Stand gesehen): weg damit. */
  | { kind: 'stale' }
  /** Der Stand dort baut auf dem eigenen letzten auf: Die Kette ist erledigt. */
  | { kind: 'confirmed' }
  /**
   * Dort steht ein Stand, der nicht auf dem eigenen letzten aufbaut – etwa weil der andere
   * Rechner ohne Netz auf einem älteren schrieb und der Cloud-Dienst seine Fassung behielt. Der
   * gemeinsame Stand ist dann `ancestor` (null = unbekannt: wie ein erster Abgleich, nie still).
   */
  | { kind: 'diverged'; ancestor: Sha | null };

/**
 * Baut der Stand dort auf dem auf, was dieser Rechner zuletzt geschrieben hat? `seen` ist der
 * Stand, der hier vor diesem Blick zuletzt gesehen oder geschrieben wurde. Dasselbe rechnet
 * `chain_verdict` in Rust.
 */
export function chainVerdict(
  chain: OwnChain | null,
  seen: Sha | null,
  head: Pick<PackageHead, 'stand' | 'lineage'>,
): ChainVerdict {
  const tip = chain ? (chain.stands.at(-1) ?? chain.anchor) : null;
  if (!chain || tip === null) return { kind: 'none' };
  if (seen !== tip) return { kind: 'stale' };
  if (head.stand === tip) return { kind: 'none' };
  if (head.lineage.includes(tip)) return { kind: 'confirmed' };
  const known = new Set<Sha>([...chain.stands, ...(chain.anchor ? [chain.anchor] : [])]);
  const ancestor = [...head.lineage].reverse().find((s) => known.has(s)) ?? null;
  return { kind: 'diverged', ancestor };
}

/** Größe und Änderungszeit der Datei (`cloud_peek`) – unverändert heißt: nichts Neues. */
export interface PackagePeek {
  size: number;
  modified: string | null;
}

/** Hat sich die Datei seit dem letzten Blick verändert? Ohne früheren Blick: ja. */
export function peekChanged(before: PackagePeek | null, now: PackagePeek | null): boolean {
  if (!before) return true;
  if (!now) return true;
  return before.size !== now.size || before.modified !== now.modified;
}

// ── Worte ────────────────────────────────────────────────────────────────────

/** Die ruhige Zeile nach dem Übernehmen: „Vom MacBook übernommen, heute 20:14“. */
export function takenText(head: Pick<PackageHead, 'machine' | 'savedAt'>, now: Date): string {
  return `Vom ${head.machine.name} übernommen, ${whenWords(head.savedAt, now)}`;
}

/** Neuere Datenversion dort: nichts wird übernommen oder geschrieben. */
export function newerVersionText(head: Pick<PackageHead, 'machine'>): string {
  return `Auf dem ${head.machine.name} wurde mit einer neueren Wayfarer-Version gespeichert – bitte erst Wayfarer aktualisieren.`;
}

/** Die Datei gehört zu einer anderen Kampagne. */
export const FOREIGN_TEXT = 'Diese Datei im Cloud-Ordner gehört zu einer anderen Kampagne.';

/** Die Datei ist (noch) nicht lesbar. */
export const UNREADABLE_TEXT =
  'Die Datei im Cloud-Ordner ist noch nicht ganz da. Wayfarer sieht gleich wieder nach.';

/** Eine Kopie des Cloud-Dienstes liegt daneben. */
export function copyText(head: Pick<PackageHead, 'machine' | 'savedAt'> | null, now: Date): string {
  if (!head) return 'Eine zweite Fassung liegt im Cloud-Ordner.';
  return `Eine zweite Fassung liegt im Cloud-Ordner (vom ${head.machine.name}, ${whenWords(head.savedAt, now)}).`;
}

/** „Zuletzt geschrieben vom PC, heute 20:14“. */
export function lastWrittenText(head: Pick<PackageHead, 'machine' | 'savedAt'>, now: Date): string {
  return `Zuletzt geschrieben vom ${head.machine.name}, ${whenWords(head.savedAt, now)}`;
}

// ── Schritt A2: Einrichten, zweite Fassungen, Umzug ──────────────────────────

/**
 * Baut der Stand dort auf dem zuletzt gesehenen auf? Ohne Gesehenes immer. Dasselbe rechnet
 * `descends_from` in Rust: Sonst gilt (ohne eigene Kette) kein gemeinsamer Stand mehr – wie ein
 * erster Abgleich, nie still zurückgedreht.
 */
export function descendsFrom(
  seen: Sha | null,
  head: Pick<PackageHead, 'stand' | 'basedOn' | 'lineage'>,
): boolean {
  if (seen === null) return true;
  return head.stand === seen || head.basedOn === seen || head.lineage.includes(seen);
}

const lastSep = (path: string) => Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));

/** Der Ordner, in dem die Datei liegt (Windows und macOS). */
export function packageDirOf(file: string): string {
  const cut = lastSep(file);
  return cut > 0 ? file.slice(0, cut) : file;
}

/** Der Name der Datei ohne Ordner („Elaris.wayfarer“). */
export function packageFileName(file: string): string {
  return file.slice(lastSep(file) + 1);
}

/** Ein Pfad im selben Ordner wie die Datei. */
export function besidePackage(file: string, name: string): string {
  const cut = lastSep(file);
  return cut < 0 ? name : `${file.slice(0, cut + 1)}${name}`;
}

/** Ein Ordner und ein Name darin, mit dem Trenner, den der Ordner schon hat. */
export function joinPath(dir: string, name: string): string {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  return `${dir.replace(/[\\/]+$/, '')}${sep}${name}`;
}

/** Die zweiten Fassungen der eigenen Datei im Cloud-Ordner (über `sortPackages`). */
export function copiesOf(
  entries: readonly PackageEntry[],
  file: string,
): (PackageEntry & { original: string })[] {
  const name = packageFileName(file).toLowerCase();
  return sortPackages(entries).copies.filter((c) => c.original.toLowerCase() === name);
}

/**
 * Was „Einarbeiten“ mit einer zweiten Fassung tut:
 * - `nothing`: nichts, was die Datei nicht schon hat (derselbe oder ein älterer Stand derselben
 *   Reihe) – sie wird nur beiseitegelegt.
 * - `merge`: ein Lauf mit ihr als „dort“ (derselbe Plan, dieselben Widersprüche).
 * - `foreign`: eine andere Kampagne – nie einarbeiten.
 * - `newer`: mit einer neueren Wayfarer-Version gespeichert – erst aktualisieren.
 * - `unreadable`: (noch) nicht lesbar.
 */
export type CopyAction = 'nothing' | 'merge' | 'foreign' | 'newer' | 'unreadable';

export function copyAction(
  original: PackageHead | null,
  copy: PackageHead | null,
  here: { fileId: string; dataVersion: number },
): CopyAction {
  if (!copy) return 'unreadable';
  if (copy.fileId !== here.fileId) return 'foreign';
  if (copy.dataVersion > here.dataVersion) return 'newer';
  if (original && (copy.stand === original.stand || original.lineage.includes(copy.stand)))
    return 'nothing';
  return 'merge';
}

/** Der Vorschlag für den Cloud-Ordner aus `cloud_guess`: ein vorhandener zuerst. */
export function suggestedCloudDir(
  guesses: readonly { path: string; exists: boolean }[],
): string | null {
  return (guesses.find((g) => g.exists) ?? guesses[0])?.path ?? null;
}

/**
 * Was im Cloud-Ordner zum Holen oder Verbinden zur Wahl steht: lesbare Dateien, keine Kopien;
 * die mit dem Namen dieser Kampagne zuerst.
 */
export function packageChoices(
  entries: readonly PackageEntry[],
  campaign = '',
): (PackageEntry & { head: PackageHead })[] {
  const own = (e: PackageEntry & { head: PackageHead }) =>
    !!campaign && e.head.campaign.toLowerCase() === campaign.toLowerCase();
  return sortPackages(entries)
    .packages.filter((e): e is PackageEntry & { head: PackageHead } => e.head !== null)
    .sort((a, b) => Number(own(b)) - Number(own(a)) || a.name.localeCompare(b.name, 'de'));
}

/** „Elaris – zuletzt gespeichert vom PC, heute 20:14“. */
export function packageLine(entry: { name: string; head: PackageHead }, now: Date): string {
  const name = entry.head.campaign || packageFileName(entry.name);
  return `${name} – zuletzt gespeichert vom ${entry.head.machine.name}, ${whenWords(entry.head.savedAt, now)}`;
}

/** Einstellungen und Startbildschirm: Worte des Boten Datei. */
export const FILE_SETUP_LEAD =
  'Deine Kampagne bleibt auf diesem Rechner. In einem Ordner von Google Drive liegt sie zusätzlich als eine einzige Datei – die überträgt Google Drive in Sekunden zum anderen Rechner.';
export const FILE_NO_GUESS =
  'Google Drive wurde auf diesem Rechner nicht gefunden. Wähle den Ordner selbst – etwa „Meine Ablage/Wayfarer-Cloud“.';
export const FILE_SETUP_DONE = {
  title: 'Abgleich eingerichtet',
  body: 'Wayfarer schreibt nach Änderungen und beim Schließen in die Datei im Cloud-Ordner und holt, was der andere Rechner dort ablegt. Am anderen Rechner: Startbildschirm → „Kampagne aus Cloud-Ordner holen“.',
};
export const FILE_DISCONNECT_TEXT =
  'Wayfarer gleicht diesen Kampagnenordner dann nicht mehr ab. Die Kampagne bleibt hier, die Datei im Cloud-Ordner bleibt liegen; nichts wird gelöscht.';
export const FILE_PICTURES =
  'Bilder reisen mit: Sie liegen einzeln neben der Datei im Cloud-Ordner; kopiert wird nur, was fehlt.';
export const GITHUB_REPLACED =
  'Für diesen Ordner besteht noch ein Abgleich über GitHub. Er wird gelöst – danach gilt nur noch die Datei im Cloud-Ordner.';
export const FILE_FETCH_LEAD =
  'Wähle die Datei deiner Kampagne im Cloud-Ordner und dann einen neuen, leeren Ordner auf diesem Rechner. Wayfarer packt sie dort aus und gleicht danach von selbst ab.';
export const FILE_NONE_THERE =
  'In diesem Ordner liegt noch keine Kampagne. Richte den Abgleich zuerst am anderen Rechner ein (Einstellungen → Sichern und Abgleich).';

/**
 * Holen: Der Ordner für die Kampagne gehört auf die Festplatte – im Cloud-Ordner liegt nur die
 * eine Datei. Null, wenn er passt.
 */
export function localTargetProblem(dir: string): string | null {
  const service = cloudOf(dir);
  if (!service) return null;
  return `Dieser Ordner liegt in ${CLOUD_NAMES[service]}. Wähle einen Ordner auf der Festplatte, etwa „Dokumente/Wayfarer“ – im Cloud-Ordner liegt nur die eine Datei.`;
}

/** Nach dem Holen aus dem Cloud-Ordner. */
export const FILE_FETCHED = {
  title: 'Kampagne geholt.',
  body: 'Ab jetzt gleicht Wayfarer über die Datei im Cloud-Ordner ab. Bilder kommen im Hintergrund nach.',
};

/** Der Cloud-Ordner ist nicht erreichbar (Laufwerk nicht verbunden, kein Netz). */
export const FILE_OFFLINE_TEXT =
  'Der Cloud-Ordner ist gerade nicht erreichbar. Alles ist auf diesem Rechner gespeichert; Wayfarer versucht es von selbst wieder.';

/** Eine zweite Fassung: was „Einarbeiten“ tun wird. */
export function copyActionText(action: CopyAction): string {
  switch (action) {
    case 'nothing':
      return 'Sie enthält nichts Neues – „Einarbeiten“ legt sie nur beiseite.';
    case 'merge':
      return '„Einarbeiten“ übernimmt, was darin neu ist. Wo sie dem Stand hier widerspricht, gilt der Stand hier; ihre Fassung liegt dann unter „Beiseitegelegte Fassungen“.';
    case 'foreign':
      return 'Sie gehört zu einer anderen Kampagne und wird nicht eingearbeitet.';
    case 'newer':
      return 'Sie wurde mit einer neueren Wayfarer-Version gespeichert – erst Wayfarer aktualisieren.';
    case 'unreadable':
      return 'Sie ist noch nicht ganz da. Wayfarer sieht gleich wieder nach.';
  }
}

/** Nach „Einarbeiten“ oder „Verwerfen“. */
export const COPY_ASIDE_TEXT =
  'Sie liegt jetzt im Cloud-Ordner unter „Verworfene Kopien“. Gelöscht wird sie nie.';

/** Erst muss der gewöhnliche Abgleich ruhig durchgelaufen sein (kein offenes Feld, nichts offen). */
export const COPY_WAIT_TEXT =
  'Erst muss der gewöhnliche Abgleich durchlaufen – ein offenes Feld schließen oder oben nachsehen, was er braucht. Dann noch einmal „Einarbeiten“.';

/** Für die zweite Fassung kennt dieser Rechner keinen gemeinsamen Stand. */
export const COPY_NO_BASE_TEXT =
  'Für diese Fassung kennt dieser Rechner keinen gemeinsamen Stand mehr – Eintrag für Eintrag lässt sie sich hier nicht einarbeiten. Versuch es auf dem Rechner, der sie gespeichert hat, oder lege sie mit „Verwerfen“ beiseite.';

/** Was „Einarbeiten“ oder „Verwerfen“ ergab (`engine.settleCopy`). */
export interface CopySettled {
  /** `needsYou`: eingearbeitet, aber der Abgleich danach braucht dich. */
  done: 'merged' | 'aside' | 'needsYou';
  /** So viele Einträge blieben, wie sie hier waren (ihre Fassung liegt beiseite). */
  kept: number;
}

/** Die Meldung nach „Einarbeiten“ oder „Verwerfen“. */
export function copySettledText(result: CopySettled): { title: string; body: string } {
  if (result.done === 'aside') return { title: 'Beiseitegelegt', body: COPY_ASIDE_TEXT };
  const kept =
    result.kept === 0
      ? ''
      : result.kept === 1
        ? ' Ein Eintrag widersprach dem Stand hier: Er blieb, wie er war; die Fassung der Kopie liegt unter „Beiseitegelegte Fassungen“.'
        : ` ${result.kept} Einträge widersprachen dem Stand hier: Sie blieben, wie sie waren; die Fassungen der Kopie liegen unter „Beiseitegelegte Fassungen“.`;
  const after =
    result.done === 'needsYou'
      ? ' Der Abgleich danach braucht dich – sieh unter „Abgleich“ nach.'
      : '';
  return { title: 'Eingearbeitet', body: `${COPY_ASIDE_TEXT}${kept}${after}` };
}

/** Die Datei zeigt gerade einen älteren Stand als zuletzt gesehen (der Cloud-Dienst holt nach). */
export const FILE_BEHIND_TEXT =
  'Die Datei im Cloud-Ordner zeigt gerade einen älteren Stand als zuletzt. Wayfarer wartet und versucht es wieder.';

/**
 * Die Kampagne liegt direkt in einem Cloud-Ordner – das ist langsam. Hinweis in Leiste und
 * Einstellungen (wegklickbar), nie ein Dialog.
 */
export function cloudHomeText(service: string): { label: string; text: string } {
  return {
    label: `Liegt in ${service}`,
    text: `Die Kampagne liegt in ${service} – das ist langsam. Auf die Festplatte holen? Abgeglichen wird danach über eine einzige Datei im Cloud-Ordner.`,
  };
}

/** Nach dem Umzug aus einem Cloud-Ordner. */
export const OLD_FOLDER_STAYS =
  'Der alte Ordner in Google Drive bleibt liegen. Wenn auf beiden Rechnern alles läuft, kannst du ihn löschen.';
export const AFTER_MOVE_SETUP =
  'Danach: Einstellungen → Sichern und Abgleich → „Abgleich über einen Cloud-Ordner“. Am anderen Rechner holst du die Kampagne über den Startbildschirm („Kampagne aus Cloud-Ordner holen“).';
