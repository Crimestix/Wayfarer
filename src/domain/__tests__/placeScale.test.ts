import { describe, expect, it } from 'vitest';
import { scaleOfWord } from '../placeScale';

describe('Größe aus dem eigenen Wort', () => {
  it('die längste Endung gewinnt: Herberge, Spital und Wachposten sind Gebäude', () => {
    expect(scaleOfWord('Herberge')).toBe('building');
    expect(scaleOfWord('Spital')).toBe('building');
    expect(scaleOfWord('Hospital')).toBe('building');
    expect(scaleOfWord('Wachposten')).toBe('building');
    expect(scaleOfWord('Holzlager')).toBe('building');
  });

  it('das Übrige bleibt, wie es war', () => {
    expect(scaleOfWord('Nebelberge')).toBe('region');
    expect(scaleOfWord('Flusstal')).toBe('region');
    expect(scaleOfWord('Grenzposten')).toBe('settlement');
    expect(scaleOfWord('Heerlager')).toBe('settlement');
    expect(scaleOfWord('Kontinentalwelt')).toBe('world');
    expect(scaleOfWord('Lagerhaus')).toBe('building');
    expect(scaleOfWord('Königreich')).toBe('region');
  });
});
