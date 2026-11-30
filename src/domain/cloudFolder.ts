/**
 * Kampagnenordner in einer Cloud (Google Drive, Plan `docs/CLOUD-ORDNER.md`, Schritt C1): Jeder
 * Rechner führt oben im Kampagnenordner ein eigenes kleines Zeichen – `rechner-<kennung>.json` mit
 * Name des Rechners, Datenversion, offen seit, letztem Herzschlag und zuletzt gespeichert.
 *
 * Eine Datei je Rechner, damit sich nie zwei Rechner dieselbe Datei teilen (sonst legte das
 * Cloud-Laufwerk Konfliktkopien an). Das Zeichen ist nie Teil des Spielstands: Es passt nicht auf
 * das Muster des Abgleichs (`isSyncedPath`, kein Ordner davor), die Datenbank lädt es nicht und
 * meldet es nie als Ladeproblem, Sicherung und Testmodus nehmen nur den Spielstand, die
 * vollständige Kopie (`copy.rs`) lässt es aus – eine Kopie ist kein Rechner.
 *
 * Hier steht nur die Rechnung; Lesen und Schreiben in `data/cloudFolder.ts`.
 */

export const MACHINE_FORMAT = 'wayfarer-rechner';

/**
 * Die Kennung eines Rechners: a–z, 0–9, 6 bis 32 Zeichen (wie `valid_machine_id` in `config.rs`);
 * vergeben werden 12, zufällig beim ersten Start, dann fest.
 */
const MACHINE_ID = /^[a-z0-9]{6,32}$/;

/**
 * Ein Zeichen eines Rechners – auch Konfliktkopien davon („rechner-ab12 (1).json“) zählen dazu
 * und werden so nie als Teil des Spielstands gelesen. Groß und klein gelten gleich (macOS).
 */
const MACHINE_FILE = /^rechner-[^/\\]*\.json$/i;

/** Liegt unter diesem Pfad das Zeichen eines Rechners (oder eine Kopie davon)? */
export const isMachineFile = (path: string): boolean => MACHINE_FILE.test(path);

/** Gilt die Kennung als Kennung eines Rechners? */
export const isMachineId = (id: string): boolean => MACHINE_ID.test(id);

/** Der Pfad des Zeichens dieses Rechners. */
export function machinePath(id: string): string {
  if (!isMachineId(id)) throw new Error('Die Kennung des Rechners ist ungültig.');
  return `rechner-${id}.json`;
}

/** Die Kennung aus dem Pfad eines Zeichens; null bei Kopien und fremden Dateien. */
export function machineIdOfPath(path: string): string | null {
  const match = /^rechner-([a-z0-9]{6,32})\.json$/.exec(path);
  return match ? match[1]! : null;
}

/** Eine neue Kennung aus Zufallsbytes (je Byte ein Zeichen aus a–z, 0–9). */
export function newMachineId(bytes: ArrayLike<number>): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id = '';
  for (let index = 0; index < bytes.length && id.length < 12; index++)
    id += alphabet[bytes[index]! % alphabet.length];
  if (id.length < 12) throw new Error('Zu wenige Zufallsbytes für die Kennung des Rechners.');
  return id;
}

/** So heißt ein Rechner, bis der Spielleiter ihn umbenennt: am Mac „MacBook“, sonst „PC“. */
export function defaultMachineName(platform: string): string {
  return /mac|iphone|ipad/i.test(platform) ? 'MacBook' : 'PC';
}

/** Höchstens so viele Zeichen hat der Name eines Rechners. */
export const MACHINE_NAME_MAX = 40;

/** Der Name, wie er gespeichert wird – ohne Ränder und doppelte Leerzeichen; leer = Vorgabe. */
export function cleanMachineName(name: string | null | undefined): string | null {
  const cleaned = (name ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MACHINE_NAME_MAX)
    .trim();
  return cleaned || null;
}

/** Der Name, der gilt: der eigene, sonst die Vorgabe des Systems. */
export const machineNameOf = (own: string | null | undefined, platform: string): string =>
  cleanMachineName(own) ?? defaultMachineName(platform);

export interface MachineMark {
  format: typeof MACHINE_FORMAT;
  version: 1;
  /** Kennung des Rechners – dieselbe wie im Dateinamen. */
  id: string;
  /** Name des Rechners („PC“, „MacBook“ oder der eigene). */
  name: string;
  /** Mit dieser Datenversion (`DATA_VERSION`) arbeitet das Wayfarer dieses Rechners. */
  dataVersion: number;
  /** Seit wann Wayfarer auf diesem Rechner geöffnet ist (echte Zeit); null = geschlossen. */
  openSince: string | null;
  /** Letztes Lebenszeichen, solange es geöffnet ist (echte Zeit). */
  heartbeat: string | null;
  /** Wann dieser Rechner zuletzt etwas vom Spielstand gespeichert hat (echte Zeit). */
  savedAt: string | null;
  /**
   * Nur gelesen, nie geschrieben: wann die Datei zuletzt geändert wurde, nach der Uhr dieses
   * Rechners (ms seit 1970, `marksOf`). Geht die Uhr des anderen Rechners nach, zeigt das trotzdem,
   * dass er noch schlägt.
   */
  touchedMs?: number;
}

const isoOrNull = (value: unknown): string | null =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;

/** Liest ein Zeichen; null, wenn es fehlt, kaputt oder fremd ist. Unbekannte Felder fallen weg. */
export function readMachineMark(text: string | null | undefined): MachineMark | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (value.format !== MACHINE_FORMAT) return null;
  if (typeof value.id !== 'string' || !isMachineId(value.id)) return null;
  const dataVersion =
    typeof value.dataVersion === 'number' && Number.isInteger(value.dataVersion)
      ? value.dataVersion
      : 0;
  return {
    format: MACHINE_FORMAT,
    version: 1,
    id: value.id,
    name: cleanMachineName(typeof value.name === 'string' ? value.name : null) ?? 'Rechner',
    dataVersion,
    openSince: isoOrNull(value.openSince),
    heartbeat: isoOrNull(value.heartbeat),
    savedAt: isoOrNull(value.savedAt),
  };
}

/** Der Text der Datei – gleich aufgebaut, damit ein unverändertes Zeichen gleich bleibt. */
export function machineMarkText(mark: MachineMark): string {
  const { touchedMs: _touched, ...written } = mark;
  return `${JSON.stringify(written, null, 2)}\n`;
}

export interface MachineSelf {
  id: string;
  name: string;
  dataVersion: number;
}

/**
 * Beim Öffnen der Kampagne: offen seit jetzt. „Zuletzt gespeichert“ bleibt aus dem bisherigen
 * Zeichen dieses Rechners stehen.
 */
export function openedMark(
  previous: MachineMark | null,
  self: MachineSelf,
  now: string,
): MachineMark {
  return {
    format: MACHINE_FORMAT,
    version: 1,
    id: self.id,
    name: self.name,
    dataVersion: self.dataVersion,
    openSince: now,
    heartbeat: now,
    savedAt: previous && previous.id === self.id ? previous.savedAt : null,
  };
}

/** Ein Herzschlag, solange geöffnet. */
export const beatMark = (mark: MachineMark, now: string): MachineMark => ({
  ...mark,
  heartbeat: now,
});

/** Dieser Rechner hat gespeichert. */
export const savedMark = (mark: MachineMark, now: string): MachineMark => ({
  ...mark,
  savedAt: now,
  heartbeat: mark.openSince ? now : mark.heartbeat,
});

/** Beim Schließen: nicht mehr offen. */
export const closedMark = (mark: MachineMark, now: string): MachineMark => ({
  ...mark,
  openSince: null,
  heartbeat: now,
});

/** Neuer Name (Einstellungen): steht gleich im Zeichen. */
export const renamedMark = (mark: MachineMark, name: string): MachineMark => ({ ...mark, name });

/** So oft schlägt das Herz, solange Wayfarer geöffnet ist. */
export const HEARTBEAT_MS = 60_000;

/** So lange nach dem Speichern wartet das Zeichen, bevor es „zuletzt gespeichert“ schreibt. */
export const SAVED_DELAY_MS = 5_000;

// ── Schritt C2: Beim Öffnen und währenddessen ───────────────────────────────

/**
 * So lange nach seinem letzten Herzschlag gilt ein anderer Rechner noch als offen. Großzügig: Ein
 * verdecktes oder minimiertes Fenster drosselt seine Zeitgeber (am Mac stark), dann kommt der
 * Herzschlag seltener als jede Minute.
 */
export const OPEN_FRESH_MS = 10 * 60_000;

/** Ein Herzschlag, der weiter als einen Tag in der Zukunft liegt, ist eine falsch gehende Uhr. */
const FUTURE_SLACK_MS = 24 * 60 * 60_000;

/**
 * Die Zeichen aus den Dateien oben im Ordner – nur die echten (Kennung im Dateinamen = Kennung im
 * Zeichen), keine Kopien. Je Rechner eines.
 */
export function marksOf(
  files: readonly { path: string; content: string; modifiedMs?: number }[],
): MachineMark[] {
  const byId = new Map<string, MachineMark>();
  for (const file of files) {
    const id = machineIdOfPath(file.path);
    if (!id) continue;
    const mark = readMachineMark(file.content);
    if (!mark || mark.id !== id) continue;
    const touched = file.modifiedMs;
    byId.set(
      id,
      typeof touched === 'number' && Number.isFinite(touched)
        ? { ...mark, touchedMs: touched }
        : mark,
    );
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

const isFresh = (at: number, now: number): boolean => {
  const age = now - at;
  return age < OPEN_FRESH_MS && age > -FUTURE_SLACK_MS;
};

/**
 * Ist Wayfarer auf dem Rechner dieses Zeichens gerade offen? Ja, wenn er sich nicht abgemeldet
 * hat und sein Herzschlag frisch ist – nach seiner Uhr oder nach der Änderungszeit der Datei auf
 * diesem Rechner (`touchedMs`). So gilt ein Rechner, dessen Uhr nachgeht, trotzdem als offen.
 */
export function isOpenNow(mark: MachineMark, now: number): boolean {
  if (!mark.openSince || !mark.heartbeat) return false;
  if (isFresh(Date.parse(mark.heartbeat), now)) return true;
  return mark.touchedMs !== undefined && isFresh(mark.touchedMs, now);
}

const timeOf = (iso: string | null): number => (iso ? Date.parse(iso) : Number.NEGATIVE_INFINITY);

/** Was die Zeichen im Ordner sagen – aus Sicht dieses Rechners. */
export interface FolderNews {
  /** Andere Rechner, auf denen Wayfarer gerade offen ist. */
  openElsewhere: MachineMark[];
  /** Ein anderer Rechner hat mit einer neueren Datenversion gearbeitet (die neueste zuerst). */
  newerElsewhere: MachineMark | null;
  /** Wer zuletzt gespeichert hat – `self`, wenn es dieser Rechner war. */
  lastSave: { mark: MachineMark; self: boolean } | null;
  /**
   * Abgleich über eine Datei im Cloud-Ordner: Wayfarer führt zusammen, was zwei Rechner ändern,
   * und meldet Widersprüche – ein offener anderer Rechner ist dann nur ein ruhiger Hinweis.
   */
  merges: boolean;
}

export function folderNews(
  marks: readonly MachineMark[],
  self: { id: string; dataVersion: number },
  now: number,
  merges = false,
): FolderNews {
  const others = marks.filter((mark) => mark.id !== self.id);
  const openElsewhere = others.filter((mark) => isOpenNow(mark, now));
  const newer = others
    .filter((mark) => mark.dataVersion > self.dataVersion)
    .sort((a, b) => b.dataVersion - a.dataVersion || timeOf(b.savedAt) - timeOf(a.savedAt));
  let lastSave: FolderNews['lastSave'] = null;
  for (const mark of marks) {
    if (!mark.savedAt || Number.isNaN(Date.parse(mark.savedAt))) continue;
    if (!lastSave || timeOf(mark.savedAt) > timeOf(lastSave.mark.savedAt))
      lastSave = { mark, self: mark.id === self.id };
  }
  return { openElsewhere, newerElsewhere: newer[0] ?? null, lastSave, merges };
}

/** Nichts Besonderes im Ordner. */
export const QUIET_NEWS: FolderNews = {
  openElsewhere: [],
  newerElsewhere: null,
  lastSave: null,
  merges: false,
};

/**
 * Darf dieser Rechner den Ordner öffnen? Eine neuere Datenversion woanders hält an (das ältere
 * Wayfarer schriebe neue Angaben beim Speichern weg); ein offener anderer Rechner ist nur eine
 * Frage – „Trotzdem öffnen“ geht immer.
 */
export type OpeningVerdict =
  { kind: 'open' } | { kind: 'newer'; by: MachineMark } | { kind: 'busy'; by: MachineMark[] };

export function openingVerdict(news: FolderNews): OpeningVerdict {
  if (news.newerElsewhere) return { kind: 'newer', by: news.newerElsewhere };
  if (news.openElsewhere.length) return { kind: 'busy', by: news.openElsewhere };
  return { kind: 'open' };
}

/**
 * Ordnerwechsel in den Einstellungen: Ein Satz, wenn nicht gewechselt wird (dort wurde mit einer
 * neueren Version gearbeitet), sonst null. Ist dort nur ein anderer Rechner offen, wird gewechselt
 * – die Frage stellt danach der Startbildschirm, wie bei jedem Öffnen.
 */
export function switchVerdict(news: FolderNews): string | null {
  const verdict = openingVerdict(news);
  return verdict.kind === 'newer' ? newerText(verdict.by) : null;
}

// ── In Worten ───────────────────────────────────────────────────────────────

const two = (n: number) => String(n).padStart(2, '0');
const clockOf = (date: Date) => `${two(date.getHours())}:${two(date.getMinutes())}`;
const dayStart = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** Wie weit der Tag zurückliegt: 0 = heute, 1 = gestern (in der Ortszeit dieses Rechners). */
function daysBack(then: Date, now: Date): number {
  return Math.round((dayStart(now) - dayStart(then)) / 86_400_000);
}

const dayOf = (then: Date, now: Date) =>
  then.getFullYear() === now.getFullYear()
    ? `${then.getDate()}. ${then.getMonth() + 1}.`
    : `${then.getDate()}. ${then.getMonth() + 1}. ${then.getFullYear()}`;

/** „heute 23:14“, „gestern 8:05“, „am 27. 11. um 23:14“. */
export function whenWords(iso: string, now: Date): string {
  const then = new Date(iso);
  const back = daysBack(then, now);
  if (back === 0) return `heute ${clockOf(then)}`;
  if (back === 1) return `gestern ${clockOf(then)}`;
  return `am ${dayOf(then, now)} um ${clockOf(then)}`;
}

/** „seit 20:14“, „seit gestern 20:14“, „seit dem 27. 11., 20:14“. */
export function sinceWords(iso: string, now: Date): string {
  const then = new Date(iso);
  const back = daysBack(then, now);
  if (back === 0) return `seit ${clockOf(then)}`;
  if (back === 1) return `seit gestern ${clockOf(then)}`;
  return `seit dem ${dayOf(then, now)}, ${clockOf(then)}`;
}

/** „dem MacBook“, „dem MacBook und dem PC“. */
const onWhich = (marks: readonly MachineMark[]): string => {
  const names = marks.map((mark) => `dem ${mark.name}`);
  return names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}`;
};

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Beim Öffnen: Woanders wurde mit einer neueren Version gearbeitet. */
export function newerText(by: MachineMark): string {
  const did = by.savedAt ? 'gespeichert' : 'gearbeitet';
  return `Auf dem ${by.name} wurde mit einer neueren Wayfarer-Version ${did} – bitte erst Wayfarer aktualisieren.`;
}

/**
 * Während des Arbeitens: Woanders wurde mit einer neueren Version gearbeitet. Dieses Wayfarer
 * speichert dann nichts mehr (`CampaignDb.holdSaving`) – es kennt die neuen Angaben nicht und
 * schriebe sie weg. Der Satz steht dort, wo sonst „Nicht gespeichert“ steht.
 */
export function holdSavingText(by: MachineMark): string {
  return `Nicht gespeichert: Auf dem ${by.name} wurde mit einer neueren Wayfarer-Version gearbeitet. Aktualisiere Wayfarer hier – bis dahin speichert es nichts, damit dort keine neuen Angaben verloren gehen.`;
}

/** Was ein Abgleich über eine Datei mit Änderungen an zwei Rechnern tut – in Worten. */
const MERGE_WORDS =
  'Was ihr an beiden Rechnern ändert, führt Wayfarer zusammen; passt etwas nicht zusammen, zeigt es dir das zum Entscheiden.';

/**
 * Beim Öffnen: Woanders ist Wayfarer noch offen. Beim Abgleich über eine Datei (`merges`) nur ein
 * ruhiger Hinweis – das Zeichen kann auch nur stehen geblieben sein, weil Wayfarer dort ohne
 * erreichbaren Cloud-Ordner geschlossen wurde.
 */
export function busyText(by: readonly MachineMark[], now: Date, merges = false): string {
  const since =
    by.length === 1 && by[0]!.openSince ? ` (${sinceWords(by[0]!.openSince, now)})` : '';
  const where = capital(`auf ${onWhich(by)}`);
  if (merges)
    return `${where} ist Wayfarer vielleicht noch geöffnet${since} – oder es wurde dort geschlossen, als der Cloud-Ordner nicht erreichbar war. Du kannst trotzdem hier arbeiten: ${MERGE_WORDS}`;
  return `${where} ist Wayfarer noch geöffnet${since}. Schließ es dort, sonst überschreibt ihr euch gegenseitig.`;
}

/** „Zuletzt gespeichert auf dem PC, heute 23:14“ – null, wenn noch niemand gespeichert hat. */
export function lastSaveText(news: FolderNews, now: Date): string | null {
  const last = news.lastSave;
  if (!last?.mark.savedAt) return null;
  const where = last.self ? `hier auf dem ${last.mark.name}` : `auf dem ${last.mark.name}`;
  return `Zuletzt gespeichert ${where}, ${whenWords(last.mark.savedAt, now)}`;
}

/** Das ruhige Zeichen in der Leiste, solange Wayfarer offen ist – null, wenn nichts zu sagen ist. */
export function machineSign(news: FolderNews, now: Date): { label: string; detail: string } | null {
  if (news.newerElsewhere) {
    const by = news.newerElsewhere;
    return {
      label: `Neuere Version auf dem ${by.name}`,
      detail: `Auf dem ${by.name} wurde mit einer neueren Wayfarer-Version gearbeitet. Bis du Wayfarer hier aktualisiert hast, speichert es hier nichts mehr – sonst gingen dort neue Angaben verloren.`,
    };
  }
  if (news.openElsewhere.length) {
    const by = news.openElsewhere;
    const since =
      by.length === 1 && by[0]!.openSince ? ` (${sinceWords(by[0]!.openSince, now)})` : '';
    const where = capital(`auf ${onWhich(by)}`);
    return {
      label: `Auch auf ${onWhich(by)} geöffnet`,
      detail: news.merges
        ? `${where} ist Wayfarer gerade auch geöffnet${since}. ${MERGE_WORDS}`
        : `${where} ist Wayfarer gerade auch geöffnet${since}. Arbeite nur an einem Rechner, sonst überschreibt ihr euch gegenseitig.`,
    };
  }
  return null;
}

// ── In welcher Cloud liegt der Ordner? (Schritt C3) ───────────────────────────

/** Die Cloud-Laufwerke, die Wayfarer am Pfad erkennt. */
export type CloudService = 'googleDrive' | 'oneDrive' | 'iCloud' | 'dropbox';

/** So heißen sie sichtbar. */
export const CLOUD_NAMES: Record<CloudService, string> = {
  googleDrive: 'Google Drive',
  oneDrive: 'OneDrive',
  iCloud: 'iCloud Drive',
  dropbox: 'Dropbox',
};

/**
 * Woran ein Teil des Pfades eine Cloud verrät – ohne Groß und klein, je Ordnername. Google Drive
 * für Desktop zeigt am PC ein eigenes Laufwerk („G:\Meine Ablage“, „G:\My Drive“, geteilte
 * Ablagen), spiegelt sonst nach „…\Meine Ablage“ oder (früher) „…\Google Drive“, am Mac unter
 * „Library/CloudStorage/GoogleDrive-<konto>“ oder (früher) „/Volumes/GoogleDrive“. Ordner, die
 * über eine Verknüpfung aus „Für mich freigegeben“ geöffnet werden, liegen am PC unter
 * „G:\.shortcut-targets-by-id\<kennung>\…“.
 */
const CLOUD_SEGMENTS: readonly { service: CloudService; test: RegExp }[] = [
  {
    service: 'googleDrive',
    test: /^(meine ablage|my drive|mein laufwerk|geteilte ablagen|shared drives|für mich freigegeben|shared with me|\.shortcut-targets-by-id|google ?drive|googledrive-.+|google drive-.+)$/i,
  },
  { service: 'oneDrive', test: /^(onedrive|onedrive[ -].+)$/i },
  { service: 'iCloud', test: /^(icloud ?drive|icloud~.+|com~apple~clouddocs)$/i },
  { service: 'dropbox', test: /^(dropbox|dropbox[ -].+|dropbox \(.+\))$/i },
];

/**
 * In welcher Cloud der Ordner liegt (Pfad unter Windows oder am Mac) – null, wenn in keiner, die
 * Wayfarer kennt. Dort hält der Dienst die Rechner gleich; der GitHub-Abgleich ruht dann.
 */
export function cloudOf(path: string | null | undefined): CloudService | null {
  if (!path) return null;
  const parts = path.split(/[\\/]+/).filter(Boolean);
  // Am Mac: alles unter „Library/CloudStorage“ und „Library/Mobile Documents“ ist eine Cloud.
  for (let index = 0; index < parts.length - 1; index++) {
    if (parts[index]!.toLowerCase() !== 'library') continue;
    const next = parts[index + 1]!.toLowerCase();
    if (next === 'mobile documents') return 'iCloud';
    if (next === 'cloudstorage') {
      const provider = (parts[index + 2] ?? '').toLowerCase();
      if (provider.startsWith('googledrive')) return 'googleDrive';
      if (provider.startsWith('onedrive')) return 'oneDrive';
      if (provider.startsWith('dropbox')) return 'dropbox';
      if (provider.startsWith('icloud')) return 'iCloud';
    }
  }
  for (const part of parts)
    for (const { service, test } of CLOUD_SEGMENTS) if (test.test(part.trim())) return service;
  return null;
}
