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
export const machineMarkText = (mark: MachineMark): string => `${JSON.stringify(mark, null, 2)}\n`;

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
