/**
 * Orte auf die Hexkarte ziehen (Entwurf `docs/HEXKARTE-BELEBEN.md`, Schritt 2): aus „Noch nicht auf
 * der Karte“ oder einen Ortspunkt auf ein anderes Feld. Was gerade gezogen wird, steht in einem
 * eigenen kleinen Speicher – wie der Pinsel unter dem Zeiger (`BrushGhost`): Die Karte zeichnet sich
 * beim Ziehen nie neu, nur die Vorschau unter dem Zeiger.
 *
 * Liegt auf dem Ziel schon ein Ort, fragt das Feld leise (`pendingDrop`): Tauschen oder Ersetzen.
 * Was das Ablegen tut, rechnet `dropOutcome`/`dropPlace` (`quickAdd.ts`).
 */
import { useSyncExternalStore } from 'react';
import type { HexCoord } from '../../domain/hex';

export interface PlaceDrag {
  placeId: string;
  name: string;
  /** Das Feld, von dem der Ortspunkt kommt; null aus der Liste. */
  from: HexCoord | null;
  /**
   * Mit einem Klick in der Liste gewählt statt gezogen: Der nächste Klick auf ein Feld legt ihn
   * dort ab, Escape oder ein Klick daneben lässt ihn fallen.
   */
  armed: boolean;
}

/** Ein Ort sollte auf ein Feld, auf dem schon einer steht – das Feld fragt: Tauschen oder Ersetzen. */
export interface PendingDrop {
  areaId: string;
  placeId: string;
  to: HexCoord;
  otherId: string;
  /** Tauschen geht nur, wenn der gezogene schon auf einem Feld dieser Karte stand. */
  canSwap: boolean;
}

interface State {
  drag: PlaceDrag | null;
  pending: PendingDrop | null;
}

let state: State = { drag: null, pending: null };
const listeners = new Set<() => void>();

function set(next: Partial<State>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Beginnt das Ziehen eines Ortes (eine offene Frage nach Tauschen oder Ersetzen fällt weg). */
export const startPlaceDrag = (drag: PlaceDrag): void => set({ drag, pending: null });
export const endPlaceDrag = (): void => {
  if (state.drag) set({ drag: null });
};
export const placeDragNow = (): PlaceDrag | null => state.drag;

export const setPendingDrop = (pending: PendingDrop | null): void => set({ pending });
export const pendingDropNow = (): PendingDrop | null => state.pending;

/** Was gerade gezogen wird – nur für die Vorschau und die Liste, nie für die Karte selbst. */
export const usePlaceDrag = (): PlaceDrag | null =>
  useSyncExternalStore(subscribe, () => state.drag);

/** Die offene Frage „Tauschen oder Ersetzen“. */
export const usePendingDrop = (): PendingDrop | null =>
  useSyncExternalStore(subscribe, () => state.pending);
