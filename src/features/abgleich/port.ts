/**
 * Der Bote des Abgleichs: genau die Befehle der Rust-Seite (Vertrag in `data/platform.ts`) – für
 * beide Boten (GitHub und Datei im Cloud-Ordner); welcher gilt, sagt die Verbindung.
 * Der Ablauf (`engine.ts`) kennt nur diese Schnittstelle – in Tests steht an ihrer Stelle eine
 * Attrappe im Speicher (`__tests__/fake.ts`).
 */
import {
  cloudCopyScan,
  cloudDiscardCopy,
  cloudList,
  cloudMediaMirror,
  cloudNoteMerged,
  cloudPeek,
  syncApplyAbort,
  syncApplyBegin,
  syncApplyEnd,
  syncAsideDrop,
  syncAsideList,
  syncAsidePut,
  syncAsideRead,
  syncClearKey,
  syncFetch,
  syncLink,
  syncMark,
  syncProbe,
  syncPush,
  syncRecover,
  syncScan,
  syncSetKey,
  syncState,
  type ApplyBeginInput,
  type AsideReason,
  type AsideRun,
  type CloudEntry,
  type CopyScan,
  type FetchItem,
  type FetchedFile,
  type MarkInput,
  type PushInput,
  type SyncLink,
  type SyncProbeResult,
  type SyncScan,
  type SyncStateInfo,
} from '../../data/platform';
import type { PackagePeek } from '../../domain/cloudFile';

export interface SyncPort {
  state(root: string, dataVersion: number): Promise<SyncStateInfo>;
  setKey(key: string): Promise<void>;
  clearKey(): Promise<void>;
  probe(owner?: string, repo?: string): Promise<SyncProbeResult>;
  link(root: string, link: SyncLink | null, moveTo?: boolean): Promise<void>;
  recover(root: string): Promise<{ finished: number; left: { path: string; sha: string }[] }>;
  scan(root: string, remote: boolean, retryKey?: boolean, link?: SyncLink): Promise<SyncScan>;
  fetch(root: string, items: FetchItem[], link?: SyncLink): Promise<FetchedFile[]>;
  applyBegin(input: ApplyBeginInput): Promise<{ run: number; busy: string[] }>;
  applyEnd(root: string, run: number): Promise<{ done: string[]; left: string[] }>;
  applyAbort(root: string, run: number): Promise<void>;
  push(input: PushInput): Promise<{ head: string; tree: string }>;
  mark(input: MarkInput): Promise<void>;
  asideList(root: string): Promise<AsideRun[]>;
  asideRead(root: string, run: number, side: 'hier' | 'dort', path: string): Promise<string>;
  asidePut(root: string, paths: string[], reason: AsideReason): Promise<{ run: number }>;
  asideDrop(root: string, run: number): Promise<void>;
  /** Bote Datei: Größe und Änderungszeit der Datei (null = keine). */
  peek(file: string): Promise<PackagePeek | null>;
  /** Bote Datei: Bilder in beide Richtungen, nur Fehlendes. */
  mirrorMedia(root: string, file: string): Promise<{ up: number; down: number }>;
  /** Bote Datei: die Dateien „*.wayfarer“ im Cloud-Ordner, mit Kopf (roh). */
  cloudList(dir: string): Promise<CloudEntry[]>;
  /** Bote Datei: eine zweite Fassung nach „Verworfene Kopien/“ (nie löschen). */
  discardCopy(copy: string): Promise<void>;
  /** Bote Datei: eine zweite Fassung als „dort“, mit dem gemeinsamen Stand (ändert nichts dort). */
  copyScan(root: string, copy: string): Promise<CopyScan>;
  /** Bote Datei: eingearbeitete Stände – der nächste geschriebene Stand nennt sie. */
  noteMerged(root: string, stands: string[]): Promise<void>;
}

/** Die installierte App: die Befehle der Rust-Seite. */
export const desktopPort: SyncPort = {
  state: syncState,
  setKey: syncSetKey,
  clearKey: syncClearKey,
  probe: syncProbe,
  link: syncLink,
  recover: syncRecover,
  scan: syncScan,
  fetch: syncFetch,
  applyBegin: syncApplyBegin,
  applyEnd: syncApplyEnd,
  applyAbort: syncApplyAbort,
  push: syncPush,
  mark: syncMark,
  asideList: syncAsideList,
  asideRead: syncAsideRead,
  asidePut: syncAsidePut,
  asideDrop: syncAsideDrop,
  peek: cloudPeek,
  mirrorMedia: cloudMediaMirror,
  cloudList,
  discardCopy: cloudDiscardCopy,
  copyScan: cloudCopyScan,
  noteMerged: cloudNoteMerged,
};
