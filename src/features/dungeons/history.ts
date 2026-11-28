/**
 * Rückgängig und Wiederholen im Dungeon-Editor – nur auf dem Stand, den der Editor selbst
 * hinterlassen hat. Der Verlauf merkt sich die Ebenen nach seinem letzten Schritt (`at`); stehen
 * im Spielstand andere (vom anderen Rechner übernommen, anderswo geändert), gilt er nicht mehr
 * und wird geleert. So nimmt Strg+Z nie eine Änderung von außen mit zurück.
 */
import type { CampaignDb } from '../../data/db';
import type { DungeonLevel } from '../../domain/schema';
import { saveLevels } from './actions';

/** So viele Schritte lassen sich zurücknehmen. */
export const HISTORY_STEPS = 80;

export interface DungeonHistory {
  /** Die Ebenen vor jedem Schritt, der letzte zuletzt. */
  past: DungeonLevel[][];
  /** Die Ebenen nach jedem zurückgenommenen Schritt. */
  future: DungeonLevel[][];
  /** Die Ebenen, wie sie nach dem letzten Schritt des Verlaufs gespeichert standen. */
  at: DungeonLevel[] | null;
  /** Zuletzt als anders erkannte Fassung – damit nicht jede Anzeige neu vergleicht. */
  differs?: DungeonLevel[] | null;
}

export const emptyHistory = (): DungeonHistory => ({ past: [], future: [], at: null });

const storedLevels = (db: CampaignDb, id: string): DungeonLevel[] | null =>
  db.getSnapshot().dungeons[id]?.levels ?? null;

/**
 * Steht noch der Stand da, den der Verlauf hinterlassen hat? Jedes Speichern des Dungeons (auch
 * nur seines Namens oder des Stands am Tisch) liest die Ebenen neu ein – deshalb zählt der
 * Inhalt, nicht die Kennung. Ist er gleich, merkt sich der Verlauf die neue Fassung, damit der
 * nächste Vergleich schnell geht.
 */
function standsAt(history: DungeonHistory, current: DungeonLevel[] | null): boolean {
  if (history.at === null || current === null) return false;
  if (history.at === current) return true;
  if (history.differs === current) return false;
  if (JSON.stringify(history.at) !== JSON.stringify(current)) {
    history.differs = current;
    return false;
  }
  history.at = current;
  return true;
}

/** Gilt der Verlauf noch für diesen Stand? Sonst wird er geleert. */
export function historyFits(history: DungeonHistory, current: DungeonLevel[] | null): boolean {
  if (standsAt(history, current)) return true;
  history.past = [];
  history.future = [];
  history.at = null;
  return false;
}

/** Ob sich etwas zurücknehmen oder wiederholen lässt – ohne Schritte zu verwerfen. */
export const canUndoAt = (history: DungeonHistory, current: DungeonLevel[] | null): boolean =>
  history.past.length > 0 && standsAt(history, current);
export const canRedoAt = (history: DungeonHistory, current: DungeonLevel[] | null): boolean =>
  history.future.length > 0 && standsAt(history, current);

/**
 * Ein Schritt: `before` waren die Ebenen davor (zum Zurücknehmen), `levels` werden gespeichert.
 * Steht im Spielstand nicht mehr, was der Verlauf hinterlassen hat, beginnt er hier neu.
 */
export function recordStep(
  db: CampaignDb,
  id: string,
  history: DungeonHistory,
  before: DungeonLevel[],
  levels: DungeonLevel[],
): void {
  if (!standsAt(history, storedLevels(db, id))) {
    history.past = [];
    history.at = null;
  }
  history.past = [...history.past, before].slice(-HISTORY_STEPS);
  history.future = [];
  saveLevels(db, id, levels);
  history.at = storedLevels(db, id);
  history.differs = null;
}

/** Nimmt den letzten Schritt zurück. false, wenn nichts zurückzunehmen ist oder der Stand fremd ist. */
export function undoStep(db: CampaignDb, id: string, history: DungeonHistory): boolean {
  const current = storedLevels(db, id);
  if (!historyFits(history, current) || !current) return false;
  const restore = history.past[history.past.length - 1];
  if (!restore) return false;
  history.past = history.past.slice(0, -1);
  history.future = [...history.future, current];
  saveLevels(db, id, restore);
  history.at = storedLevels(db, id);
  history.differs = null;
  return true;
}

/** Wiederholt den zuletzt zurückgenommenen Schritt – nur auf unverändertem Stand. */
export function redoStep(db: CampaignDb, id: string, history: DungeonHistory): boolean {
  const current = storedLevels(db, id);
  if (!historyFits(history, current) || !current) return false;
  const restore = history.future[history.future.length - 1];
  if (!restore) return false;
  history.future = history.future.slice(0, -1);
  history.past = [...history.past, current].slice(-HISTORY_STEPS);
  saveLevels(db, id, restore);
  history.at = storedLevels(db, id);
  history.differs = null;
  return true;
}
