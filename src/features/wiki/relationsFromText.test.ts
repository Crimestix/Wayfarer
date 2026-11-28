import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { createEntity, createRelation, type Entity } from '../../domain/schema';
import { relate } from '../welt/actions';
import { acceptHint, createArticle, savePageText, syncFacts } from './actions';
import { relationHints } from './sentences';

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const between = (a: Entity, b: Entity) =>
    Object.values(db.getSnapshot().relations).filter(
      (r) => (r.from === a.id && r.to === b.id) || (r.from === b.id && r.to === a.id),
    );
  return { db, between };
}

describe('Beziehungen aus dem Steckbrief gehören nach einer Hand-Änderung dem Spielleiter', () => {
  it('eine von Hand geänderte Art bleibt, wenn der Text danach neu gelesen wird', async () => {
    const { db, between } = await setup();
    const guild = db.put('entities', createEntity({ kind: 'faction', name: 'Graue Gilde' }));
    const article = createArticle(db, {
      title: 'Mira Hollen',
      text: '> [!steckbrief]\n> Art: Person\n> Fraktion: Graue Gilde\n\nSie lebt am Hafen.',
    })!;
    syncFacts(db, [article.id]);
    const mira = Object.values(db.getSnapshot().entities).find((e) => e.name === 'Mira Hollen')!;
    expect(between(mira, guild)).toMatchObject([{ type: 'member', articleId: article.id }]);

    // Von Hand: Mira führt die Gilde.
    const hand = relate(db, { from: mira.id, to: guild.id, type: 'leads' })!;
    expect(hand.relation).toMatchObject({ type: 'leads', articleId: null });

    // Ein Tippfehler im Fließtext, der Artikel wird neu gelesen: Die Anführerin bleibt.
    const doc = db.getSnapshot().articles[article.id]!.docs[0]!;
    savePageText(db, article.id, doc.id, doc.text.replace('Hafen', 'Hafne'));
    syncFacts(db, [article.id]);
    expect(between(mira, guild)).toMatchObject([{ type: 'leads' }]);
    expect(between(mira, guild)).toHaveLength(1);

    // Rückgängig der Hand-Änderung gibt die Beziehung wieder dem Artikel.
    hand.undo();
    expect(between(mira, guild)).toMatchObject([{ type: 'member', articleId: article.id }]);
  });

  it('der Steckbrief legt über relate an – eine vorhandene Beziehung wird keine zweite', async () => {
    const { db, between } = await setup();
    const guild = db.put('entities', createEntity({ kind: 'faction', name: 'Graue Gilde' }));
    const odo = db.put('entities', createEntity({ kind: 'person', name: 'Odo Brack' }));
    db.put('relations', createRelation({ from: odo.id, to: guild.id, type: 'knows' }));
    const article = createArticle(db, {
      title: 'Odo Brack',
      text: '> [!steckbrief]\n> Fraktion: Graue Gilde',
    })!;
    const sync = syncFacts(db, [article.id]);
    expect(between(odo, guild)).toMatchObject([{ type: 'member', articleId: article.id }]);
    sync.undo();
    expect(between(odo, guild)).toMatchObject([{ type: 'knows', articleId: null }]);
  });
});

describe('Vorschläge aus Sätzen laufen über relate', () => {
  it('bei vorhandenem „kennt“ ergibt „Schwester von“ genau eine Beziehung', async () => {
    const { db, between } = await setup();
    const mira = db.put('entities', createEntity({ kind: 'person', name: 'Mira Hollen' }));
    const odo = db.put('entities', createEntity({ kind: 'person', name: 'Odo Hollen' }));
    const knows = db.put('relations', createRelation({ from: odo.id, to: mira.id, type: 'knows' }));
    const undo = acceptHint(db, {
      key: `family:${mira.id}>${odo.id}`,
      from: mira,
      to: odo,
      type: 'family',
      sentence: 'Mira ist die Schwester von Odo Hollen.',
    });
    const now = between(mira, odo);
    expect(now).toHaveLength(1);
    expect(now[0]!.type).toBe('family');
    expect(now[0]!.kin).not.toBeNull();
    undo();
    expect(between(mira, odo)).toMatchObject([
      { id: knows.id, from: odo.id, type: 'knows', kin: null },
    ]);
  });

  it('was in einer Richtung schon steht, wird nicht noch einmal vorgeschlagen', async () => {
    const { db } = await setup();
    const mira = db.put('entities', createEntity({ kind: 'person', name: 'Mira Hollen' }));
    const odo = db.put('entities', createEntity({ kind: 'person', name: 'Odo Hollen' }));
    createArticle(db, { title: 'Odo Hollen', text: 'Ein Fischer.' });
    const article = createArticle(db, {
      title: 'Mira Hollen',
      text: 'Sie ist die Freundin von [[Odo Hollen]].',
    })!;
    const owner = Object.values(db.getSnapshot().entities).find(
      (e) => e.lk?.resourceId === article.id,
    );
    expect(owner?.id).toBe(mira.id);
    const hints = () =>
      relationHints(db.getSnapshot(), db.getSnapshot().articles[article.id]!, owner);
    expect(hints().map((h) => h.type)).toContain('friend');
    db.put('relations', createRelation({ from: odo.id, to: mira.id, type: 'friend' }));
    expect(hints().map((h) => h.type)).not.toContain('friend');
  });
});
