import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { handLairPlan, handLairSpot, lairsOnArea, paintOfLandscape } from '../../domain/landscape';
import { lairOf } from '../../domain/roaming';
import { fieldedAnywhere, isLairProposal, stocksHere } from '../../domain/stock';
import {
  AreaSchema,
  createCreature,
  createEncounter,
  createEntity,
  createStock,
  type Landscape,
} from '../../domain/schema';
import { fieldFromStock } from '../bestiarium/stockActions';
import { regionRows, regionTable } from '../reise/actions';
import {
  addLairByHand,
  lairPlaceName,
  lairToPlace,
  paintHexes,
  populateArea,
} from './actions';
import {
  addDwellerByName,
  creatureByName,
  dwellerHome,
  dwellerRows,
  setDweller,
  withDwellerId,
  withDwellerRow,
} from './dwellers';
import { blankArea, MILE_KM } from './freeMap';
import { hexAddRows } from './quickAdd';

/** Eine erfundene Grenzmark: ein Wald mit Aschwölfen, ein Dorf, eine Senke als Gebiet. */
async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const wolf = db.put(
    'creatures',
    createCreature({
      name: 'Aschwolf',
      block: { cr: '1' },
      roaming: { appearing: '3', signs: '', active: null, territoryKm2: 500 },
    }),
  );
  const forest = db.put(
    'entities',
    createEntity({
      kind: 'landscape',
      name: 'Nebelforst',
      landscape: { base: 'forest', look: null, slow: false, dwellerIds: [wolf.id], category: '' },
    }),
  ) as Landscape;
  const vale = db.put('entities', createEntity({ kind: 'place', name: 'Graue Senke' }));
  const village = db.put(
    'entities',
    createEntity({ kind: 'place', name: 'Kesselbach', place: { parentId: vale.id } }),
  );
  const area = db.put(
    'areas',
    blankArea({ name: 'Grenzmark', cols: 8, rows: 8, hexKm: 6 * MILE_KM, terrain: 'grassland' }),
  );
  return { db, data: () => db.getSnapshot(), wolf, forest, vale, village, area };
}

describe('Beleben oben', () => {
  it('schlägt Baue nur vor – angenommene bleiben gültig, Rückgängig nimmt nur die neuen', async () => {
    const { db, data, area, forest, wolf } = await setup();
    paintHexes(db, area.id, area.hexes, paintOfLandscape(forest));
    const hand = addLairByHand(db, area.id, area.hexes[0]!, wolf.id, 4)!;
    const done = populateArea(db, area.id)!;
    expect(done.added).toBeGreaterThan(0);
    const lairs = lairsOnArea(data(), area.id);
    const fresh = lairs.filter((stock) => stock.id !== hand.stockId);
    expect(fresh.every((stock) => stock.proposed && stock.generated)).toBe(true);
    expect(isLairProposal(data().stocks[hand.stockId]!)).toBe(false);
    // Vorgeschlagene zählen am Tisch nicht – weder in Begegnungen noch als Bau einer Gegend.
    expect(fresh.every(isLairProposal)).toBe(true);
    done.undo();
    expect(lairsOnArea(data(), area.id).map((stock) => stock.id)).toEqual([hand.stockId]);
  });

  it('nimmt beim Rückgängig nie einen inzwischen angenommenen Bau mit', async () => {
    const { db, data, area, forest } = await setup();
    paintHexes(db, area.id, area.hexes, paintOfLandscape(forest));
    const done = populateArea(db, area.id)!;
    const [first] = lairsOnArea(data(), area.id);
    db.patch('stocks', first!.id, { proposed: false });
    done.undo();
    expect(lairsOnArea(data(), area.id).map((stock) => stock.id)).toEqual([first!.id]);
  });

  it('lässt weggeklickte Felder aus', async () => {
    const { db, data, area, forest } = await setup();
    paintHexes(db, area.id, area.hexes, paintOfLandscape(forest));
    db.patch('areas', area.id, {
      hexes: data().areas[area.id]!.hexes.map((hex) => ({ ...hex, declined: ['dweller' as const] })),
    });
    expect(populateArea(db, area.id)!.added).toBe(0);
  });
});

describe('Bau von Hand', () => {
  it('geht oben, auf einem Feld mit Ort – nur nicht im Fels', async () => {
    const { db, data, area, wolf, village } = await setup();
    const at = area.hexes[3]!;
    db.patch('areas', area.id, {
      hexes: area.hexes.map((hex) => (hex === at ? { ...hex, placeId: village.id } : hex)),
    });
    const made = addLairByHand(db, area.id, at, wolf.id, 3)!;
    const stock = data().stocks[made.stockId]!;
    // Ein Lager im Dorf gehört zum Dorf.
    expect(stock.placeId).toBe(village.id);
    expect(isLairProposal(stock)).toBe(false);
    expect(handLairSpot({ exits: null })).toBe(true);
    expect(handLairSpot({ exits: [] })).toBe(false);
    expect(handLairSpot({ exits: [{ dir: 1, kind: 'open', found: false }] })).toBe(true);
    const rock = { ...area.hexes[5]!, exits: [] };
    db.patch('areas', area.id, {
      hexes: data().areas[area.id]!.hexes.map((hex) => (hex.q === rock.q && hex.r === rock.r ? rock : hex)),
    });
    expect(addLairByHand(db, area.id, rock, wolf.id, 2)).toBeNull();
    // Im Fels bietet „Was ist hier?“ keinen Bau an.
    expect(hexAddRows(data(), data().areas[area.id]!, rock, '3 Aschwölfe').some((row) => row.type === 'lair')).toBe(
      false,
    );
    made.undo();
    expect(data().stocks[made.stockId]).toBeUndefined();
  });

  it('legt nie einen zweiten Bau desselben Wesens auf ein Feld – niemand zählt doppelt', async () => {
    const { db, data, area, wolf, village } = await setup();
    const at = area.hexes[1]!;
    const first = addLairByHand(db, area.id, at, wolf.id, 3)!;
    const second = addLairByHand(db, area.id, at, wolf.id, 2)!;
    expect(second).toMatchObject({ stockId: first.stockId, joined: true });
    expect(lairsOnArea(data(), area.id)).toHaveLength(1);
    expect(data().stocks[first.stockId]!.groups[0]!.count).toBe(5);
    second.undo();
    expect(data().stocks[first.stockId]!.groups[0]!.count).toBe(3);

    // Aus dem Bestand in Begegnungen: höchstens so viele, wie da sind – über alle Begegnungen.
    const one = db.put('encounters', createEncounter({ name: 'Am Waldrand' }));
    const two = db.put('encounters', createEncounter({ name: 'Nachts' }));
    expect(fieldFromStock(db, one.id, first.stockId, wolf.id, 2)).toBe(2);
    expect(fieldFromStock(db, two.id, first.stockId, wolf.id, 5)).toBe(1);
    expect(fieldedAnywhere(data().encounters, first.stockId, wolf.id)).toBe(3);

    // Ein Bau im Dorf steht beim Dorf genau einmal – ein Bestand, keine zweite Zählung.
    const rats = db.put('creatures', createCreature({ name: 'Kellerratte', block: { cr: '0' } }));
    const yard = area.hexes[2]!;
    db.patch('areas', area.id, {
      hexes: data().areas[area.id]!.hexes.map((hex) =>
        hex.q === yard.q && hex.r === yard.r ? { ...hex, placeId: village.id } : hex,
      ),
    });
    db.setState({ placeId: village.id });
    const lair = addLairByHand(db, area.id, yard, rats.id, 6)!;
    expect(lair.joined).toBe(false);
    const here = stocksHere(data()).filter((view) => view.stock.id === lair.stockId);
    expect(here).toHaveLength(1);
    expect(here[0]!.alive).toBe(6);
  });

  it('nimmt einen Vorschlag an, statt daneben einen zweiten zu setzen', async () => {
    const { data, wolf, area } = await setup();
    const proposal = createStock({
      name: 'Bau: Aschwolf',
      proposed: true,
      generated: true,
      at: { areaId: area.id, q: 2, r: 2, level: 0 },
      groups: [{ id: 'g', creatureId: wolf.id, count: 7, lost: 0 }],
    });
    const plan = handLairPlan([proposal], { q: 2, r: 2, level: 0 }, wolf.id, 2);
    expect(plan).toMatchObject({ type: 'join', accepted: true });
    expect(plan.type === 'join' && plan.groups[0]!.count).toBe(2);
    expect(handLairPlan([proposal], { q: 2, r: 2, level: 1 }, wolf.id, 2).type).toBe('new');
    expect(data().areas[area.id]).toBeTruthy();
  });

  it('gilt als Bau der Gegend für Begegnungen, über seinen Ort', async () => {
    const { db, data, area, wolf, village, vale } = await setup();
    const at = area.hexes[4]!;
    db.patch('areas', area.id, {
      hexes: area.hexes.map((hex) => (hex === at ? { ...hex, placeId: village.id } : hex)),
    });
    const made = addLairByHand(db, area.id, at, wolf.id, 3)!;
    expect(lairOf(data(), wolf.id, vale.id, data().areas[area.id])?.stock.id).toBe(made.stockId);
  });
});

describe('Als Ort anlegen', () => {
  it('nimmt den geschriebenen Namen und legt den Ort ins Gebiet', async () => {
    const { db, data, area, wolf, vale } = await setup();
    const made = addLairByHand(db, area.id, area.hexes[6]!, wolf.id, 2)!;
    const stock = data().stocks[made.stockId]!;
    expect(lairPlaceName(stock)).toBe('Aschwolf-Bau');
    const done = lairToPlace(db, stock.id, { name: '  Rußhöhle ', parentId: vale.id })!;
    const placeId = data().stocks[stock.id]!.placeId!;
    expect(data().entities[placeId]).toMatchObject({
      kind: 'place',
      name: 'Rußhöhle',
      place: { parentId: vale.id },
    });
    done.undo();
    expect(data().entities[placeId]).toBeUndefined();
    expect(lairPlaceName({ name: 'Wolfsgrube' })).toBe('Wolfsgrube');
  });
});

describe('Wer lebt hier?', () => {
  it('liest und schreibt die Bewohner einer Landschaft', async () => {
    const { db, data, area, forest, wolf } = await setup();
    paintHexes(db, area.id, area.hexes, paintOfLandscape(forest));
    const hex = data().areas[area.id]!.hexes[0]!;
    const home = dwellerHome(data(), hex)!;
    expect(home).toMatchObject({ type: 'landscape', id: forest.id, name: 'Nebelforst' });
    expect(dwellerRows(data(), data().areas[area.id]!, hex, home)).toMatchObject([
      { id: wolf.id, name: 'Aschwolf', checked: true, fixed: false, noStats: false },
    ]);
    const undo = setDweller(db, home, wolf.id, false)!;
    expect((data().entities[forest.id] as Landscape).landscape.dwellerIds).toEqual([]);
    undo();
    expect((data().entities[forest.id] as Landscape).landscape.dwellerIds).toEqual([wolf.id]);
    // Ein unbekanntes Wesen wird ein Platzhalter nur mit Namen; Rückgängig nimmt es wieder weg.
    const added = addDwellerByName(db, home, 'Moorkröte')!;
    expect(added.created).toBe(true);
    const toad = creatureByName(data(), 'Moorkröte')!;
    expect(dwellerRows(data(), data().areas[area.id]!, hex, home).find((r) => r.id === toad.id)).toMatchObject({
      checked: true,
      noStats: true,
    });
    added.undo();
    expect(creatureByName(data(), 'Moorkröte')).toBeNull();
    // Vorhandenes wird genommen – auch in der Mehrzahl – und nie doppelt eingetragen.
    expect(addDwellerByName(db, home, 'Aschwölfe')).toBeNull();
    expect(withDwellerId(['a'], 'a', true)).toEqual(['a']);
  });

  it('nennt Tiere, die die Landschaft selbst als Lebensraum nennen – fest angekreuzt', async () => {
    const { db, data, area, forest } = await setup();
    const owl = db.put('creatures', createCreature({ name: 'Grauschwinge', block: { cr: '1/4' } }));
    db.put(
      'entities',
      createEntity({ kind: 'animal', name: 'Grauschwinge', animal: { creatureId: owl.id, habitat: ['Nebelforst'] } }),
    );
    const hex = { ...area.hexes[0]!, landscapeId: forest.id };
    const rows = dwellerRows(data(), area, hex, dwellerHome(data(), hex)!);
    expect(rows.find((row) => row.name === 'Grauschwinge')).toMatchObject({ checked: true, fixed: true });
  });

  it('schreibt im Gebiet in seine Begegnungstabelle', async () => {
    const { db, data, area, vale, wolf } = await setup();
    const hex = { ...area.hexes[0]!, regionId: vale.id };
    const home = dwellerHome(data(), hex)!;
    expect(home).toMatchObject({ type: 'region', id: vale.id });
    // Wer auf der Karte haust, steht zur Wahl, aber nicht angekreuzt.
    addLairByHand(db, area.id, area.hexes[7]!, wolf.id, 1);
    expect(dwellerRows(data(), data().areas[area.id]!, hex, home)).toMatchObject([
      { id: wolf.id, checked: false, note: 'haust auf dieser Karte' },
    ]);
    const undo = setDweller(db, home, wolf.id, true)!;
    expect(regionRows(regionTable(data(), vale.id, 'encounter'))).toMatchObject([
      { text: 'Aschwolf', creatureId: wolf.id, weight: 2 },
    ]);
    expect(dwellerRows(data(), data().areas[area.id]!, hex, home)[0]).toMatchObject({ checked: true });
    undo();
    expect(regionTable(data(), vale.id, 'encounter')).toBeNull();
    expect(
      withDwellerRow([{ text: 'Aschwolf', creatureId: wolf.id, weight: 4, when: 'night' }], wolf, true),
    ).toHaveLength(1);
  });

  it('gibt es ohne Landschaft und Gebiet nicht', async () => {
    const { data, area } = await setup();
    expect(dwellerHome(data(), area.hexes[0]!)).toBeNull();
    expect(AreaSchema).toBeTruthy();
  });
});
