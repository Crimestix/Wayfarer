import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { SOLID_ROCK, kindKeyOf } from '../../domain/hexKinds';
import { isRock } from '../../domain/passages';
import { HexSchema } from '../../domain/schema';
import { blankArea } from './freeMap';
import {
  TOOL_KEYS_LINE,
  growRimWith,
  rimKindOf,
  toolKeysLine,
  toolOfKey,
  toolsOf,
} from './HexEditor';

describe('Werkzeuge der Hexkarte', () => {
  it('bietet den Schacht nur auf Karten mit mehreren Ebenen an', () => {
    expect(toolsOf(true).flat()).not.toContain('shaft');
    expect(toolsOf(true, 2).flat()).toContain('shaft');
    expect(toolOfKey('h', true)).toBeNull();
    expect(toolOfKey('h', true, 2)).toBe('shaft');
    expect(toolsOf(false, 3).flat()).not.toContain('shaft');
  });

  it('sagt unten über der Karte, was die Maus mit dem Werkzeug tut', () => {
    expect(TOOL_KEYS_LINE.cells).toContain('nimmt es weg');
    // Das Werkzeug „Ort“ gibt es nicht mehr: Orte kommen über „Was ist hier?“ oder durch Ziehen.
    expect(toolOfKey('o', false)).toBeNull();
    expect(TOOL_KEYS_LINE.shaft).toContain('Klick');
    // Ein Gang hat keine Pinselgröße.
    expect(toolKeysLine('terrain', true)).not.toContain('Pinselgröße');
    expect(toolKeysLine('terrain', false)).toContain('Pinselgröße');
  });
});

describe('Rand füllen', () => {
  async function caveMap() {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const area = db.put(
      'areas',
      blankArea({ name: 'Tiefe', cols: 2, rows: 1, hexKm: 10, terrain: 'underdark' }),
    );
    // Eine Höhle am alten Rand.
    db.patch('areas', area.id, {
      hexes: area.hexes.map((hex) =>
        hex.q === 0 ? HexSchema.parse({ ...hex, kind: 'cave-floor', exits: [] }) : hex,
      ),
    });
    return { db, id: area.id, hexes: () => db.getSnapshot().areas[area.id]!.hexes };
  }

  it('füllt unter der Erde nur mit Höhlen oder mit Fels', () => {
    expect(rimKindOf(true, 'underdark')).toBe(SOLID_ROCK);
    expect(rimKindOf(true, 'cavern')).toBe('cavern');
    expect(rimKindOf(false, 'forest')).toBe('forest');
  });

  it('lässt neue Höhlen am Rand zusammenwachsen – begehbar, nicht nur gemalt', async () => {
    const { db, id, hexes } = await caveMap();
    const added = growRimWith(db, id, 1, 'cave-floor');
    expect(added).toBeGreaterThan(0);
    const fresh = hexes().filter((hex) => hex.manual && kindKeyOf(hex) === 'cave-floor');
    expect(fresh.length).toBeGreaterThanOrEqual(added);
    // Keine Höhle am Rand ist Fels: Sie hat Ausgänge zu ihren Nachbarn.
    expect(fresh.filter(isRock)).toEqual([]);
  });

  it('macht den Rand mit dem Gang-Pinsel zu Massivfels', async () => {
    const { db, id, hexes } = await caveMap();
    const before = hexes().length;
    const added = growRimWith(db, id, 1, 'underdark');
    const rim = hexes().slice(before);
    expect(rim).toHaveLength(added);
    expect(rim.every((hex) => kindKeyOf(hex) === SOLID_ROCK && isRock(hex))).toBe(true);
  });
});
