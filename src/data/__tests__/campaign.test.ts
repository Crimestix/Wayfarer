import { describe, expect, it, vi } from 'vitest';
import {
  attitudeHistory,
  attitudeToParty,
  entitiesOfKind,
  personPlace,
  placeCast,
  placePath,
  placeStatus,
  relationPairs,
  searchEntities,
  upcomingOccurrences,
  visitsTo,
} from '../../domain/derive';
import { PARTY_ID, createEvent, createRelation, createTimer } from '../../domain/schema';
import {
  advanceTime,
  deleteEntity,
  logEntry,
  moveParty,
  setAttitude,
  undoTimeAdvance,
} from '../actions';
import { CampaignDb, CampaignMissingError } from '../db';
import { demoCampaign } from '../__fixtures__/demoWorld';
import { MemoryStore } from '../store';

async function demoDb() {
  const store = new MemoryStore();
  const db = await CampaignDb.create(store, demoCampaign());
  return { store, db };
}
const place = (db: CampaignDb, name: string) =>
  entitiesOfKind(db.getSnapshot(), 'place').find((p) => p.name === name)!;
const person = (db: CampaignDb, name: string) =>
  entitiesOfKind(db.getSnapshot(), 'person').find((p) => p.name === name)!;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Ablage', () => {
  it('speichert jedes Dokument als eigene Datei und lädt alles wieder', async () => {
    const { store, db } = await demoDb();
    expect(store.files.has('campaign.json')).toBe(true);
    expect(store.files.has('state.json')).toBe(true);
    const reopened = await CampaignDb.open(store);
    expect(reopened.getSnapshot()).toEqual(db.getSnapshot());
    expect(reopened.problems).toEqual([]);
  });

  it('meldet eine leere Ablage', async () => {
    await expect(CampaignDb.open(new MemoryStore())).rejects.toBeInstanceOf(CampaignMissingError);
  });

  it('überschreibt unlesbare Dateien nicht und meldet sie', async () => {
    const { store } = await demoDb();
    const anyEntity = [...store.files.keys()].find((k) => k.startsWith('entities/'))!;
    store.files.set('entities/kaputt.json', '{ nicht json');
    store.files.set('entities/kopie (Konflikt).json', store.files.get(anyEntity)!);
    const db = await CampaignDb.open(store);
    expect(db.problems.map((p) => p.path).sort()).toEqual([
      'entities/kaputt.json',
      'entities/kopie (Konflikt).json',
    ]);
    await db.flush();
    expect(store.files.get('entities/kaputt.json')).toBe('{ nicht json');
  });

  it('übernimmt Änderungen von einem anderen Gerät', async () => {
    const { store, db } = await demoDb();
    const hafen = place(db, 'Dornhafen');
    const changed = { ...hafen, name: 'Dornhafen (neu)', rev: hafen.rev + 1 };
    store.externalWrite(`entities/${hafen.id}.json`, JSON.stringify(changed));
    await tick();
    expect(db.getSnapshot().entities[hafen.id]!.name).toBe('Dornhafen (neu)');
    store.externalWrite(`entities/${hafen.id}.json`, null);
    await tick();
    expect(db.getSnapshot().entities[hafen.id]).toBeUndefined();
  });
});

describe('Ort, Personen, Besuche', () => {
  it('zeigt, wer an einem Ort eine Rolle spielt – auch in Orten darunter', async () => {
    const { db } = await demoDb();
    const data = db.getSnapshot();
    const cast = placeCast(data, place(db, 'Dornhafen').id);
    expect(cast.present.map((p) => p.name)).toEqual([
      'Brann Eisenhaken',
      'Hauptmann Voss',
      'Isolde Rabenschwinge',
      'Kessa Flutwind',
      'Maera Duskryn',
    ]);
    expect(cast.factions.map((f) => f.name)).toEqual(['Bruderschaft der Lotsen', 'Haus Duskryn']);
    const kloster = placeCast(data, place(db, 'Kloster Sankt Vael').id);
    // Wer verschollen ist, hält sich nirgends auf und ist auch nicht bloß „fort“.
    expect(kloster.away).toEqual([]);
    expect(kloster.lost.map((p) => p.name)).toEqual(['Bruder Teoric']);
    expect(placePath(data, place(db, 'Zum Salzigen Raben').id)).toBe(
      'Nebelküste › Dornhafen › Zum Salzigen Raben',
    );
  });

  it('F08: unbekannter Aufenthalt ist kein „fort“ – nur ein eingetragener anderer Ort ist es', async () => {
    const { db } = await demoDb();
    const hafen = place(db, 'Dornhafen');
    const kloster = place(db, 'Kloster Sankt Vael');
    const brann = person(db, 'Brann Eisenhaken');
    // Zu Hause in Dornhafen, Aufenthalt nirgends eingetragen.
    db.patch('entities', brann.id, {
      person: { ...brann.person, homeId: hafen.id, placeId: null },
    });
    let cast = placeCast(db.getSnapshot(), hafen.id);
    expect(cast.away.map((p) => p.name)).not.toContain('Brann Eisenhaken');
    expect(cast.homeUnknown.map((p) => p.name)).toContain('Brann Eisenhaken');
    // Steht ein anderer Ort bei ihm, ist er nachweislich fort.
    db.patch('entities', brann.id, {
      person: { ...person(db, 'Brann Eisenhaken').person, placeId: kloster.id },
    });
    cast = placeCast(db.getSnapshot(), hafen.id);
    expect(cast.away.map((p) => p.name)).toContain('Brann Eisenhaken');
    expect(cast.homeUnknown.map((p) => p.name)).not.toContain('Brann Eisenhaken');
  });

  it('ein Begleiter zieht mit der Gruppe, ohne dass sein Ort gespeichert wird', async () => {
    const { db } = await demoDb();
    const hafen = place(db, 'Dornhafen');
    const kloster = place(db, 'Kloster Sankt Vael');
    const kessa = person(db, 'Kessa Flutwind');
    db.setState({ placeId: hafen.id });
    const bond = db.put(
      'relations',
      createRelation({ from: kessa.id, to: PARTY_ID, type: 'companion' }),
    );
    moveParty(db, kloster.id);
    let data = db.getSnapshot();
    expect(personPlace(data, person(db, 'Kessa Flutwind'))).toBe(kloster.id);
    expect(placeCast(data, kloster.id).present.map((p) => p.name)).toContain('Kessa Flutwind');
    expect(placeCast(data, hafen.id).present.map((p) => p.name)).not.toContain('Kessa Flutwind');
    // Endet die Begleitung, gilt wieder ihr eigener Ort.
    db.patch('relations', bond.id, { ended: true });
    data = db.getSnapshot();
    expect(personPlace(data, person(db, 'Kessa Flutwind'))).toBe(kessa.person.placeId);
  });

  it('leitet Besuche aus den Ortswechseln ab und sammelt, was sich seitdem verändert hat', async () => {
    const { db } = await demoDb();
    const data = db.getSnapshot();
    const hafen = place(db, 'Dornhafen');
    const status = placeStatus(data, hafen.id);
    expect(status.visits).toHaveLength(1);
    expect(status.here).toBe(false);
    expect(status.lastLeft).toBe(data.state.now - 6 * 1440);
    expect(status.changesSince.map((e) => e.kind)).toEqual(['change', 'change']);
    // Kloster liegt im Moor: Hin- und Rückweg bilden einen zusammenhängenden Aufenthalt im Moor.
    const moor = visitsTo(data, place(db, 'Krähenmoor').id);
    expect(moor).toHaveLength(1);
    expect(moor[0]!.to).toBeNull();
    expect(placeStatus(data, place(db, 'Kloster Sankt Vael').id).visits).toHaveLength(1);
  });

  it('hält Ortswechsel in der Chronik fest', async () => {
    const { db } = await demoDb();
    const hafen = place(db, 'Dornhafen');
    moveParty(db, hafen.id, 'Zurück in der Stadt.');
    const data = db.getSnapshot();
    expect(data.state.placeId).toBe(hafen.id);
    const status = placeStatus(data, hafen.id);
    expect(status.visits).toHaveLength(2);
    expect(status.here).toBe(true);
    // Auch nach der Rückkehr bleibt sichtbar, was in der Abwesenheit geschah.
    expect(status.changesSince.map((e) => e.kind)).toEqual(['change', 'change']);
    expect(moveParty(db, hafen.id)).toBeNull();
  });
});

describe('Beziehungen', () => {
  it('führt die Haltung zur Gruppe mit Verlauf', async () => {
    const { db } = await demoDb();
    const voss = person(db, 'Hauptmann Voss');
    expect(attitudeToParty(db.getSnapshot(), voss.id)).toBe(-2);
    setAttitude(db, voss.id, PARTY_ID, -3, 'Die Gruppe ist in das Kontor eingebrochen.');
    const data = db.getSnapshot();
    expect(attitudeToParty(data, voss.id)).toBe(-3);
    const history = attitudeHistory(data, voss.id, PARTY_ID);
    expect(history.map((e) => [e.attitude!.before, e.attitude!.after])).toEqual([
      [0, -2],
      [-2, -3],
    ]);
    const kessa = person(db, 'Kessa Flutwind');
    expect(attitudeToParty(data, kessa.id)).toBeNull();
    setAttitude(db, kessa.id, PARTY_ID, 1);
    expect(attitudeToParty(db.getSnapshot(), kessa.id)).toBe(1);
  });

  it('fasst Beziehungen je Gegenüber zusammen, die Gruppe zuerst', async () => {
    const { db } = await demoDb();
    const data = db.getSnapshot();
    const maera = person(db, 'Maera Duskryn');
    const pairs = relationPairs(data, maera.id);
    expect(pairs[0]!.otherId).toBe(PARTY_ID);
    const voss = pairs.find((p) => p.otherId === person(db, 'Hauptmann Voss').id)!;
    expect(voss.incoming?.type).toBe('serves');
    expect(voss.outgoing).toBeNull();
  });

  it('löst beim Löschen Beziehungen und Verweise', async () => {
    const { db } = await demoDb();
    const hafen = place(db, 'Dornhafen');
    const taverne = place(db, 'Zum Salzigen Raben');
    deleteEntity(db, hafen.id);
    const data = db.getSnapshot();
    expect(data.entities[hafen.id]).toBeUndefined();
    expect(placePath(data, taverne.id)).toBe('Nebelküste › Zum Salzigen Raben');
    expect(person(db, 'Brann Eisenhaken').person.placeId).toBeNull();
    expect(Object.values(data.relations).some((r) => r.to === hafen.id)).toBe(false);
  });
});

describe('Zeit', () => {
  it('lässt Termine eintreten, Timer ablaufen und nimmt den Sprung zurück', async () => {
    const { db } = await demoDb();
    const start = db.getSnapshot().state.now;
    db.put('timers', createTimer({ label: 'Fackel', start, end: start + 60 }));
    const before = Object.keys(db.getSnapshot().chronicle).length;
    const result = advanceTime(db, start + 3 * 1440);
    expect(result.occurred.map((o) => o.event.title)).toEqual([
      'Treffen mit Brann am Nordkai',
      'Der Graue Fang legt ab',
    ]);
    expect(result.expired.map((t) => t.label)).toEqual(['Fackel']);
    let data = db.getSnapshot();
    expect(Object.keys(data.chronicle).length).toBe(before + 2);
    const fang = Object.values(data.events).find((e) => e.title === 'Der Graue Fang legt ab')!;
    expect(fang.done).toBe(true);
    expect(undoTimeAdvance(db)).toBe(true);
    data = db.getSnapshot();
    expect(data.state.now).toBe(start);
    expect(Object.keys(data.chronicle).length).toBe(before);
    expect(data.events[fang.id]!.done).toBe(false);
    expect(Object.values(data.timers)[0]!.done).toBe(false);
    expect(undoTimeAdvance(db)).toBe(false);
    expect(() => advanceTime(db, start)).toThrow();
  });

  it('zeigt kommende Termine und Wiederholungen', async () => {
    const { db } = await demoDb();
    const now = db.getSnapshot().state.now;
    db.put(
      'events',
      createEvent({ title: 'Markttag', at: now + 1440, repeat: { every: 1, unit: 'week' } }),
    );
    const upcoming = upcomingOccurrences(db.getSnapshot(), 16);
    expect(upcoming.filter((o) => o.event.title === 'Markttag')).toHaveLength(3);
    expect(upcoming[0]!.event.title).toBe('Markttag');
  });

  it('protokolliert Notizen am Aufenthaltsort der Gruppe und findet Einträge', async () => {
    const { db } = await demoDb();
    const entry = logEntry(db, { text: ' Ein Rabe folgt der Gruppe. ' });
    expect(entry.text).toBe('Ein Rabe folgt der Gruppe.');
    expect(entry.placeId).toBe(place(db, 'Krähenmoor').id);
    expect(entry.sessionId).toBe(db.getSnapshot().state.sessionId);
    expect(searchEntities(db.getSnapshot(), 'krahen').map((e) => e.name)).toEqual(['Krähenmoor']);
    expect(
      searchEntities(db.getSnapshot(), 'dusk', { kinds: ['person'] }).map((e) => e.name),
    ).toEqual(['Maera Duskryn', 'Hauptmann Voss']); // Voss nur über die Kurzbeschreibung
  });
});

describe('Speichern', () => {
  it('versucht nach einem Fehler von selbst erneut zu speichern', async () => {
    vi.useFakeTimers();
    try {
      const { store, db } = await demoDb();
      const write = store.write.bind(store);
      let fail = true;
      store.write = async (path, content) => {
        if (fail) throw new Error('Laufwerk nicht erreichbar');
        return write(path, content);
      };
      db.setState({ placeId: null });
      await vi.advanceTimersByTimeAsync(300);
      expect(db.getStatus()).toBe('error');
      fail = false;
      await vi.advanceTimersByTimeAsync(5100);
      expect(db.getStatus()).toBe('saved');
      expect(JSON.parse(store.files.get('state.json')!).placeId).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Wiederkehrende Termine', () => {
  it('melden sich beim Zeitsprung, füllen aber nicht die Chronik', async () => {
    const { db } = await demoDb();
    const now = db.getSnapshot().state.now;
    db.put(
      'events',
      createEvent({
        title: 'Wachwechsel',
        at: now + 60,
        timed: true,
        repeat: { every: 1, unit: 'day' },
      }),
    );
    const before = Object.keys(db.getSnapshot().chronicle).length;
    const result = advanceTime(db, now + 5 * 1440);
    expect(result.occurred.filter((o) => o.event.title === 'Wachwechsel')).toHaveLength(5);
    const logged = Object.values(db.getSnapshot().chronicle).filter(
      (e) => e.text === 'Wachwechsel',
    );
    expect(logged).toHaveLength(0);
    // Die drei einmaligen Termine der Beispielwelt in diesen fünf Tagen stehen weiterhin in der Chronik.
    expect(Object.keys(db.getSnapshot().chronicle).length).toBe(before + 3);
  });
});

describe('Ladeprobleme', () => {
  it('führen jede Datei nur einmal und verschwinden, wenn sie behoben ist', async () => {
    const { store } = await demoDb();
    store.files.set('entities/kaputt.json', '{ nicht json');
    const db = await CampaignDb.open(store);
    expect(db.problems.map((p) => p.path)).toEqual(['entities/kaputt.json']);
    store.externalWrite('entities/kaputt.json', '{ immer noch nicht');
    await tick();
    expect(db.problems).toHaveLength(1);
    store.externalWrite('entities/kaputt.json', null);
    await tick();
    expect(db.problems).toHaveLength(0);
  });

  it('eine Datei mit fester Kennung, die beim Laden unlesbar war, überschreibt auch put nicht', async () => {
    const { store } = await demoDb();
    store.files.set('entities/fest.json', '{ halb geschrieben');
    const db = await CampaignDb.open(store);
    const hafen = place(db, 'Dornhafen');
    expect(() => db.put('entities', { ...hafen, id: 'fest' })).toThrow(/unlesbare Datei/);
    expect(db.getSnapshot().entities['fest']).toBeUndefined();
    await db.flush();
    expect(store.files.get('entities/fest.json')).toBe('{ halb geschrieben');
  });

  it('eine Datei, die die Ablage nicht lesen kann (zu groß, kein UTF-8), wird gemeldet und nie überschrieben', async () => {
    const { store, db: first } = await demoDb();
    const hafen = place(first, 'Dornhafen');
    const path = `entities/${hafen.id}.json`;
    // Die echte Ablage liefert solche Dateien leer und mit Grund, statt sie still zu übergehen
    // oder mit Ersatzzeichen zu laden.
    store.files.delete(path);
    store.unreadable.set(path, 'Die Datei ist nicht als UTF-8 gespeichert.');
    store.unreadable.set('atlas/planet.json', 'Die Datei ist größer als 16 MB.');
    const db = await CampaignDb.open(store);
    expect(db.problems.map((p) => p.path).sort()).toEqual(['atlas/planet.json', path].sort());
    expect(db.getSnapshot().entities[hafen.id]).toBeUndefined();
    expect(() => db.put('entities', hafen)).toThrow(/unlesbare Datei/);
    await db.flush();
    expect(store.unreadable.has(path)).toBe(true);
    expect(store.files.has(path)).toBe(false);
  });

  it('wird eine Datei von außen unlesbar (kein UTF-8), wird sie gemeldet statt verlustbehaftet geladen', async () => {
    const { store, db } = await demoDb();
    const hafen = place(db, 'Dornhafen');
    const path = `entities/${hafen.id}.json`;
    store.externalUnreadable(path, 'Die Datei ist nicht als UTF-8 gespeichert.');
    await tick();
    expect(db.problems.map((p) => p.path)).toEqual([path]);
    expect(() => db.patch('entities', hafen.id, { name: 'Neu' })).toThrow(/unlesbare Datei/);
  });

  it('öffnet eine Kampagne nicht, deren Spielstand die Ablage nicht lesen kann', async () => {
    const { store } = await demoDb();
    store.files.delete('state.json');
    store.unreadable.set('state.json', 'Die Datei ist nicht als UTF-8 gespeichert.');
    await expect(CampaignDb.open(store)).rejects.toThrow(/state\.json.*UTF-8/);
  });

  it('wird eine Datei nach dem Laden unlesbar, löscht der Austausch des Stands sie nicht', async () => {
    const { store, db } = await demoDb();
    const hafen = place(db, 'Dornhafen');
    const path = `entities/${hafen.id}.json`;
    store.externalWrite(path, '{ kaputt');
    await tick();
    expect(db.problems.map((p) => p.path)).toEqual([path]);
    expect(() => db.patch('entities', hafen.id, { name: 'Neu' })).toThrow(/unlesbare Datei/);
    const next = db.getSnapshot();
    const { [hafen.id]: _dropped, ...entities } = next.entities;
    db.replaceAll({ ...next, entities });
    await db.flush();
    expect(store.files.get(path)).toBe('{ kaputt');
  });
});
