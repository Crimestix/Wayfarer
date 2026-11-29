import { describe, expect, it } from 'vitest';
import { logEntry, startSession } from '../../data/actions';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { journeyUnderway, planJourney, type Roll } from '../../domain/journey';
import { knownPlaceIds, playerBook } from '../../domain/playerBook';
import { recapEntries } from '../../domain/recap';
import {
  createCreature,
  createEntity,
  createPath,
  createStock,
  type Place,
} from '../../domain/schema';
import { walkRoute } from '../wege/actions';
import { routeBetween } from '../../domain/ways';
import { clearHalt, saveRegionRows, startJourney, travelOn } from './actions';

/** Ein Würfel, der der Reihe nach die gegebenen Zahlen zeigt (danach 1). */
const dice = (...values: number[]): Roll => {
  const queue = [...values];
  return () => queue.shift() ?? 1;
};

/**
 * Eine erfundene Strecke unter der Erde (kein Wetter): Kesselbrück → Nachtzinne in der
 * Dunkelweite, am Weg ein Hinterhalt, in der Gegend Sporenläufer aus ihrem Bau.
 */
async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const place = (name: string, more: Partial<Place['place']> = {}) =>
    db.put('entities', createEntity({ kind: 'place', name, place: more })) as Place;
  const below = place('Unterreich');
  const wide = place('Dunkelweite', { parentId: below.id, ground: 'Kriechgänge' });
  const start = place('Kesselbrück', { parentId: below.id });
  const goal = place('Nachtzinne', { parentId: wide.id });
  const path = db.put(
    'paths',
    createPath({
      fromId: start.id,
      toId: goal.id,
      minutes: 600,
      name: 'Schlund',
      onTheWay: 'Hinterhalt der Grauzwerge an der Engstelle',
      secret: true,
    }),
  );
  const spore = db.put(
    'creatures',
    createCreature({
      name: 'Sporenläufer',
      roaming: { appearing: '2–5', signs: 'Pilzhüte', active: null },
    }),
  );
  db.put(
    'stocks',
    createStock({
      name: 'Brutkammer',
      placeId: wide.id,
      groups: [{ id: 'g', creatureId: spore.id, count: 12, lost: 0 }],
    }),
  );
  saveRegionRows(
    db,
    wide.id,
    'encounter',
    [{ text: 'Sporenläufer', creatureId: null, weight: 4, when: null }],
    null,
  );
  db.setState({ placeId: start.id });
  return { db, data: () => db.getSnapshot(), wide, start, goal, path };
}

describe('Die Reise schreibt richtig', () => {
  it('hält Vorbereitetes und Begegnungen geheim und schreibt in die Gegend', async () => {
    const { db, data, wide, goal, path } = await setup();
    startSession(db);
    const plan = planJourney(data(), data().state.placeId!, goal.id)!;
    startJourney(db, { toId: goal.id, plan, food: 10, water: 10 });
    expect(travelOn(db, dice())!.halt.kind).toBe('prepared');
    clearHalt(db);
    const met = travelOn(db, dice(1, 3))!;
    expect(met.halt.kind).toBe('encounter');
    expect(met.halt.text).toContain('aus: Brutkammer');
    const lines = Object.values(data().chronicle);
    const prepared = lines.find((entry) => entry.text.startsWith('Am Weg:'))!;
    const encounter = lines.find((entry) => entry.text.startsWith('Begegnung unterwegs'))!;
    expect(prepared).toMatchObject({ secret: true, auto: true });
    expect(encounter).toMatchObject({ secret: true, auto: true, placeId: wide.id });
    clearHalt(db);
    let last = null;
    for (let i = 0; i < 10 && journeyUnderway(data()); i++) {
      last = travelOn(db, dice());
      clearHalt(db);
    }
    expect(data().state.placeId).toBe(goal.id);
    const book = JSON.stringify(playerBook(data()));
    expect(book).not.toContain('Hinterhalt');
    expect(book).not.toContain('aus:');
    expect(book).not.toContain('Brutkammer');
    // Der gegangene Pfad ist bekannt – „Rückgängig“ macht ihn wieder geheim.
    expect(data().paths[path.id]!.secret).toBe(false);
    last!.undo();
    expect(data().paths[path.id]!.secret).toBe(true);
  });

  it('macht einen geheimen Weg bekannt, wenn die Gruppe ihn geht', async () => {
    const { db, data, goal, path } = await setup();
    const route = routeBetween(data(), data().state.placeId!, goal.id)!;
    const walked = walkRoute(db, route);
    expect(data().paths[path.id]!.secret).toBe(false);
    walked.undo();
    expect(data().paths[path.id]!.secret).toBe(true);
    expect(knownPlaceIds(data()).has(goal.id)).toBe(false);
  });

  it('zeigt im Rückblick die eigene Notiz vor „Acht Stunden unterwegs“', async () => {
    const { db, data, goal } = await setup();
    db.patch('paths', Object.keys(data().paths)[0]!, { onTheWay: '' });
    db.remove('tables', Object.keys(data().tables)[0]!);
    const session = startSession(db);
    const plan = planJourney(data(), data().state.placeId!, goal.id)!;
    startJourney(db, { toId: goal.id, plan, food: 10, water: 10 });
    logEntry(db, { text: 'Brann schwört, den Schlund nie wieder zu betreten' });
    expect(travelOn(db, dice())!.halt.kind).toBe('rest');
    const rest = Object.values(data().chronicle).find((entry) =>
      entry.text.startsWith('Acht Stunden'),
    )!;
    expect(rest.auto).toBe(true);
    const { entries } = recapEntries(data(), session.id, 1);
    expect(entries.map((entry) => entry.text)).toEqual([
      'Brann schwört, den Schlund nie wieder zu betreten',
    ]);
  });
});
