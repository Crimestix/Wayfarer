import { afterEach, describe, expect, it } from 'vitest';
import type { AppConfig } from '../data/platform';
import {
  chosenRailMode,
  isTablePage,
  loadRailMode,
  railMemory,
  railModeFor,
  railModeOfConfig,
  resetRailMode,
  setRailMode,
} from './railView';

afterEach(() => resetRailMode());

describe('Leiste links (schmal überall, breit auf Wunsch)', () => {
  it('ist ohne Wahl überall schmal, sonst nach eigener Wahl', () => {
    expect(railModeFor(null)).toBe('narrow');
    expect(railModeFor('wide')).toBe('wide');
    expect(railModeFor('narrow')).toBe('narrow');
  });

  it('liest die Wahl aus der Konfiguration – fehlt sie, gibt es keine', () => {
    expect(railModeOfConfig(true)).toBe('wide');
    expect(railModeOfConfig(false)).toBe('narrow');
    expect(railModeOfConfig(null)).toBeNull();
    expect(railModeOfConfig(undefined)).toBeNull();
  });

  it('merkt eine neue Wahl in der Konfiguration, Ordner und Adresse bleiben', async () => {
    let config: AppConfig = { campaignDir: 'D:/Elaris', lastRoute: '/welt/abc' };
    const port = {
      get: async () => config,
      set: async (next: AppConfig) => {
        config = { ...config, ...next };
      },
    };
    const writes: string[] = [];
    const remember = railMemory(port);
    loadRailMode(railModeOfConfig(config.railWide), (mode) => {
      writes.push(mode);
      return remember(mode);
    });
    expect(chosenRailMode()).toBeNull();
    setRailMode('wide');
    setRailMode('wide');
    expect(writes).toEqual(['wide']);
    await remember('wide');
    expect(config).toEqual({ campaignDir: 'D:/Elaris', lastRoute: '/welt/abc', railWide: true });
    await remember('narrow');
    expect(config.railWide).toBe(false);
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
