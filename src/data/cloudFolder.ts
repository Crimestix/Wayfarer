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
import {
  HEARTBEAT_MS,
  SAVED_DELAY_MS,
  beatMark,
  cleanMachineName,
  closedMark,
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
import { DATA_VERSION } from '../domain/schema';
import { inConfigStep, type ConfigPort } from './platform';
import type { CampaignStore } from './store';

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
      await port.set({ campaignDir: config.campaignDir, lastRoute: config.lastRoute, machineId: id });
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

  private constructor(
    private readonly store: CampaignStore,
    private readonly path: string,
    mark: MachineMark,
    private readonly clock: MarkerClock,
  ) {
    this.mark = mark;
    this.stopBeat = clock.every(HEARTBEAT_MS, () => this.update(beatMark(this.mark, clock.now())));
  }

  /** Beim Öffnen: liest das bisherige Zeichen dieses Rechners und schreibt „offen seit jetzt“. */
  static async start(
    store: CampaignStore,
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
    });
  }

  /**
   * Gleich einen Herzschlag schreiben – wenn das Fenster wieder nach vorn kommt. Ein verdecktes
   * oder minimiertes Fenster drosselt seine Zeitgeber (am Mac stark), dann bliebe er sonst aus.
   */
  beat(): void {
    this.update(beatMark(this.mark, this.clock.now()));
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

/** Speicherstand der Datenbank, wie ihn das Zeichen braucht (`CampaignDb`). */
export interface SavingDb {
  readonly store: CampaignStore;
  getStatus(): string;
  subscribeStatus(listener: () => void): () => void;
}

let active: MachineMarker | null = null;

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
): () => Promise<void> {
  let marker: MachineMarker | null = null;
  let ended = false;
  let offStatus: () => void = () => undefined;
  const ready = identity
    .then((who) =>
      MachineMarker.start(
        db.store,
        { id: who.id, name: who.name, dataVersion: DATA_VERSION },
        clock,
      ),
    )
    .then((started) => {
      marker = started;
      if (ended) return started.stop();
      active = started;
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
    if (marker && active === marker) active = null;
    await (marker as MachineMarker | null)?.stop();
  };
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
