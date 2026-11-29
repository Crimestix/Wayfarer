import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { setAttitude } from '../../data/actions';
import { findRelation, relationPairs } from '../../domain/derive';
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

  it('eine von Hand angelegte Beziehung behält ihre Art und gehört nie dem Artikel', async () => {
    const { db, between } = await setup();
    const guild = db.put('entities', createEntity({ kind: 'faction', name: 'Graue Gilde' }));
    const odo = db.put('entities', createEntity({ kind: 'person', name: 'Odo Brack' }));
    db.put(
      'relations',
      createRelation({ from: odo.id, to: guild.id, type: 'leads', note: 'seit dem Brand' }),
    );
    const article = createArticle(db, {
      title: 'Odo Brack',
      text: '> [!steckbrief]\n> Fraktion: Graue Gilde',
    })!;
    syncFacts(db, [article.id]);
    expect(between(odo, guild)).toMatchObject([
      { type: 'leads', articleId: null, note: 'seit dem Brand' },
    ]);

    // Die Zeile fällt weg: Die Beziehung des Spielleiters bleibt mit ihrer Notiz.
    const doc = db.getSnapshot().articles[article.id]!.docs[0]!;
    savePageText(db, article.id, doc.id, 'Ein Händler.');
    syncFacts(db, [article.id]);
    expect(between(odo, guild)).toMatchObject([{ type: 'leads', note: 'seit dem Brand' }]);
  });

  it('eine beendete Beziehung bleibt Geschichte, die aus dem Steckbrief entsteht daneben', async () => {
    const { db, between } = await setup();
    const guild = db.put('entities', createEntity({ kind: 'faction', name: 'Graue Gilde' }));
    const odo = db.put('entities', createEntity({ kind: 'person', name: 'Odo Brack' }));
    const old = db.put(
      'relations',
      createRelation({ from: odo.id, to: guild.id, type: 'enemy', ended: true }),
    );
    const article = createArticle(db, {
      title: 'Odo Brack',
      text: '> [!steckbrief]\n> Fraktion: Graue Gilde',
    })!;
    const sync = syncFacts(db, [article.id]);
    const now = between(odo, guild);
    expect(now).toHaveLength(2);
    expect(db.getSnapshot().relations[old.id]).toMatchObject({ type: 'enemy', ended: true });
    expect(now.find((r) => r.id !== old.id)).toMatchObject({
      type: 'member',
      articleId: article.id,
    });
    expect(now.find((r) => r.id !== old.id)?.ended).toBeFalsy();
    sync.undo();
    expect(between(odo, guild)).toMatchObject([{ id: old.id, type: 'enemy' }]);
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

  it('eine beendete Beziehung wird bei „Schwester von“ nicht umgeschrieben', async () => {
    const { db, between } = await setup();
    const mira = db.put('entities', createEntity({ kind: 'person', name: 'Mira Hollen' }));
    const odo = db.put('entities', createEntity({ kind: 'person', name: 'Odo Hollen' }));
    const feud = db.put(
      'relations',
      createRelation({ from: mira.id, to: odo.id, type: 'enemy', ended: true }),
    );
    const undo = acceptHint(db, {
      key: `family:${mira.id}>${odo.id}`,
      from: mira,
      to: odo,
      type: 'family',
      sentence: 'Mira ist die Schwester von Odo Hollen.',
    });
    const now = between(mira, odo);
    expect(now).toHaveLength(2);
    expect(db.getSnapshot().relations[feud.id]).toMatchObject({ type: 'enemy', ended: true });
    const fresh = now.find((r) => r.id !== feud.id)!;
    expect(fresh.type).toBe('family');
    expect(fresh.kin).not.toBeNull();
    expect(fresh.ended).toBeFalsy();
    undo();
    expect(between(mira, odo)).toMatchObject([{ id: feud.id, type: 'enemy' }]);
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

describe('neben einer beendeten Beziehung gilt die laufende', () => {
  it('Lesen, Ändern und Haltung treffen die neue, die beendete bleibt Geschichte', async () => {
    const { db, between } = await setup();
    const guild = db.put('entities', createEntity({ kind: 'faction', name: 'Graue Gilde' }));
    const odo = db.put('entities', createEntity({ kind: 'person', name: 'Odo Brack' }));
    const old = db.put(
      'relations',
      createRelation({ from: odo.id, to: guild.id, type: 'enemy', note: 'alt', attitude: 2 }),
    );
    db.patch('relations', old.id, { ended: true });
    const article = createArticle(db, {
      title: 'Odo Brack',
      text: '> [!steckbrief]\n> Fraktion: Graue Gilde',
    })!;
    syncFacts(db, [article.id]);
    const fresh = between(odo, guild).find((r) => r.id !== old.id)!;
    expect(fresh).toMatchObject({ type: 'member', ended: false, attitude: 2 });

    const data = db.getSnapshot();
    expect(findRelation(data, odo.id, guild.id)?.id).toBe(fresh.id);
    expect(relationPairs(data, odo.id).find((p) => p.otherId === guild.id)?.outgoing?.id).toBe(
      fresh.id,
    );

    // Das Fenster speichert über relate: Die neue bekommt die Art, die alte bleibt beendet.
    relate(db, { from: odo.id, to: guild.id, type: 'leads' });
    setAttitude(db, odo.id, guild.id, 4, '', 'given');
    const now = db.getSnapshot().relations;
    expect(now[fresh.id]).toMatchObject({ type: 'leads', ended: false, attitude: 4 });
    expect(now[old.id]).toMatchObject({ type: 'enemy', ended: true, note: 'alt', attitude: 2 });
  });

  it('ein angenommener Satz neben einer beendeten wird nicht wieder vorgeschlagen', async () => {
    const { db } = await setup();
    const mira = db.put('entities', createEntity({ kind: 'person', name: 'Mira Hollen' }));
    const odo = db.put('entities', createEntity({ kind: 'person', name: 'Odo Hollen' }));
    db.put('relations', createRelation({ from: mira.id, to: odo.id, type: 'enemy', ended: true }));
    const hint = {
      key: `family:${mira.id}>${odo.id}`,
      from: mira,
      to: odo,
      type: 'family',
      sentence: 'Mira ist die Schwester von Odo Hollen.',
    };
    acceptHint(db, hint);
    const found = findRelation(db.getSnapshot(), mira.id, odo.id);
    expect(found).toMatchObject({ type: 'family', ended: false });
  });
});
