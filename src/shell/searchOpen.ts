/**
 * Wohin ein Treffer der Suche führt (Vision 5.3: „Nachsehen bleibt am Tisch und auf dem Brett“).
 * Außerhalb der Welt bleibt man, wo man ist: Einträge öffnen das Seitenblatt, Geschichten liegen
 * dort zum Lesen, Artikel ohne Eintrag öffnen sich als Fenster über der Seite. In der Welt (und
 * für alles andere) führt ein Treffer wie bisher auf seine Seite.
 */
import { sheetOpensAt, storySheetKey } from '../ui/sideSheet';

export type SearchOpen =
  /** Ins Seitenblatt (Eintrag oder Geschichte, Schlüssel wie in `openSheet`). */
  | { type: 'sheet'; key: string }
  /** Ein Artikel ohne Eintrag zum Lesen über der Seite (`openArticlePeek`). */
  | { type: 'article'; id: string }
  /** Auf die Seite des Treffers. */
  | { type: 'navigate' };

export function searchOpens(
  hit: { sheetId?: string; storyId?: string; articleId?: string },
  location: string,
): SearchOpen {
  if (!sheetOpensAt(location)) return { type: 'navigate' };
  if (hit.sheetId) return { type: 'sheet', key: hit.sheetId };
  // Auf dem Blatt der Geschichte selbst gibt es nichts nachzulesen.
  if (hit.storyId && location !== `/geschichte/${hit.storyId}`)
    return { type: 'sheet', key: storySheetKey(hit.storyId) };
  if (hit.articleId) return { type: 'article', id: hit.articleId };
  return { type: 'navigate' };
}
