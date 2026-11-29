/**
 * Testmodus (siehe `domain/testMode.ts`): einschalten, ausschalten, und ob er gerade läuft.
 *
 * - Der beiseitegelegte Stand liegt im Kampagnenordner – so übersteht der Testmodus einen
 *   Neustart: Liegt das Zeichen da, läuft er (`detectTestMode`, gefragt beim Öffnen).
 * - Solange er läuft, ruht der Abgleich (die App startet ihn nicht, `App.tsx`) – über GitHub
 *   erreicht nichts aus dem Testmodus den anderen Rechner. Liegt der Ordner in einer Cloud, trägt
 *   sie dagegen alles hinüber, auch Zeichen und beiseitegelegten Stand: Dort läuft der Testmodus
 *   dann ebenfalls (`detectTestMode`), und Ausschalten auf einem Rechner gilt für beide. Das sagt
 *   die Oberfläche (`testModeReachText`); verhindern lässt es sich nicht.
 * - Ausschalten setzt den Stand über `db.replaceAll` wieder ein: alles oder nichts. Erst wenn er
 *   auf der Platte steht, verschwindet das Zeichen.
 */
import { useSyncExternalStore } from 'react';
import {
  joinSnapshot,
  readManifest,
  snapshotFiles,
  TEST_MANIFEST,
  testPartPath,
} from '../domain/testMode';
import { nowIso } from '../domain/schema';
import type { CampaignDb } from './db';
import type { CampaignStore } from './store';

export interface TestModeInfo {
  /** Echte Zeit des Einschaltens – leer, wenn das Zeichen sie nicht mehr hergibt. */
  startedAt: string;
}

let active: TestModeInfo | null = null;
/** Der Ordner, in dem das Zeichen liegt, solange der Testmodus läuft. */
let activeStore: CampaignStore | null = null;
const listeners = new Set<() => void>();

function set(next: TestModeInfo | null, store: CampaignStore | null = null) {
  active = next;
  activeStore = next ? store : null;
  for (const listener of listeners) listener();
}

/** Läuft der Testmodus? */
export const testModeInfo = (): TestModeInfo | null => active;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Für die Oberfläche: der laufende Testmodus oder null. */
export function useTestMode(): TestModeInfo | null {
  return useSyncExternalStore(subscribe, testModeInfo);
}

/** Beim Öffnen einer Kampagne: Liegt das Zeichen im Ordner, läuft der Testmodus weiter. */
export async function detectTestMode(store: CampaignStore): Promise<boolean> {
  let text: string | null;
  try {
    text = await store.read(TEST_MANIFEST);
  } catch {
    // Lässt sich nicht nachsehen, gilt die vorsichtige Antwort: Er läuft, der Abgleich ruht.
    text = '';
  }
  set(text === null ? null : { startedAt: readManifest(text)?.startedAt ?? '' }, store);
  return text !== null;
}

/**
 * Im Testmodus wurde der ganze Stand ausgetauscht (Sicherung, alte Version, neu beginnen): Der
 * Abgleich ruht, deshalb merkt es sich das Zeichen. Behält der Spielleiter beim Ausschalten, was
 * im Testmodus entstand, gilt der gemeinsame Stand dann nicht mehr (`endTestMode`).
 */
export async function noteRestoreInTestMode(): Promise<void> {
  if (!active || !activeStore) return;
  const text = await activeStore.read(TEST_MANIFEST);
  const manifest = readManifest(text);
  if (!manifest) return;
  if (manifest.restored) return;
  await activeStore.write(TEST_MANIFEST, JSON.stringify({ ...manifest, restored: true }));
}

/** Der beiseitegelegte Stand, wie er beim Einschalten war – aus Zeichen und Teilen im Ordner. */
async function setAside(store: CampaignStore) {
  const manifestText = await store.read(TEST_MANIFEST);
  const count = readManifest(manifestText)?.parts ?? 0;
  const parts: (string | null)[] = [];
  for (let index = 0; index < count; index++) parts.push(await store.read(testPartPath(index)));
  return joinSnapshot(manifestText, parts);
}

/**
 * Der echte Stand für eine Sicherung: Läuft der Testmodus, der beiseitegelegte – sonst würde die
 * Sicherung nur die Testwelt enthalten. Ohne Testmodus der geladene Stand.
 */
export async function realSnapshot(db: CampaignDb) {
  return active ? setAside(db.store) : db.getSnapshot();
}

/** Entfernt Teile, bis keiner mehr da ist (auch Reste eines abgebrochenen Einschaltens). */
async function removeParts(store: CampaignStore, from = 0): Promise<void> {
  for (let index = from; index < 9999; index++) {
    const path = testPartPath(index);
    if ((await store.read(path)) === null) return;
    await store.remove(path);
  }
}

/** Schaltet den Testmodus ein: Der ganze Stand wird beiseitegelegt, das Zeichen zuletzt. */
export async function startTestMode(db: CampaignDb): Promise<void> {
  if (active) return;
  await db.flush();
  if (db.hasUnsavedChanges())
    throw new Error(
      'Der Spielstand ließ sich gerade nicht speichern. Der Testmodus bleibt aus – bitte gleich noch einmal versuchen.',
    );
  const startedAt = nowIso();
  const { manifest, parts } = snapshotFiles(db.getSnapshot(), startedAt);
  const store = db.store;
  try {
    for (const [index, text] of parts.entries()) await store.write(testPartPath(index), text);
    await removeParts(store, parts.length);
    await store.write(TEST_MANIFEST, manifest);
  } catch (error) {
    // Ohne Zeichen gilt nichts davon: Reste wegräumen, der Spielstand ist unberührt.
    await removeParts(store).catch(() => undefined);
    throw new Error(
      `Der Stand ließ sich nicht beiseitelegen, der Testmodus bleibt aus. ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  set({ startedAt }, store);
}

/**
 * Schaltet den Testmodus aus. Ohne `keep` wird alles seit dem Einschalten verworfen: Der
 * beiseitegelegte Stand gilt wieder. Mit `keep` bleibt, was im Testmodus entstand (für den Fall,
 * dass darin versehentlich echt gespielt wurde). Wurde dabei der ganze Stand ausgetauscht, ruft es
 * vorher `dropBase` (der gemeinsame Stand des Abgleichs gilt dann nicht mehr) – scheitert das,
 * bleibt der Testmodus an.
 */
export async function endTestMode(
  db: CampaignDb,
  keep = false,
  dropBase?: () => Promise<void>,
): Promise<void> {
  const store = db.store;
  if (keep) {
    if (readManifest(await store.read(TEST_MANIFEST))?.restored) await dropBase?.();
  } else {
    db.replaceAll(await setAside(store));
    await db.flush();
    if (db.hasUnsavedChanges())
      throw new Error(
        'Der alte Stand ließ sich nicht ganz zurückschreiben. Der Testmodus bleibt an – bitte gleich noch einmal ausschalten.',
      );
  }
  await store.remove(TEST_MANIFEST);
  set(null);
  await removeParts(store).catch(() => undefined);
}
