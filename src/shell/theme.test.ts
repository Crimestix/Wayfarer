import { afterEach, describe, expect, it } from 'vitest';
import type { AppConfig } from '../data/platform';
import {
  currentTheme,
  loadTheme,
  resetTheme,
  setTheme,
  themeFor,
  themeMemory,
  themeOfConfig,
} from './theme';

afterEach(() => resetTheme());

describe('Dunkel | Hell', () => {
  it('ist ohne Wahl dunkel, sonst nach eigener Wahl', () => {
    expect(themeFor(null)).toBe('dark');
    expect(themeFor('light')).toBe('light');
    expect(themeFor('dark')).toBe('dark');
  });

  it('liest die Wahl aus der Konfiguration – Unbekanntes zählt nicht', () => {
    expect(themeOfConfig('light')).toBe('light');
    expect(themeOfConfig('dark')).toBe('dark');
    expect(themeOfConfig('sepia')).toBeNull();
    expect(themeOfConfig(null)).toBeNull();
    expect(themeOfConfig(undefined)).toBeNull();
  });

  it('merkt eine neue Wahl in der Konfiguration, alles andere bleibt', async () => {
    let config: AppConfig = {
      campaignDir: 'D:/Elaris',
      lastRoute: '/wiki/abc',
      railWide: true,
      face: 'prep',
    };
    const port = {
      get: async () => config,
      set: async (next: AppConfig) => {
        config = { ...config, ...next };
      },
    };
    const writes: string[] = [];
    const remember = themeMemory(port);
    loadTheme(themeOfConfig(config.theme), (theme) => {
      writes.push(theme);
      return remember(theme);
    });
    expect(currentTheme()).toBe('dark');
    setTheme('light');
    expect(currentTheme()).toBe('light');
    // Dieselbe Wahl noch einmal schreibt nichts.
    setTheme('light');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(writes).toEqual(['light']);
    expect(config).toMatchObject({
      campaignDir: 'D:/Elaris',
      lastRoute: '/wiki/abc',
      railWide: true,
      face: 'prep',
      theme: 'light',
    });
  });

  it('beginnt beim Start mit der gemerkten Wahl', () => {
    loadTheme('light');
    expect(currentTheme()).toBe('light');
  });
});
