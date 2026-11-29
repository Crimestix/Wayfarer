/**
 * Das Seitenblatt (Rückmeldung des Spielleiters, 17. 11. 2026: „Dinge entstehen an einer Seite,
 * man muss woanders hin, wieder zurück“): Ein Name, auf den man am Spieltisch, auf dem Fadenbrett
 * oder auf einem Blatt klickt, öffnet seine Seite rechts daneben – die eigene Seite bleibt offen.
 * Weitere Namen darin legen sich darauf („Zurück“ führt zum vorigen). In der Welt selbst führen
 * Namen wie bisher auf ihre Seite.
 *
 * Auf dem Stapel liegen Einträge der Welt (ihre Kennung) und Geschichten zum Lesen
 * (`storySheetKey`). Ob eine Seite gleich ganz gezeigt wird („Alles hier zeigen“), merkt sich das
 * Blatt je Seite (`openSheet(id, { full: true })`).
 */
import { useSyncExternalStore } from 'react';

let stack: readonly string[] = [];
/** Die Seite, die ganz gezeigt wird (statt nur zum Nachschlagen). */
let full: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Höchstens so viele Seiten liegen aufeinander – die älteste fällt weg. */
const MOST = 8;

const STORY = 'story:';
/** Eine Geschichte zum Lesen im Seitenblatt. */
export const storySheetKey = (storyId: string): string => STORY + storyId;
/** Die Geschichte hinter einer Seite des Blatts – null, wenn es ein Eintrag ist. */
export const sheetStoryId = (key: string): string | null =>
  key.startsWith(STORY) ? key.slice(STORY.length) : null;

/**
 * Öffnet die Seite eines Eintrags (oder einer Geschichte, `storySheetKey`) im Seitenblatt; liegt
 * sie schon oben, bleibt alles. Mit `full` steht gleich die ganze Seite da.
 */
export function openSheet(id: string, options: { full?: boolean } = {}): void {
  const nextFull = options.full ? id : full;
  if (stack[stack.length - 1] === id && nextFull === full) return;
  stack = [...stack.filter((entry) => entry !== id), id].slice(-MOST);
  full = nextFull;
  emit();
}

/** Zeigt eine offene Seite ganz („Alles hier zeigen“). */
export function showFullSheet(id: string): void {
  if (full === id) return;
  full = id;
  emit();
}

/** Eine Seite zurück; die letzte schließt das Blatt. */
export function sheetBack(): void {
  stack = stack.slice(0, -1);
  if (!stack.length) full = null;
  emit();
}

/** Schließt das Seitenblatt ganz. */
export function closeSheet(): void {
  if (!stack.length) return;
  stack = [];
  full = null;
  emit();
}

/** Die Seiten im Blatt, die oberste zuletzt (ohne React). */
export const sheetStack = (): readonly string[] => stack;
/** Die Seite, die ganz gezeigt wird (ohne React). */
export const sheetFull = (): string | null => full;

/** Die Seiten im Blatt, die oberste zuletzt. */
export function useSheetStack(): readonly string[] {
  return useSyncExternalStore(subscribe, () => stack);
}

/** Die Seite, die ganz gezeigt wird. */
export function useSheetFull(): string | null {
  return useSyncExternalStore(subscribe, () => full);
}

/** In der Welt (`/welt`, `/wiki`) führen Namen auf ihre Seite; überall sonst ins Seitenblatt. */
export const sheetOpensAt = (location: string): boolean => !/^\/(welt|wiki)(\/|$)/.test(location);
