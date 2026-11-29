/**
 * Der geladene Spielstand im Arbeitsspeicher. Lädt alle Dokumente aus der Ablage, prüft sie,
 * hält sie als unveränderliche Momentaufnahme bereit und schreibt Änderungen zurück.
 *
 * Regeln:
 * - Jede Änderung läuft über put / remove / setState / setCampaign (oder die Befehle in actions.ts).
 * - Ungültige oder fremde Dateien werden nie überschrieben, nur gemeldet.
 * - Änderungen von außen werden übernommen, solange hier nichts Ungespeichertes für dieselbe
 *   Datei wartet.
 * - Was der Abgleich vom anderen Rechner bringt, kommt nur über `takeRemote` herein: wörtlich, in
 *   einem Schritt, alles oder nichts.
 * - Nach `close()` wird nichts mehr angenommen und nichts mehr geschrieben.
 * - Hält `holdSaving` das Speichern an (ein anderer Rechner arbeitet mit einer neueren Version),
 *   bleibt alles Geänderte in der Warteschlange und wird nicht geschrieben.
 */
import {
  COLLECTION_NAMES,
  COLLECTION_SCHEMAS,
  CampaignMetaSchema,
  PlayStateSchema,
  emptyCollections,
  nowIso,
  type CampaignData,
  type CampaignMeta,
  type CollectionName,
  type CollectionTypes,
  type PlayState,
} from '../domain/schema';
import { partyStamp } from '../domain/party';
import { NEVER_DELETED, isSyncedPath } from '../domain/sync';
import { checkIncoming } from '../domain/syncMerge';
import { isMachineFile } from '../domain/cloudFolder';
import { CORE_COPY_MESSAGE, coreCopyOf, isCopyFile, isDiscarded } from '../domain/conflictCopy';
import type { CampaignStore, StoredFile } from './store';

export type SaveStatus = 'saved' | 'saving' | 'error';

export interface LoadProblem {
  path: string;
  message: string;
}

/** Eine Datei vom anderen Rechner (Abgleich); `content: null` = dort gelöscht. */
export interface RemoteFile {
  path: string;
  content: string | null;
}

/** Ergebnis von `takeRemote`: Bei `ok: false` ist nichts geändert. */
export interface TakeResult {
  ok: boolean;
  /** Hier wartet für diesen Pfad etwas, oder die Platte steht nicht mehr wie im Abbild. */
  busy: string[];
  /** Ungültig: Schema, Kennung ≠ Dateiname, fremder Pfad oder Löschen von campaign/state. */
  invalid: string[];
}

const CLOSED = 'Die Kampagne wird gerade neu geladen.';

/** Die Ablage enthält noch keine Kampagne. */
export class CampaignMissingError extends Error {
  constructor() {
    super('In diesem Ordner liegt noch keine Wayfarer-Kampagne.');
  }
}

const CAMPAIGN_PATH = 'campaign.json';
/** Wartezeit bis zum nächsten Speicherversuch nach einem Fehler. */
const RETRY_MS = 5000;
const STATE_PATH = 'state.json';
/** Scheitern so viele Dateien gleich zu Beginn eines Speicherlaufs, endet er bis zum nächsten Versuch. */
const GIVE_UP_AFTER = 5;

/** Satz, wenn `campaign.json` da ist, `state.json` aber fehlt. */
export const STATE_MISSING =
  'Im Kampagnenordner fehlt die Datei „state.json“ mit dem Stand am Spieltisch (Weltzeit, Ort der Gruppe). Wayfarer öffnet die Kampagne nicht, damit die Welt nicht still zurückgesetzt wird. Bitte die Datei aus einer Sicherung zurücklegen.';

/** Kurz und lesbar: die Meldung eines Fehlers, höchstens 300 Zeichen. */
const reasonOf = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).slice(0, 300);

/** Liest `campaign.json` oder `state.json` und wirft einen deutschen Satz, wenn es nicht geht. */
function readCore<T>(path: string, raw: string, schema: { parse: (value: unknown) => T }): T {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `„${path}“ lässt sich nicht lesen: Die Datei ist beschädigt oder unvollständig (${reasonOf(error)}).`,
    );
  }
  try {
    return schema.parse(value);
  } catch (error) {
    throw new Error(
      `„${path}“ lässt sich nicht lesen: Der Inhalt hat nicht die erwartete Form – etwa von Hand geändert oder von einer neueren Wayfarer-Version geschrieben. Genauer: ${reasonOf(error)}`,
    );
  }
}

/** „Nicht gespeichert: „a.json“, „b.json“ – Grund der ersten“; bei vielen nur die ersten drei. */
function failedText(failed: ReadonlyMap<string, string>): string {
  const paths = [...failed.keys()];
  const named = paths
    .slice(0, 3)
    .map((p) => `„${p}“`)
    .join(', ');
  const more = paths.length > 3 ? ` und ${paths.length - 3} weitere` : '';
  const first = failed.values().next().value ?? '';
  return `Nicht gespeichert: ${named}${more} – ${first}`;
}

const docPath = (collection: CollectionName, id: string) => `${collection}/${id}.json`;
const serialize = (doc: unknown) => JSON.stringify(doc, null, 1) + '\n';

type Listener = () => void;

export class CampaignDb {
  private data: CampaignData;
  private listeners = new Set<Listener>();
  private statusListeners = new Set<Listener>();
  private problemListeners = new Set<Listener>();
  private pending = new Map<string, string | null>();
  private lastWritten = new Map<string, string>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> | null = null;
  private batchDepth = 0;
  private dirty = false;
  private status: SaveStatus = 'saved';
  private lastError = '';
  private unwatch: (() => void) | null = null;
  private changes = 0;
  private closed = false;
  /** Warum gerade nicht gespeichert wird (`holdSaving`); null = es wird gespeichert. */
  private held: string | null = null;
  /** Dateien, die beim Laden nicht gelesen werden konnten. */
  problems: LoadProblem[] = [];

  private constructor(
    readonly store: CampaignStore,
    data: CampaignData,
  ) {
    this.data = data;
    this.unwatch = store.watch?.((paths) => void this.reload(paths)) ?? null;
  }

  // ── Öffnen und Anlegen ───────────────────────────────────────────────────

  static async open(store: CampaignStore): Promise<CampaignDb> {
    const files = await store.readAll();
    // Kampagne und Spielstand ohne lesbaren Inhalt: nicht öffnen, statt darüber zu schreiben.
    for (const file of files)
      if (file.problem && (file.path === CAMPAIGN_PATH || file.path === STATE_PATH))
        throw new Error(`„${file.path}“ lässt sich nicht lesen: ${file.problem}`);
    const byPath = new Map(files.map((f) => [f.path, f.content]));
    const campaignRaw = byPath.get(CAMPAIGN_PATH);
    if (campaignRaw === undefined) throw new CampaignMissingError();
    const stateRaw = byPath.get(STATE_PATH);
    // Ohne Spielstand nie mit einer zurückgesetzten Welt öffnen (Weltzeit 0, kein Ort).
    if (stateRaw === undefined) throw new Error(STATE_MISSING);
    const campaign = readCore(CAMPAIGN_PATH, campaignRaw, CampaignMetaSchema);
    const state = readCore(STATE_PATH, stateRaw, PlayStateSchema);
    const data: CampaignData = { campaign, state, ...emptyCollections() };
    const db = new CampaignDb(store, data);
    const next = { ...data } as Record<string, unknown>;
    for (const name of COLLECTION_NAMES) next[name] = {};
    for (const file of files) {
      // Das Zeichen eines Rechners (`domain/cloudFolder.ts`) gehört nicht zum Spielstand.
      if (isMachineFile(file.path)) continue;
      // Eine Konfliktkopie von campaign.json / state.json (`domain/conflictCopy.ts`): melden.
      if (coreCopyOf(file.path)) {
        db.setProblem(file.path, CORE_COPY_MESSAGE);
        continue;
      }
      if (!file.problem) db.lastWritten.set(file.path, file.content);
      const parsed = db.parseDoc(file);
      if (parsed) (next[parsed.collection] as Record<string, unknown>)[parsed.doc.id] = parsed.doc;
    }
    db.data = next as unknown as CampaignData;
    return db;
  }

  /** Schreibt eine neue Kampagne in eine leere Ablage. */
  static async create(store: CampaignStore, seed: CampaignData): Promise<CampaignDb> {
    const db = new CampaignDb(store, seed);
    db.pending.set(CAMPAIGN_PATH, serialize(seed.campaign));
    db.pending.set(STATE_PATH, serialize(seed.state));
    for (const name of COLLECTION_NAMES)
      for (const doc of Object.values(seed[name]))
        db.pending.set(docPath(name, doc.id), serialize(doc));
    await db.flush();
    return db;
  }

  private parseDoc(
    file: StoredFile,
  ): { collection: CollectionName; doc: CollectionTypes[CollectionName] } | null {
    const match = /^([a-z]+)\/([^/]+)\.json$/.exec(file.path);
    if (!match) return null;
    const collection = match[1] as CollectionName;
    if (!COLLECTION_NAMES.includes(collection)) return null;
    // Die Ablage konnte die Datei nicht lesen (zu groß, kein UTF-8): melden, nie überschreiben.
    if (file.problem) {
      this.setProblem(file.path, file.problem);
      return null;
    }
    try {
      const doc = COLLECTION_SCHEMAS[collection].parse(JSON.parse(file.content));
      if (doc.id !== match[2]) {
        this.setProblem(
          file.path,
          'Dateiname und Kennung passen nicht zusammen (vermutlich eine Konfliktkopie).',
        );
        return null;
      }
      this.setProblem(file.path, null);
      return { collection, doc };
    } catch (error) {
      this.setProblem(file.path, error instanceof Error ? error.message.slice(0, 300) : 'Unlesbar');
      return null;
    }
  }

  /**
   * Ungültige oder fremde Dateien werden nie überschrieben, nur gemeldet: Steht unter dem Pfad
   * eine Datei, die sich nicht lesen ließ, bleibt sie liegen, und die Änderung unterbleibt.
   */
  private assertWritable(path: string) {
    if (this.problems.some((p) => p.path === path))
      throw new Error(
        `Im Kampagnenordner liegt eine unlesbare Datei „${path}“, die nicht überschrieben wird. Bitte zuerst diese Datei prüfen.`,
      );
  }

  /** Merkt ein Ladeproblem je Datei genau einmal; null entfernt es (Datei inzwischen in Ordnung). */
  private setProblem(path: string, message: string | null) {
    const before = this.problems.find((p) => p.path === path);
    if (message === null ? !before : before?.message === message) return;
    const rest = this.problems.filter((p) => p.path !== path);
    this.problems = message === null ? rest : [...rest, { path, message }];
    this.emitProblems();
  }

  private emitProblems() {
    for (const listener of this.problemListeners) listener();
  }

  /** Die Ladeprobleme – als Abbild für `useSyncExternalStore` (eine neue Liste je Änderung). */
  getProblems = (): readonly LoadProblem[] => this.problems;

  subscribeProblems = (listener: Listener) => {
    this.problemListeners.add(listener);
    return () => {
      this.problemListeners.delete(listener);
    };
  };

  /**
   * Legt eine Datei, die nicht zum Spielstand gehört (eine Konfliktkopie), an eine andere Stelle
   * im Ordner – nie gelöscht: erst geschrieben, dann am alten Ort entfernt. Nur für Dateien, die
   * als Problem gemeldet sind oder bei den verworfenen Kopien liegen; nie über eine vorhandene
   * Datei. Danach gilt für beide Pfade, was jetzt dort liegt (die Meldung zieht mit).
   */
  async setAside(from: string, to: string): Promise<void> {
    this.assertOpen();
    const reported = (path: string) => this.problems.some((p) => p.path === path);
    const loaded = (path: string) => {
      if (path === CAMPAIGN_PATH || path === STATE_PATH || isMachineFile(path)) return true;
      const match = /^([a-z]+)\/([^/]+)\.json$/.exec(path);
      if (!match || !COLLECTION_NAMES.includes(match[1] as CollectionName)) return false;
      return match[2]! in this.data[match[1] as CollectionName];
    };
    const fromOk = reported(from) || isDiscarded(from);
    const toOk = reported(to) || !loaded(to);
    if (!fromOk || !toOk || this.pending.has(from) || this.pending.has(to))
      throw new Error('Diese Datei gehört zum Spielstand und wird nicht verschoben.');
    if (from === to) return;
    const content = await this.store.read(from);
    if (content === null) throw new Error('Die Kopie liegt nicht mehr im Kampagnenordner.');
    // Nur Kopien wandern – nie eine echte Datei des Spielstands, die bloß beschädigt ist.
    if (!isDiscarded(from) && !isCopyFile(from, content))
      throw new Error('Diese Datei gehört zum Spielstand und wird nicht verschoben.');
    if ((await this.store.read(to)) !== null)
      throw new Error('An der Stelle liegt schon eine Datei gleichen Namens.');
    await this.store.write(to, content);
    await this.store.remove(from);
    this.applyExternal(from, null);
    this.applyExternal(to, content);
  }

  // ── Lesen ────────────────────────────────────────────────────────────────

  getSnapshot = (): CampaignData => this.data;

  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getStatus = (): SaveStatus => this.status;
  getLastError = (): string => this.lastError;

  subscribeStatus = (listener: Listener) => {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  };

  // ── Ändern ───────────────────────────────────────────────────────────────

  /** Legt ein Dokument an oder ersetzt es. Gibt die gespeicherte Fassung zurück. */
  put<C extends CollectionName>(collection: C, doc: CollectionTypes[C]): CollectionTypes[C] {
    this.assertOpen();
    // Getrennte Wege: Ein neuer Eintrag der Chronik merkt sich, wer dabei war – wie die Session.
    if (collection === 'chronicle' && !(doc.id in this.data.chronicle)) {
      const entry = doc as CollectionTypes['chronicle'];
      const party = partyStamp(this.data, entry);
      if (party !== entry.party) doc = { ...entry, party } as CollectionTypes[C];
    }
    const stamped = { ...doc, rev: doc.rev + 1, updated: nowIso() } as CollectionTypes[C];
    const valid = COLLECTION_SCHEMAS[collection].parse(stamped) as CollectionTypes[C];
    this.assertWritable(docPath(collection, valid.id));
    this.data = { ...this.data, [collection]: { ...this.data[collection], [valid.id]: valid } };
    this.enqueue(docPath(collection, valid.id), serialize(valid));
    return valid;
  }

  /** Ändert einzelne Felder eines vorhandenen Dokuments. */
  patch<C extends CollectionName>(
    collection: C,
    id: string,
    change: Partial<CollectionTypes[C]>,
  ): CollectionTypes[C] {
    const current = (this.data[collection] as Record<string, CollectionTypes[C]>)[id];
    if (!current) throw new Error('Der Eintrag existiert nicht mehr.');
    return this.put(collection, { ...current, ...change });
  }

  remove(collection: CollectionName, id: string): void {
    this.assertOpen();
    if (!(id in this.data[collection])) return;
    this.assertWritable(docPath(collection, id));
    const next = { ...this.data[collection] } as Record<string, unknown>;
    delete next[id];
    this.data = { ...this.data, [collection]: next };
    this.enqueue(docPath(collection, id), null);
  }

  setState(change: Partial<Omit<PlayState, 'id'>>): void {
    this.assertOpen();
    this.assertWritable(STATE_PATH);
    const state = PlayStateSchema.parse({
      ...this.data.state,
      ...change,
      rev: this.data.state.rev + 1,
      updated: nowIso(),
    });
    this.data = { ...this.data, state };
    this.enqueue(STATE_PATH, serialize(state));
  }

  setCampaign(change: Partial<Omit<CampaignMeta, 'id' | 'schema'>>): void {
    this.assertOpen();
    this.assertWritable(CAMPAIGN_PATH);
    const campaign = CampaignMetaSchema.parse({
      ...this.data.campaign,
      ...change,
      rev: this.data.campaign.rev + 1,
      updated: nowIso(),
    });
    this.data = { ...this.data, campaign };
    this.enqueue(CAMPAIGN_PATH, serialize(campaign));
  }

  /**
   * Tauscht den gesamten Spielstand aus (Sicherung einspielen, alten Spielstand übernehmen):
   * Alle bisherigen Dokumente werden entfernt, die neuen geschrieben, und es gibt genau eine
   * Benachrichtigung. Vorher wird alles mit den Schemata geprüft – ist etwas ungültig, bleibt
   * der bisherige Stand unangetastet. Dateien, die beim Laden unlesbar waren, bleiben liegen.
   */
  replaceAll(next: CampaignData): void {
    const { campaign, state, collections, unreadable } = this.checkReplace(next);
    // Erst ab hier wird verändert.
    for (const name of COLLECTION_NAMES) {
      for (const id of Object.keys(this.data[name])) {
        const path = docPath(name, id);
        // Wurde die Datei nach dem Laden unlesbar, bleibt sie liegen – auch beim Austausch.
        if (!(id in collections[name]) && !unreadable.has(path)) this.pending.set(path, null);
      }
      for (const doc of Object.values(collections[name]))
        this.pending.set(docPath(name, doc.id), serialize(doc));
    }
    this.pending.set(CAMPAIGN_PATH, serialize(campaign));
    this.pending.set(STATE_PATH, serialize(state));
    this.data = { campaign, state, ...collections } as unknown as CampaignData;
    this.changes++;
    this.setStatus('saving');
    this.notify();
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => void this.flush(), 250);
  }

  /**
   * Prüft, ob `replaceAll(next)` gelänge – wirft mit demselben Satz, ändert aber nichts. Wer vor
   * dem Austausch etwas anderes tut (den gemeinsamen Stand des Abgleichs verwerfen), prüft zuerst.
   */
  checkReplace(next: CampaignData) {
    this.assertOpen();
    const campaign = CampaignMetaSchema.parse(next.campaign);
    const state = PlayStateSchema.parse(next.state);
    const unreadable = new Set(this.problems.map((p) => p.path));
    const collections = {} as Record<
      CollectionName,
      Record<string, CollectionTypes[CollectionName]>
    >;
    for (const name of COLLECTION_NAMES) {
      const docs: Record<string, CollectionTypes[CollectionName]> = {};
      for (const [key, raw] of Object.entries(next[name])) {
        const doc = COLLECTION_SCHEMAS[name].parse(raw);
        if (doc.id !== key)
          throw new Error(`Ein Eintrag in „${name}“ trägt eine andere Kennung als sein Schlüssel.`);
        if (unreadable.has(docPath(name, doc.id)))
          throw new Error(
            `Im Kampagnenordner liegt eine unlesbare Datei „${docPath(name, doc.id)}“, die nicht überschrieben wird. Bitte zuerst diese Datei prüfen.`,
          );
        docs[doc.id] = doc;
      }
      collections[name] = docs;
    }
    return { campaign, state, collections, unreadable };
  }

  /**
   * Fasst mehrere Änderungen zu einer Benachrichtigung zusammen – alles oder nichts: Wirft etwas,
   * stellt die äußerste Ebene den Stand von vorher wieder her (Abbild, Warteschlange, Zähler,
   * Ladeprobleme, Zustand des Speicherns) und wirft den Fehler weiter. Das ist sicher, weil ein
   * Speicherlauf nur über einen Zeitgeber beginnt, nie mitten in einem synchronen `batch`.
   * Nur der synchrone Teil von `fn` zählt dazu.
   */
  batch<T>(fn: () => T): T {
    const outer = this.batchDepth === 0;
    const saved = outer
      ? {
          data: this.data,
          pending: new Map(this.pending),
          changes: this.changes,
          problems: this.problems,
          status: this.status,
          lastError: this.lastError,
          dirty: this.dirty,
        }
      : null;
    this.batchDepth++;
    try {
      return fn();
    } catch (error) {
      if (saved) {
        this.data = saved.data;
        this.pending.clear();
        for (const [path, content] of saved.pending) this.pending.set(path, content);
        this.changes = saved.changes;
        if (this.problems !== saved.problems) {
          this.problems = saved.problems;
          this.emitProblems();
        }
        this.dirty = saved.dirty;
        this.setStatus(saved.status, saved.lastError);
      }
      throw error;
    } finally {
      this.batchDepth--;
      if (this.batchDepth === 0 && this.dirty) this.notify();
    }
  }

  /**
   * Übernimmt Dateien vom anderen Rechner (Abgleich) – wörtlich, in einem Schritt, alles oder
   * nichts. `disk` ist das Abbild (`diskSnapshot`), gegen das der Abgleich geplant hat: Wartet
   * für einen Pfad noch etwas, oder steht auf der Platte inzwischen etwas anderes, wird nichts
   * übernommen (`busy`). Ebenso, wenn eine Datei nicht durchs Schema kommt (`invalid`).
   * Geschrieben wird der gelieferte Text selbst – so bleiben Felder, die dieses Programm nicht kennt.
   */
  takeRemote(files: readonly RemoteFile[], disk: ReadonlyMap<string, string>): TakeResult {
    this.assertOpen();
    const busy: string[] = [];
    const invalid: string[] = [];
    for (const { path, content } of files) {
      if (
        !isSyncedPath(path) ||
        (content === null && (NEVER_DELETED as readonly string[]).includes(path)) ||
        (content !== null && !checkIncoming(path, content).ok)
      ) {
        invalid.push(path);
        continue;
      }
      if (
        this.pending.has(path) ||
        (this.lastWritten.get(path) ?? null) !== (disk.get(path) ?? null)
      )
        busy.push(path);
    }
    if (busy.length || invalid.length) return { ok: false, busy, invalid };
    for (const { path, content } of files) {
      this.applyExternal(path, content);
      this.pending.set(path, content);
    }
    this.changes++;
    this.setStatus('saving');
    this.notify();
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => void this.flush(), 250);
    return { ok: true, busy, invalid };
  }

  /** Zählt jede Änderung im Speicher – der Abgleich merkt so, ob während seines Laufs etwas geschah. */
  changeMark(): number {
    return this.changes;
  }

  /** Was zuletzt auf der Platte stand bzw. geschrieben wurde: Pfad → Text. */
  diskSnapshot(): ReadonlyMap<string, string> {
    return new Map(this.lastWritten);
  }

  private assertOpen() {
    if (this.closed) throw new Error(CLOSED);
  }

  private enqueue(path: string, content: string | null) {
    this.changes++;
    this.pending.set(path, content);
    this.setStatus('saving');
    this.notify();
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => void this.flush(), 250);
  }

  private notify() {
    if (this.batchDepth > 0) {
      this.dirty = true;
      return;
    }
    this.dirty = false;
    for (const listener of this.listeners) listener();
  }

  private setStatus(status: SaveStatus, error = '') {
    if (this.status === status && this.lastError === error) return;
    this.status = status;
    this.lastError = error;
    for (const listener of this.statusListeners) listener();
  }

  // ── Speichern ────────────────────────────────────────────────────────────

  /**
   * Schreibt alle wartenden Änderungen. Fehler bleiben in der Warteschlange. Kehrt erst zurück,
   * wenn kein Speicherlauf mehr unterwegs ist – darauf wartet auch das Schließen der App.
   */
  async flush(): Promise<void> {
    if (this.closed) return;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    // Immer nur ein Speicherlauf: Warten mehrere auf denselben, beginnt danach nur der erste einen
    // neuen, die anderen warten auch auf diesen. Sonst könnte ein spät fertiger Lauf eine ältere
    // Fassung über die neuere schreiben (G27).
    while (this.writing) await this.writing;
    if (!this.pending.size) return;
    if (this.held) {
      this.setStatus('error', this.held);
      return;
    }
    // Freigegeben wird erst nach der Zuweisung (`finally` läuft nie sofort) und nur der eigene Lauf.
    const run: Promise<void> = this.writePending().finally(() => {
      if (this.writing === run) this.writing = null;
    });
    this.writing = run;
    await run;
  }

  /**
   * Ein Speicherlauf: schreibt der Reihe nach, bis nichts mehr wartet. Lässt sich eine Datei nicht
   * schreiben (gesperrt, keine Rechte), bleibt nur sie in der Warteschlange; die übrigen werden
   * geschrieben, und die Meldung nennt, was fehlt. Scheitert schon der Anfang ganz (Laufwerk weg),
   * endet der Lauf früh, statt jede Datei einzeln zu versuchen.
   */
  private async writePending(): Promise<void> {
    const failed = new Map<string, string>();
    let written = 0;
    for (;;) {
      let next: [string, string | null] | null = null;
      for (const entry of this.pending)
        if (!failed.has(entry[0])) {
          next = entry;
          break;
        }
      if (!next) break;
      const [path, content] = next;
      try {
        if (content === null) {
          await this.store.remove(path);
          this.lastWritten.delete(path);
        } else {
          await this.store.write(path, content);
          this.lastWritten.set(path, content);
        }
      } catch (error) {
        failed.set(path, reasonOf(error));
        if (!written && failed.size >= GIVE_UP_AFTER) break;
        continue;
      }
      written++;
      // Neu geschrieben (etwa eine Sicherung über einen beschädigten Spielstand): Die Meldung zu
      // dieser Datei gilt nicht mehr.
      if (this.problems.some((p) => p.path === path)) this.setProblem(path, null);
      if (this.pending.get(path) === content) this.pending.delete(path);
    }
    if (!failed.size) {
      this.setStatus('saved');
      return;
    }
    this.setStatus('error', failedText(failed));
    // Von selbst erneut versuchen (z. B. wenn ein Laufwerk kurz nicht erreichbar war).
    if (!this.flushTimer) this.flushTimer = setTimeout(() => void this.flush(), RETRY_MS);
  }

  /**
   * Hält das Speichern an: Ein anderer Rechner hat mit einer neueren Datenversion gearbeitet
   * (`domain/cloudFolder.ts`). Dieses Wayfarer kennt die neuen Angaben nicht und schriebe sie beim
   * Speichern weg – deshalb bleibt alles Geänderte in der Warteschlange, und der Satz steht da, wo
   * sonst „Nicht gespeichert“ steht. Gilt bis zum nächsten Öffnen; null gibt das Speichern frei.
   */
  holdSaving(reason: string | null): void {
    if (this.held === reason) return;
    this.held = reason;
    if (reason) {
      if (this.pending.size) this.setStatus('error', reason);
      return;
    }
    if (this.pending.size) void this.flush();
  }

  /** Warum gerade nicht gespeichert wird – null, wenn gespeichert wird. */
  savingHeld(): string | null {
    return this.held;
  }

  hasUnsavedChanges(): boolean {
    return this.pending.size > 0;
  }

  // ── Änderungen von außen ─────────────────────────────────────────────────

  private async reload(paths: string[]) {
    let changed = false;
    let problemTouched = false;
    for (const path of paths) {
      // Herzschläge der Rechner im Ordner lösen nie ein Neuladen des Spielstands aus.
      if (isMachineFile(path)) continue;
      if (this.pending.has(path)) continue;
      const before = this.lastWritten.get(path);
      let content: string | null;
      try {
        content = await this.store.read(path);
      } catch (error) {
        // Von außen unlesbar geworden (zu groß, kein UTF-8): melden und nie überschreiben.
        if (this.pending.has(path) || this.lastWritten.get(path) !== before) continue;
        this.lastWritten.delete(path);
        const problem = error instanceof Error ? error.message : String(error);
        this.parseDoc({ path, content: '', problem: problem.slice(0, 300) });
        changed = true;
        continue;
      }
      // Während des Lesens wurde dieselbe Datei geschrieben oder wartet wieder: Dann gilt der
      // Speicher, nicht das, was unterwegs gelesen wurde.
      if (this.pending.has(path) || this.lastWritten.get(path) !== before) continue;
      if (content === (this.lastWritten.get(path) ?? null)) continue;
      if (content === null) this.lastWritten.delete(path);
      else this.lastWritten.set(path, content);
      const reportedBefore = this.problems;
      changed = this.applyExternal(path, content) || changed;
      // Schon gemeldet (neue Liste) oder nicht gemeldet: dann braucht es kein zweites Zeichen.
      if (this.problems === reportedBefore && this.problems.some((p) => p.path === path))
        problemTouched = true;
    }
    if (changed) {
      this.changes++;
      this.notify();
    }
    // Eine gemeldete Datei hat sich geändert, ihre Meldung nicht (etwa eine Kopie, die das
    // Cloud-Laufwerk neu schreibt): Zuhörer sollen trotzdem frisch lesen.
    if (problemTouched) {
      this.problems = [...this.problems];
      this.emitProblems();
    }
  }

  private applyExternal(path: string, content: string | null): boolean {
    if (coreCopyOf(path)) {
      this.setProblem(path, content === null ? null : CORE_COPY_MESSAGE);
      return false;
    }
    if (path === CAMPAIGN_PATH || path === STATE_PATH) {
      // Von außen gelöscht: Der Stand im Speicher gilt weiter und wird gleich wieder geschrieben.
      if (content === null) {
        this.setProblem(path, null);
        this.pending.set(
          path,
          serialize(path === CAMPAIGN_PATH ? this.data.campaign : this.data.state),
        );
        this.setStatus('saving');
        if (this.flushTimer) clearTimeout(this.flushTimer);
        this.flushTimer = setTimeout(() => void this.flush(), 250);
        return false;
      }
      try {
        if (path === CAMPAIGN_PATH)
          this.data = { ...this.data, campaign: CampaignMetaSchema.parse(JSON.parse(content)) };
        else this.data = { ...this.data, state: PlayStateSchema.parse(JSON.parse(content)) };
        this.setProblem(path, null);
      } catch (error) {
        // Beschädigt oder in fremder Form: Der bisherige Stand bleibt, die Datei wird nicht
        // überschrieben (`assertWritable` in setState/setCampaign), bis sie wieder lesbar ist.
        this.setProblem(path, reasonOf(error));
      }
      return true;
    }
    const match = /^([a-z]+)\/([^/]+)\.json$/.exec(path);
    if (!match) return false;
    const collection = match[1] as CollectionName;
    if (!COLLECTION_NAMES.includes(collection)) return false;
    const next = { ...this.data[collection] } as Record<string, unknown>;
    if (content === null) {
      this.setProblem(path, null);
      if (!(match[2]! in next)) return false;
      delete next[match[2]!];
    } else {
      const parsed = this.parseDoc({ path, content });
      if (!parsed) return false;
      next[parsed.doc.id] = parsed.doc;
    }
    this.data = { ...this.data, [collection]: next };
    return true;
  }

  /** Schließt die Kampagne: Danach wird nichts mehr angenommen und nichts mehr geschrieben. */
  close() {
    this.closed = true;
    this.unwatch?.();
    this.unwatch = null;
    if (this.flushTimer) clearTimeout(this.flushTimer);
  }
}
