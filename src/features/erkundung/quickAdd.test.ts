import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { encounterView, hasStatBlock } from '../../domain/creature';
import { dwellersOf, lairsOnArea } from '../../domain/landscape';
import {
  AreaSchema,
  HexSchema,
  createCreature,
  createDungeon,
  createEncounter,
  createEntity,
  type CampaignData,
  type Entity,
  type Hex,
} from '../../domain/schema';
import { fieldFromStock } from '../bestiarium/stockActions';
import {
  dropOutcome,
  dropPlace,
  fieldBelow,
  hexAddAction,
  mapBelow,
  hexAddRows,
  mapPlace,
  namesCreature,
  namesFromLines,
  newPlaceParent,
  readCount,
  unplacedPlaces,
  type HexAddRow,
} from './quickAdd';
import { applyHexAdd, dropPlaceOnField, enterNames, placeDrop } from './quickAddActions';
import { isUnderground } from '../../domain/underground';

const hex = (patch: Partial<Hex> & Record<string, unknown> = {}): Hex =>
  HexSchema.parse({ q: 0, r: 0, terrain: 'forest', ...patch });

const place = (name: string, parentId: string | null = null, more: Record<string, unknown> = {}) =>
  createEntity({ kind: 'place', name, place: { parentId, ...more } } as Parameters<
    typeof createEntity
  >[0]) as Entity & { kind: 'place' };

function world(entities: Entity[], more: Partial<CampaignData> = {}): CampaignData {
  const base = elarisCampaign();
  return {
    ...base,
    ...more,
    entities: { ...base.entities, ...Object.fromEntries(entities.map((e) => [e.id, e])) },
  };
}

const types = (rows: HexAddRow[]) => rows.map((row) => row.type);

describe('Was ist hier? – die Zeilen', () => {
  const forest = place('Grauforst');
  const mill = place('Mühlbach', forest.id);
  const tower = place('Salzturm');
  const brann = createEntity({ kind: 'person', name: 'Brann' });
  const wolf = createCreature({ name: 'Wolf', block: { cr: '1/4' } });
  const crawler = createCreature({ name: 'Grubenkrabbler' });
  const crypt = createDungeon({ name: 'Gruftkeller' });
  const own = createDungeon({ name: 'Mühlbach', placeId: mill.id });
  const data = world([forest, mill, tower, brann], {
    creatures: { [wolf.id]: wolf, [crawler.id]: crawler },
    dungeons: { [crypt.id]: crypt, [own.id]: own },
  });
  const area = { hexes: [hex({ regionId: forest.id })] };
  const field = area.hexes[0]!;

  it('liest eine Anzahl vor dem Namen', () => {
    expect(readCount('3 Wölfe')).toEqual({ count: 3, name: 'Wölfe' });
    expect(readCount('3× Wolf')).toEqual({ count: 3, name: 'Wolf' });
    expect(readCount('drei Wölfe')).toEqual({ count: 3, name: 'Wölfe' });
    expect(readCount('Mühlbach')).toBeNull();
    expect(readCount('0 Wölfe')).toBeNull();
  });

  it('erkennt ein Wesen auch in der Mehrzahl', () => {
    expect(namesCreature(wolf, 'Wölfe')).toBe(true);
    expect(namesCreature(wolf, 'wolf')).toBe(true);
    expect(namesCreature(wolf, 'Wald')).toBe(false);
  });

  it('nimmt einen vorhandenen Ort mit seinem Dungeon in eine Zeile', () => {
    const rows = hexAddRows(data, area, field, 'Mühlbach');
    expect(rows[0]).toMatchObject({ type: 'place', place: { id: mill.id }, dungeon: { id: own.id } });
    // Den Namen gibt es: kein „neu als Ort“, kein zweiter Dungeon.
    expect(types(rows)).not.toContain('newPlace');
    expect(types(rows)).not.toContain('newDungeon');
    expect(hexAddAction(rows, null, 'Mühlbach')).toMatchObject({ place: { id: mill.id } });
    expect(hexAddAction(rows, null, 'mühlbach')).toMatchObject({ place: { id: mill.id } });
  });

  it('bietet einen neuen Namen als Ort an – die Eingabetaste legt ihn an', () => {
    const rows = hexAddRows(data, area, field, 'Alte Mühle');
    expect(types(rows)).toEqual(['newPlace', 'newDungeon', 'text', 'text', 'text']);
    expect(hexAddAction(rows, null, 'Alte Mühle')).toEqual({ type: 'newPlace', name: 'Alte Mühle' });
  });

  it('rät nie: ein ähnlicher Ort wird nicht genommen, freier Text nur auf Wahl', () => {
    const rows = hexAddRows(data, area, field, 'Mühl');
    expect(rows[0]).toMatchObject({ type: 'place', place: { id: mill.id } });
    expect(hexAddAction(rows, null, 'Mühl')).toEqual({ type: 'newPlace', name: 'Mühl' });
    const text = rows.findIndex((row) => row.type === 'text' && row.field === 'hidden');
    expect(hexAddAction(rows, text, 'Mühl')).toEqual({ type: 'text', field: 'hidden', text: 'Mühl' });
  });

  it('nennt einen Namen, der kein Ort ist, nur als Hinweis', () => {
    const rows = hexAddRows(data, area, field, 'Brann');
    expect(rows.find((row) => row.type === 'taken')).toMatchObject({ entity: { id: brann.id } });
    expect(types(rows)).not.toContain('newPlace');
    expect(types(rows)).not.toContain('newDungeon');
    expect(hexAddAction(rows, null, 'Brann')).toBeNull();
  });

  it('findet einen Dungeon ohne Ort und bietet sonst „neu als Dungeon“', () => {
    const rows = hexAddRows(data, area, field, 'Gruftkeller');
    expect(rows[0]).toMatchObject({ type: 'dungeon', dungeon: { id: crypt.id } });
    expect(hexAddAction(rows, null, 'Gruftkeller')).toMatchObject({ dungeon: { id: crypt.id } });
  });

  it('macht aus „3 Wölfe“ einen Bau – ein unbekanntes Wesen nur mit Namen', () => {
    const rows = hexAddRows(data, area, field, '3 Wölfe');
    expect(rows[0]).toMatchObject({ type: 'lair', creature: { id: wolf.id }, count: 3, exact: true });
    expect(hexAddAction(rows, null, '3 Wölfe')).toMatchObject({ creature: { id: wolf.id }, count: 3 });
    const fresh = hexAddRows(data, area, field, '4 Schattenmotten');
    expect(fresh[0]).toEqual({ type: 'newCreature', name: 'Schattenmotten', count: 4 });
    expect(hexAddAction(fresh, null, '4 Schattenmotten')).toEqual(fresh[0]);
    const stub = hexAddRows(data, area, field, '2 Grubenkrabbler');
    expect(stub[0]).toMatchObject({ type: 'lair', noStats: true });
  });

  it('bietet im Fels nur die Notiz als Text an', () => {
    const rock = hex({ exits: [], terrain: 'underdark' });
    const rows = hexAddRows(data, { hexes: [rock] }, rock, 'Etwas');
    expect(rows.filter((row) => row.type === 'text').map((row) => row.type === 'text' && row.field)).toEqual(['note']);
  });
});

describe('Wohin ein neuer Ort gehört', () => {
  const land = place('Nordmark');
  const forest = place('Grauforst', land.id);
  const a = place('Hohenfurt', land.id);
  const b = place('Graufels', land.id);
  const data = world([land, forest, a, b]);

  it('liegt im Gebiet des Feldes, sonst in der gemeinsamen Gegend von Start und Ziel', () => {
    const area = { parent: null, fromId: a.id, toId: b.id };
    expect(newPlaceParent(data, area, { regionId: forest.id })).toBe(forest.id);
    expect(newPlaceParent(data, area, { regionId: null })).toBe(land.id);
    expect(newPlaceParent(data, { parent: null, fromId: null, toId: null }, { regionId: null })).toBeNull();
  });

  it('kennt den Ort des Feldes, aus dem die Karte hineingezoomt ist', () => {
    const outer = AreaSchema.parse({
      id: 'aussen',
      created: '',
      updated: '',
      name: 'Außen',
      hexes: [hex({ q: 2, r: 1, placeId: forest.id })],
    });
    const inner = { parent: { areaId: outer.id, q: 2, r: 1, level: 0 }, fromId: null, toId: null };
    const zoomed = { ...data, areas: { [outer.id]: outer } };
    expect(mapPlace(zoomed, inner)).toBe(forest.id);
    expect(newPlaceParent(zoomed, inner, { regionId: null })).toBe(forest.id);
  });
});

describe('Noch nicht auf der Karte', () => {
  const forest = place('Grauforst');
  const mill = place('Mühlbach', forest.id);
  const set = place('Salzturm', forest.id);
  const room = place('Kammer', mill.id, { room: true });
  const far = place('Fernhafen');
  const deep = place('Tiefe Halle', null, { climateId: 'underground' });
  const data = world([forest, mill, set, room, far, deep]);
  const area = {
    hexes: [hex({ regionId: forest.id }), hex({ q: 1, placeId: set.id })],
    parent: null,
    fromId: null,
    toId: null,
  };

  it('nennt die Orte der Gebiete, die noch auf keinem Feld stehen – ohne Gebiet, Räume, Gesetztes', () => {
    const ids = unplacedPlaces(data, area).map((p) => p.id);
    expect(ids).toEqual([mill.id]);
  });

  it('stellt eben eingetragene Namen vorn hin und sucht über alle Orte', () => {
    expect(unplacedPlaces(data, area, '', [far.id]).map((p) => p.id)).toEqual([far.id, mill.id]);
    expect(unplacedPlaces(data, area, 'Fern').map((p) => p.id)).toEqual([far.id]);
    expect(unplacedPlaces(data, area, 'Salz')).toEqual([]);
  });

  it('liest Namen zeilenweise, ohne Leeres und Doppeltes', () => {
    expect(namesFromLines('Mühlbach\n\n- Alte Mühle\nmühlbach\n  Turm ')).toEqual([
      'Mühlbach',
      'Alte Mühle',
      'Turm',
    ]);
  });
});

describe('Ortspunkte ziehen', () => {
  const a = 'ort-a';
  const b = 'ort-b';
  const hexes = [hex({ placeId: a }), hex({ q: 1, placeId: b }), hex({ q: 2 }), hex({ q: 3, placeId: 'start' })];
  const area = { hexes, fromId: 'start', toId: null };

  it('zieht auf ein freies Feld, fragt auf einem besetzten, lässt den Start stehen', () => {
    expect(dropOutcome(area, a, { q: 2, r: 0 })).toEqual({ type: 'move' });
    expect(dropOutcome(area, a, { q: 1, r: 0 })).toEqual({ type: 'ask', otherId: b, canSwap: true });
    expect(dropOutcome(area, 'neu', { q: 1, r: 0 })).toEqual({ type: 'ask', otherId: b, canSwap: false });
    expect(dropOutcome(area, a, { q: 3, r: 0 })).toEqual({ type: 'problem', problem: 'start' });
    expect(dropOutcome(area, a, { q: 0, r: 0 })).toEqual({ type: 'none' });
  });

  it('tauscht oder ersetzt', () => {
    const swapped = dropPlace(hexes, a, { q: 1, r: 0 }, 'swap');
    expect(swapped.map((h) => h.placeId)).toEqual([b, a, null, 'start']);
    const replaced = dropPlace(hexes, a, { q: 1, r: 0 }, 'replace');
    expect(replaced.map((h) => h.placeId)).toEqual([null, a, null, 'start']);
    expect(dropPlace(hexes, 'neu', { q: 2, r: 0 }).map((h) => h.placeId)).toEqual([a, b, 'neu', 'start']);
  });
});

describe('Was ist hier? – am Feld', () => {
  async function setup() {
    const forest = place('Grauforst');
    const data = world([forest]);
    const area = AreaSchema.parse({
      id: 'karte',
      created: '',
      updated: '',
      name: 'Karte',
      hexes: [hex({ regionId: forest.id }), hex({ q: 1 })],
    });
    const db = await CampaignDb.create(new MemoryStore(), { ...data, areas: { [area.id]: area } });
    return { db, forest, area };
  }
  const at = { q: 0, r: 0, level: 0 };

  it('legt einen neuen Ort als Platzhalter im Gebiet an, setzt ihn – und nimmt alles zurück', async () => {
    const { db, forest, area } = await setup();
    const done = applyHexAdd(db, area.id, at, { type: 'newPlace', name: 'Alte Mühle' }, { parentId: forest.id });
    expect(done && 'undo' in done).toBe(true);
    const id = db.getSnapshot().areas[area.id]!.hexes[0]!.placeId!;
    const made = db.getSnapshot().entities[id]!;
    expect(made).toMatchObject({ name: 'Alte Mühle', stub: true, place: { parentId: forest.id } });
    (done as { undo: () => void }).undo();
    expect(db.getSnapshot().entities[id]).toBeUndefined();
    expect(db.getSnapshot().areas[area.id]!.hexes[0]!.placeId).toBeNull();
  });

  it('überschreibt nie ein vorhandenes „Liegt in“', async () => {
    const { db, forest, area } = await setup();
    const other = db.put('entities', place('Mühlbach', null));
    const elsewhere = db.put('entities', place('Anderswo'));
    db.patch('entities', other.id, { place: { ...(other as { place: object }).place, parentId: elsewhere.id } } as never);
    applyHexAdd(db, area.id, at, { type: 'newPlace', name: 'Mühlbach' }, { parentId: forest.id });
    const now = db.getSnapshot().entities[other.id] as { place: { parentId: string } };
    expect(now.place.parentId).toBe(elsewhere.id);
    expect(db.getSnapshot().areas[area.id]!.hexes[0]!.placeId).toBe(other.id);
  });

  it('macht einen neuen Dungeon auf einem Feld mit Ort zum Dungeon dieses Ortes', async () => {
    const { db, area } = await setup();
    applyHexAdd(db, area.id, at, { type: 'newPlace', name: 'Turm' });
    const placeId = db.getSnapshot().areas[area.id]!.hexes[0]!.placeId!;
    const done = applyHexAdd(db, area.id, at, { type: 'newDungeon', name: 'Turmkeller' });
    const dungeon = Object.values(db.getSnapshot().dungeons).find((d) => d.name === 'Turmkeller')!;
    expect(dungeon.placeId).toBe(placeId);
    expect(db.getSnapshot().areas[area.id]!.hexes[0]!.placeId).toBe(placeId);
    (done as { undo: () => void }).undo();
    expect(db.getSnapshot().dungeons[dungeon.id]).toBeUndefined();
  });

  it('legt ein unbekanntes Wesen nur mit Namen an – es zählt nirgends, bis es Werte hat', async () => {
    const { db, area } = await setup();
    const done = applyHexAdd(db, area.id, at, { type: 'newCreature', name: 'Schattenmotte', count: 4 });
    const data = db.getSnapshot();
    const moth = Object.values(data.creatures).find((c) => c.name === 'Schattenmotte')!;
    expect(hasStatBlock(data.creatures, moth.id)).toBe(false);
    const lair = lairsOnArea(data, area.id)[0]!;
    expect(lair.groups[0]).toMatchObject({ creatureId: moth.id, count: 4 });
    // Nicht in eine Begegnung, keine Erfahrungspunkte.
    const fight = db.put('encounters', createEncounter({ name: 'Probe' }));
    expect(fieldFromStock(db, fight.id, lair.id, moth.id, 2)).toBe(0);
    const withFoe = {
      ...fight,
      foes: [{ id: 'f', creatureId: moth.id, name: 'Motte', hp: null, struck: false, note: '', stockId: null, booked: false }],
    };
    expect(encounterView(db.getSnapshot(), withFoe).xp).toBe(0);
    // In keiner Landschaft lebt es.
    const land = db.put(
      'entities',
      createEntity({ kind: 'landscape', name: 'Moor', landscape: { dwellerIds: [moth.id] } } as never),
    );
    expect(dwellersOf(db.getSnapshot(), land.id)).toEqual([]);
    (done as { undo: () => void }).undo();
    expect(db.getSnapshot().creatures[moth.id]).toBeUndefined();
    expect(lairsOnArea(db.getSnapshot(), area.id)).toEqual([]);
  });

  it('schreibt freien Text nur in das gewählte Feld und hängt an', async () => {
    const { db, area } = await setup();
    applyHexAdd(db, area.id, at, { type: 'text', field: 'note', text: 'Erst das' });
    applyHexAdd(db, area.id, at, { type: 'text', field: 'note', text: 'dann das' });
    expect(db.getSnapshot().areas[area.id]!.hexes[0]!.note).toBe('Erst das\ndann das');
  });

  it('lässt Start und Ziel auf ihrem Feld', async () => {
    const { db, area } = await setup();
    const start = db.put('entities', place('Start'));
    db.patch('areas', area.id, {
      fromId: start.id,
      hexes: db.getSnapshot().areas[area.id]!.hexes.map((h, i) => (i === 0 ? { ...h, placeId: start.id } : h)),
    });
    const done = applyHexAdd(db, area.id, at, { type: 'newPlace', name: 'Neu' });
    expect(done && 'problem' in done).toBe(true);
    expect(Object.values(db.getSnapshot().entities).some((e) => e.name === 'Neu')).toBe(false);
  });

  it('trägt Namen ein: Vorhandenes genommen, Neues als Platzhalter im Ort der Karte', async () => {
    const { db, forest } = await setup();
    const known = db.put('entities', place('Mühlbach'));
    const done = enterNames(db, 'Mühlbach\nAlte Mühle\n', forest.id)!;
    expect(done).toMatchObject({ created: 1, taken: 1 });
    expect(done.ids[0]).toBe(known.id);
    const mill = db.getSnapshot().entities[done.ids[1]!] as { stub: boolean; place: { parentId: string } };
    expect(mill).toMatchObject({ stub: true, place: { parentId: forest.id } });
    done.undo();
    expect(db.getSnapshot().entities[done.ids[1]!]).toBeUndefined();
    expect(db.getSnapshot().entities[known.id]).toBeDefined();
  });

  it('legt einen gezogenen Ort ab', async () => {
    const { db, area } = await setup();
    const tower = db.put('entities', place('Turm'));
    expect(placeDrop(db, area.id, tower.id, { q: 1, r: 0, level: 0 })).not.toBeNull();
    expect(db.getSnapshot().areas[area.id]!.hexes[1]!.placeId).toBe(tower.id);
    expect(placeDrop(db, area.id, tower.id, { q: 1, r: 0, level: 0 })).toBeNull();
  });

  it('fragt auf einem besetzten Feld, statt still zu ersetzen – tauscht oder ersetzt auf Antwort', async () => {
    const { db, area } = await setup();
    const tower = db.put('entities', place('Turm'));
    const mill = db.put('entities', place('Mühle'));
    placeDrop(db, area.id, tower.id, { q: 0, r: 0, level: 0 });
    placeDrop(db, area.id, mill.id, { q: 1, r: 0, level: 0 });
    const to = { q: 1, r: 0, level: 0 };
    expect(dropPlaceOnField(db, area.id, tower.id, to)).toEqual({ type: 'ask', otherId: mill.id, canSwap: true });
    expect(db.getSnapshot().areas[area.id]!.hexes[1]!.placeId).toBe(mill.id);
    const swapped = dropPlaceOnField(db, area.id, tower.id, to, 'swap');
    expect(swapped).toMatchObject({ type: 'done', title: '„Turm“ und „Mühle“ getauscht' });
    expect(db.getSnapshot().areas[area.id]!.hexes.map((h) => h.placeId)).toEqual([mill.id, tower.id]);
    const replaced = dropPlaceOnField(db, area.id, mill.id, to, 'replace');
    expect(replaced).toMatchObject({ type: 'done', title: '„Mühle“ ersetzt „Turm“' });
    expect(db.getSnapshot().areas[area.id]!.hexes.map((h) => h.placeId)).toEqual([null, mill.id]);
    // Der ersetzte Ort bleibt in der Welt.
    expect(db.getSnapshot().entities[tower.id]).toBeDefined();
    expect(dropPlaceOnField(db, area.id, mill.id, to)).toEqual({ type: 'none' });
  });
});

describe('Ein neuer Ort unter der Erde', () => {
  it('erkennt Felder und Karten unter der Erde', () => {
    expect(fieldBelow(hex({ exits: [] }))).toBe(true);
    expect(fieldBelow(hex({ terrain: 'underdark' }))).toBe(true);
    expect(fieldBelow(hex())).toBe(false);
    expect(mapBelow({ hexes: [hex({ terrain: 'underdark' }), hex({ q: 1, terrain: 'underdark' })] })).toBe(true);
    expect(mapBelow({ hexes: [hex({ terrain: 'underdark' }), hex({ q: 1 })] })).toBe(false);
  });

  it('bekommt das Klima „Unter der Erde“ – und behält es auch ohne Feld', async () => {
    const data = world([]);
    const area = AreaSchema.parse({
      id: 'tiefe',
      created: '',
      updated: '',
      name: 'Tiefe',
      hexes: [hex({ terrain: 'underdark', exits: [{ dir: 0, kind: 'open', found: false }] })],
    });
    const db = await CampaignDb.create(new MemoryStore(), { ...data, areas: { [area.id]: area } });
    applyHexAdd(db, area.id, { q: 0, r: 0, level: 0 }, { type: 'newPlace', name: 'Pilzgrotte' });
    const id = db.getSnapshot().areas[area.id]!.hexes[0]!.placeId!;
    expect((db.getSnapshot().entities[id] as { place: { climateId: string | null } }).place.climateId).not.toBeNull();
    placeDrop(db, area.id, 'niemand', { q: 0, r: 0, level: 0 });
    expect(db.getSnapshot().areas[area.id]!.hexes[0]!.placeId).toBe('niemand');
    expect(isUnderground(db.getSnapshot(), id)).toBe(true);
    // „Namen eintragen“ auf einer Karte unter der Erde ebenso.
    const named = enterNames(db, 'Schwarzer See', null, true)!;
    expect(isUnderground(db.getSnapshot(), named.ids[0]!)).toBe(true);
  });
});
