import { describe, expect, it } from 'vitest';
import { MILE_KM, extentWords, scaleWords, startsFree } from './freeMap';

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
