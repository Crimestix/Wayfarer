import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { planJourney, type Roll } from '../../domain/journey';
import {
  AreaSchema,
  createCreature,
  createEncounter,
  createEntity,
  createPath,
  createStock,
  type Place,
} from '../../domain/schema';
import { setFoeHp } from '../bestiarium/encounterActions';
import { bookLosses } from '../bestiarium/stockActions';
import { encounterFromHex } from '../erkundung/actions';
import { rollEncounters } from '../erkundung/travel';
import { campCheck, clearHalt, saveRegionRows, startJourney, travelOn } from './actions';

/** Ein Würfel, der der Reihe nach die gegebenen Zahlen zeigt (danach 1). */
const dice = (...values: number[]): Roll => {
  const queue = [...values];
  return () => queue.shift() ?? 1;
};

/**
 * Eine erfundene Strecke unter der Erde: Kesselbrück → Nachtzinne in der Dunkelweite; dort leben
 * Sporenläufer (mit Werten) in der Brutkammer.
 */
async function setup(path: Partial<Parameters<typeof createPath>[0]> = {}) {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const place = (name: string, more: Partial<Place['place']> = {}) =>
    db.put('entities', createEntity({ kind: 'place', name, place: more })) as Place;
  const below = place('Unterreich');
  const wide = place('Dunkelweite', { parentId: below.id, ground: 'Kriechgänge' });
  const start = place('Kesselbrück', { parentId: below.id });
  const goal = place('Nachtzinne', { parentId: wide.id });
  const way = db.put(
    'paths',
    createPath({ fromId: start.id, toId: goal.id, minutes: 600, name: 'Schlund', ...path }),
  );
  const spore = db.put(
    'creatures',
    createCreature({
      name: 'Sporenläufer',
      block: { hitDice: 2, ac: 12 },
      roaming: { appearing: '2–5', signs: 'Pilzhüte', active: null },
    }),
  );
  const lair = db.put(
    'stocks',
    createStock({
      name: 'Brutkammer',
      placeId: wide.id,
      groups: [{ id: 'g', creatureId: spore.id, count: 7, lost: 0 }],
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
  const data = () => db.getSnapshot();
  const journey = () => {
    const plan = planJourney(data(), data().state.placeId!, goal.id)!;
    startJourney(db, { toId: goal.id, plan, food: 10, water: 10 });
  };
  return { db, data, wide, goal, way, spore, lair, journey };
}

describe('Begegnungen aus Tabellen zählen am Bau', () => {
  it('stellt die Gegner der Reise aus dem Bau – die Verluste zählen dort genau einmal', async () => {
    const { db, data, wide, lair, journey } = await setup();
    journey();
    const met = travelOn(db, dice(1, 3))!;
    expect(met.halt.kind).toBe('encounter');
    expect(met.halt.foe?.stockId).toBe(lair.id);
    const encounter = data().encounters[met.journey.halt!.encounterId!]!;
    expect(encounter.placeId).toBe(wide.id);
    expect(encounter.foes.length).toBeGreaterThan(0);
    expect(encounter.foes.every((foe) => foe.stockId === lair.id)).toBe(true);
    for (const foe of encounter.foes) setFoeHp(db, encounter.id, foe.id, 0);
    const booked = bookLosses(db, encounter.id)!;
    expect(booked.count).toBe(encounter.foes.length);
    expect(data().stocks[lair.id]!.groups[0]!.lost).toBe(encounter.foes.length);
    expect(bookLosses(db, encounter.id)).toBeNull();
    expect(data().stocks[lair.id]!.groups[0]!.lost).toBe(encounter.foes.length);
    // Zurücknehmen der Reise räumt die Begegnung weg.
    clearHalt(db);
    met.undo();
    expect(data().encounters[encounter.id]).toBeUndefined();
  });

  it('bringt die vorbereitete Begegnung eines Weges mit', async () => {
    const prepared = createEncounter({ name: 'Hinterhalt am Schlund' });
    const { db, data, journey } = await setup({ encounterId: prepared.id });
    db.put('encounters', prepared);
    journey();
    const halt = travelOn(db, dice())!;
    expect(halt.halt.kind).toBe('prepared');
    expect(halt.halt.encounterId).toBe(prepared.id);
    expect(data().journeys[halt.journey.id]!.halt?.encounterId).toBe(prepared.id);
  });

  it('nimmt die Begegnung der Nacht weg, wenn die Rast abbricht', async () => {
    const { db, data, lair, journey } = await setup();
    journey();
    const night = campCheck(db, dice(1, 3, 2))!;
    expect(night.encounterId).not.toBeNull();
    const foes = data().encounters[night.encounterId!]!.foes;
    expect(foes.every((foe) => foe.stockId === lair.id)).toBe(true);
    night.undo();
    expect(data().encounters[night.encounterId!]).toBeUndefined();
    expect(Object.values(data().journeys)[0]!.halt).toBeNull();
  });

  it('legt nach einem Schritt auf der Hexkarte die Begegnung aus dem Bau an', async () => {
    const { db, data, wide, spore } = await setup();
    const area = db.put(
      'areas',
      AreaSchema.parse({
        id: 'karte',
        created: '',
        updated: '',
        name: 'Gänge',
        hexKm: 10,
        orientation: 'pointy',
        seed: 3,
        hexes: [
          { q: 0, r: 0, terrain: 'underdark', regionId: wide.id, discovered: true },
          { q: 1, r: 0, terrain: 'underdark', regionId: wide.id, discovered: true },
        ],
      }),
    );
    const onMap = db.put(
      'stocks',
      createStock({
        name: 'Nest am Gang',
        at: { areaId: area.id, q: 1, r: 0, level: 0 },
        groups: [{ id: 'n', creatureId: spore.id, count: 20, lost: 0 }],
      }),
    );
    const hex = data().areas[area.id]!.hexes[1]!;
    const found = rollEncounters(data(), data().areas[area.id]!, hex, 1000)[0]!;
    expect(found.creatureId).toBe(spore.id);
    expect(found.stockId).toBe(onMap.id);
    const before = Object.keys(data().chronicle).length;
    const made = encounterFromHex(db, area.id, hex, found)!;
    const encounter = data().encounters[made.encounterId]!;
    expect(encounter.foes.length).toBeGreaterThan(0);
    expect(encounter.foes.every((foe) => foe.stockId === onMap.id)).toBe(true);
    const lines = Object.values(data().chronicle);
    expect(lines).toHaveLength(before + 1);
    const line = lines.find((entry) => entry.text.startsWith('Begegnung:'))!;
    expect(line).toMatchObject({ secret: true, placeId: wide.id });
    made.undo();
    expect(data().encounters[made.encounterId]).toBeUndefined();
    expect(Object.keys(data().chronicle)).toHaveLength(before);
  });
});
