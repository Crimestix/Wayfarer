/**
 * Der einzige Weg, einen Kampagnenordner zu öffnen. Liegt dort ein Merkzettel eines
 * unterbrochenen Abgleichs (`.abgleich/anwenden.json`), bringt die Rust-Seite ihn zuerst zu
 * Ende (`sync_recover`, ohne Netz) – erst danach entsteht die Datenbank. Bleibt danach noch ein
 * Merkzettel liegen (eine Datei fehlt und muss mit Netz nachgeholt werden), öffnet Wayfarer
 * nicht still den halben Stand, sondern meldet `SyncInterruptedError`.
 *
 * Davor ein Blick auf die Zeichen der Rechner im Ordner (`domain/cloudFolder.ts`, Schritt C2):
 * Hat ein anderer Rechner mit einer neueren Datenversion gearbeitet, öffnet Wayfarer nicht
 * (`NewerElsewhereError`); ist Wayfarer dort noch offen, fragt es erst (`OpenElsewhereError`) –
 * „Trotzdem öffnen“ (`despiteOpen`) geht immer.
 */
import {
  busyText,
  lastSaveText,
  newerText,
  openingVerdict,
  type FolderNews,
  type MachineMark,
} from '../domain/cloudFolder';
import { lookAtFolder, machineIdentity, marksOfFolder } from './cloudFolder';
import { CampaignDb, CampaignMissingError } from './db';
import {
  FolderStore,
  getConfig,
  setConfig,
  syncRecover,
  syncState,
  toSyncFailure,
} from './platform';
import { DATA_VERSION } from '../domain/schema';

/** Auf einem anderen Rechner wurde mit einer neueren Wayfarer-Version gearbeitet. */
export class NewerElsewhereError extends Error {
  constructor(
    readonly by: MachineMark,
    readonly news: FolderNews,
  ) {
    super(newerText(by));
  }
}

/** Auf einem anderen Rechner ist Wayfarer noch geöffnet. */
export class OpenElsewhereError extends Error {
  constructor(
    readonly by: MachineMark[],
    readonly news: FolderNews,
    now: Date = new Date(),
  ) {
    super(busyText(by, now, news.merges));
  }
}

/** Was der Startbildschirm zeigt, wenn das Öffnen angehalten hat. */
export interface HeldOpen {
  dir: string;
  /** `newer`: erst aktualisieren; `busy`: Frage mit „Trotzdem öffnen“. */
  reason: 'newer' | 'busy';
  text: string;
  /** „Zuletzt gespeichert auf dem PC, heute 23:14“ – null, wenn es nichts zu sagen gibt. */
  saved: string | null;
}

/** Hat das Öffnen wegen eines anderen Rechners angehalten? Sonst null. */
export function heldOpen(dir: string, error: unknown, now: Date = new Date()): HeldOpen | null {
  if (error instanceof NewerElsewhereError)
    return { dir, reason: 'newer', text: error.message, saved: lastSaveText(error.news, now) };
  if (error instanceof OpenElsewhereError)
    return { dir, reason: 'busy', text: error.message, saved: lastSaveText(error.news, now) };
  return null;
}

export interface OpenOptions {
  /** „Trotzdem öffnen“: Ein anderer Rechner, der noch offen ist, hält nicht an. */
  despiteOpen?: boolean;
}

/** Ein Abgleich wurde unterbrochen; „Fortsetzen“ (mit Netz) bringt ihn zu Ende. */
export class SyncInterruptedError extends Error {
  constructor(
    readonly left: { path: string; sha: string }[],
    detail?: string,
  ) {
    super(
      detail
        ? `Ein Abgleich wurde unterbrochen. „Fortsetzen“ bringt ihn zu Ende. (${detail})`
        : 'Ein Abgleich wurde unterbrochen. „Fortsetzen“ bringt ihn zu Ende.',
    );
  }
}

export interface OpenDeps {
  recover: (root: string) => Promise<{ finished: number; left: { path: string; sha: string }[] }>;
  open: (root: string) => Promise<CampaignDb>;
  /** Was die Zeichen der Rechner im Ordner sagen; fehlt (Probe, Tests) = nichts. */
  look?: (root: string) => Promise<FolderNews>;
  /** So lange wird auf die Zeichen gewartet (ms); Vorgabe `LOOK_LIMIT_MS`. */
  lookLimitMs?: number;
}

/**
 * Höchstens so lange wartet das Öffnen auf die Zeichen der Rechner. Sie liegen bei einer
 * Verbindung über die Datei im Cloud-Ordner – ist eine Datei dort noch nicht heruntergeladen
 * oder fehlt das Netz, öffnet Wayfarer ohne sie, statt zu hängen.
 */
export const LOOK_LIMIT_MS = 8000;

/** Die Zeichen mit Zeitgrenze; null = nichts zu sagen (zu langsam oder unlesbar). */
function lookWithin(look: Promise<FolderNews>, ms: number): Promise<FolderNews | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    look.then(
      (news) => {
        clearTimeout(timer);
        resolve(news);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

const desktop: OpenDeps = {
  // Beim Abgleich über eine Datei liegen die Zeichen neben ihr im Cloud-Ordner.
  look: (root) =>
    lookAtFolder(
      marksOfFolder(
        new FolderStore(root),
        syncState(root, DATA_VERSION).then((st) => st.link),
      ),
      machineIdentity({ get: getConfig, set: setConfig }),
    ),
  recover: syncRecover,
  open: (root) => CampaignDb.open(new FolderStore(root)),
};

export async function openCampaign(
  dir: string,
  deps: OpenDeps = desktop,
  options: OpenOptions = {},
): Promise<CampaignDb> {
  if (deps.look) {
    const news = await lookWithin(
      Promise.resolve().then(() => deps.look!(dir)),
      deps.lookLimitMs ?? LOOK_LIMIT_MS,
    );
    const verdict = news ? openingVerdict(news) : { kind: 'open' as const };
    if (verdict.kind === 'newer') throw new NewerElsewhereError(verdict.by, news!);
    if (verdict.kind === 'busy' && !options.despiteOpen)
      throw new OpenElsewhereError(verdict.by, news!);
  }
  let left: { path: string; sha: string }[];
  try {
    ({ left } = await deps.recover(dir));
  } catch (error) {
    const failure = toSyncFailure(error);
    // Ein Ordner, der gar nicht erreichbar ist, meldet das Öffnen selbst verständlicher.
    if (failure.kind === 'input') return deps.open(dir);
    throw new SyncInterruptedError([], failure.message);
  }
  if (left.length) throw new SyncInterruptedError(left);
  return deps.open(dir);
}

/**
 * Warum der Start den zuletzt verwendeten Ordner nicht geöffnet hat – für den Startbildschirm.
 * Ein anderer Rechner (neuere Version, noch offen) und ein unterbrochener Abgleich sind kein
 * Fehler: Dort steht kein „ließ sich nicht öffnen“, sondern der passende Weg weiter.
 */
export type NotOpened =
  { kind: 'interrupted' } | { kind: 'held'; held: HeldOpen } | { kind: 'failed'; text: string };

export function whyNotOpened(dir: string, error: unknown, now: Date = new Date()): NotOpened {
  if (error instanceof SyncInterruptedError) return { kind: 'interrupted' };
  const held = heldOpen(dir, error, now);
  if (held) return { kind: 'held', held };
  return {
    kind: 'failed',
    text:
      error instanceof CampaignMissingError
        ? `Im zuletzt verwendeten Ordner (${dir}) liegt keine Kampagne mehr.`
        : `Die Kampagne in ${dir} ließ sich nicht öffnen: ${error instanceof Error ? error.message : String(error)}`,
  };
}

/**
 * „Trotzdem öffnen“ im Startbildschirm: öffnet den angehaltenen Ordner, obwohl ein anderer Rechner
 * noch offen ist. Hält es erneut an (inzwischen eine neuere Version dort), steht das im Ergebnis;
 * andere Fehler kommen als Fehler an.
 */
export type DespiteResult =
  { kind: 'opened'; db: CampaignDb } | { kind: 'held'; held: HeldOpen } | { kind: 'interrupted' };

export async function openDespite(
  held: HeldOpen,
  open: (dir: string, options: OpenOptions) => Promise<CampaignDb>,
  now: Date = new Date(),
): Promise<DespiteResult> {
  try {
    return { kind: 'opened', db: await open(held.dir, { despiteOpen: true }) };
  } catch (error) {
    const again = heldOpen(held.dir, error, now);
    if (again) return { kind: 'held', held: again };
    if (error instanceof SyncInterruptedError) return { kind: 'interrupted' };
    throw error;
  }
}
