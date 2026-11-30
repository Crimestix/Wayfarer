/**
 * Das Zeichen dieses Rechners im Kampagnenordner (Rechnung in `domain/cloudFolder.ts`, Plan
 * `docs/CLOUD-ORDNER.md`, Schritt C1): beim Öffnen „offen seit“, etwa jede Minute ein Herzschlag,
 * nach dem Speichern „zuletzt gespeichert“, beim Schließen „nicht mehr offen“.
 *
 * - Kennung und Name dieses Rechners stehen in der Konfiguration dieses Rechners (`config.json`
 *   der App), nie im Spielstand. Die Kennung entsteht beim ersten Mal und bleibt dann.
 * - Das Zeichen schreibt nur dieser Rechner – so legt ein Cloud-Laufwerk nie Konfliktkopien an.
 * - Es stört nie: Lässt es sich nicht schreiben, geht alles weiter wie bisher.
 */
import { useSyncExternalStore } from 'react';
import {
  HEARTBEAT_MS,
  QUIET_NEWS,
  folderNews,
  marksOf,
  type FolderNews,
  SAVED_DELAY_MS,
  beatMark,
  cleanMachineName,
  closedMark,
  holdSavingText,
  machineMarkText,
  machineNameOf,
  machinePath,
  newMachineId,
  openedMark,
  readMachineMark,
  renamedMark,
  savedMark,
  type MachineMark,
  type MachineSelf,
} from '../domain/cloudFolder';
import { machinesDirOf } from '../domain/cloudFile';
import { DATA_VERSION } from '../domain/schema';
import { FolderStore, inConfigStep, type ConfigPort } from './platform';
import type { CampaignStore } from './store';

/**
 * Wo die Zeichen der Rechner liegen: oben im Kampagnenordner oder – beim Abgleich über eine
 * Datei im Cloud-Ordner – in `<Kampagne>.rechner/` neben der Datei (`cloudMarkStore`).
 */
export type MarkStore = Pick<CampaignStore, 'read' | 'write' | 'readMarks'> & {
  /**
   * Liegen die Zeichen neben der Datei im Cloud-Ordner (Abgleich über eine Datei)? Dann führt
   * Wayfarer zusammen, was zwei Rechner ändern – ein offener anderer Rechner ist nur ein Hinweis.
   */
  merges?: () => Promise<boolean>;
};

/**
 * Abgleich über eine Datei (`docs/ABGLEICH-EINE-DATEI.md`): Die Zeichen wandern aus dem
 * Kampagnenordner in den Ordner `<Kampagne>.rechner/` neben der Datei. Den Ordner legt das erste
 * Schreiben der Datei an; bis dahin lässt sich kein Zeichen schreiben (es stört nie).
 */
export function cloudMarkStore(file: string): MarkStore {
  const folder = new FolderStore(machinesDirOf(file));
  return {
    read: (path) => folder.read(path),
    write: (path, content) => folder.write(path, content),
    readMarks: () => folder.readMarks(),
    merges: async () => true,
  };
}

/**
 * Wo die Zeichen für diesen Kampagnenordner liegen – erst bekannt, wenn die Verbindung gelesen
 * ist (`where`): beim Abgleich über eine Datei neben ihr, sonst im Ordner selbst. Bis dahin
 * wartet jeder Zugriff; lässt sich nichts lesen, gilt der Ordner.
 */
export function laterMarkStore(where: Promise<MarkStore>): MarkStore {
  return {
    read: async (path) => (await where).read(path),
    write: async (path, content) => (await where).write(path, content),
    readMarks: async () => {
      const store = await where;
      return store.readMarks ? store.readMarks() : [];
    },
    merges: async () => {
      const store = await where;
      return store.merges ? store.merges() : false;
    },
  };
}

/** Die Zeichen des Ordners `root` – nach seiner Verbindung (`link.file` beim Boten Datei). */
export function marksOfFolder(
  root: MarkStore,
  link: Promise<{ kind?: string; file?: string } | null>,
): MarkStore {
  return laterMarkStore(
    link.then(
      (l) => (l?.kind === 'datei' && l.file ? cloudMarkStore(l.file) : root),
      () => root,
    ),
  );
}

export type { ConfigPort };

/** Woran man das System erkennt („Macintosh“ → „MacBook“). */
export const platformText = (): string =>
  typeof navigator === 'undefined' ? '' : `${navigator.userAgent} ${navigator.platform ?? ''}`;

const randomBytes = (): Uint8Array => crypto.getRandomValues(new Uint8Array(16));

export interface MachineIdentity {
  id: string;
  /** Der Name, der gilt (eigener oder Vorgabe). */
  name: string;
  /** Der eigene Name – null, solange die Vorgabe gilt. */
  ownName: string | null;
}

/** Kennung und Name dieses Rechners; die Kennung wird beim ersten Mal vergeben und gemerkt. */
export async function machineIdentity(
  port: ConfigPort,
  platform: string = platformText(),
  random: () => ArrayLike<number> = randomBytes,
): Promise<MachineIdentity> {
  // Lesen und Schreiben als ein Schritt: Sonst schriebe eine gleichzeitig gemerkte Adresse
  // die eben vergebene Kennung wieder weg (oder umgekehrt).
  return inConfigStep(async () => {
    const config = await port.get();
    let id = config.machineId ?? null;
    if (!id) {
      id = newMachineId(random());
      await port.set({
        campaignDir: config.campaignDir,
        lastRoute: config.lastRoute,
        machineId: id,
      });
    }
    const ownName = cleanMachineName(config.machineName);
    return { id, name: machineNameOf(ownName, platform), ownName };
  });
}

/** Benennt diesen Rechner (Einstellungen); leer = wieder die Vorgabe. Gibt den Namen zurück, der gilt. */
export async function renameMachine(
  port: ConfigPort,
  name: string,
  platform: string = platformText(),
): Promise<string> {
  const own = cleanMachineName(name);
  await inConfigStep(async () => {
    const config = await port.get();
    await port.set({
      campaignDir: config.campaignDir,
      lastRoute: config.lastRoute,
      machineName: own ?? '',
    });
  });
  const shown = machineNameOf(own, platform);
  active?.rename(shown);
  return shown;
}

/** Uhr und Zeitgeber – in Tests von Hand gestellt. */
export interface MarkerClock {
  now(): string;
  every(ms: number, fn: () => void): () => void;
  after(ms: number, fn: () => void): () => void;
}

const realClock: MarkerClock = {
  now: () => new Date().toISOString(),
  every: (ms, fn) => {
    const handle = setInterval(fn, ms);
    return () => clearInterval(handle);
  },
  after: (ms, fn) => {
    const handle = setTimeout(fn, ms);
    return () => clearTimeout(handle);
  },
};

/** Das Zeichen eines geöffneten Kampagnenordners. */
export class MachineMarker {
  private mark: MachineMark;
  private queue: Promise<void> = Promise.resolve();
  private stopBeat: () => void;
  private stopSaved: (() => void) | null = null;
  private stopped = false;
  private seen: FolderNews = QUIET_NEWS;
  /** Wer hören will, was die anderen Rechner tun (`markMachine` → `useFolderNews`). */
  onNews: ((news: FolderNews) => void) | null = null;

  private constructor(
    private store: MarkStore,
    private readonly path: string,
    mark: MachineMark,
    private readonly clock: MarkerClock,
  ) {
    this.mark = mark;
    this.stopBeat = clock.every(HEARTBEAT_MS, () => this.beat());
  }

  /** Beim Öffnen: liest das bisherige Zeichen dieses Rechners und schreibt „offen seit jetzt“. */
  static async start(
    store: MarkStore,
    self: MachineSelf,
    clock: MarkerClock = realClock,
  ): Promise<MachineMarker> {
    const path = machinePath(self.id);
    let previous: MachineMark | null = null;
    try {
      previous = readMachineMark(await store.read(path));
    } catch {
      previous = null;
    }
    const marker = new MachineMarker(store, path, openedMark(previous, self, clock.now()), clock);
    marker.write();
    await marker.settled();
    await marker.look();
    return marker;
  }

  /** Das Zeichen, wie es gerade gilt. */
  current(): MachineMark {
    return this.mark;
  }

  /** Dieser Rechner hat gespeichert – geschrieben wird kurz danach, nicht bei jedem Speichern. */
  noteSaved(): void {
    if (this.stopped) return;
    this.mark = savedMark(this.mark, this.clock.now());
    if (this.stopSaved) return;
    this.stopSaved = this.clock.after(SAVED_DELAY_MS, () => {
      this.stopSaved = null;
      this.write();
      void this.settled().then(() => this.look());
    });
  }

  /**
   * Gleich einen Herzschlag schreiben – wenn das Fenster wieder nach vorn kommt. Ein verdecktes
   * oder minimiertes Fenster drosselt seine Zeitgeber (am Mac stark), dann bliebe er sonst aus.
   */
  beat(): void {
    if (this.stopped) return;
    this.update(beatMark(this.mark, this.clock.now()));
    // Mit jedem Herzschlag ein Blick auf die anderen Rechner – auf einem Cloud-Laufwerk verpasst
    // die Dateiüberwachung manches, der Takt nicht.
    void this.settled().then(() => this.look());
  }

  /** Was die Zeichen der anderen Rechner gerade sagen. */
  news(): FolderNews {
    return this.seen;
  }

  /** Liest die Zeichen im Ordner und meldet, was sie sagen (`useFolderNews`). */
  async look(): Promise<FolderNews> {
    if (this.stopped) return this.seen;
    const marks = await readMachineMarks(this.store);
    const merges = await mergesOf(this.store);
    // Das eigene Zeichen gilt, wie es hier steht – nicht, wie es zuletzt auf der Platte lag.
    const others = marks.filter((mark) => mark.id !== this.mark.id);
    const next = folderNews(
      [...others, this.mark],
      { id: this.mark.id, dataVersion: this.mark.dataVersion },
      Date.parse(this.clock.now()),
      merges,
    );
    if (this.stopped) return this.seen;
    this.seen = next;
    this.onNews?.(next);
    return next;
  }

  /**
   * Das Zeichen zieht um (Abgleich über eine Datei eben eingerichtet): ab jetzt neben der Datei im
   * Cloud-Ordner; das alte dieses Rechners im Kampagnenordner verschwindet. Fremde bleiben.
   */
  async moveTo(store: MarkStore, leave?: RemovableStore): Promise<void> {
    if (this.stopped) return;
    this.store = store;
    this.write();
    await this.settled();
    if (leave) await dropOwnMark(leave, this.mark.id);
    await this.look();
  }

  rename(name: string): void {
    if (this.stopped || name === this.mark.name) return;
    this.update(renamedMark(this.mark, name));
  }

  /** Beim Schließen: „nicht mehr offen“ (mit dem letzten Speichern). */
  async stop(): Promise<void> {
    if (this.stopped) return this.settled();
    this.stopped = true;
    this.stopBeat();
    this.stopSaved?.();
    this.stopSaved = null;
    this.mark = closedMark(this.mark, this.clock.now());
    this.write();
    await this.settled();
  }

  /** Wartet, bis alles Begonnene geschrieben ist. */
  settled(): Promise<void> {
    return this.queue;
  }

  private update(next: MachineMark) {
    if (this.stopped) return;
    this.mark = next;
    this.write();
  }

  private write() {
    const text = machineMarkText(this.mark);
    // Nacheinander, damit nie ein älteres Zeichen ein jüngeres überholt; Fehler stören nie.
    this.queue = this.queue.then(() => this.store.write(this.path, text)).catch(() => undefined);
  }
}

/** Ein Ordner, aus dem sich das eigene alte Zeichen entfernen lässt. */
export type RemovableStore = Pick<CampaignStore, 'remove'>;

const mergesOf = async (store: MarkStore): Promise<boolean> => {
  try {
    return store.merges ? await store.merges() : false;
  } catch {
    return false;
  }
};

/**
 * Entfernt das Zeichen dieses Rechners (`rechner-<kennung>.json`) aus dem Kampagnenordner – nur
 * das eigene, nie das eines anderen Rechners. Stört nie: Fehler werden geschluckt.
 */
export async function dropOwnMark(root: RemovableStore, id: string): Promise<void> {
  try {
    await root.remove(machinePath(id));
  } catch {
    // Bleibt es liegen, schadet es nicht: Beim Abgleich über eine Datei wird es nicht gelesen.
  }
}

/** Speicherstand der Datenbank, wie ihn das Zeichen braucht (`CampaignDb`). */
export interface SavingDb {
  readonly store: CampaignStore;
  getStatus(): string;
  subscribeStatus(listener: () => void): () => void;
  /** Hält das Speichern an (`CampaignDb.holdSaving`). */
  holdSaving(reason: string | null): void;
}

/**
 * Was die Datenbank aus den Zeichen folgert: Hat ein anderer Rechner mit einer neueren
 * Datenversion gearbeitet, speichert dieses Wayfarer nichts mehr – bis zum nächsten Öffnen, auch
 * wenn das Zeichen dort später wieder verschwindet (was bis dahin hier geändert wurde, beruht auf
 * Dateien, deren neue Angaben dieses Wayfarer nicht kennt).
 */
export function holdIfNewer(db: Pick<SavingDb, 'holdSaving'>, news: FolderNews): void {
  if (news.newerElsewhere) db.holdSaving(holdSavingText(news.newerElsewhere));
}

let active: MachineMarker | null = null;

// ── Was die anderen Rechner tun (für Leiste und Einstellungen) ──────────────

let shownNews: FolderNews = QUIET_NEWS;
const newsListeners = new Set<() => void>();
function showNews(next: FolderNews) {
  shownNews = next;
  newsListeners.forEach((listener) => listener());
}

/** Was die Zeichen im Ordner gerade sagen – ohne geöffnete Kampagne nichts. */
export function useFolderNews(): FolderNews {
  return useSyncExternalStore(
    (listener) => {
      newsListeners.add(listener);
      return () => newsListeners.delete(listener);
    },
    () => shownNews,
    () => shownNews,
  );
}

/** Die Zeichen aller Rechner im Ordner; ohne Zeichen oder wenn es sich nicht lesen lässt: keine. */
export async function readMachineMarks(store: MarkStore): Promise<MachineMark[]> {
  if (!store.readMarks) return [];
  try {
    return marksOf(await store.readMarks());
  } catch {
    return [];
  }
}

/**
 * Vor dem Öffnen: Was sagen die Zeichen im Ordner aus Sicht dieses Rechners? Lässt sich nichts
 * lesen, ist nichts zu sagen – ein Zeichen hält nie vom Arbeiten ab.
 */
export async function lookAtFolder(
  store: MarkStore,
  identity: Promise<MachineIdentity>,
  now: number = Date.now(),
): Promise<FolderNews> {
  let who: MachineIdentity;
  try {
    who = await identity;
  } catch {
    return QUIET_NEWS;
  }
  return folderNews(
    await readMachineMarks(store),
    { id: who.id, dataVersion: DATA_VERSION },
    now,
    await mergesOf(store),
  );
}

/** Das Zeichen der geöffneten Kampagne – null in der Vorschau oder vor dem Öffnen. */
export const activeMachineMarker = (): MachineMarker | null => active;

/**
 * Setzt das Zeichen dieses Rechners in den Ordner der geöffneten Kampagne und hält es aktuell.
 * Gibt eine Funktion zurück, die es auf „nicht mehr offen“ setzt (beim Schließen).
 */
export function markMachine(
  db: SavingDb,
  identity: Promise<MachineIdentity>,
  clock: MarkerClock = realClock,
  /** Wo die Zeichen liegen; ohne Angabe oben im Kampagnenordner. */
  marks: MarkStore = db.store,
): () => Promise<void> {
  let marker: MachineMarker | null = null;
  let ended = false;
  let offStatus: () => void = () => undefined;
  const ready = identity
    .then((who) =>
      MachineMarker.start(marks, { id: who.id, name: who.name, dataVersion: DATA_VERSION }, clock),
    )
    .then(async (started) => {
      marker = started;
      if (ended) return started.stop();
      active = started;
      // Beim Abgleich über eine Datei liegen die Zeichen im Cloud-Ordner – ein altes eigenes im
      // Kampagnenordner (von vor dem Einrichten) ist dann nur noch Überbleibsel.
      if (marks !== db.store && (await mergesOf(marks)))
        await dropOwnMark(db.store, started.current().id);
      const heard = (news: FolderNews) => {
        holdIfNewer(db, news);
        showNews(news);
      };
      started.onNews = heard;
      heard(started.news());
      let last = db.getStatus();
      offStatus = db.subscribeStatus(() => {
        const status = db.getStatus();
        if (status === 'saved' && last !== 'saved') started.noteSaved();
        last = status;
      });
    })
    .catch(() => undefined);
  return async () => {
    ended = true;
    offStatus();
    await ready;
    if (marker && active === marker) {
      active = null;
      marker.onNews = null;
      showNews(QUIET_NEWS);
    }
    await (marker as MachineMarker | null)?.stop();
  };
}

/**
 * Nach dem Einrichten des Abgleichs über eine Datei: Das Zeichen dieses Rechners zieht neben die
 * Datei `file` im Cloud-Ordner, das alte im Kampagnenordner `root` verschwindet (nur das eigene).
 * Ohne geöffnete Kampagne (Vorschau) geschieht nichts.
 */
export async function moveMarkToFile(file: string, root: RemovableStore): Promise<void> {
  const marker = active;
  if (!marker) return;
  await marker.moveTo(cloudMarkStore(file), root).catch(() => undefined);
}

/**
 * Vor einem Ordnerwechsel oder Neuladen: Das Zeichen dieses Rechners sagt gleich „nicht mehr
 * offen“ – sonst hielte es den anderen Rechner bis zu zehn Minuten mit einer falschen Frage auf.
 * Danach schlägt es hier nicht mehr; das Neuladen setzt ein neues.
 */
export async function leaveFolder(): Promise<void> {
  const marker = active;
  if (!marker) return;
  active = null;
  marker.onNews = null;
  showNews(QUIET_NEWS);
  await marker.stop();
}

/**
 * Was beim Schließen des Fensters geschieht: erst speichern, dann „nicht mehr offen“ – aber nur,
 * wenn gespeichert ist. Sonst fragt Wayfarer nach („Zurück zu Wayfarer“ arbeitet weiter), und das
 * Zeichen muss weiter schlagen; schließt man trotzdem, endet bloß der Herzschlag.
 */
export function closingWithMark(
  save: () => Promise<boolean>,
  unmark: () => Promise<void>,
): () => Promise<boolean> {
  return async () => {
    const saved = await save();
    if (saved) await unmark();
    return saved;
  };
}
