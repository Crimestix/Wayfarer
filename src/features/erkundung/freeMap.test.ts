import { describe, expect, it } from 'vitest';
import { MAP_SIZES, MILE_KM, blankArea, extentWords, isBlankMap, scaleWords, startsFree } from './freeMap';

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
    const painted = { hexes: area.hexes.map((hex, i) => (i ? hex : { ...hex, terrain: 'forest' as const })) };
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
    expect(startsFree({ a: { kind: 'place' }, b: { kind: 'person' }, c: { kind: 'item' } })).toBe(true);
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
