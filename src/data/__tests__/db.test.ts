import { describe, expect, it } from 'vitest';
import { createEntity, type Entity } from '../../domain/schema';
import { ELARIS_CALENDAR, ELARIS_START } from '../../domain/time/elaris';
import { recordFiled } from '../../features/chronik/actions';
import { CampaignDb } from '../db';
import { recordEntry } from '../record';
import { emptyCampaign } from '../seed';
import { MemoryStore } from '../store';

/** Lässt den Zeitgeber der Dateiüberwachung und alle Promise-Ketten einmal laufen. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function setup() {
  const store = new MemoryStore();
  const db = await CampaignDb.create(
    store,
    emptyCampaign('Testwelt', ELARIS_CALENDAR, ELARIS_START),
  );
  const add = <E extends Entity>(entity: E): E => db.put('entities', entity) as E;
  const a = add(createEntity({ kind: 'place', name: 'Hohenfurt' }));
  const b = add(createEntity({ kind: 'person', name: 'Mira Tannhaus' }));
  await db.flush();
  // B wird von außen unlesbar: Wayfarer überschreibt die Datei nie, jede Änderung an B wirft.
  store.externalWrite(`entities/${b.id}.json`, '{kaputt');
  await settle();
  expect(db.problems.map((p) => p.path)).toEqual([`entities/${b.id}.json`]);
  return { store, db, a, b };
}

describe('db.batch – alles oder nichts', () => {
  it('nimmt alles zurück, wenn ein Schritt wirft', async () => {
    const { store, db, a, b } = await setup();
    const before = db.getSnapshot();
    const fileA = store.files.get(`entities/${a.id}.json`);
    const mark = db.changeMark();
    expect(() =>
      db.batch(() => {
        db.put('entities', { ...a, name: 'Hohenfurt am See' });
        db.patch('entities', b.id, { name: 'Mira' });
      }),
    ).toThrow(/unlesbare Datei/);
    expect(db.getSnapshot()).toBe(before);
    expect(db.getSnapshot().entities[a.id]!.name).toBe('Hohenfurt');
    expect(db.hasUnsavedChanges()).toBe(false);
    expect(db.changeMark()).toBe(mark);
    expect(db.getStatus()).toBe('saved');
    await db.flush();
    expect(store.files.get(`entities/${a.id}.json`)).toBe(fileA);
    expect(store.files.get(`entities/${b.id}.json`)).toBe('{kaputt');
  });

  it('lässt Wartendes von vorher stehen und benachrichtigt nicht', async () => {
    const { db, a, b } = await setup();
    db.patch('entities', a.id, { name: 'Vorher' });
    let calls = 0;
    const off = db.subscribe(() => calls++);
    expect(() =>
      db.batch(() => {
        db.patch('entities', a.id, { name: 'Halb' });
        db.batch(() => db.patch('entities', b.id, { name: 'Mira' }));
      }),
    ).toThrow();
    off();
    expect(calls).toBe(0);
    expect(db.getSnapshot().entities[a.id]!.name).toBe('Vorher');
    expect(db.hasUnsavedChanges()).toBe(true);
    await db.flush();
    expect(db.hasUnsavedChanges()).toBe(false);
  });

  it('ein innerer Fehler, den die äußere Ebene auffängt, nimmt nur nichts zurück', async () => {
    const { db, a, b } = await setup();
    db.batch(() => {
      db.patch('entities', a.id, { name: 'Bleibt' });
      try {
        db.batch(() => db.patch('entities', b.id, { name: 'Mira' }));
      } catch {
        // Die äußere Ebene entscheidet selbst.
      }
    });
    expect(db.getSnapshot().entities[a.id]!.name).toBe('Bleibt');
  });
});

describe('Festhalten mit scheiternder Wirkung', () => {
  it('lässt keinen Eintrag ohne Wirkung zurück', async () => {
    const { db, a, b } = await setup();
    const count = Object.keys(db.getSnapshot().chronicle).length;
    expect(() =>
      recordEntry(db, { kind: 'whereabouts', whereabouts: { entityId: b.id, placeId: a.id } }),
    ).toThrow(/unlesbare Datei/);
    expect(Object.keys(db.getSnapshot().chronicle)).toHaveLength(count);
    expect(db.hasUnsavedChanges()).toBe(false);
  });

  it('meldet über recordFiled einen Satz statt zu werfen', async () => {
    const { db, a, b } = await setup();
    const count = Object.keys(db.getSnapshot().chronicle).length;
    const result = recordFiled(db, [
      { kind: 'whereabouts', whereabouts: { entityId: b.id, placeId: a.id } },
    ]);
    expect('problem' in result && result.problem).toMatch(/nichts festgehalten/);
    expect(Object.keys(db.getSnapshot().chronicle)).toHaveLength(count);
  });
});

describe('Ortswechsel mit scheiternder Wirkung', () => {
  it('nimmt Zeit und Ortswechsel zusammen zurück', async () => {
    const { db, a, b } = await setup();
    const { walk } = await import('../../features/wege/actions');
    const before = db.getSnapshot();
    expect(() =>
      db.batch(() => {
        walk(db, a.id, 90, 'zu Fuß');
        // Eine spätere Wirkung desselben Handgriffs scheitert an der unlesbaren Datei.
        db.patch('entities', b.id, { name: 'Mira' });
      }),
    ).toThrow(/unlesbare Datei/);
    expect(db.getSnapshot()).toBe(before);
    expect(db.getSnapshot().state.now).toBe(before.state.now);
    expect(db.getSnapshot().state.placeId).toBe(before.state.placeId);
    expect(db.hasUnsavedChanges()).toBe(false);
  });
});
