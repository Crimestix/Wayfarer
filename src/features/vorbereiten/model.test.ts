import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { createEntity } from '../../domain/schema';
import { createArticle } from '../wiki/actions';
import { pageText } from '../wiki/text';
import {
  isPrepRoute,
  pageImage,
  pageOwner,
  prepLinkTarget,
  prepRouteOf,
  prepTarget,
  setPageImage,
  startEntityPage,
} from './model';

const IMAGE = 'data:image/webp;base64,AAAA';

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  return { db, data: () => db.getSnapshot() };
}

describe('Vorbereiten: Seiten, Bilder, Adressen', () => {
  it('legt das Bild einer Seite ohne Eintrag als Titelbild ab', async () => {
    const { db, data } = await setup();
    const article = createArticle(db, { title: 'Das alte Zollhaus' })!;
    expect(pageOwner(data(), article.id)).toBeNull();
    expect(pageImage(data(), article.id)).toBeNull();
    setPageImage(db, article.id, IMAGE);
    expect(data().articles[article.id]!.banner).toBe(IMAGE);
    expect(pageImage(data(), article.id)).toBe(IMAGE);
    setPageImage(db, article.id, null);
    expect(pageImage(data(), article.id)).toBeNull();
  });

  it('gibt das Bild einer Seite mit Eintrag dem Eintrag', async () => {
    const { db, data } = await setup();
    const person = db.put('entities', createEntity({ kind: 'person', name: 'Wenna Kalt' }));
    const article = createArticle(db, { title: 'Wenna Kalt' })!;
    // Gleicher Name: Der Artikel wird still der Text des Eintrags (`linkTwins`).
    expect(pageOwner(data(), article.id)?.id).toBe(person.id);
    setPageImage(db, article.id, IMAGE);
    expect(data().entities[person.id]!.image).toBe(IMAGE);
    expect(data().articles[article.id]!.banner).toBeNull();
    expect(pageImage(data(), article.id)).toBe(IMAGE);
  });

  it('führt einen Eintrag zu seinem Artikel oder zu einer leeren Seite', async () => {
    const { db, data } = await setup();
    const place = db.put('entities', createEntity({ kind: 'place', name: 'Graufurt' }));
    expect(prepTarget(data(), place.id)).toEqual({ type: 'empty', entity: place });
    expect(prepTarget(data(), 'gibt-es-nicht')).toEqual({ type: 'missing' });
    expect(prepRouteOf(`/welt/${place.id}`, data())).toBe(`/welt/${place.id}`);
    expect(prepLinkTarget(data(), 'graufurt')).toEqual({ type: 'entity', id: place.id });
    expect(prepLinkTarget(data(), 'Nirgendwo')).toEqual({ type: 'new' });

    const id = startEntityPage(db, place.id, 'Ein Dorf am Fluss.')!;
    const article = data().articles[id]!;
    expect(article.title).toBe('Graufurt');
    expect(data().entities[place.id]!.lk?.resourceId).toBe(id);
    expect(data().entities[place.id]!.kind).toBe('place');
    expect(pageText(data().articles, article, article.docs[0]!)).toContain('Ein Dorf am Fluss.');
    // Kein zweiter Artikel beim nächsten Mal.
    expect(startEntityPage(db, place.id)).toBe(id);
    expect(prepTarget(data(), place.id)).toEqual({ type: 'article', id });
    expect(prepRouteOf(`/welt/${place.id}`, data())).toBe(`/wiki/${id}`);
  });

  it('wechselt nach Vorbereiten auf dieselbe Seite oder zum Start', async () => {
    const { db, data } = await setup();
    const article = createArticle(db, { title: 'Notizen' })!;
    expect(prepRouteOf(`/wiki/${article.id}`, data())).toBe(`/wiki/${article.id}`);
    expect(prepRouteOf('/wiki/weg', data())).toBe('/wiki');
    expect(prepRouteOf('/', data())).toBe('/wiki');
    expect(prepRouteOf('/faeden', data())).toBe('/wiki');
    expect(isPrepRoute('/wiki')).toBe(true);
    expect(isPrepRoute(`/wiki/${article.id}`)).toBe(true);
    expect(isPrepRoute('/welt/abc')).toBe(true);
    expect(isPrepRoute('/kalender')).toBe(false);
    expect(isPrepRoute('/welt')).toBe(false);
  });
});
