/** Paket 0.3: Spielstand-Dateien fehlend, kaputt, gesperrt. */
import { describe, expect, it } from 'vitest';
import { createEntity } from '../../domain/schema';
import { ELARIS_CALENDAR, ELARIS_START } from '../../domain/time/elaris';
import { explainProblem } from '../../features/einstellungen/model';
import { CampaignDb, STATE_MISSING } from '../db';
import { emptyCampaign } from '../seed';
import { MemoryStore } from '../store';

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function fresh() {
  const store = new MemoryStore();
  const db = await CampaignDb.create(
    store,
    emptyCampaign('Testwelt', ELARIS_CALENDAR, ELARIS_START),
  );
  return { store, db };
}

/** Ein Ablage, deren Schreiben für bestimmte Pfade immer scheitert (gesperrte Datei). */
class LockedStore extends MemoryStore {
  locked = new Set<string>();
  override async write(path: string, content: string) {
    if (this.locked.has(path)) throw new Error('Die Datei ist gesperrt.');
    return super.write(path, content);
  }
}

describe('Öffnen', () => {
  it('öffnet ohne state.json nicht und schreibt nichts', async () => {
    const { store, db } = await fresh();
    db.close();
    store.files.delete('state.json');
    const before = new Map(store.files);
    await expect(CampaignDb.open(store)).rejects.toThrow(STATE_MISSING);
    expect(store.files).toEqual(before);
    expect(store.files.has('state.json')).toBe(false);
  });

  it('meldet eine beschädigte state.json mit deutschem Satz', async () => {
    const { store, db } = await fresh();
    db.close();
    store.files.set('state.json', '{x');
    await expect(CampaignDb.open(store)).rejects.toThrow(/^„state\.json“ lässt sich nicht lesen: /);
    await expect(CampaignDb.open(store)).rejects.toThrow(/beschädigt oder unvollständig/);
    expect(store.files.get('state.json')).toBe('{x');
  });

  it('meldet eine campaign.json in fremder Form', async () => {
    const { store, db } = await fresh();
    db.close();
    store.files.set('campaign.json', '{"id":"campaign"}');
    await expect(CampaignDb.open(store)).rejects.toThrow(/^„campaign\.json“ lässt sich nicht lesen/);
    await expect(CampaignDb.open(store)).rejects.toThrow(/nicht die erwartete Form/);
  });
});

describe('Änderungen von außen', () => {
  it('meldet eine von außen beschädigte state.json und überschreibt sie nicht', async () => {
    const { store, db } = await fresh();
    const now = db.getSnapshot().state.now;
    store.externalWrite('state.json', '{x');
    await settle();
    expect(db.problems.map((p) => p.path)).toEqual(['state.json']);
    expect(explainProblem(db.problems[0]!).what).toBe('Stand am Spieltisch');
    expect(explainProblem(db.problems[0]!).kind).toBe('damaged');
    // Der Stand im Speicher bleibt, die Datei wird nicht überschrieben.
    expect(db.getSnapshot().state.now).toBe(now);
    expect(() => db.setState({ now: now + 60 })).toThrow(/unlesbare Datei „state\.json“/);
    await db.flush();
    expect(store.files.get('state.json')).toBe('{x');
    // Wieder lesbar: die Meldung verschwindet, der Stand von außen gilt.
    const good = JSON.stringify({ ...db.getSnapshot().state, now: now + 5 });
    store.externalWrite('state.json', good);
    await settle();
    expect(db.problems).toEqual([]);
    expect(db.getSnapshot().state.now).toBe(now + 5);
  });

  it('meldet eine von außen beschädigte campaign.json', async () => {
    const { store, db } = await fresh();
    store.externalWrite('campaign.json', '[]');
    await settle();
    expect(db.problems.map((p) => p.path)).toEqual(['campaign.json']);
    expect(() => db.setCampaign({ name: 'Neu' })).toThrow(/campaign\.json/);
  });

  it('schreibt eine von außen gelöschte state.json aus dem Speicher wieder', async () => {
    const { store, db } = await fresh();
    store.externalWrite('state.json', null);
    await settle();
    expect(db.problems).toEqual([]);
    await db.flush();
    expect(JSON.parse(store.files.get('state.json')!).now).toBe(db.getSnapshot().state.now);
  });

  it('eine Sicherung über eine beschädigte state.json räumt die Meldung', async () => {
    const { store, db } = await fresh();
    const snapshot = db.getSnapshot();
    store.externalWrite('state.json', '{x');
    await settle();
    db.replaceAll(snapshot);
    await db.flush();
    expect(db.problems).toEqual([]);
    expect(JSON.parse(store.files.get('state.json')!).id).toBe('state');
  });
});

describe('Speichern', () => {
  it('überspringt eine gesperrte Datei und schreibt die übrigen', async () => {
    const store = new LockedStore();
    const db = await CampaignDb.create(
      store,
      emptyCampaign('Testwelt', ELARIS_CALENDAR, ELARIS_START),
    );
    const a = db.put('entities', createEntity({ kind: 'place', name: 'Hohenfurt' }));
    const b = db.put('entities', createEntity({ kind: 'person', name: 'Mira Tannhaus' }));
    store.locked.add(`entities/${a.id}.json`);
    db.setState({ now: db.getSnapshot().state.now + 60 });
    await db.flush();
    expect(store.files.has(`entities/${a.id}.json`)).toBe(false);
    expect(store.files.has(`entities/${b.id}.json`)).toBe(true);
    expect(JSON.parse(store.files.get('state.json')!).now).toBe(db.getSnapshot().state.now);
    expect(db.getStatus()).toBe('error');
    expect(db.getLastError()).toContain(`„entities/${a.id}.json“`);
    expect(db.getLastError()).toContain('gesperrt');
    expect(db.hasUnsavedChanges()).toBe(true);
    // Wieder frei: der nächste Lauf schreibt sie.
    store.locked.clear();
    await db.flush();
    expect(store.files.has(`entities/${a.id}.json`)).toBe(true);
    expect(db.getStatus()).toBe('saved');
    db.close();
  });

  it('nennt bei vielen gescheiterten Dateien nur die ersten', async () => {
    const store = new LockedStore();
    const db = await CampaignDb.create(
      store,
      emptyCampaign('Testwelt', ELARIS_CALENDAR, ELARIS_START),
    );
    const ids = Array.from({ length: 6 }, (_, i) => {
      const e = db.put('entities', createEntity({ kind: 'place', name: `Ort ${i}` }));
      store.locked.add(`entities/${e.id}.json`);
      return e.id;
    });
    await db.flush();
    expect(db.getStatus()).toBe('error');
    expect(db.getLastError()).toMatch(/^Nicht gespeichert: „entities\/.+“ und \d+ weitere – /);
    expect(ids.every((id) => !store.files.has(`entities/${id}.json`))).toBe(true);
    db.close();
  });
});
