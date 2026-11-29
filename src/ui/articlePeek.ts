/**
 * Einen Artikel ohne Eintrag lesen, ohne die Seite zu verlassen (Vision 5.3): Suche, Fadenbrett
 * und Spieltisch öffnen ihn als Fenster über der Seite (`ArticleDialog`, Gastgeber im Gerüst).
 * Einträge der Welt gehen ins Seitenblatt (`openSheet`).
 */
import { useSyncExternalStore } from 'react';

let open: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null) {
  if (open === next) return;
  open = next;
  listeners.forEach((listener) => listener());
}

/** Öffnet einen Artikel zum Lesen über der Seite. */
export const openArticlePeek = (articleId: string): void => set(articleId);
/** Schließt das Fenster. */
export const closeArticlePeek = (): void => set(null);
/** Der offene Artikel (ohne React). */
export const articlePeekOpen = (): string | null => open;

export function useArticlePeek(): string | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => open,
  );
}
