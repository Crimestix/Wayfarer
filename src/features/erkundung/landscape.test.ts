import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import {
  caveDwellers,
  cavePlan,
  dwellersOf,
  hexAreaKm2,
  lairPlan,
  lairsOnArea,
  landscapeLook,
  landscapeOfKind,
  livesBelow,
  paintOfLandscape,
} from '../../domain/landscape';
import { lairOf } from '../../domain/roaming';
import { isLairProposal } from '../../domain/stock';
import {
  AreaSchema,
  createCreature,
  createEntity,
  createRollTable,
  createStock,
  type Landscape,
} from '../../domain/schema';
import {
  acceptLair,
  declineLair,
  lairToPlace,
  paintHexes,
  placeParty,
  populateArea,
  proposeDwellers,
  setLost,
} from './actions';
import { planStep } from './travel';
import { hexNavigation, veerHeading } from '../../domain/journey';
import { dirTo } from '../../domain/passages';
import { sameHex } from '../../domain/hex';
import { brushPaint } from './HexEditor';
import { MILE_KM, blankArea, scaleWords, zoomArea, zoomOf } from './freeMap';

/** Ein erfundener Nebelforst, in dem Aschwölfe jagen. */
async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const wolf = db.put(
    'creatures',
    createCreature({
      name: 'Aschwolf',
      block: { cr: '1' },
      roaming: { appearing: '3', signs: '', active: null, territoryKm2: 500 },
    }),
  );
  const forest = db.put(
    'entities',
    createEntity({
      kind: 'landscape',
      name: 'Nebelforst',
      landscape: {
        base: 'forest',
        look: 'dense-forest',
        slow: false,
        dwellerIds: [wolf.id],
        category: '',
      },
    }),
  ) as Landscape;
  const area = db.put(
    'areas',
    blankArea({ name: 'Grenzland', cols: 10, rows: 10, hexKm: 6 * MILE_KM, terrain: 'grassland' }),
  );
  return { db, data: () => db.getSnapshot(), wolf, forest, area };
}

describe('Freie Hexkarte', () => {
  it('hat Breite × Höhe Felder in einem eigenen Maßstab', async () => {
    const { area } = await setup();
    expect(area.hexes).toHaveLength(100);
    expect(area.fromId).toBeNull();
    expect(area.hexes.every((hex) => hex.terrain === 'grassland')).toBe(true);
    expect(scaleWords(area.hexKm)).toBe('6 Meilen je Feld');
    expect(scaleWords(0.1)).toBe('100 m je Feld');
  });
});

describe('Landschaften', () => {
  it('malen Grundgelände, Aussehen und die Landschaft selbst', async () => {
    const { forest, db, data } = await setup();
    expect(landscapeLook(forest)).toBe('dense-forest');
    expect(paintOfLandscape(forest)).toEqual({
      terrain: 'forest',
      kind: 'dense-forest',
      landscapeId: forest.id,
    });
    // Eine Landschaft gleichen Namens wie eine Geländeart übernimmt deren Platz in der Palette.
    const moor = db.put('entities', createEntity({ kind: 'landscape', name: 'Moor' }));
    expect(landscapeOfKind(data(), 'bog')?.id).toBe(moor.id);
    expect(brushPaint(data(), 'bog')).toMatchObject({ landscapeId: moor.id });
    expect(brushPaint(data(), 'heath')).toMatchObject({ landscapeId: null });
  });

  it('kennen ihre Bewohner in beide Richtungen', async () => {
    const { db, data, forest, wolf } = await setup();
    const owl = db.put('creatures', createCreature({ name: 'Grauschwinge', block: { cr: '1/4' } }));
    db.put(
      'entities',
      createEntity({
        kind: 'animal',
        name: 'Grauschwinge',
        animal: { creatureId: owl.id, habitat: ['Nebelforst'] },
      }),
    );
    expect(dwellersOf(data(), forest.id).map((d) => [d.name, d.via])).toEqual([
      ['Aschwolf', 'listed'],
      ['Grauschwinge', 'habitat'],
    ]);
    expect(wolf.id).toBeTruthy();
  });
});

describe('Beleben', () => {
  it('setzt so viele Baue, wie Reviere Platz haben – fest und nur einmal', async () => {
    const { db, data, area, forest, wolf } = await setup();
    // Ein Wald aus 5 × 7 Feldern.
    const cells = area.hexes.filter((hex) => hex.r < 7 && hex.q + Math.floor(hex.r / 2) < 5);
    expect(cells).toHaveLength(35);
    paintHexes(db, area.id, cells, paintOfLandscape(forest));
    const km2 = 35 * hexAreaKm2(area.hexKm);
    const plan = lairPlan(data(), data().areas[area.id]!);
    expect(plan).toHaveLength(Math.round(km2 / 500) > 18 ? 18 : Math.round(km2 / 500));
    expect(lairPlan(data(), data().areas[area.id]!)).toEqual(plan);
    const done = populateArea(db, area.id)!;
    expect(done.added).toBe(plan.length);
    const lairs = lairsOnArea(data(), area.id);
    expect(lairs[0]).toMatchObject({ generated: true, placeId: null });
    expect(lairs[0]!.groups[0]).toMatchObject({ creatureId: wolf.id, count: 3 });
    // Ein zweites Mal kommt nichts dazu.
    expect(populateArea(db, area.id)!.added).toBe(0);
    done.undo();
    expect(lairsOnArea(data(), area.id)).toHaveLength(0);
  });

  it('macht einen Bau auf Klick zum Ort der Welt', async () => {
    const { db, data, area, forest } = await setup();
    paintHexes(db, area.id, area.hexes, paintOfLandscape(forest));
    populateArea(db, area.id);
    const lair = lairsOnArea(data(), area.id)[0]!;
    const done = lairToPlace(db, lair.id)!;
    const placeId = data().stocks[lair.id]!.placeId!;
    expect(data().entities[placeId]).toMatchObject({ kind: 'place', name: 'Aschwolf-Bau' });
    const hex = data().areas[area.id]!.hexes.find((h) => h.q === lair.at!.q && h.r === lair.at!.r)!;
    expect(hex.placeId).toBe(placeId);
    done.undo();
    expect(data().stocks[lair.id]!.placeId).toBeNull();
    expect(data().entities[placeId]).toBeUndefined();
  });
});

describe('Beleben und Ebenen', () => {
  it('zählt einen Bau auf einer anderen Ebene nicht als Bau dieses Feldes', async () => {
    const { db, data, forest, wolf } = await setup();
    db.patch('creatures', wolf.id, {
      roaming: { appearing: '3', signs: '', active: null, territoryKm2: 1 },
    });
    const area = db.put(
      'areas',
      AreaSchema.parse({
        id: 'ebenen',
        created: '',
        updated: '',
        name: 'Ebenen',
        hexKm: 1,
        hexes: [0, 1, 2, 3].map((q) => ({ q, r: 0, terrain: 'forest', landscapeId: forest.id })),
      }),
    );
    // Ein Bau auf Ebene 2 über dem ersten Feld – dort ist kein Feld dieser Landschaft.
    db.put(
      'stocks',
      createStock({
        name: 'Bau: Aschwolf',
        at: { areaId: area.id, q: 0, r: 0, level: 1 },
        groups: [{ id: 'g', creatureId: wolf.id, count: 3, lost: 0 }],
      }),
    );
    const plan = lairPlan(data(), data().areas[area.id]!);
    expect(plan).toHaveLength(2);
    expect(plan.every((entry) => entry.at.level === 0)).toBe(true);
  });
});

/**
 * Ein erfundenes Gangnetz: zwei Reihen zu zwölf Feldern, sechs Meilen je Feld – ein Feld Fels, eins
 * mit Ort, eins, auf dem der Spielleiter Bewohner weggeklickt hat.
 */
async function caves() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const crawler = db.put(
    'creatures',
    createCreature({ name: 'Tunnelkriecher', block: { habitat: 'Höhlen, Unterreich' } }),
  );
  db.put(
    'creatures',
    createCreature({ name: 'Wiesenhase', block: { habitat: 'Grasland' } }),
  );
  db.put(
    'creatures',
    createCreature({
      name: 'Morvek der Einsame',
      kind: 'individual',
      block: { habitat: 'Unterreich' },
    }),
  );
  const hall = db.put('entities', createEntity({ kind: 'place', name: 'Fahle Halle' }));
  const hexes = [0, 1].flatMap((r) =>
    Array.from({ length: 12 }, (_, q) => ({
      q,
      r,
      terrain: 'underdark' as const,
      exits: r === 0 && q === 5 ? [] : [{ dir: 1 }, { dir: 4 }],
      placeId: r === 0 && q === 7 ? hall.id : null,
      declined: r === 0 && q === 9 ? ['dweller' as const] : undefined,
    })),
  );
  const area = db.put(
    'areas',
    AreaSchema.parse({
      id: 'gangnetz',
      created: '',
      updated: '',
      name: 'Gangnetz',
      hexKm: 6 * MILE_KM,
      seed: 3,
      biome: 'underdark',
      hexes,
    }),
  );
  return { db, data: () => db.getSnapshot(), crawler, hall, area };
}

describe('Bewohner unter der Erde', () => {
  it('kommen aus den Tabellen von Feld, Karte, Gegend – sonst aus dem Lebensraum', async () => {
    const { db, data, crawler, area } = await caves();
    const hex = area.hexes[0]!;
    // Ohne Tabelle: wer unter der Erde lebt, ohne Einzelne mit eigenem Namen.
    expect(caveDwellers(data(), area, hex).map((d) => [d.name, d.via])).toEqual([
      ['Tunnelkriecher', 'habitat'],
    ]);
    const spider = db.put('creatures', createCreature({ name: 'Grottenspinne', block: { cr: '1' } }));
    const deep = db.put('entities', createEntity({ kind: 'place', name: 'Tiefe Kluft' }));
    db.put(
      'tables',
      createRollTable({
        name: 'In der Kluft',
        placeId: deep.id,
        entries: [{ id: 'k', min: 1, max: 1, text: '', creatureId: spider.id }],
      }),
    );
    const inRegion = { ...hex, regionId: deep.id };
    expect(caveDwellers(data(), area, inRegion).map((d) => [d.name, d.via])).toEqual([
      ['Grottenspinne', 'table'],
    ]);
    // Die Tabelle des Feldes geht der Gegend vor.
    const own = db.put(
      'tables',
      createRollTable({
        name: 'Am Feld',
        entries: [{ id: 'f', min: 1, max: 1, text: '', creatureId: crawler.id }],
      }),
    );
    expect(
      caveDwellers(data(), area, { ...inRegion, tableIds: [own.id] }).map((d) => d.name),
    ).toEqual(['Tunnelkriecher']);
    // Eine Zeile mit einem Wesen, das es nicht mehr gibt, liefert niemanden.
    const gone = db.put(
      'tables',
      createRollTable({
        name: 'Verwaist',
        entries: [{ id: 'v', min: 1, max: 1, text: '', creatureId: 'gibt-es-nicht' }],
      }),
    );
    expect(caveDwellers(data(), area, { ...hex, tableIds: [gone.id] }).map((d) => d.name)).toEqual(
      ['Tunnelkriecher'],
    );
    expect(livesBelow('Tiefebene')).toBe(false);
    expect(livesBelow('Höhlensee')).toBe(true);
  });

  it('liefert ohne passendes Wesen nichts', async () => {
    const { db, data, area, crawler } = await caves();
    db.remove('creatures', crawler.id);
    expect(caveDwellers(data(), area, area.hexes[0]!)).toEqual([]);
    expect(cavePlan(data(), data().areas[area.id]!, 'busy')).toEqual([]);
  });

  it('setzt Baue fest nach Dichte – nie auf Fels, Ort oder Weggeklicktes', async () => {
    const { data, area } = await caves();
    const map = data().areas[area.id]!;
    const sparse = cavePlan(data(), map, 'sparse');
    const busy = cavePlan(data(), map, 'busy');
    expect(cavePlan(data(), map, 'empty')).toEqual([]);
    expect(sparse.length).toBeGreaterThan(0);
    expect(busy.length).toBeGreaterThan(sparse.length);
    expect(cavePlan(data(), map, 'sparse')).toEqual(sparse);
    // Höchstens auf jedem vierten offenen Feld.
    expect(busy.length).toBeLessThanOrEqual(Math.floor(22 / 4));
    for (const plan of busy) {
      const hex = map.hexes.find((h) => sameHex(h, plan.at))!;
      expect(hex.exits!.length).toBeGreaterThan(0);
      expect(hex.placeId).toBeNull();
      expect(hex.declined ?? []).not.toContain('dweller');
      expect(plan.landscapeId).toBeNull();
    }
  });

  it('stehen als Vorschlag da: annehmen, wegklicken, als Ort anlegen', async () => {
    const { db, data, area } = await caves();
    const done = proposeDwellers(db, area.id, 'sparse')!;
    expect(done.added).toBeGreaterThan(0);
    const lairs = lairsOnArea(data(), area.id);
    expect(lairs.every((stock) => stock.proposed && stock.generated)).toBe(true);
    // Ein Vorschlag stellt niemanden an den Tisch.
    expect(lairs.every(isLairProposal)).toBe(true);
    const first = lairs[0]!;
    const undoAccept = acceptLair(db, first.id)!;
    expect(data().stocks[first.id]!.proposed).toBe(false);
    undoAccept();
    expect(data().stocks[first.id]!.proposed).toBe(true);
    // „ד: weg, und das Feld merkt es sich.
    const undoDecline = declineLair(db, first.id)!;
    expect(data().stocks[first.id]).toBeUndefined();
    const at = first.at!;
    const field = () => data().areas[area.id]!.hexes.find((h) => sameHex(h, at))!;
    expect(field().declined).toContain('dweller');
    expect(cavePlan(data(), data().areas[area.id]!, 'busy').some((p) => sameHex(p.at, at))).toBe(
      false,
    );
    undoDecline();
    expect(data().stocks[first.id]).toBeDefined();
    expect(field().declined ?? []).not.toContain('dweller');
    // Als Ort angelegt, ist er kein Vorschlag mehr.
    const second = lairsOnArea(data(), area.id).find((stock) => stock.id !== first.id) ?? first;
    lairToPlace(db, second.id);
    expect(data().stocks[second.id]).toMatchObject({ proposed: false, generated: false });
    done.undo();
    expect(lairsOnArea(data(), area.id).filter(isLairProposal)).toHaveLength(0);
  });

  it('schlägt auf Wunsch einen Bau auf einem Feld vor – auch, wo Bewohner weggeklickt waren', async () => {
    const { db, data, area } = await caves();
    const at = { q: 9, r: 0, level: 0 };
    const done = proposeDwellers(db, area.id, 'sparse', { at, nonce: 4 })!;
    expect(done.added).toBe(1);
    const hex = data().areas[area.id]!.hexes.find((h) => sameHex(h, at))!;
    expect(hex.declined ?? []).not.toContain('dweller');
    // Auf Fels und auf dem Feld eines Ortes nie.
    expect(proposeDwellers(db, area.id, 'sparse', { at: { q: 5, r: 0 } })!.added).toBe(0);
    expect(proposeDwellers(db, area.id, 'sparse', { at: { q: 7, r: 0 } })!.added).toBe(0);
    done.undo();
    expect(lairsOnArea(data(), area.id)).toHaveLength(0);
    expect(
      data().areas[area.id]!.hexes.find((h) => sameHex(h, at))!.declined,
    ).toContain('dweller');
  });

  it('nennt angenommene Baue der Karte als Bau der Gegend, vorgeschlagene nie', async () => {
    const { db, data, area, crawler } = await caves();
    const deep = db.put('entities', createEntity({ kind: 'place', name: 'Tiefe Kluft' }));
    db.patch('areas', area.id, {
      hexes: data().areas[area.id]!.hexes.map((hex) => ({ ...hex, regionId: deep.id })),
    });
    const stock = db.put(
      'stocks',
      createStock({
        name: 'Bau: Tunnelkriecher',
        at: { areaId: area.id, q: 2, r: 1, level: 0 },
        proposed: true,
        groups: [{ id: 'g', creatureId: crawler.id, count: 4, lost: 1 }],
      }),
    );
    const map = () => data().areas[area.id]!;
    expect(lairOf(data(), crawler.id, deep.id, map())).toBeNull();
    db.patch('stocks', stock.id, { proposed: false });
    expect(lairOf(data(), crawler.id, deep.id, map())).toMatchObject({ left: 3 });
    // Ohne Karte zählt ein Bau ohne Ort nicht.
    expect(lairOf(data(), crawler.id, deep.id)).toBeNull();
  });
});

describe('Hineinzoomen', () => {
  it('zeigt ein Feld im Kleinen – mit dem Gelände des Feldes und am Rand dem der Nachbarn', async () => {
    const { db, data, area, forest } = await setup();
    const middle = area.hexes.find((hex) => hex.q === 3 && hex.r === 4)!;
    paintHexes(db, area.id, [middle], paintOfLandscape(forest));
    const child = zoomArea(data().areas[area.id]!, middle)!;
    expect(child.hexKm).toBeCloseTo(MILE_KM, 5);
    expect(child.parent).toEqual({ areaId: area.id, q: 3, r: 4, level: 0 });
    const centre = child.hexes.find((hex) => hex.q === 0 && hex.r === 0)!;
    expect(centre.landscapeId).toBe(forest.id);
    expect(child.hexes.some((hex) => hex.terrain === 'grassland')).toBe(true);
    db.put('areas', child);
    expect(zoomOf(data().areas, area.id, middle)?.id).toBe(child.id);
  });
});

describe('Verirren mit Richtung', () => {
  it('lässt eine verirrte Gruppe eine Seite neben dem gewollten Feld ankommen', async () => {
    const { db, data, area, forest } = await setup();
    paintHexes(db, area.id, area.hexes, paintOfLandscape(forest));
    const centre = data().areas[area.id]!.hexes.find((hex) => hex.q === 3 && hex.r === 4)!;
    placeParty(db, area.id, centre);
    // Im Wald abseits von Wegen muss sich die Gruppe orientieren.
    expect(hexNavigation(data(), centre)).toEqual({ dc: expect.any(Number), suggested: true });
    const east = { q: centre.q + 1, r: centre.r, level: 0 };
    const intended = dirTo(centre, east)!;
    setLost(db, area.id, true);
    const step = planStep(data(), data().areas[area.id]!, east, data().state.now);
    if (typeof step === 'string') throw new Error(step);
    expect(step.veered?.wanted).toBe(intended);
    expect([(intended + 1) % 6, (intended + 5) % 6]).toContain(step.veered?.went);
    expect(sameHex(step.target, east)).toBe(false);
    // Zurechtgefunden: wieder dorthin, wohin sie will.
    setLost(db, area.id, false);
    const straight = planStep(data(), data().areas[area.id]!, east, data().state.now);
    if (typeof straight === 'string') throw new Error(straight);
    expect(straight.veered).toBeNull();
    expect(sameHex(straight.target, east)).toBe(true);
  });

  it('weicht nie auf ein Feld aus, das es nicht gibt', () => {
    expect(veerHeading(1, true, (dir) => dir === 2)).toBe(2);
    expect(veerHeading(1, true, () => false)).toBe(1);
  });
});
