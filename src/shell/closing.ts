/**
 * Schließen und Neuladen der App: Erst gibt jede Stelle ab, was noch nicht geschrieben ist – das
 * Feld mit der Schreibmarke wird verlassen (seine `onBlur`-Schreibung läuft sofort), offene
 * Editoren und angemeldete Felder schreiben –, dann wird gespeichert. Sonst ginge der Satz, der
 * gerade getippt wird, beim Schließen mit Cmd+Q oder dem Fenster-Kreuz verloren.
 */
import type { CampaignDb } from '../data/db';
import { flushEdits } from '../features/wiki/editing';
import { leaveFocusedField, saveOpenDrafts, type FocusHolder } from '../ui/drafts';

/** Gibt ab, was in Feldern und Editoren noch steht (ohne zu speichern). */
export function settleOpenWork(doc?: FocusHolder): void {
  leaveFocusedField(doc);
  flushEdits();
  saveOpenDrafts();
}

/** Vor dem Schließen: abgeben, speichern. Ergebnis: Ist jetzt alles auf der Platte? */
export async function saveBeforeClosing(db: CampaignDb, doc?: FocusHolder): Promise<boolean> {
  settleOpenWork(doc);
  await db.flush();
  return !db.hasUnsavedChanges();
}
