import { describe, expect, it } from 'vitest';
import { AreaSchema, HexSchema, type Hex } from '../../domain/schema';
import {
  CLEAR_CONTENT,
  EMPTY_HISTORY,
  hexesUnchanged,
  latestArea,
  patchMany,
  prepOverview,
  recordStep,
  redoHistory,
  slotsDuringStroke,
  toggleSelection,
  undoHistory,
} from './prep';

const cell = (q: number, r: number, more: Partial<Hex> = {}): Hex =>
  HexSchema.parse({ q, r, terrain: 'grassland', ...more });

describe('Hexkarten vorbereiten', () => {
  it('ändert mehrere Felder zugleich und markiert sie als von Hand', () => {
    const hexes = [cell(0, 0), cell(1, 0), cell(2, 0, { feature: 'Lichtung' })];
    const next = patchMany(
      hexes,
      [
        { q: 1, r: 0 },
        { q: 2, r: 0 },
      ],
      { terrain: 'forest' },
    );
    expect(next.map((hex) => hex.terrain)).toEqual(['grassland', 'forest', 'forest']);
    expect(next.map((hex) => hex.manual)).toEqual([false, true, true]);
    const cleared = patchMany(next, [{ q: 2, r: 0 }], CLEAR_CONTENT);
    expect(cleared[2]!.feature).toBe('');
    expect(cleared[2]!.terrain).toBe('forest');
  });

  it('wählt ein Feld allein oder nimmt mit Umschalt weitere dazu und heraus', () => {
    const a = { q: 0, r: 0 };
    const b = { q: 1, r: 0 };
    expect(toggleSelection([a], b, false)).toEqual([b]);
    expect(toggleSelection([a], b, true)).toEqual([a, b]);
    expect(toggleSelection([a, b], a, true)).toEqual([b]);
  });

  it('nimmt viele Schritte zurück und wiederholt sie', () => {
    const one = [cell(0, 0)];
    const two = [cell(0, 0, { terrain: 'forest' })];
    const three = [cell(0, 0, { terrain: 'hills' })];
    let history = recordStep(EMPTY_HISTORY, one);
    history = recordStep(history, two);
    const back = undoHistory(history, three)!;
    expect(back.restore).toBe(two);
    const backAgain = undoHistory(back.history, two)!;
    expect(backAgain.restore).toBe(one);
    expect(undoHistory(backAgain.history, one)).toBeNull();
    const forward = redoHistory(backAgain.history, one)!;
    expect(forward.restore).toBe(two);
    // Ein neuer Schritt nimmt das Wiederholen weg.
    expect(recordStep(forward.history, two).future).toEqual([]);
  });

  it('ein Schritt mit eigenem Rückgängig kommt als Handlung zurück, Wiederholen verfällt', () => {
    const one = [cell(0, 0)];
    const two = [cell(0, 0, { terrain: 'forest' })];
    let undone = 0;
    let history = recordStep(EMPTY_HISTORY, one);
    history = recordStep(history, { undo: () => undone++ });
    const back = undoHistory(history, two)!;
    expect(back.restore).toBeNull();
    back.action!.undo();
    expect(undone).toBe(1);
    expect(back.history.future).toEqual([]);
    // Der Schritt davor bleibt zurücknehmbar.
    expect(undoHistory(back.history, two)!.restore).toBe(one);
  });

  it('zählt Orte und Notizen auch auf Fels – nur „Ganz leer“ lässt Fels aus', () => {
    const rows = prepOverview({
      hexes: [
        cell(0, 0, { terrain: 'underdark', exits: [], placeId: 'burg' }),
        cell(1, 0, { terrain: 'underdark', exits: [], note: 'Hier rauscht Wasser' }),
        cell(2, 0, { terrain: 'underdark', exits: [] }),
      ],
    });
    expect(rows.map((row) => [row.key, row.coords.length])).toEqual([
      ['place', 1],
      ['note', 1],
    ]);
  });

  it('merkt nur Schritte, die etwas geändert haben', () => {
    const hexes = [cell(0, 0), cell(1, 0, { terrain: 'forest' })];
    // Dasselbe noch einmal gemalt – nur als „von Hand“ vermerkt: keine Änderung.
    const same = hexes.map((hex) => ({ ...hex, manual: true, dug: true }));
    expect(hexesUnchanged(hexes, same)).toBe(true);
    expect(hexesUnchanged(hexes, [...hexes].reverse())).toBe(true);
    expect(hexesUnchanged(hexes, [hexes[0]!, { ...hexes[1]!, terrain: 'hills' }])).toBe(false);
    expect(hexesUnchanged(hexes, [{ ...hexes[0]!, exits: [] }, hexes[1]!])).toBe(false);
    expect(hexesUnchanged(hexes, [...hexes, cell(2, 0)])).toBe(false);
  });

  it('lässt den Rand während eines Strichs stehen – ohne Plätze, die schon Felder sind', () => {
    const frozen = [
      { q: 0, r: -1 },
      { q: 1, r: -1 },
    ];
    expect(slotsDuringStroke(frozen, [cell(0, 0), cell(0, -1)])).toEqual([{ q: 1, r: -1 }]);
    expect(slotsDuringStroke(frozen, [cell(0, 0)])).toEqual(frozen);
  });

  it('beginnt mit der zuletzt bearbeiteten Karte', () => {
    const area = (id: string, updated: string) =>
      AreaSchema.parse({ id, created: '', updated, name: id, hexKm: 1, orientation: 'pointy' });
    const a = area('a', '2026-11-20T10:00:00.000Z');
    const b = area('b', '2026-11-21T09:00:00.000Z');
    expect(latestArea([a, b])?.id).toBe('b');
    expect(latestArea([])).toBeUndefined();
  });

  it('zählt, was schon vorbereitet ist – leere Sorten fehlen', () => {
    const rows = prepOverview({
      hexes: [
        cell(0, 0, { afar: 'Ein Turm', feature: 'Ruine' }),
        cell(1, 0, { hidden: 'Silber' }),
        cell(2, 0),
      ],
    });
    expect(rows.map((row) => [row.key, row.coords.length])).toEqual([
      ['afar', 1],
      ['feature', 1],
      ['hidden', 1],
      ['empty', 1],
    ]);
  });
});
