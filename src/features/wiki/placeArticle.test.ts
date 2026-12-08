import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { createEntity } from '../../domain/schema';
import { createArticle, createArticleAt, deleteArticle, placeArticle } from './actions';
import { siblingsOf } from './treeOrder';

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const make = (title: string, parentId: string | null = null) =>
    createArticle(db, { title, parentId })!;
  const order = (parentId: string | null) =>
    siblingsOf(db.getSnapshot().articles, parentId).map((a) => a.title);
  return { db, make, order };
}

describe('placeArticle', () => {
  it('sortiert um und nimmt es zurück', async () => {
    const { db, make, order } = await setup();
    make('Erste');
    make('Zweite');
    const third = make('Dritte');
    const first = Object.values(db.getSnapshot().articles).find((a) => a.title === 'Erste')!;
    const undo = placeArticle(db, third.id, { parentId: null, beforeId: first.id })!;
    expect(order(null)).toEqual(['Dritte', 'Erste', 'Zweite']);
    undo();
    expect(order(null)).toEqual(['Erste', 'Zweite', 'Dritte']);
  });
  it('legt hinein, nie in den eigenen Unterbaum', async () => {
    const { db, make, order } = await setup();
    const outer = make('Außen');
    const inner = make('Innen', outer.id);
    const other = make('Anderes');
    expect(placeArticle(db, outer.id, { parentId: inner.id, beforeId: null })).toBeNull();
    expect(placeArticle(db, other.id, { parentId: inner.id, beforeId: null })).not.toBeNull();
    expect(order(inner.id)).toEqual(['Anderes']);
  });
});

describe('createArticleAt', () => {
  it('legt an der Stelle an und nimmt es ganz zurück', async () => {
    const { db, make, order } = await setup();
    const a = make('Eins');
    make('Zwei');
    const made = createArticleAt(db, 'Neu', { parentId: null, beforeId: a.id })!;
    expect(order(null)).toEqual(['Neu', 'Eins', 'Zwei']);
    made.undo();
    expect(order(null)).toEqual(['Eins', 'Zwei']);
  });
  it('verbindet einen Eintrag gleichen Namens statt einen zweiten anzulegen', async () => {
    const { db } = await setup();
    const entity = db.put('entities', createEntity({ kind: 'person', name: 'Die Schmiedin' }));
    const count = Object.keys(db.getSnapshot().entities).length;
    const made = createArticleAt(db, 'Die Schmiedin', { parentId: null, beforeId: null })!;
    expect(Object.keys(db.getSnapshot().entities).length).toBe(count);
    expect(db.getSnapshot().entities[entity.id]!.lk?.resourceId).toBe(made.article.id);
    made.undo();
    expect(db.getSnapshot().entities[entity.id]!.lk).toBeNull();
  });
});

describe('deleteArticle', () => {
  it('setzt die Unterseiten an die Stelle der gelöschten und nimmt es zurück', async () => {
    const { db, make, order } = await setup();
    make('Vorher');
    const folder = make('Ordner');
    make('Nachher');
    make('Erste Unterseite', folder.id);
    make('Zweite Unterseite', folder.id);
    const undo = deleteArticle(db, folder.id)!;
    expect(order(null)).toEqual(['Vorher', 'Erste Unterseite', 'Zweite Unterseite', 'Nachher']);
    undo();
    expect(order(null)).toEqual(['Vorher', 'Ordner', 'Nachher']);
    expect(order(folder.id)).toEqual(['Erste Unterseite', 'Zweite Unterseite']);
  });
  it('setzt Unterseiten einer Unterseite in ihre Reihe', async () => {
    const { db, make, order } = await setup();
    const top = make('Oben');
    make('A', top.id);
    const mid = make('Mitte', top.id);
    make('B', top.id);
    make('Innen', mid.id);
    deleteArticle(db, mid.id);
    expect(order(top.id)).toEqual(['A', 'Innen', 'B']);
  });
});
