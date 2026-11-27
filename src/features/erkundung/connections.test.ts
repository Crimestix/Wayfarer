/**
 * Hexkarte und Welt sagen dasselbe: Orte auf Feldern unter der Erde liegen unten, gelöschte Orte
 * hinterlassen keine Verweise, Begegnungen unterscheiden die Ebenen.
 */
import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { MemoryStore } from '../../data/store';
import { deleteEntity } from '../../data/actions';
import { elarisCampaign } from '../../data/seed';
import { placesBelowOnHexes } from '../../domain/mapDraw';
import { isUnderground } from '../../domain/underground';
import {
  AreaSchema,
  DungeonSchema,
  HexSchema,
  RollTableSchema,
  createEntity,
  createStock,
  type CampaignData,
} from '../../domain/schema';
import { repairReferences } from '../import/integrity';
import { rollEncounters } from './travel';

const area = (id: string, hexes: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
  AreaSchema.parse({
    id,
    created: '',
    updated: '',
    name: id,
    hexes: hexes.map((hex) => HexSchema.parse(hex)),
    ...extra,
  });

describe('Orte auf Hexkarten unter der Erde', () => {
  it('gelten in der Welt als unten – außer auf der Oberwelt, als Start oder als Ziel', () => {
    const base = elarisCampaign();
    const cave = createEntity({ kind: 'place', name: 'Grauhall' });
    const gate = createEntity({ kind: 'place', name: 'Torburg' });
    const start = createEntity({ kind: 'place', name: 'Kesselstadt' });
    const areas = {
      unten: area(
        'unten',
        [
          { q: 0, r: 0, terrain: 'underdark', exits: [{ dir: 0 }], placeId: cave.id },
          { q: 1, r: 0, terrain: 'underdark', exits: [{ dir: 3 }], placeId: gate.id },
          { q: 2, r: 0, terrain: 'underdark', exits: [], placeId: start.id },
        ],
        { fromId: start.id },
      ),
      oben: area('oben', [{ q: 0, r: 0, terrain: 'hills', placeId: gate.id }]),
    };
    const below = placesBelowOnHexes(areas);
    expect([...below.keys()]).toEqual([cave.id]);
    const data: CampaignData = {
      ...base,
      entities: { ...base.entities, [cave.id]: cave, [gate.id]: gate, [start.id]: start },
      areas,
    };
    expect(isUnderground(data, cave.id)).toBe(true);
    expect(isUnderground(data, gate.id)).toBe(false);
    expect(isUnderground(data, start.id)).toBe(false);
  });
});

describe('Einen Ort löschen', () => {
  it('löst Gegend, Weg, Fluss, Dungeon und Bestand – der Bau zählt wieder auf seinem Feld', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const region = db.put('entities', createEntity({ kind: 'place', name: 'Schwarzgrund' }));
    const lair = db.put('entities', createEntity({ kind: 'place', name: 'Spinnenbau' }));
    db.put(
      'areas',
      area('karte', [
        {
          q: 0,
          r: 0,
          terrain: 'underdark',
          exits: [],
          regionId: region.id,
          roadId: region.id,
          riverId: region.id,
          placeId: lair.id,
        },
      ]),
    );
    const dungeon = db.put(
      'dungeons',
      DungeonSchema.parse({ id: 'd1', created: '', updated: '', name: 'Bau', placeId: lair.id }),
    );
    const stock = db.put(
      'stocks',
      createStock({ name: 'Bau', placeId: lair.id, at: { areaId: 'karte', q: 0, r: 0, level: 0 } }),
    );
    deleteEntity(db, region.id);
    deleteEntity(db, lair.id);
    const data = db.getSnapshot();
    const hex = data.areas.karte!.hexes[0]!;
    expect([hex.regionId, hex.roadId, hex.riverId, hex.placeId]).toEqual([null, null, null, null]);
    expect(data.dungeons[dungeon.id]!.placeId).toBeNull();
    expect(data.stocks[stock.id]!.placeId).toBeNull();
    expect(data.stocks[stock.id]!.at).toMatchObject({ areaId: 'karte' });
  });

  it('Aufräumen beim Einspielen löst dieselben Verweise', () => {
    const base = elarisCampaign();
    const broken: CampaignData = {
      ...base,
      areas: {
        karte: area('karte', [
          { q: 0, r: 0, terrain: 'underdark', exits: [], regionId: 'weg', roadId: 'weg' },
        ]),
      },
      dungeons: {
        d1: DungeonSchema.parse({ id: 'd1', created: '', updated: '', name: 'Bau', placeId: 'weg' }),
      },
      stocks: {
        s1: { ...createStock({ name: 'Bau', placeId: 'weg' }), id: 's1' },
        s2: {
          ...createStock({ name: 'Bau', at: { areaId: 'fehlt', q: 0, r: 0, level: 0 } }),
          id: 's2',
        },
      },
    };
    const { data, repaired } = repairReferences(broken);
    expect(repaired).toBeGreaterThanOrEqual(5);
    expect(data.areas.karte!.hexes[0]).toMatchObject({ regionId: null, roadId: null });
    expect(data.dungeons.d1!.placeId).toBeNull();
    expect(data.stocks.s1!.placeId).toBeNull();
    expect(data.stocks.s2!.at).toBeNull();
  });
});

describe('Begegnungen auf der Hexkarte', () => {
  it('würfeln auf zwei Feldern übereinander verschieden', () => {
    const base = elarisCampaign();
    const table = RollTableSchema.parse({
      id: 'tafel',
      created: '',
      updated: '',
      name: 'Tiefe',
      kind: 'encounter',
      die: 20,
      entries: Array.from({ length: 20 }, (_, i) => ({
        id: `z${i}`,
        min: i + 1,
        max: i + 1,
        text: `Begegnung ${i + 1}`,
      })),
    });
    const map = area(
      'karte',
      [
        { q: 0, r: 0, terrain: 'underdark', exits: [{ dir: 7 }] },
        { q: 0, r: 0, level: 1, terrain: 'underdark', exits: [{ dir: 6 }] },
      ],
      { seed: 9, tableIds: ['tafel'] },
    );
    const data: CampaignData = { ...base, tables: { tafel: table }, areas: { karte: map } };
    const texts = (level: number) =>
      Array.from({ length: 12 }, (_, at) =>
        rollEncounters(data, map, map.hexes[level]!, at * 60)
          .map((hit) => hit.text)
          .join('|'),
      );
    expect(texts(0)).not.toEqual(texts(1));
  });
});
