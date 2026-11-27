import { describe, expect, it } from 'vitest';
import { dungeonsOfPlace, hexSpotLine, hexSpotsOf } from '../hexSpots';
import { AreaSchema, createDungeon, type CampaignData } from '../schema';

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
