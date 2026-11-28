/** Hexkarte lesbar: Namen der Gebiete, Beschriftung der Baue, die Zeile unter der Karte, Umschalt + Ziehen. */
import { describe, expect, it } from 'vitest';
import { HexSchema, type CampaignData, type Hex, type Stock } from '../../domain/schema';
import { hoverText, lairLabel, regionCoords, regionLabels, regionsOnMap } from './mapLabels';
import { markSelection } from './prep';

const hex = (q: number, r: number, extra: Partial<Hex> = {}): Hex =>
  HexSchema.parse({ q, r, terrain: 'forest', kind: 'forest', ...extra });
const at = (q: number, r: number) => ({ q, r, level: 0 });

const stock = (id: string, q: number, r: number, extra: Partial<Stock> = {}): Stock =>
  ({
    id,
    name: `Bau ${id}`,
    placeId: null,
    at: { areaId: 'karte', q, r, level: 0 },
    groups: [{ creatureId: 'wolf', count: 4, lost: 1 }],
    ...extra,
  }) as unknown as Stock;

const data = (stocks: Stock[] = []) =>
  ({
    entities: {
      grau: { id: 'grau', kind: 'place', name: 'Grauforst' },
      salz: { id: 'salz', kind: 'place', name: 'Salzturm' },
      moor: { id: 'moor', kind: 'place', name: 'Nebelmoor' },
    },
    creatures: { wolf: { id: 'wolf', name: 'Wolf' }, baer: { id: 'baer', name: 'Bär' } },
    stocks: Object.fromEntries(stocks.map((entry) => [entry.id, entry])),
  }) as unknown as Pick<CampaignData, 'entities' | 'creatures' | 'stocks'>;

describe('regionLabels', () => {
  it('ein Name je Gebiet und Ebene, auf dem Feld nahe der Mitte seiner Fläche', () => {
    const hexes = [
      ...[0, 1, 2, 3, 4].map((q) => hex(q, 0, { regionId: 'grau' })),
      hex(5, 0, { regionId: 'moor' }),
      hex(6, 0),
      hex(2, 0, { regionId: 'grau', level: 1 }),
    ];
    const labels = regionLabels(hexes);
    expect(labels.map((label) => [label.regionId, label.level])).toEqual([
      ['grau', 0],
      ['grau', 1],
      ['moor', 0],
    ]);
    const grau = labels[0]!;
    expect(grau.at).toMatchObject({ q: 2, r: 0 });
    expect(grau.hexes).toHaveLength(5);
  });
  it('steht auf einem Feld des Gebiets, auch wenn die Mitte im Leeren läge (Bogen)', () => {
    // Ein Bogen: die rechnerische Mitte (1, 1) gehört nicht zum Gebiet.
    const hexes = [hex(0, 0), hex(1, 0), hex(2, 0), hex(0, 1), hex(0, 2), hex(1, 2), hex(2, 2)].map(
      (entry) => ({ ...entry, regionId: 'grau' }),
    );
    const [label] = regionLabels(hexes);
    expect(hexes.some((entry) => entry.q === label!.at.q && entry.r === label!.at.r)).toBe(true);
  });
  it('ohne Gebiet kein Name', () => {
    expect(regionLabels([hex(0, 0), hex(1, 0)])).toEqual([]);
  });
  it('ein Klick auf den Namen wählt alle Felder des Gebiets – auf jeder Ebene', () => {
    const hexes = [hex(0, 0, { regionId: 'grau' }), hex(1, 0), hex(1, 0, { level: 1, regionId: 'grau' })];
    expect(regionCoords(hexes, 'grau')).toEqual([at(0, 0), { q: 1, r: 0, level: 1 }]);
    expect(regionsOnMap(hexes)).toEqual([{ regionId: 'grau', count: 2 }]);
  });
});

describe('lairLabel', () => {
  it('nennt Wesen und wie viele noch leben', () => {
    expect(lairLabel(data(), [stock('a', 0, 0)])).toBe('Wolf · 3');
    expect(
      lairLabel(data(), [
        stock('a', 0, 0, {
          groups: [
            { creatureId: 'wolf', count: 2, lost: 0 },
            { creatureId: 'baer', count: 1, lost: 0 },
          ],
        } as Partial<Stock>),
      ]),
    ).toBe('Wolf · 2, Bär · 1');
  });
  it('ohne Wesen den Namen des Bestands', () => {
    expect(lairLabel(data(), [stock('a', 0, 0, { groups: [] } as Partial<Stock>)])).toBe('Bau a');
  });
});

describe('hoverText', () => {
  const area = { id: 'karte' };
  it('Gelände · Gebiet · Ort · Vorschlag · Bau – wie die Zeile unter der Karte', () => {
    const field = hex(0, 0, {
      regionId: 'grau',
      placeId: 'salz',
      proposal: { feature: 'Köhlerlager', sign: '', afar: '', hidden: '' },
    });
    expect(hoverText(data([stock('a', 0, 0)]), area, field, true)).toBe(
      'Wald · Grauforst · Salzturm · Köhlerlager (Vorschlag) · Wolf 3',
    );
  });
  it('beim Spielen zählen Vorschläge nie – weder am Feld noch als Bau', () => {
    const field = hex(0, 0, {
      proposal: { feature: 'Köhlerlager', sign: '', afar: '', hidden: '' },
      discovered: true,
    });
    const proposed = stock('a', 0, 0, { proposed: true } as Partial<Stock>);
    expect(hoverText(data([proposed]), area, field, false)).toBe('Wald');
    expect(hoverText(data([proposed]), area, field, true)).toBe(
      'Wald · Köhlerlager (Vorschlag) · Wolf 3 (Vorschlag)',
    );
  });
  it('was angenommen ist, steht ohne „Vorschlag“; Baue anderer Felder fehlen', () => {
    const field = hex(1, 0, { feature: 'Alte Eiche', note: 'Hier rasten die Köhler.' });
    expect(hoverText(data([stock('a', 0, 0)]), area, field, true)).toBe(
      'Wald · Alte Eiche · Notiz: Hier rasten die Köhler.',
    );
  });
  it('sagt beim Spielen, was noch nicht entdeckt ist', () => {
    expect(hoverText(data(), area, hex(0, 0, { discovered: false }), false)).toBe(
      'Wald · noch nicht entdeckt',
    );
  });
  it('unter der Erde: Fels heißt Fels', () => {
    const rock = HexSchema.parse({ q: 0, r: 0, terrain: 'underdark', kind: 'solid-rock', exits: [] });
    expect(hoverText(data(), area, rock, true)).toBe('Fels');
  });
});

describe('markSelection (Umschalt + Ziehen)', () => {
  it('nimmt dazu, ohne etwas doppelt zu wählen', () => {
    expect(markSelection([at(0, 0)], [at(0, 0), at(1, 0), at(1, 0)], true)).toEqual([
      at(0, 0),
      at(1, 0),
    ]);
  });
  it('nimmt heraus, wenn der Strich auf einem gewählten Feld begann', () => {
    expect(markSelection([at(0, 0), at(1, 0), at(2, 0)], [at(1, 0), at(5, 5)], false)).toEqual([
      at(0, 0),
      at(2, 0),
    ]);
  });
});
