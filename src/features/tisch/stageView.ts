/**
 * Welcher Reiter der Bühne gewählt ist und welche Front zuletzt galt – Ansicht, nur im
 * Arbeitsspeicher (wie der Kurzblick in `peek.ts`), nie im Spielstand. Ein Neustart beginnt bei der
 * Front.
 */
import { useSyncExternalStore } from 'react';
import type { StageKey, StageMemo } from './stagePlan';

let memo: StageMemo = { chosen: null, front: null };
/** Ein Feld, das die Bühne auf der Hexkarte anwählen soll (vom Kopf des Ortes aus). */
let hexPick = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export const stageMemo = (): StageMemo => memo;

/** Der Spielleiter wählt einen Reiter. */
export function chooseStage(key: StageKey): void {
  if (memo.chosen === key) return;
  memo = { ...memo, chosen: key };
  emit();
}

/** Merkt den Stand, den `stageShown` ausgerechnet hat (nur wenn er sich ändert). */
export function settleStage(next: StageMemo): void {
  if (next.chosen === memo.chosen && next.front === memo.front) return;
  memo = next;
  emit();
}

/** „Hexkarte“ im Kopf des Ortes: Reiter wählen und das Feld des Ortes noch einmal anwählen. */
export function showHexOnStage(): void {
  hexPick += 1;
  memo = { ...memo, chosen: 'hex' };
  emit();
}

export const hexPickCount = (): number => hexPick;

/** Für Tests: alles vergessen. */
export function resetStageView(): void {
  memo = { chosen: null, front: null };
  hexPick = 0;
  emit();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useStageMemo(): StageMemo {
  return useSyncExternalStore(subscribe, stageMemo, stageMemo);
}

export function useHexPick(): number {
  return useSyncExternalStore(subscribe, hexPickCount, hexPickCount);
}
