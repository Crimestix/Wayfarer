import { describe, expect, it } from 'vitest';
import { hexKey, type HexCoord } from '../../domain/hex';
import { SOLID_ROCK, kindKeyOf } from '../../domain/hexKinds';
import { dirTo } from '../../domain/passages';
import { HexSchema, type Hex } from '../../domain/schema';
import { caveState, fieldText, paintCells, paintRefusal, placeOnHex, textToWrite } from './inspect';
import { hexesUnchanged } from './prep';

/** Ein Block Fels: q von 0 bis 4, r von 0 bis 2. */
const rock = (): Hex[] => {
  const out: Hex[] = [];
  for (let r = 0; r < 3; r++)
    for (let q = 0; q < 5; q++)
      out.push(HexSchema.parse({ q, r, terrain: 'underdark', kind: SOLID_ROCK, exits: [] }));
  return out;
};
/** Ein Stück Oberwelt ohne eigene Ausgänge. */
const land = (): Hex[] => {
  const out: Hex[] = [];
  for (let q = 0; q < 3; q++) out.push(HexSchema.parse({ q, r: 0, terrain: 'grassland' }));
  return out;
};
const at = (q: number, r: number): HexCoord => ({ q, r, level: 0 });
const find = (hexes: readonly Hex[], q: number, r: number) =>
  hexes.find((hex) => hexKey(hex) === hexKey(at(q, r)))!;
const joined = (hexes: readonly Hex[], a: HexCoord, b: HexCoord) =>
  find(hexes, a.q, a.r).exits?.some((exit) => exit.dir === dirTo(a, b)) ?? false;

describe('Gelände im Inspektor ändern', () => {
  it('gräbt unter der Erde wie der Pinsel: Höhlen nebeneinander wachsen zusammen', () => {
    let hexes = paintCells(rock(), [at(1, 1)], 'cavern')!;
    expect(caveState(find(hexes, 1, 1))).toBe('closed');
    hexes = paintCells(hexes, [at(2, 1)], 'cave-floor')!;
    expect(joined(hexes, at(1, 1), at(2, 1))).toBe(true);
    expect(joined(hexes, at(2, 1), at(1, 1))).toBe(true);
    expect(caveState(find(hexes, 1, 1))).toBe('open');
    expect(find(hexes, 2, 1).dug).toBe(true);
  });

  it('schüttet mit Massivfels zu – auch die Durchgänge der Nachbarn', () => {
    let hexes = paintCells(rock(), [at(1, 1), at(2, 1), at(3, 1)], 'cavern')!;
    expect(joined(hexes, at(2, 1), at(3, 1))).toBe(true);
    hexes = paintCells(hexes, [at(2, 1)], SOLID_ROCK)!;
    expect(find(hexes, 2, 1).exits).toEqual([]);
    expect(joined(hexes, at(1, 1), at(2, 1))).toBe(false);
    expect(joined(hexes, at(3, 1), at(2, 1))).toBe(false);
    expect(caveState(find(hexes, 2, 1))).toBe('rock');
  });

  it('schließt einen Gang an, was nebenan offen ist', () => {
    let hexes = paintCells(rock(), [at(1, 1)], 'cavern')!;
    hexes = paintCells(hexes, [at(2, 1)], 'underdark')!;
    expect(joined(hexes, at(2, 1), at(1, 1))).toBe(true);
    expect(kindKeyOf(find(hexes, 2, 1))).toBe('underdark');
    expect(caveState(find(hexes, 2, 1))).toBe('open');
  });

  it('macht aus einem Gang keine Höhle und keinen Fels, wenn oben gemalt wird', () => {
    const hexes = paintCells(land(), [at(1, 0)], 'forest')!;
    expect(find(hexes, 1, 0).terrain).toBe('forest');
    expect(find(hexes, 1, 0).exits).toBeNull();
    expect(find(hexes, 1, 0).manual).toBe(true);
    // Oben gräbt auch eine Art des Unterreichs nicht – dort gibt es keine Gänge.
    const below = paintCells(land(), [at(0, 0)], 'cavern')!;
    expect(find(below, 0, 0).exits).toBeNull();
  });

  it('kennt keine unbekannte Art', () => {
    expect(paintCells(rock(), [at(0, 0)], 'gibt-es-nicht')).toBeNull();
  });
});

describe('Ort auf ein Feld setzen', () => {
  it('setzt den Ort und lässt ihn das alte Feld verlassen', () => {
    let hexes = placeOnHex(land(), at(0, 0), 'burg');
    expect(find(hexes, 0, 0).placeId).toBe('burg');
    expect(find(hexes, 0, 0).manual).toBe(true);
    hexes = placeOnHex(hexes, at(2, 0), 'burg');
    expect(find(hexes, 2, 0).placeId).toBe('burg');
    expect(find(hexes, 0, 0).placeId).toBeNull();
    expect(hexes.filter((hex) => hex.placeId === 'burg')).toHaveLength(1);
  });

  it('nimmt den Ort vom Feld, ohne andere Orte anzurühren', () => {
    let hexes = placeOnHex(land(), at(0, 0), 'burg');
    hexes = placeOnHex(hexes, at(1, 0), 'turm');
    hexes = placeOnHex(hexes, at(0, 0), null);
    expect(find(hexes, 0, 0).placeId).toBeNull();
    expect(find(hexes, 1, 0).placeId).toBe('turm');
  });
});

describe('Textfelder am Feld', () => {
  it('schreiben den Wortlaut, wie er dasteht – nur Leerraum ist leer', () => {
    expect(fieldText('Ein Turm ')).toBe('Ein Turm ');
    expect(fieldText('   ')).toBe('');
    expect(fieldText('\n')).toBe('');
  });
  it('schreiben nichts, wenn sich nichts ändert – ein Name zählt ohne Leerzeichen am Rand', () => {
    expect(textToWrite('Ein Turm ', 'Ein Turm')).toBe('Ein Turm ');
    expect(textToWrite('Grauwasser ', 'Grauwasser', true)).toBeNull();
    expect(textToWrite(' Silberbach', 'Grauwasser', true)).toBe('Silberbach');
    expect(textToWrite('  ', '')).toBeNull();
  });
});

describe('Schritte ohne Wirkung', () => {
  it('zählen im Inspektor nicht für Rückgängig (`hexesUnchanged`, wie beim Malen)', () => {
    const hexes = placeOnHex(land(), at(0, 0), 'burg');
    expect(hexesUnchanged(hexes, placeOnHex(hexes, at(0, 0), 'burg'))).toBe(true);
    expect(
      hexesUnchanged(
        hexes,
        hexes.map((hex) => ({ ...hex })),
      ),
    ).toBe(true);
    expect(hexesUnchanged(hexes, placeOnHex(hexes, at(1, 0), 'burg'))).toBe(false);
    expect(hexesUnchanged(hexes, hexes.slice(1))).toBe(false);
  });
});

describe('Was ein Feld unter der Erde ist', () => {
  it('unterscheidet Fels, geschlossene Höhle und Offenes', () => {
    const hexes = rock();
    expect(caveState(find(hexes, 0, 0))).toBe('rock');
    // Ein Gang ohne Anschluss ist noch Fels; eine Höhle ohne Gang eine geschlossene Kammer.
    const tunnel = paintCells(hexes, [at(4, 2)], 'underdark')!;
    expect(find(tunnel, 4, 2).exits).toEqual([]);
    expect(caveState(find(tunnel, 4, 2))).toBe('rock');
    const cave = paintCells(hexes, [at(4, 2)], 'cave-floor')!;
    expect(caveState(find(cave, 4, 2))).toBe('closed');
    expect(caveState(find(land(), 0, 0))).toBe('open');
  });
});

describe('Warum eine Geländewahl unter der Erde nichts ändert', () => {
  const cave = HexSchema.parse({ q: 0, r: 0, terrain: 'underdark', kind: 'cavern', exits: [] });
  const tunnel = HexSchema.parse({
    q: 1,
    r: 0,
    terrain: 'underdark',
    kind: null,
    exits: [{ dir: 3, kind: 'open', found: false }],
  });
  it('nennt den Grund: Höhle bleibt Höhle, Ortsfeld wird nie Fels', () => {
    expect(paintRefusal([cave], 'underdark')).toContain('Höhle bleibt Höhle');
    expect(paintRefusal([{ ...tunnel, placeId: 'ort' }], SOLID_ROCK)).toContain('Ortes');
  });
  it('nennt den Grund auch, wenn ein Teil der Auswahl schon so ist', () => {
    const rock = HexSchema.parse({ q: 2, r: 0, terrain: 'underdark', kind: SOLID_ROCK, exits: [] });
    expect(paintRefusal([{ ...tunnel, placeId: 'ort' }, rock], SOLID_ROCK)).toContain('Ortes');
    const passage = HexSchema.parse({
      q: 3,
      r: 0,
      terrain: 'underdark',
      kind: 'underdark',
      exits: [{ dir: 0, kind: 'open', found: false }],
    });
    expect(paintRefusal([cave, passage], 'underdark')).toContain('Höhle bleibt Höhle');
    expect(paintRefusal([rock], SOLID_ROCK)).toBeNull();
  });
  it('schweigt, wo es keinen Grund gibt – und oben', () => {
    expect(paintRefusal([tunnel], SOLID_ROCK)).toBeNull();
    expect(paintRefusal([cave], 'fungus')).toBeNull();
    expect(
      paintRefusal([{ ...cave, exits: null, terrain: 'grassland', kind: null }], 'underdark'),
    ).toBeNull();
  });
});
