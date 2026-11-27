/**
 * Frühere Stände am Tisch je Dungeon – „Zurück“. Übersteht den Wechsel der Seite, nicht den
 * Neustart. Ein Probelauf hat seinen eigenen Verlauf: Beim Beginn liegt der echte beiseite, beim
 * Ende kommt er wieder – „Zurück“ führt danach nie in einen Stand des Probelaufs.
 */
import type { DungeonPlay } from '../../domain/schema';

const PAST_STEPS = 40;
const pasts = new Map<string, (DungeonPlay | null)[]>();
const aside = new Map<string, (DungeonPlay | null)[]>();

/** Merkt den Stand vor einem Schritt. */
export function rememberPast(dungeonId: string, before: DungeonPlay | null): void {
  pasts.set(dungeonId, [...(pasts.get(dungeonId) ?? []), before].slice(-PAST_STEPS));
}

/** Nimmt den letzten gemerkten Stand heraus; `undefined`, wenn es keinen gibt. */
export function takePast(dungeonId: string): DungeonPlay | null | undefined {
  const past = pasts.get(dungeonId) ?? [];
  if (past.length === 0) return undefined;
  pasts.set(dungeonId, past.slice(0, -1));
  return past[past.length - 1] ?? null;
}

export const hasPast = (dungeonId: string): boolean => (pasts.get(dungeonId) ?? []).length > 0;

/** Probelauf beginnt: Der Verlauf am Tisch liegt beiseite, der Probelauf beginnt ohne. */
export function pastsAside(dungeonId: string): void {
  aside.set(dungeonId, pasts.get(dungeonId) ?? []);
  pasts.delete(dungeonId);
}

/** Probelauf endet: Sein Verlauf fällt weg, der Verlauf am Tisch ist wieder da. */
export function pastsBack(dungeonId: string): void {
  pasts.set(dungeonId, aside.get(dungeonId) ?? []);
  aside.delete(dungeonId);
}
