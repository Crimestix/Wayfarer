import { describe, expect, it } from 'vitest';
import { WIDE_CAVE_KINDS } from '../../domain/hexKinds';
import {
  MAP_SIZES,
  MILE_KM,
  blankArea,
  caveArea,
  extentWords,
  isBlankMap,
  scaleWords,
  startsFree,
  type Density,
} from './freeMap';
import { DEFAULT_GENERATOR_TABLES } from './tables';

describe('Schnelle Größen einer freien Karte', () => {
  it('wachsen von Klein über Mittel zu Groß und passen in eine Karte', () => {
    expect(MAP_SIZES.map((size) => size.label)).toEqual(['Klein', 'Mittel', 'Groß']);
    for (let i = 1; i < MAP_SIZES.length; i++)
      expect(MAP_SIZES[i]!.cols * MAP_SIZES[i]!.rows).toBeGreaterThan(
        MAP_SIZES[i - 1]!.cols * MAP_SIZES[i - 1]!.rows,
      );
  });
});

describe('Unbemalte Karte', () => {
  const fresh = (terrain: 'grassland' | 'underdark') =>
    blankArea({ name: 'Probe', cols: 3, rows: 2, hexKm: 9.66, terrain });
  it('erkennt eine frisch angelegte Karte, oben wie unten', () => {
    expect(isBlankMap(fresh('grassland'))).toBe(true);
    expect(isBlankMap(fresh('underdark'))).toBe(true);
  });
  it('gilt nicht mehr, sobald etwas gemalt, gegraben oder gesetzt ist', () => {
    const area = fresh('grassland');
    const painted = {
      hexes: area.hexes.map((hex, i) => (i ? hex : { ...hex, terrain: 'forest' as const })),
    };
    expect(isBlankMap(painted)).toBe(false);
    const placed = { hexes: area.hexes.map((hex, i) => (i ? hex : { ...hex, placeId: 'ort' })) };
    expect(isBlankMap(placed)).toBe(false);
    const below = fresh('underdark');
    const dug = { hexes: below.hexes.map((hex, i) => (i ? hex : { ...hex, dug: true })) };
    expect(isBlankMap(dug)).toBe(false);
    expect(isBlankMap({ hexes: [] })).toBe(false);
    expect(isBlankMap({ ...area, party: { q: 0, r: 0, level: 0 } as never })).toBe(false);
  });
});

describe('Womit „Neue Hexkarte“ beginnt', () => {
  it('beginnt frei, solange es keine zwei Orte gibt', () => {
    expect(startsFree({})).toBe(true);
    expect(startsFree({ a: { kind: 'place' }, b: { kind: 'person' }, c: { kind: 'item' } })).toBe(
      true,
    );
    expect(startsFree({ a: { kind: 'place' }, b: { kind: 'place' } })).toBe(false);
  });
});

describe('Maßstab in Worten', () => {
  it('bleibt in Meilen, wenn in Meilen eingegeben – auch mit Komma', () => {
    expect(scaleWords(6 * MILE_KM)).toBe('6 Meilen je Feld');
    expect(scaleWords(MILE_KM)).toBe('1 Meile je Feld');
    expect(scaleWords(0.5 * MILE_KM)).toBe('0,5 Meilen je Feld');
    expect(scaleWords(1.5 * MILE_KM)).toBe('1,5 Meilen je Feld');
    expect(scaleWords(0.25 * MILE_KM)).toBe('0,25 Meilen je Feld');
  });

  it('nennt km und Meter, wie sie eingegeben wurden', () => {
    expect(scaleWords(0.1)).toBe('100 m je Feld');
    expect(scaleWords(0.01)).toBe('10 m je Feld');
    // 160 m liegen nahe an einer Zehntelmeile – bleiben aber Meter.
    expect(scaleWords(0.16)).toBe('160 m je Feld');
    expect(scaleWords(1.5)).toBe('1,5 km je Feld');
    expect(scaleWords(10)).toBe('10 km je Feld');
  });
});

describe('Größe einer Karte in Worten', () => {
  it('zeigt kleine Karten in Metern, große in km', () => {
    expect(extentWords(0.5, 0.433)).toBe('500 × 433 m');
    expect(extentWords(0.1, 0.0866)).toBe('100 × 87 m');
    expect(extentWords(1.2, 0.866)).toBe('1,2 × 0,9 km');
    expect(extentWords(115.9, 83.6)).toBe('116 × 84 km');
  });
});

describe('Freie Karte unter der Erde mit Gangnetz', () => {
  const make = (cols: number, rows: number, density: Density, seed = 11) =>
    caveArea({
      name: 'Probe',
      cols,
      rows,
      hexKm: 6 * MILE_KM,
      density,
      seed,
      tables: DEFAULT_GENERATOR_TABLES,
    });
  const proposals = (area: ReturnType<typeof make>) =>
    area.hexes.filter(
      (hex) =>
        hex.proposal &&
        (hex.proposal.feature || hex.proposal.sign || hex.proposal.afar || hex.proposal.hidden),
    );

  it('füllt jede Größe mit einem Netz, alle Felder mit Ausgängen oder Fels', () => {
    for (const size of MAP_SIZES)
      for (const seed of [1, 2, 3]) {
        const area = make(size.cols, size.rows, 'sparse', seed);
        expect(area.hexes).toHaveLength(size.cols * size.rows);
        expect(area.hexes.every((hex) => hex.exits !== null)).toBe(true);
        expect(area.hexes.filter((hex) => hex.exits!.length > 0).length).toBeGreaterThan(3);
        expect(area.seed).toBe(seed);
        expect(area.fromId).toBeNull();
        expect(area.biome).toBe('underdark');
      }
  });

  it('hat Höhlen weiter Art und nichts entdeckt', () => {
    const area = make(14, 10, 'sparse');
    expect(area.hexes.some((hex) => hex.kind && WIDE_CAVE_KINDS.has(hex.kind))).toBe(true);
    expect(area.hexes.some((hex) => hex.discovered)).toBe(false);
    expect(isBlankMap(area)).toBe(false);
  });

  it('legt Inhalte nur als Vorschlag hin – gültig ist nichts', () => {
    for (const density of ['sparse', 'busy'] as const) {
      const area = make(24, 16, density);
      for (const hex of area.hexes) {
        expect([hex.feature, hex.sign, hex.afar, hex.hidden]).toEqual(['', '', '', '']);
        expect(hex.manual).toBe(false);
      }
      expect(proposals(area).length).toBeGreaterThan(0);
      // Leere Felder sind gewollt.
      expect(proposals(area).length).toBeLessThan(area.hexes.length / 3);
    }
  });

  it('„leer“ schlägt nichts vor, „belebt“ mehr als „spärlich“', () => {
    expect(proposals(make(24, 16, 'empty'))).toHaveLength(0);
    const sites = (density: Density) =>
      make(24, 16, density).hexes.filter((hex) => hex.proposal?.sign || hex.proposal?.hidden)
        .length;
    expect(sites('busy')).toBeGreaterThan(sites('sparse'));
  });

  it('ist bei gleichem Ausgangswert dieselbe Karte', () => {
    const strip = (area: ReturnType<typeof make>) => area.hexes;
    expect(strip(make(14, 10, 'busy', 5))).toEqual(strip(make(14, 10, 'busy', 5)));
  });
});
