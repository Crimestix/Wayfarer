/**
 * Neu würfeln, Zuschütten, Rückgängig an Bauen, Feld wegnehmen und Hineinzoomen unter der Erde –
 * was der Spielleiter eingetragen hat, bleibt, und Gestalt, Art und Vorschläge passen zusammen.
 */
import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { hexDistance, hexKey } from '../../domain/hex';
import { SOLID_ROCK, WIDE_CAVE_KINDS, kindKeyOf } from '../../domain/hexKinds';
import { lairsOnArea, strandedLairs } from '../../domain/landscape';
import { passagesFrom, indexHexes } from '../../domain/passages';
import {
  AreaSchema,
  HazardSchema,
  createCreature,
  createStock,
  newId,
  type Hex,
} from '../../domain/schema';
import { declineLair, fillArea, fillRock, removeHex, rerollArea, settleProposals } from './actions';
import { MILE_KM, blankArea, caveArea, zoomArea } from './freeMap';
import { hasAnyProposal, mapProposals, roleOfHex } from './proposals';
import { DEFAULT_GENERATOR_TABLES } from './tables';

async function setup(seed = 21) {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const creature = db.put(
    'creatures',
    createCreature({ name: 'Tunnelkriecher', block: { habitat: 'Höhlen, Unterreich' } }),
  );
  const area = db.put(
    'areas',
    AreaSchema.parse(
      caveArea({
        name: 'Probe',
        cols: 16,
        rows: 12,
        hexKm: 6 * MILE_KM,
        density: 'empty',
        seed,
        tables: DEFAULT_GENERATOR_TABLES,
      }),
    ),
  );
  const get = () => db.getSnapshot().areas[area.id]!;
  const at = (c: Hex) => get().hexes.find((h) => hexKey(h) === hexKey(c));
  return { db, area, get, at, creatureId: creature.id };
}

const isOpen = (h: Hex) => h.exits !== null && roleOfHex(h) !== 'rock' && !h.placeId;

describe('Neu würfeln unter der Erde', () => {
  it('behält Gefahr und Landschaft am Feld', async () => {
    const { db, area, get, at } = await setup();
    const spot = get().hexes.find(isOpen)!;
    const hazard = HazardSchema.parse({ dc: 12, fallFeet: 30, text: 'Abbruch' });
    db.patch('areas', area.id, {
      hexes: get().hexes.map((h) =>
        h === spot ? { ...h, hazard, landscapeId: 'eine-landschaft' } : h,
      ),
    });
    rerollArea(db, area.id);
    expect(at(spot)!.hazard).toEqual(hazard);
    expect(at(spot)!.landscapeId).toBe('eine-landschaft');
  });

  it('behält eine eigene Art nur, wo die Gestalt passt – kein Gang im Massivfels, keine Höhle im Fels', async () => {
    const { db, area, get } = await setup();
    const rock = get().hexes.find((h) => roleOfHex(h) === 'rock')!;
    db.patch('areas', area.id, {
      hexes: get().hexes.map((h) =>
        // Ein Ort auf Massivfels (von Hand gesetzt), alle offenen Felder als Pilzwald angenommen.
        h === rock
          ? { ...h, kind: SOLID_ROCK, placeId: 'ein-ort', manual: true }
          : isOpen(h)
            ? { ...h, kind: 'fungus', manual: true }
            : h,
      ),
    });
    rerollArea(db, area.id);
    for (const h of get().hexes) {
      if (h.exits?.length) expect(kindKeyOf(h)).not.toBe(SOLID_ROCK);
      if (h.exits && h.exits.length === 0)
        expect(WIDE_CAVE_KINDS.has(kindKeyOf(h) ?? '')).toBe(false);
    }
    // Zum Ort führen Gänge, und er gilt nicht mehr als Fels.
    const place = get().hexes.find((h) => h.placeId === 'ein-ort')!;
    expect(roleOfHex(place)).not.toBe('rock');
  });

  it('schlägt nichts vor, wo der Spielleiter selbst geschrieben hat', async () => {
    const { db, area, get, at } = await setup();
    const own = get().hexes.filter(isOpen);
    db.patch('areas', area.id, {
      hexes: get().hexes.map((h) =>
        isOpen(h) ? { ...h, feature: 'Eigene Besonderheit', manual: true } : h,
      ),
    });
    rerollArea(db, area.id);
    for (const h of own) expect(at(h)?.proposal ?? null).toBeNull();
  });

  it('meldet angenommene Baue, die danach im Fels liegen; Rückgängig wirkt nur einmal', async () => {
    const { db, area, get, creatureId } = await setup();
    // Auf jedem offenen Feld ein angenommener Bau – nach dem Wurf liegen einige im Fels.
    db.batch(() => {
      for (const h of get().hexes.filter(isOpen))
        db.put(
          'stocks',
          createStock({
            name: 'Bau',
            at: { areaId: area.id, q: h.q, r: h.r, level: h.level },
            groups: [{ id: newId(), creatureId, count: 2, lost: 0 }],
          }),
        );
    });
    const done = rerollArea(db, area.id)!;
    expect(done.stranded).toBe(strandedLairs(db.getSnapshot(), get()).stranded.length);
    expect(done.stranded).toBeGreaterThan(0);
    const before = get().hexes;
    done.undo();
    const restored = get().hexes;
    expect(restored).not.toEqual(before);
    // Später Geschriebenes übersteht ein zweites Rückgängig (Meldung und Verlauf zugleich).
    const spot = restored.find(isOpen)!;
    db.patch('areas', area.id, {
      hexes: restored.map((h) => (h === spot ? { ...h, note: 'Später' } : h)),
    });
    done.undo();
    expect(get().hexes.find((h) => hexKey(h) === hexKey(spot))!.note).toBe('Später');
  });
});

describe('Zuschütten und Vorschläge', () => {
  it('nimmt beim Zuschütten den Vorschlag mit; Vorschläge auf Fels zählen nicht', async () => {
    const { db, area, get } = await setup();
    fillArea(db, area.id, 'busy', 5);
    const proposed = get().hexes.find((h) => hasAnyProposal(h) && !h.placeId)!;
    expect(fillRock(db, area.id, proposed)).toBe(true);
    const sealed = get().hexes.find((h) => hexKey(h) === hexKey(proposed))!;
    expect(sealed.proposal ?? null).toBeNull();
    // Ein älterer Stand mit Vorschlag auf Fels: nicht gezählt, nicht angenommen.
    const rock = get().hexes.find((h) => roleOfHex(h) === 'rock')!;
    const stale = { feature: 'Alter Fund', sign: '', afar: '', hidden: '' };
    db.patch('areas', area.id, {
      hexes: get().hexes.map((h) => (h === rock ? { ...h, proposal: stale } : h)),
    });
    expect(mapProposals(db.getSnapshot(), get()).fields.some((c) => hexKey(c) === hexKey(rock))).toBe(
      false,
    );
    settleProposals(db, area.id, 'accept');
    expect(get().hexes.find((h) => hexKey(h) === hexKey(rock))!.feature).toBe('');
  });
});

describe('Rückgängig an Bauen', () => {
  it('nimmt nur das eine Feld zurück und lässt spätere Arbeit stehen', async () => {
    const { db, area, get } = await setup();
    fillArea(db, area.id, 'busy', 5);
    const lair = lairsOnArea(db.getSnapshot(), area.id).find((s) => s.proposed)!;
    const undo = declineLair(db, lair.id)!;
    const other = get().hexes.find((h) => isOpen(h) && hexKey(h) !== hexKey(lair.at!))!;
    db.patch('areas', area.id, {
      hexes: get().hexes.map((h) => (h === other ? { ...h, note: 'Später geschrieben' } : h)),
    });
    undo();
    expect(db.getSnapshot().stocks[lair.id]).toBeDefined();
    const field = get().hexes.find((h) => hexKey(h) === hexKey(lair.at!))!;
    expect(field.declined?.includes('dweller') ?? false).toBe(false);
    expect(get().hexes.find((h) => hexKey(h) === hexKey(other))!.note).toBe('Später geschrieben');
  });
});

describe('Felder wegnehmen', () => {
  it('lässt das letzte Feld stehen', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const area = db.put(
      'areas',
      AreaSchema.parse(blankArea({ name: 'Klein', cols: 2, rows: 1, hexKm: 9, terrain: 'grassland' })),
    );
    const [a, b] = area.hexes;
    expect(removeHex(db, area.id, a!)).toBe(true);
    expect(removeHex(db, area.id, b!)).toBe(false);
    expect(db.getSnapshot().areas[area.id]!.hexes).toHaveLength(1);
  });
});

describe('Hineinzoomen unter der Erde', () => {
  it('Fels bleibt Fels, das Offene ist verbunden', async () => {
    const { area } = await setup();
    // Ein offenes Feld neben Fels.
    const spot = area.hexes.find(
      (h) =>
        isOpen(h) &&
        area.hexes.some(
          (n) => roleOfHex(n) === 'rock' && n.level === h.level && hexDistance(n, h) === 1,
        ),
    )!;
    const fine = zoomArea(area, spot)!;
    expect(fine.hexes.every((h) => h.exits !== null)).toBe(true);
    const solid = fine.hexes.filter((h) => kindKeyOf(h) === SOLID_ROCK || h.exits!.length === 0);
    expect(solid.length).toBeGreaterThan(0);
    for (const h of solid) expect(h.exits).toEqual([]);
    // Vom mittleren Feld kommt man nicht in den Fels.
    const center = fine.hexes.find((h) => h.q === 0 && h.r === 0)!;
    const index = indexHexes(fine.hexes);
    const ways = passagesFrom(index, center);
    expect(ways.length).toBeGreaterThan(0);
    const solidKeys = new Set(solid.map(hexKey));
    for (const way of ways) expect(solidKeys.has(hexKey(way.to))).toBe(false);
  });
});
