/**
 * Welches Fach der rechten Spalte offen ist und welche Geschichte in „Im Spiel“ aufgeklappt ist –
 * Ansicht, nur im Arbeitsspeicher (wie `stageView.ts`), nie im Spielstand. Solange der
 * Spielleiter nichts gewählt hat, gilt `defaultFold`.
 */
import { useSyncExternalStore } from 'react';
import { foldAfterStart, type FoldKey } from './folds';

export interface FoldMemo {
  /** undefined = noch nicht gewählt (dann gilt `defaultFold`), null = alle zu. */
  open: FoldKey | null | undefined;
  /** Die aufgeklappte Geschichte in „Im Spiel“ (Schlüssel der Karte) – höchstens eine. */
  story: string | null;
  /** Der Kampf, für den „Kampf“ schon einmal aufgeklappt wurde (`openFoldForFight`). */
  fight?: string | null;
}

let memo: FoldMemo = { open: undefined, story: null, fight: null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export const foldMemo = (): FoldMemo => memo;

/** Ein Fach öffnen (null: alle schließen). */
export function setOpenFold(open: FoldKey | null): void {
  if (memo.open === open) return;
  memo = { ...memo, open };
  emit();
}

/** Der Einstieg ist gespielt: „Dieser Abend“ klappt zu (`foldAfterStart`). */
export function foldAfterStartPlayed(): void {
  const open = foldAfterStart(memo.open);
  if (open === memo.open) return;
  memo = { ...memo, open };
  emit();
}

/** Von anderswo ein Fach öffnen – etwa das Schild „hier“ über der Karte. */
export const openFold = (key: FoldKey): void => setOpenFold(key);

/**
 * Beginnt ein Kampf, klappt „Kampf“ einmal auf – nur beim ersten Mal für diesen Kampf, nicht bei
 * jedem Zurückkehren zum Spieltisch (dann bleibt, was der Spielleiter geöffnet hat).
 */
export function openFoldForFight(fightId: string): void {
  if (memo.fight === fightId) return;
  memo = { ...memo, fight: fightId, open: 'fight' };
  emit();
}

/** Eine Geschichte in „Im Spiel“ aufklappen (null: alle zu). */
export function setOpenStory(story: string | null): void {
  if (memo.story === story) return;
  memo = { ...memo, story };
  emit();
}

/** Für Tests: alles vergessen. */
export function resetFoldView(): void {
  memo = { open: undefined, story: null, fight: null };
  emit();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useFoldMemo(): FoldMemo {
  return useSyncExternalStore(subscribe, foldMemo, foldMemo);
}
