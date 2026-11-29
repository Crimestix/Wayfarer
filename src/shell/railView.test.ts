import { afterEach, describe, expect, it } from 'vitest';
import { chosenRailMode, isTablePage, railModeFor, resetRailMode, setRailMode } from './railView';

afterEach(() => resetRailMode());

describe('Leiste links (Spieltisch fürs MacBook, S1)', () => {
  it('ist am Spieltisch immer schmal, sonst nach eigener Wahl, ohne Wahl breit', () => {
    expect(railModeFor(true, null)).toBe('narrow');
    expect(railModeFor(true, 'wide')).toBe('narrow');
    expect(railModeFor(false, null)).toBe('wide');
    expect(railModeFor(false, 'narrow')).toBe('narrow');
  });

  it('merkt sich die Wahl nur im Arbeitsspeicher', () => {
    expect(chosenRailMode()).toBeNull();
    setRailMode('narrow');
    expect(chosenRailMode()).toBe('narrow');
    resetRailMode();
    expect(chosenRailMode()).toBeNull();
  });

  it('erkennt die Seite des Spieltischs – nicht Abend, Chronik oder andere Bereiche', () => {
    expect(isTablePage('/')).toBe(true);
    expect(isTablePage('/gibt-es-nicht')).toBe(true);
    expect(isTablePage('/abend')).toBe(false);
    expect(isTablePage('/chronik')).toBe(false);
    expect(isTablePage('/welt/abc')).toBe(false);
    expect(isTablePage('/geschichte/abc')).toBe(false);
    expect(isTablePage('/einstellungen')).toBe(false);
    expect(isTablePage('/karten/abc')).toBe(false);
    // Nur ganze Abschnitte zählen: „/weltreise“ ist nicht „/welt“.
    expect(isTablePage('/weltreise', ['/welt'])).toBe(true);
  });
});
