/**
 * Ablage einer Kampagne: ein Ordner voller JSON-Dateien (der Kampagnenordner). Mehrere Rechner
 * teilen sich den Spielstand, indem der Ordner in einer Cloud liegt (Google Drive für Desktop,
 * `docs/CLOUD-ORDNER.md`: Zeichen je Rechner, Nachblick, Konfliktkopien) – oder über den
 * eingebauten Abgleich mit GitHub (`features/abgleich`), der in einer Cloud ruht.
 * Die App kennt nur diese Schnittstelle, nicht das Dateisystem.
 */
import { isMachineFile } from '../domain/cloudFolder';

export interface StoredFile {
  /** Relativer Pfad mit „/“, z. B. „entities/abc123.json“. */
  path: string;
  content: string;
  /**
   * Warum die Datei nicht gelesen wurde (zu groß, kein UTF-8) – dann ist `content` leer. Die
   * Datenbank meldet sie als unlesbar und überschreibt sie nie.
   */
  problem?: string;
}

/** Das Zeichen eines Rechners im Ordner (`readMarks`). */
export interface MarkFile {
  path: string;
  content: string;
  /** Änderungszeit der Datei nach der Uhr dieses Rechners (ms seit 1970); fehlt = unbekannt. */
  modifiedMs?: number;
}

export interface CampaignStore {
  /** Für die Anzeige: wo die Kampagne liegt. */
  readonly location: string;
  readAll(): Promise<StoredFile[]>;
  read(path: string): Promise<string | null>;
  write(path: string, content: string): Promise<void>;
  remove(path: string): Promise<void>;
  /**
   * Nur die Zeichen der Rechner oben im Ordner (`rechner-*.json`, `domain/cloudFolder.ts`) – ohne
   * den ganzen Spielstand zu lesen. Fehlt in der Vorschau.
   */
  readMarks?(): Promise<MarkFile[]>;
  /** Meldet Änderungen, die nicht von dieser App-Instanz stammen. */
  watch?(onChange: (paths: string[]) => void): () => void;
}

/** Flüchtige Ablage für Tests. */
export class MemoryStore implements CampaignStore {
  readonly location = 'Arbeitsspeicher';
  readonly files = new Map<string, string>();
  /** Dateien, die die echte Ablage nicht lesen könnte (zu groß, kein UTF-8), mit dem Grund. */
  readonly unreadable = new Map<string, string>();
  private watchers = new Set<(paths: string[]) => void>();

  constructor(initial: StoredFile[] = []) {
    for (const f of initial) {
      if (f.problem) this.unreadable.set(f.path, f.problem);
      else this.files.set(f.path, f.content);
    }
  }
  async readAll(): Promise<StoredFile[]> {
    return [
      ...[...this.files].map(([path, content]) => ({ path, content })),
      ...[...this.unreadable].map(([path, problem]) => ({ path, content: '', problem })),
    ];
  }
  async readMarks(): Promise<MarkFile[]> {
    return [...this.files]
      .filter(([path]) => isMachineFile(path))
      .map(([path, content]) => ({ path, content }));
  }
  async read(path: string) {
    const problem = this.unreadable.get(path);
    if (problem) throw new Error(`„${path}“ lässt sich nicht lesen: ${problem}`);
    return this.files.get(path) ?? null;
  }
  async write(path: string, content: string) {
    this.unreadable.delete(path);
    this.files.set(path, content);
  }
  async remove(path: string) {
    this.unreadable.delete(path);
    this.files.delete(path);
  }
  watch(onChange: (paths: string[]) => void) {
    this.watchers.add(onChange);
    return () => this.watchers.delete(onChange);
  }
  /** Simuliert eine Änderung von außen (anderes Gerät). */
  externalWrite(path: string, content: string | null) {
    if (content === null) this.files.delete(path);
    else this.files.set(path, content);
    for (const w of this.watchers) w([path]);
  }
  /** Simuliert eine Datei, die von außen unlesbar wurde (zu groß, kein UTF-8). */
  externalUnreadable(path: string, problem: string) {
    this.files.delete(path);
    this.unreadable.set(path, problem);
    for (const w of this.watchers) w([path]);
  }
}

/** Ablage im Browser (localStorage) – nur für die Vorschau ohne installierte App. */
export class BrowserStore implements CampaignStore {
  readonly location = 'Browser-Vorschau (nur dieses Gerät)';
  private prefix: string;

  constructor(name = 'default') {
    this.prefix = `wayfarer:${name}:`;
  }
  async readAll() {
    const out: StoredFile[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(this.prefix))
        out.push({ path: key.slice(this.prefix.length), content: localStorage.getItem(key) ?? '' });
    }
    return out;
  }
  async read(path: string) {
    return localStorage.getItem(this.prefix + path);
  }
  async write(path: string, content: string) {
    localStorage.setItem(this.prefix + path, content);
  }
  async remove(path: string) {
    localStorage.removeItem(this.prefix + path);
  }
  /** Löscht die gesamte Vorschau-Kampagne. */
  clear() {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(this.prefix)) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  }
}
