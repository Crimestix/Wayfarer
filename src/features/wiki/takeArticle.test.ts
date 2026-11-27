/**
 * Ein Name, ein Eintrag: Steckbrief, „Ohne Kategorie“ und „Art festlegen“ legen nie einen
 * zweiten Eintrag eines Namens an (`takeArticle`, `entryForTitle`).
 */
import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { createEntity, type Entity } from '../../domain/schema';
import { sortArticles } from '../welt/unsorted';
import { createArticle, syncFacts, takeArticle } from './actions';
import { titleKey } from './text';

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const named = (name: string): Entity[] =>
    Object.values(db.getSnapshot().entities).filter(
      (entity) => titleKey(entity.name) === titleKey(name),
    );
  return { db, named };
}

describe('Ein Name, ein Eintrag', () => {
  it('Steckbrief: zwei Artikel gleichen Titels legen keinen zweiten und dritten Eintrag an', async () => {
    const { db, named } = await setup();
    db.put('entities', createEntity({ kind: 'place', name: 'Nebelhain' }));
    const one = createArticle(db, { title: 'Nebelhain', text: '> [!steckbrief]\n> Art: Dorf' })!;
    const two = createArticle(db, { title: 'Nebelhain', text: '> [!steckbrief]\n> Art: Dorf' })!;
    const sync = syncFacts(db, [one.id, two.id]);
    expect(sync.created).toHaveLength(0);
    expect(named('Nebelhain')).toHaveLength(1);
  });

  it('Steckbrief: ein Titel, der einem Eintrag mit Artikel gehört, bleibt bei ihm', async () => {
    const { db, named } = await setup();
    const own = createArticle(db, { title: 'Grauwasser' })!;
    db.put(
      'entities',
      createEntity({
        kind: 'place',
        name: 'Grauwasser',
        lk: { resourceId: own.id, title: own.title },
      }),
    );
    const other = createArticle(db, { title: 'Grauwasser', text: '> [!steckbrief]\n> Art: Dorf' })!;
    expect(syncFacts(db, [other.id]).created).toHaveLength(0);
    expect(named('Grauwasser')).toHaveLength(1);
  });

  it('Steckbrief: ein Zweitname wird verbunden statt doppelt angelegt', async () => {
    const { db, named } = await setup();
    const brann = db.put(
      'entities',
      createEntity({ kind: 'person', name: 'Brann Eisenfaust', aliases: ['Brann'] }),
    );
    const article = createArticle(db, {
      title: 'Brann',
      text: '> [!steckbrief]\n> Art: Person',
    })!;
    const sync = syncFacts(db, [article.id]);
    expect(sync.created).toHaveLength(0);
    expect(named('Brann')).toHaveLength(0);
    expect(db.getSnapshot().entities[brann.id]!.lk?.resourceId).toBe(article.id);
    sync.undo();
    expect(db.getSnapshot().entities[brann.id]!.lk).toBeNull();
  });

  it('„Ohne Kategorie“: verbindet den vorhandenen Eintrag, mit Rückgängig', async () => {
    const { db, named } = await setup();
    const brann = db.put(
      'entities',
      createEntity({ kind: 'person', name: 'Brann Eisenfaust', aliases: ['Brann'] }),
    );
    const article = createArticle(db, { title: 'Brann' })!;
    const result = sortArticles(db, [article.id], 'person');
    expect(result.count).toBe(1);
    expect(named('Brann')).toHaveLength(0);
    expect(db.getSnapshot().entities[brann.id]!.lk?.resourceId).toBe(article.id);
    result.undo();
    expect(db.getSnapshot().entities[brann.id]!.lk).toBeNull();
  });

  it('„Art festlegen“: ein vergebener Name bekommt keinen zweiten Eintrag', async () => {
    const { db, named } = await setup();
    const own = createArticle(db, { title: 'Kesselbruck' })!;
    db.put(
      'entities',
      createEntity({
        kind: 'place',
        name: 'Kesselbruck',
        lk: { resourceId: own.id, title: own.title },
      }),
    );
    const other = createArticle(db, { title: 'Kesselbruck' })!;
    const taken = takeArticle(db, other, 'place')!;
    expect(taken.created).toBe(false);
    expect(taken.linked).toBe(false);
    expect(named('Kesselbruck')).toHaveLength(1);
    // Ein freier Name legt wie bisher an.
    const fresh = createArticle(db, { title: 'Moorbrück' })!;
    expect(takeArticle(db, fresh, 'place')!.created).toBe(true);
  });
});
