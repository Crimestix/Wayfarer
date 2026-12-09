/**
 * Reihenfolge im Baum der Seiten: Wohin eine Seite gezogen wird und welchen Sortierschlüssel
 * (`Article.order`, als Text verglichen) sie dort bekommt. Reine Funktionen.
 *
 * Jede Seite kann Unterseiten haben – eine eigene Sorte „Ordner“ gibt es nicht.
 */
import type { Article, CampaignData } from '../../domain/schema';
import { byOrder } from './model';

type Articles = CampaignData['articles'];

/** Tiefstes und höchstes Zeichen, das neue Schlüssel benutzen (druckbares ASCII). */
const LOW = 32;
const HIGH = 127;

/**
 * Ein Schlüssel echt zwischen `low` und `high` (beide ausschließlich). `low` leer = kein unterer
 * Nachbar, `high` null = kein oberer. Gibt null zurück, wenn es keinen gibt (gleiche Schlüssel,
 * Zeichen außerhalb des druckbaren Bereichs) – dann wird die ganze Reihe neu nummeriert.
 */
export function keyBetween(low: string, high: string | null): string | null {
  if (high !== null && !(low < high)) return null;
  let prefix = '';
  let bounded = high !== null;
  for (let i = 0; i < 64; i += 1) {
    const ca = i < low.length ? low.charCodeAt(i) : LOW;
    const cb = !bounded ? HIGH : i < high!.length ? high!.charCodeAt(i) : LOW;
    if (ca > cb) return null;
    if (cb - ca > 1) {
      const key = prefix + String.fromCharCode(Math.floor((ca + cb) / 2));
      return low < key && (high === null || key < high) ? key : null;
    }
    // Gleiche oder benachbarte Zeichen: das untere nehmen. Waren sie benachbart, ist dahinter
    // nach oben alles frei.
    prefix += String.fromCharCode(ca);
    if (ca !== cb) bounded = false;
  }
  return null;
}

/** Fortlaufende Schlüssel gleicher Länge für eine ganze Reihe: „V0001“, „V0002“ … */
export function evenKeys(count: number): string[] {
  const width = Math.max(4, String(count).length);
  return Array.from({ length: count }, (_, i) => `V${String(i + 1).padStart(width, '0')}`);
}

/**
 * Der Platz einer Seite im Baum: ihre übergeordnete Seite, wenn es sie gibt und sie auf derselben
 * Seite des Baums steht – Vorlagen hängen nur unter Vorlagen, gewöhnliche Seiten nur unter
 * gewöhnlichen; sonst steht sie ganz oben ihres Bereichs.
 */
export function treeParentOf(articles: Articles, article: Article): string | null {
  const parent = article.parentId ? articles[article.parentId] : undefined;
  if (!parent || parent.id === article.id) return null;
  return parent.template === article.template ? parent.id : null;
}

/**
 * Die Unterseiten von `parentId` (null = ganz oben) in der Reihenfolge des Baums – die
 * gewöhnlichen Seiten oder, mit `template`, die Vorlagen.
 */
export function siblingsOf(
  articles: Articles,
  parentId: string | null,
  template = false,
): Article[] {
  return Object.values(articles)
    .filter((a) => a.template === template && treeParentOf(articles, a) === parentId)
    .sort(byOrder);
}

/** Liegt `candidate` unter `ancestorId` (oder ist es dieselbe Seite)? */
export function isInside(
  articles: Articles,
  candidate: string | null,
  ancestorId: string,
): boolean {
  const seen = new Set<string>();
  let current = candidate;
  while (current && !seen.has(current)) {
    if (current === ancestorId) return true;
    seen.add(current);
    current = articles[current]?.parentId ?? null;
  }
  return false;
}

/** Wohin eine Seite kommt: unter `parentId`, vor `beforeId` (null = ans Ende). */
export interface Placement {
  parentId: string | null;
  beforeId: string | null;
}

/** Eine Änderung an einer Seite: neuer Platz und Schlüssel. */
export interface PlaceWrite {
  id: string;
  parentId: string | null;
  order: string;
}

/**
 * Was sich ändert, wenn `articleId` an `place` kommt. Leer, wenn sie schon dort steht; null, wenn
 * es nicht geht (in sich selbst oder den eigenen Unterbaum, unbekannte Seite). Meist bekommt nur
 * die gezogene Seite einen Schlüssel; gibt es zwischen den Nachbarn keinen (gleiche Schlüssel aus
 * einer Übernahme), wird die Reihe neu nummeriert – in der Reihenfolge, die man sieht.
 */
export function placePlan(
  articles: Articles,
  articleId: string,
  place: Placement,
): PlaceWrite[] | null {
  const article = articles[articleId];
  if (!article) return null;
  const parentId = place.parentId;
  if (parentId !== null && (!articles[parentId] || isInside(articles, parentId, articleId)))
    return null;
  // Vorlagen und gewöhnliche Seiten bleiben je in ihrem Bereich.
  if (parentId !== null && articles[parentId]!.template !== article.template) return null;
  if (place.beforeId === articleId) return [];
  const side = article.template;
  const others = siblingsOf(articles, parentId, side).filter((a) => a.id !== articleId);
  let at = place.beforeId ? others.findIndex((a) => a.id === place.beforeId) : others.length;
  if (at < 0) at = others.length;
  const currentParent = treeParentOf(articles, article);
  if (currentParent === parentId) {
    const now = siblingsOf(articles, parentId, side).findIndex((a) => a.id === articleId);
    if (now === at) return [];
  }
  const low = others[at - 1]?.order ?? '';
  const high = others[at]?.order ?? null;
  const key = keyBetween(low, high);
  if (key !== null) return [{ id: articleId, parentId, order: key }];
  const row = [...others.slice(0, at), article, ...others.slice(at)];
  const keys = evenKeys(row.length);
  return row
    .map((a, i) => ({ id: a.id, parentId, order: keys[i]! }))
    .filter((w) => {
      const before = articles[w.id]!;
      return w.id === articleId || before.order !== w.order || before.parentId !== w.parentId;
    });
}
