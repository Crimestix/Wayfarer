/**
 * Vorbereiten (schlank) – die Rechnung hinter der Schreib-Ansicht (`docs/VORBEREITEN-SCHLANK.md`).
 * Rein bis auf die Befehle unten, die über die vorhandenen Wege schreiben: Seiten sind die Artikel
 * des Wikis, Einträge der Welt entstehen weiter still über `linkTwins` und den Steckbrief.
 */
import type { CampaignDb } from '../../data/db';
import type { CampaignData, Entity } from '../../domain/schema';
import { isWorldEntity } from '../welt/model';
import { continueWriting, createArticleOfKind } from '../wiki/actions';
import { entryForTitle } from '../wiki/facts';
import { entitiesOfArticle } from '../wiki/model';

type Data = Pick<CampaignData, 'entities' | 'articles'>;

/** Der Eintrag der Welt, dem eine Seite gehört – oder null. */
export function pageOwner(data: Data, articleId: string): Entity | null {
  const owners = entitiesOfArticle(data as CampaignData, articleId);
  return owners.find((entity) => isWorldEntity(entity)) ?? owners[0] ?? null;
}

/** Das Bild einer Seite: das des Eintrags, sonst das Titelbild des Artikels. */
export function pageImage(data: Data, articleId: string): string | null {
  const owner = pageOwner(data, articleId);
  if (owner?.image) return owner.image;
  return data.articles[articleId]?.banner ?? null;
}

/**
 * Setzt das Bild einer Seite (null = entfernen): Gehört sie einem Eintrag, ist es dessen Bild,
 * sonst das Titelbild des Artikels. Kein neues Feld.
 */
export function setPageImage(db: CampaignDb, articleId: string, image: string | null): void {
  const data = db.getSnapshot();
  const article = data.articles[articleId];
  if (!article) return;
  const owner = pageOwner(data, articleId);
  db.batch(() => {
    if (owner) {
      db.patch('entities', owner.id, { image });
      // Ein altes Titelbild stünde sonst weiter da, wenn das Bild entfernt wird.
      if (image === null && article.banner) db.patch('articles', articleId, { banner: null });
    } else db.patch('articles', articleId, { banner: image });
  });
}

/** Setzt das Bild eines Eintrags ohne Artikel (die leere Seite in Vorbereiten). */
export function setEntryImage(db: CampaignDb, entityId: string, image: string | null): void {
  if (db.getSnapshot().entities[entityId]) db.patch('entities', entityId, { image });
}

/** Wohin ein Eintrag in Vorbereiten führt: zu seinem Artikel oder zu einer leeren Seite. */
export type PrepTarget =
  { type: 'article'; id: string } | { type: 'empty'; entity: Entity } | { type: 'missing' };

export function prepTarget(data: Data, entityId: string): PrepTarget {
  const entity = data.entities[entityId];
  if (!entity) return { type: 'missing' };
  const articleId = entity.lk?.resourceId;
  if (articleId && data.articles[articleId]) return { type: 'article', id: articleId };
  return { type: 'empty', entity };
}

/**
 * Ein Verweis ins Leere (`[[Name]]` ohne Artikel): Gibt es einen Eintrag dieses Namens ohne
 * Artikel, wird dessen Seite geschrieben – sonst entsteht eine neue Seite.
 */
export function prepLinkTarget(
  data: Data,
  title: string,
): { type: 'entity'; id: string } | { type: 'new' } {
  const named = entryForTitle(data, title);
  if (named && 'free' in named) return { type: 'entity', id: named.free.id };
  return { type: 'new' };
}

/** Die Adresse beim Wechsel nach Vorbereiten: dieselbe Seite, wenn es eine gibt, sonst der Start. */
export function prepRouteOf(location: string, data: Data): string {
  const [, area, id] = location.split('/');
  if (area === 'wiki' && id && data.articles[id]) return `/wiki/${id}`;
  if (area === 'welt' && id) {
    const target = prepTarget(data, id);
    if (target.type === 'article') return `/wiki/${target.id}`;
    if (target.type === 'empty') return `/welt/${id}`;
  }
  return '/wiki';
}

/** Ist das eine Adresse, die Vorbereiten zeigt? Sonst führt es zum Start. */
export function isPrepRoute(location: string): boolean {
  return location === '/wiki' || /^\/(wiki|welt)\/[^/]+$/.test(location);
}

/**
 * Schreibt die erste Seite eines Eintrags ohne Artikel: Der Artikel entsteht ohne Gerüst unter
 * dem Namen des Eintrags und wird mit ihm verbunden (vorhandener Weg) – dann steht das Getippte
 * darin. Gibt die Kennung des Artikels zurück.
 */
export function startEntityPage(db: CampaignDb, entityId: string, typed = ''): string | null {
  const entity = db.getSnapshot().entities[entityId];
  if (!entity) return null;
  const existing = entity.lk?.resourceId;
  if (existing && db.getSnapshot().articles[existing]) return existing;
  const created = createArticleOfKind(db, {
    title: entity.name,
    kind: null,
    scaffold: false,
    entityId: entity.id,
  });
  if (!created) return null;
  if (typed) continueWriting(db, created.article.id, typed);
  return created.article.id;
}
