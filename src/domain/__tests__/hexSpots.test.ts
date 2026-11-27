import { describe, expect, it } from 'vitest';
import {
  dungeonsOfPlace,
  hexSpotLine,
  hexSpotsOf,
  tableDungeons,
  tableHexSpot,
} from '../hexSpots';
import { AreaSchema, createDungeon, createEntity, type CampaignData } from '../schema';

/** Zwei erfundene Karten: auf der einen steht die Kluft auf einem Feld, auf der anderen ist sie Gegend. */
function world(): Pick<CampaignData, 'areas' | 'dungeons'> {
  const tief = AreaSchema.parse({
    id: 'tief',
    created: '',
    updated: '',
    name: 'Untere Gänge',
    hexes: [
      { q: 0, r: 0, level: 0 },
      { q: 2, r: 1, level: 1, placeId: 'kluft' },
      { q: 3, r: 1, level: 1, regionId: 'moor' },
    ],
  });
  const oben = AreaSchema.parse({
    id: 'oben',
    created: '',
    updated: '',
    name: 'Aschenland',
    hexes: [
      { q: 4, r: 2, regionId: 'kluft' },
      { q: 1, r: 2, regionId: 'kluft' },
      { q: 0, r: 3, regionId: 'kluft', level: 1 },
      { q: 5, r: 2 },
    ],
  });
  const crypt = createDungeon({ name: 'Gruft unter der Kluft', placeId: 'kluft' });
  const other = createDungeon({ name: 'Anderswo' });
  return {
    areas: { [tief.id]: tief, [oben.id]: oben },
    dungeons: { [crypt.id]: crypt, [other.id]: other },
  };
}

describe('Orte auf Hexkarten', () => {
  it('findet das Feld eines Ortes mit Ebene und sein Gebiet mit der Zahl der Felder', () => {
    const spots = hexSpotsOf(world(), 'kluft');
    expect(spots).toEqual([
      {
        areaId: 'oben',
        areaName: 'Aschenland',
        at: { q: 1, r: 2, level: 0 },
        as: 'region',
        cells: 3,
      },
      {
        areaId: 'tief',
        areaName: 'Untere Gänge',
        at: { q: 2, r: 1, level: 1 },
        as: 'place',
        cells: 1,
      },
    ]);
    expect(spots.map(hexSpotLine)).toEqual([
      'Gebiet auf Aschenland (3 Felder)',
      'Untere Gänge · Feld',
    ]);
    expect(hexSpotsOf(world(), 'niemand')).toEqual([]);
  });

  it('kennt den Dungeon eines Ortes', () => {
    expect(dungeonsOfPlace(world(), 'kluft').map((d) => d.name)).toEqual([
      'Gruft unter der Kluft',
    ]);
    expect(dungeonsOfPlace(world(), null)).toEqual([]);
  });
});

/** Erfundene Orte: Mark › Kluft › Turm › Kammer (Raum); dazu ein Kreis aus zwei Orten. */
function nested(): Pick<CampaignData, 'areas' | 'dungeons' | 'entities'> {
  const place = (id: string, parentId: string | null, room = false) => ({
    ...createEntity({ kind: 'place', name: id, place: { parentId, room } }),
    id,
  });
  const entities = Object.fromEntries(
    [
      place('mark', null),
      place('kluft', 'mark'),
      place('turm', 'kluft'),
      place('kammer', 'turm', true),
      place('schänke', 'kluft'),
      place('a', 'b'),
      place('b', 'a'),
    ].map((entity) => [entity.id, entity]),
  );
  return { ...world(), entities };
}

describe('Hexkarte und Dungeon am Spieltisch', () => {
  it('springt zum Feld des Ortes, das Feld vor dem Gebiet', () => {
    const hit = tableHexSpot(nested(), 'kluft');
    expect(hit).toMatchObject({ placeId: 'kluft', own: true, spot: { areaId: 'tief', as: 'place' } });
  });

  it('nimmt sonst den nächsten Ort darüber auf einer Hexkarte', () => {
    expect(tableHexSpot(nested(), 'kammer')).toMatchObject({ placeId: 'kluft', own: false });
    expect(tableHexSpot(nested(), 'mark')).toBeNull();
    expect(tableHexSpot(nested(), null)).toBeNull();
    // Ein Kreis aus Orten hält die Suche nicht auf.
    expect(tableHexSpot(nested(), 'a')).toBeNull();
  });

  it('nimmt eine Gegend, wenn der Ort auf keinem Feld steht', () => {
    const data = nested();
    expect(tableHexSpot({ ...data, areas: { oben: data.areas.oben! } }, 'turm')).toMatchObject({
      placeId: 'kluft',
      spot: { areaId: 'oben', as: 'region', at: { q: 1, r: 2, level: 0 } },
    });
  });

  it('kennt den Dungeon des Ortes und aus einem Raum den des Hauses', () => {
    const data = nested();
    const tower = createDungeon({ name: 'Turm innen', placeId: 'turm' });
    const withTower = { ...data, dungeons: { ...data.dungeons, [tower.id]: tower } };
    expect(tableDungeons(withTower, 'turm').map((d) => d.name)).toEqual(['Turm innen']);
    expect(tableDungeons(withTower, 'kammer').map((d) => d.name)).toEqual(['Turm innen']);
    // Über einen gewöhnlichen Ort hinaus nicht: die Schänke bekommt nicht den Dungeon der Kluft.
    expect(tableDungeons(withTower, 'schänke')).toEqual([]);
    expect(tableDungeons(withTower, 'kluft').map((d) => d.name)).toEqual([
      'Gruft unter der Kluft',
    ]);
    expect(tableDungeons(withTower, null)).toEqual([]);
  });
});
