import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../../data/db';
import { MemoryStore } from '../../../data/store';
import { demoCampaign } from '../../../data/__fixtures__/demoWorld';
import { DISCARD_FOLDER } from '../../../domain/conflictCopy';
import { ArticleSchema, type Entity } from '../../../domain/schema';
import { discardCopy, takeCopy } from '../copies';
import { conflictPaths, copyView, otherProblems } from '../model';

async function demo() {
  const store = new MemoryStore();
  await CampaignDb.create(store, demoCampaign());
  return store;
}

const firstEntity = (store: MemoryStore): Entity => {
  const path = [...store.files.keys()].find((p) => p.startsWith('entities/'))!;
  return JSON.parse(store.files.get(path)!) as Entity;
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Konfliktkopien (Schritt C6)', () => {
  it('lädt Kopien nie und meldet sie – auch die von Spielstand und Kampagne', async () => {
    const store = await demo();
    const entity = firstEntity(store);
    store.files.set(`entities/${entity.id} (1).json`, JSON.stringify({ ...entity, name: 'Kopie' }));
    store.files.set('state (1).json', store.files.get('state.json')!);
    const db = await CampaignDb.open(store);
    expect(db.getSnapshot().entities[entity.id]!.name).toBe(entity.name);
    expect(conflictPaths(db.problems)).toEqual([
      `entities/${entity.id} (1).json`,
      'state (1).json',
    ]);
    expect(otherProblems(db.problems)).toEqual([]);
  });

  it('meldet eine Kopie, die während des Spiels ankommt, und sagt es den Zuhörern', async () => {
    const store = await demo();
    const entity = firstEntity(store);
    const db = await CampaignDb.open(store);
    let heard = 0;
    db.subscribeProblems(() => heard++);
    store.externalWrite(`entities/${entity.id} (1).json`, JSON.stringify(entity));
    store.externalWrite('campaign (1).json', store.files.get('campaign.json')!);
    await settle();
    expect(conflictPaths(db.getProblems())).toHaveLength(2);
    expect(heard).toBe(2);
    store.externalWrite('campaign (1).json', null);
    await settle();
    expect(conflictPaths(db.getProblems())).toEqual([`entities/${entity.id} (1).json`]);
  });

  it('zeigt die Kopie neben der geltenden Fassung', async () => {
    const store = await demo();
    const entity = firstEntity(store);
    const copyText = JSON.stringify({
      ...entity,
      name: 'Neuer Name',
      updated: '2099-01-01T00:00:00.000Z',
    });
    const db = await CampaignDb.open(store);
    const path = `entities/${entity.id} (1).json`;
    const view = copyView(db.getSnapshot(), path, copyText);
    expect(view).toMatchObject({
      title: entity.name,
      what: 'Eintrag der Welt',
      hasCurrent: true,
      takeable: true,
      age: 'newer',
    });
    expect(view.differences).toContainEqual({
      label: 'Name',
      now: entity.name,
      copy: 'Neuer Name',
    });
    expect(copyView(db.getSnapshot(), path, JSON.stringify(entity))).toMatchObject({
      age: 'same',
      takeable: false,
    });
    expect(copyView(db.getSnapshot(), path, '{"id":').takeable).toBe(false);
  });

  it('„Kopie verwerfen“ legt sie beiseite, ohne zu löschen – mit Rückgängig', async () => {
    const store = await demo();
    const entity = firstEntity(store);
    const copy = `entities/${entity.id} (1).json`;
    const text = JSON.stringify({ ...entity, name: 'Kopie' });
    store.files.set(copy, text);
    const db = await CampaignDb.open(store);
    const undo = await discardCopy(db, copy);
    expect(store.files.has(copy)).toBe(false);
    expect(store.files.get(`${DISCARD_FOLDER}/${copy}`)).toBe(text);
    expect(conflictPaths(db.getProblems())).toEqual([]);
    // Beiseitegelegtes wird beim nächsten Öffnen weder geladen noch gemeldet.
    const reopened = await CampaignDb.open(store);
    expect(reopened.problems).toEqual([]);
    expect(reopened.getSnapshot().entities[entity.id]!.name).toBe(entity.name);
    // Eine zweite Kopie gleichen Namens landet daneben, nie darüber.
    store.files.set(copy, '{}');
    const again = await CampaignDb.open(store);
    await discardCopy(again, copy);
    expect(store.files.get(`${DISCARD_FOLDER}/${copy}`)).toBe(text);
    expect(store.files.get(`${DISCARD_FOLDER}/entities/${entity.id} (1) 2.json`)).toBe('{}');
    // Rückgängig legt die erste Kopie zurück.
    await undo();
    expect(store.files.get(copy)).toBe(text);
    expect(conflictPaths(db.getProblems())).toEqual([copy]);
  });

  it('„Diese Fassung nehmen“ macht die Kopie geltend und nimmt das auf Wunsch zurück', async () => {
    const store = await demo();
    const entity = firstEntity(store);
    const copy = `entities/${entity.id} (1).json`;
    store.files.set(copy, JSON.stringify({ ...entity, name: 'Aus der Kopie', notes: 'dort' }));
    const db = await CampaignDb.open(store);
    const undo = await takeCopy(db, copy);
    expect(db.getSnapshot().entities[entity.id]).toMatchObject({
      name: 'Aus der Kopie',
      notes: 'dort',
    });
    expect(conflictPaths(db.getProblems())).toEqual([]);
    expect(store.files.has(`${DISCARD_FOLDER}/${copy}`)).toBe(true);
    await db.flush();
    expect(JSON.parse(store.files.get(`entities/${entity.id}.json`)!).name).toBe('Aus der Kopie');
    await undo();
    expect(db.getSnapshot().entities[entity.id]!.name).toBe(entity.name);
    expect(store.files.has(copy)).toBe(true);
    expect(conflictPaths(db.getProblems())).toEqual([copy]);
  });

  it('nimmt eine Kopie des Spielstands, aber nie Weltzeit, Ort oder Teilgruppen', async () => {
    const store = await demo();
    const state = JSON.parse(store.files.get('state.json')!) as {
      now: number;
      nameMemory: boolean;
      placeId: string | null;
    };
    store.files.set(
      'state (1).json',
      JSON.stringify({
        ...state,
        now: state.now + 60,
        placeId: 'anderswo',
        nameMemory: !state.nameMemory,
      }),
    );
    const db = await CampaignDb.open(store);
    const view = copyView(db.getSnapshot(), 'state (1).json', store.files.get('state (1).json')!);
    expect(view.takeable).toBe(true);
    expect(view.note).toMatch(/Weltzeit/);
    expect(view.differences.map((row) => row.label)).not.toContain('Weltzeit');
    const undo = await takeCopy(db, 'state (1).json');
    expect(db.getSnapshot().state).toMatchObject({
      now: state.now,
      placeId: state.placeId,
      nameMemory: !state.nameMemory,
    });
    expect(store.files.has('state (1).json')).toBe(false);
    await undo();
    expect(db.getSnapshot().state.nameMemory).toBe(state.nameMemory);
    expect(store.files.has('state (1).json')).toBe(true);
    // Unterscheidet sich die Kopie nur in der Weltzeit, gibt es nichts zu nehmen.
    const onlyTime = JSON.stringify({ ...state, now: state.now + 60 });
    expect(copyView(db.getSnapshot(), 'state (1).json', onlyTime).takeable).toBe(false);
  });

  it('legt beim Nehmen eines Artikels den bisherigen Wortlaut als frühere Fassung ab', async () => {
    const store = await demo();
    const article = ArticleSchema.parse({
      id: 'artikel1',
      title: 'Ein Artikel',
      docs: [{ id: 'seite1', title: '', kind: 'page', text: 'Der alte Wortlaut.' }],
    });
    store.files.set('articles/artikel1.json', JSON.stringify(article));
    const copy = 'articles/artikel1 (1).json';
    store.files.set(
      copy,
      JSON.stringify({ ...article, docs: [{ ...article.docs[0]!, text: 'Der neue Wortlaut.' }] }),
    );
    const db = await CampaignDb.open(store);
    await takeCopy(db, copy);
    expect(db.getSnapshot().articles.artikel1!.docs[0]!.text).toBe('Der neue Wortlaut.');
    const versions = Object.values(db.getSnapshot().versions).filter(
      (v) => v.articleId === 'artikel1',
    );
    expect(versions.map((v) => v.text)).toContain('Der alte Wortlaut.');
  });

  it('lässt eine Kopie eines Eintrags der Chronik nur ansehen und verwerfen', async () => {
    const store = await demo();
    const path = [...store.files.keys()].find((p) => p.startsWith('chronicle/'))!;
    const entry = JSON.parse(store.files.get(path)!) as { id: string; text: string };
    const copy = path.replace(/\.json$/, ' (1).json');
    store.files.set(copy, JSON.stringify({ ...entry, text: 'anders' }));
    const db = await CampaignDb.open(store);
    const view = copyView(db.getSnapshot(), copy, store.files.get(copy)!);
    expect(view.takeable).toBe(false);
    expect(view.note).toMatch(/Chronik/);
    await expect(takeCopy(db, copy)).rejects.toThrow();
    expect(db.getSnapshot().chronicle[entry.id]!.text).toBe(entry.text);
  });

  it('hält eine beschädigte echte Datei mit Bindestrichen in der Kennung nie für eine Kopie', async () => {
    const store = await demo();
    const entity = firstEntity(store);
    // Kennungen aus LegendKeeper und v157 tragen Bindestriche; die Datei ist nur halb geschrieben.
    const path = 'relations/lk-a1b2-ally-c3d4.json';
    store.files.set(path, '{"id":"lk-a1b2-ally-c3d4","from":');
    const entityPath = `entities/lk-${entity.id}-x.json`;
    store.files.set(entityPath, JSON.stringify({ id: `lk-${entity.id}-x`, kind: 'unbekannt' }));
    const db = await CampaignDb.open(store);
    expect(conflictPaths(db.problems)).toEqual([]);
    expect(otherProblems(db.problems).map((p) => p.path)).toEqual([entityPath, path]);
    await expect(discardCopy(db, path)).rejects.toThrow();
    await expect(discardCopy(db, entityPath)).rejects.toThrow();
    expect(store.files.has(path)).toBe(true);
    expect(store.files.has(entityPath)).toBe(true);
  });

  it('liest beim Öffnen nichts bei den verworfenen Kopien – auch nichts, was wie eine Datei aussieht', async () => {
    const store = await demo();
    const entity = firstEntity(store);
    store.files.set(
      `${DISCARD_FOLDER}/entities/${entity.id}.json`,
      JSON.stringify({ ...entity, name: 'Alt' }),
    );
    store.files.set(`${DISCARD_FOLDER}/state.json`, store.files.get('state.json')!);
    store.files.set(`${DISCARD_FOLDER}/entities/kaputt.json`, '{');
    const db = await CampaignDb.open(store);
    expect(db.problems).toEqual([]);
    expect(db.getSnapshot().entities[entity.id]!.name).toBe(entity.name);
  });

  it('verschiebt nie eine Datei des Spielstands', async () => {
    const store = await demo();
    const entity = firstEntity(store);
    const db = await CampaignDb.open(store);
    await expect(discardCopy(db, `entities/${entity.id}.json`)).rejects.toThrow();
    await expect(db.setAside('state.json', `${DISCARD_FOLDER}/state.json`)).rejects.toThrow();
    expect(store.files.has(`entities/${entity.id}.json`)).toBe(true);
  });
});
