/** Klick malt und öffnet: was ein Druck, ein Strich und eine Taste beim Vorbereiten tun. */
import { describe, expect, it } from 'vitest';
import type { Hex } from '../../domain/schema';
import type { HexTool } from './HexEditor';
import {
  PLACE_PROBLEM_TEXT,
  fieldAfterStroke,
  keyActionOf,
  opensField,
  placeProblem,
  pressOf,
} from './press';

const at = (q: number, r: number) => ({ q, r, level: 0 });

describe('pressOf', () => {
  it('ohne Pinsel öffnet ein Klick nur', () => {
    expect(pressOf('select')).toBe('open');
  });
  it('mit einem Mal-Pinsel malt der Klick (und öffnet danach)', () => {
    for (const tool of ['terrain', 'road', 'river', 'erase', 'tunnel', 'rock'] as const)
      expect(pressOf(tool)).toBe('paint');
  });
  it('Schacht und Größe behalten ihren eigenen Klick', () => {
    for (const tool of ['shaft', 'cells'] as const) expect(pressOf(tool)).toBe('own');
  });
  it('Strg- oder Alt-Klick mit dem Gelände-Pinsel ist die Pipette', () => {
    expect(pressOf('terrain', { ctrl: true })).toBe('pick');
    expect(pressOf('terrain', { alt: true })).toBe('pick');
  });
  it('Umschalt wählt mehrere (Ziehen in Pinselgröße), Strg-Klick nimmt eins dazu – mit jedem Werkzeug', () => {
    expect(pressOf('select', { shift: true })).toBe('mark');
    expect(pressOf('terrain', { shift: true })).toBe('mark');
    expect(pressOf('shaft', { shift: true })).toBe('mark');
    expect(pressOf('select', { ctrl: true })).toBe('add');
    expect(pressOf('road', { ctrl: true })).toBe('add');
  });
});

describe('fieldAfterStroke', () => {
  const base = { start: at(0, 0), last: at(2, 0), onLine: false, touched: true };
  it('zeigt nach einem Strich das zuletzt berührte Feld', () => {
    expect(fieldAfterStroke({ ...base, tool: 'terrain' })).toEqual(at(2, 0));
  });
  it('ohne berührtes Feld das, auf dem der Strich begann', () => {
    expect(fieldAfterStroke({ ...base, tool: 'erase', last: null })).toEqual(at(0, 0));
  });
  it('ein Klick auf eine Linie wählt nur die Linie', () => {
    expect(fieldAfterStroke({ ...base, tool: 'road', onLine: true, touched: false })).toBeNull();
    // Wird von dort weitergezogen, steht das letzte Feld rechts.
    expect(fieldAfterStroke({ ...base, tool: 'road', onLine: true })).toEqual(at(2, 0));
  });
  it('Werkzeuge mit eigenem Klick öffnen kein Feld', () => {
    for (const tool of ['shaft', 'cells', 'select'] as const) {
      expect(opensField(tool)).toBe(false);
      expect(fieldAfterStroke({ ...base, tool })).toBeNull();
    }
  });
});

describe('keyActionOf', () => {
  const toolOf = (key: string): HexTool | null => (key === 'b' ? 'terrain' : key === 'v' ? 'select' : null);
  const ctx = { brush: true, toolOf };
  it('Strg+Z, Strg+Y und Strg+Umschalt+Z', () => {
    expect(keyActionOf({ key: 'z', ctrl: true }, ctx)).toEqual({ type: 'undo' });
    expect(keyActionOf({ key: 'y', ctrl: true }, ctx)).toEqual({ type: 'redo' });
    expect(keyActionOf({ key: 'Z', ctrl: true, shift: true }, ctx)).toEqual({ type: 'redo' });
  });
  it('Entf und Rücktaste nehmen den Ort vom Feld', () => {
    expect(keyActionOf({ key: 'Delete' }, ctx)).toEqual({ type: 'removePlace' });
    expect(keyActionOf({ key: 'Backspace' }, ctx)).toEqual({ type: 'removePlace' });
  });
  it('in einem Textfeld gehört jede Taste dem Feld', () => {
    expect(keyActionOf({ key: 'Backspace', inField: true }, ctx)).toBeNull();
    expect(keyActionOf({ key: 'b', inField: true }, ctx)).toBeNull();
    expect(keyActionOf({ key: 'z', ctrl: true, inField: true }, ctx)).toBeNull();
  });
  it('was eine Auswahl schon genommen hat, tut nichts mehr', () => {
    expect(keyActionOf({ key: 'b', handled: true }, ctx)).toBeNull();
  });
  it('N springt zum nächsten Vorschlag – nicht in einem Textfeld', () => {
    expect(keyActionOf({ key: 'n' }, ctx)).toEqual({ type: 'nextProposal' });
    expect(keyActionOf({ key: 'N' }, ctx)).toEqual({ type: 'nextProposal' });
    expect(keyActionOf({ key: 'n', inField: true }, ctx)).toBeNull();
    expect(keyActionOf({ key: 'n', ctrl: true }, ctx)).toBeNull();
  });
  it('Werkzeugtasten und Pinselgröße', () => {
    expect(keyActionOf({ key: 'B' }, ctx)).toEqual({ type: 'tool', tool: 'terrain' });
    expect(keyActionOf({ key: 'v' }, ctx)).toEqual({ type: 'tool', tool: 'select' });
    expect(keyActionOf({ key: '.' }, ctx)).toEqual({ type: 'radius', by: 1 });
    expect(keyActionOf({ key: ',' }, ctx)).toEqual({ type: 'radius', by: -1 });
    expect(keyActionOf({ key: ',' }, { ...ctx, brush: false })).toBeNull();
    expect(keyActionOf({ key: 'b', alt: true }, ctx)).toBeNull();
  });
  it('die Eingabetaste führt in die Zeile „Was ist hier?“', () => {
    expect(keyActionOf({ key: 'Enter' }, ctx)).toEqual({ type: 'focusLine' });
    expect(keyActionOf({ key: 'Enter', inField: true }, ctx)).toBeNull();
  });
  it('Escape hebt die Auswahl auf', () => {
    expect(keyActionOf({ key: 'Escape' }, ctx)).toEqual({ type: 'escape' });
  });
});

describe('placeProblem', () => {
  const hex = (q: number, placeId: string | null) => ({ q, r: 0, level: 0, placeId }) as Hex;
  const area = {
    fromId: 'start',
    toId: 'ziel',
    hexes: [hex(0, 'start'), hex(1, null), hex(2, 'turm'), hex(3, 'ziel')],
  };
  it('auf das Feld des Starts oder Ziels kommt kein anderer Ort', () => {
    expect(placeProblem(area, at(0, 0), 'turm')).toBe('start');
    expect(placeProblem(area, at(3, 0), 'turm')).toBe('goal');
  });
  it('Start und Ziel ziehen nicht um und kommen nicht vom Feld', () => {
    expect(placeProblem(area, at(1, 0), 'start')).toBe('start');
    expect(placeProblem(area, at(0, 0), null)).toBe('start');
    expect(placeProblem(area, at(3, 0), null)).toBe('goal');
  });
  it('sonst darf jeder Ort auf jedes Feld', () => {
    expect(placeProblem(area, at(1, 0), 'turm')).toBeNull();
    expect(placeProblem(area, at(2, 0), null)).toBeNull();
    expect(placeProblem(area, at(0, 0), 'start')).toBeNull();
    expect(placeProblem({ ...area, fromId: null, toId: null }, at(0, 0), 'turm')).toBeNull();
  });
  it('der Hinweis ist ein ganzer Satz', () => {
    expect(PLACE_PROBLEM_TEXT.start).toContain('Start');
    expect(PLACE_PROBLEM_TEXT.goal).toContain('Ziel');
  });
});
