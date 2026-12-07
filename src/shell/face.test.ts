import { afterEach, describe, expect, it } from 'vitest';
import type { AppConfig } from '../data/platform';
import {
  currentFace,
  faceFor,
  faceMemory,
  faceOfConfig,
  loadFace,
  resetFace,
  setFace,
} from './face';

afterEach(() => resetFace());

describe('Vorbereiten | Leiten', () => {
  it('ist ohne Wahl Leiten, sonst nach eigener Wahl', () => {
    expect(faceFor(null)).toBe('lead');
    expect(faceFor('prep')).toBe('prep');
    expect(faceFor('lead')).toBe('lead');
  });

  it('liest die Wahl aus der Konfiguration – Unbekanntes zählt nicht', () => {
    expect(faceOfConfig('prep')).toBe('prep');
    expect(faceOfConfig('lead')).toBe('lead');
    expect(faceOfConfig('spielen')).toBeNull();
    expect(faceOfConfig(null)).toBeNull();
    expect(faceOfConfig(undefined)).toBeNull();
  });

  it('merkt eine neue Wahl in der Konfiguration, Ordner und Adresse bleiben', async () => {
    let config: AppConfig = { campaignDir: 'D:/Elaris', lastRoute: '/wiki/abc', railWide: true };
    const port = {
      get: async () => config,
      set: async (next: AppConfig) => {
        config = { ...config, ...next };
      },
    };
    const writes: string[] = [];
    const remember = faceMemory(port);
    loadFace(faceOfConfig(config.face), (face) => {
      writes.push(face);
      return remember(face);
    });
    expect(currentFace()).toBe('lead');
    setFace('prep');
    expect(currentFace()).toBe('prep');
    // Dieselbe Wahl noch einmal schreibt nichts.
    setFace('prep');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(writes).toEqual(['prep']);
    expect(config).toMatchObject({
      campaignDir: 'D:/Elaris',
      lastRoute: '/wiki/abc',
      railWide: true,
      face: 'prep',
    });
  });

  it('beginnt beim Start mit der gemerkten Wahl', () => {
    loadFace('prep');
    expect(currentFace()).toBe('prep');
  });
});
