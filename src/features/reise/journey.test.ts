import { describe, expect, it } from 'vitest';
import { moveParty } from '../../data/actions';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import {
  groundOf,
  journeyUnderway,
  journeyView,
  nextHalt,
  partyBetween,
  planJourney,
  type Roll,
} from '../../domain/journey';
import { marchedMinutes } from '../../domain/march';
import { dayIndexOf } from '../../domain/time/calendar';
import {
  HexSchema,
  createEntity,
  createCreature,
  createPath,
  createRollTable,
  createEvent,
  createMount,
  type Hex,
  type Place,
} from '../../domain/schema';
import { waysFrom } from '../../domain/ways';
import { sameHex, type HexCoord } from '../../domain/hex';
import { placeSuggestions, placeWorldPlaces } from '../erkundung/actions';
import { seenFrom, sightRadius } from '../erkundung/travel';
import { campCheck, clearHalt, endJourney, getLost, startJourney, travelOn } from './actions';
import { hexMapForWay, withHexes } from './hexway';

/** Ein Würfel, der der Reihe nach die gegebenen Zahlen zeigt (danach 1). */
const dice = (...values: number[]): Roll => {
  const queue = [...values];
  return () => queue.shift() ?? 1;
};

/** Eine erfundene Strecke unter der Erde – dort gibt es kein Wetter, das Wege verändert. */
async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const place = (name: string, more: Partial<Place['place']> = {}) =>
    db.put('entities', createEntity({ kind: 'place', name, place: more })) as Place;
  const below = place('Unterreich');
  const wide = place('Dunkelweite', {
    parentId: below.id,
    ground: 'Enge Kriechgänge',
    groundSlow: true,
  });
  const start = place('Kesselbrück', { parentId: below.id });
  const grotto = place('Glimmergrotten', { parentId: wide.id });
  const goal = place('Nachtzinne', { parentId: wide.id });
  // Fest eingetragene Dauer (gilt immer) und eine Dauer aus der Länge (zählt doppelt).
  db.put('paths', createPath({ fromId: start.id, toId: grotto.id, minutes: 600, name: 'Schlund' }));
  db.put('paths', createPath({ fromId: grotto.id, toId: goal.id, distanceKm: 60 }));
  db.setState({ placeId: start.id });
  return { db, data: () => db.getSnapshot(), wide, start, grotto, goal };
}

describe('Gelände aus der Welt', () => {
  it('gilt für alles unter der Gegend, die es trägt', async () => {
    const { data, wide, grotto, start } = await setup();
    expect(groundOf(data(), grotto.id)).toEqual({
      regionId: wide.id,
      word: 'Enge Kriechgänge',
      slow: true,
    });
    expect(groundOf(data(), start.id)).toBeNull();
  });

  it('verdoppelt nur Dauern, die nicht fest am Weg stehen', async () => {
    const { data, goal } = await setup();
    const plan = planJourney(data(), data().state.placeId!, goal.id)!;
    expect(plan.legs).toHaveLength(2);
    expect(plan.legs[0]).toMatchObject({ minutes: 600, slow: true, ground: 'Enge Kriechgänge' });
    const free = planJourney({ ...data(), paths: {} }, data().state.placeId!, goal.id);
    expect(free).toMatchObject({ free: true, unknown: true });
    expect(plan.legs[1]!.minutes).toBeGreaterThan(0);
  });
});

describe('Unterwegs', () => {
  it('reist bis zur nächsten Entscheidung: acht Stunden, dann der Ort am Weg', async () => {
    const { db, data, grotto, goal } = await setup();
    const plan = planJourney(data(), data().state.placeId!, goal.id)!;
    const started = startJourney(db, { toId: goal.id, plan, food: 10, water: 4 })!;
    expect(journeyUnderway(data())!.id).toBe(started.journey.id);
    const t0 = data().state.now;

    const first = travelOn(db, dice())!;
    expect(first.halt).toMatchObject({ kind: 'rest', minutes: 480, arrives: false });
    expect(data().state.now).toBe(t0 + 480);
    expect(journeyUnderway(data())!.progress).toMatchObject({ leg: 0, minutes: 480 });
    expect(marchedMinutes(data(), data().state.now)).toBe(480);

    // Weiter ohne Rast: Gewaltmarsch – am Ende der neunten Stunde ein Rettungswurf mit SG 11.
    const march = travelOn(db, dice())!;
    expect(march.halt).toMatchObject({ kind: 'march', minutes: 60 });
    expect(march.halt.text).toContain('SG 11');
    // Der Rettungswurf der zehnten Stunde fällt auf die Minute der Ankunft: Er kommt zuerst.
    const tenth = travelOn(db, dice())!;
    expect(tenth.halt).toMatchObject({ kind: 'march', minutes: 60, arrives: false });
    expect(tenth.halt.text).toContain('SG 12');
    expect(data().state.placeId).not.toBe(grotto.id);
    const second = travelOn(db, dice())!;
    expect(second.halt).toMatchObject({ kind: 'place', minutes: 0, arrives: true });
    expect(data().state.placeId).toBe(grotto.id);
    expect(journeyUnderway(data())!.progress).toMatchObject({ leg: 1, minutes: 0 });
    // Die Prüfungen nach vier und acht Stunden ergaben nichts – das hält nicht an.
    second.undo();
    expect(data().state.placeId).not.toBe(grotto.id);
    expect(journeyUnderway(data())!.progress).toMatchObject({ leg: 0, minutes: 600 });
    expect(marchedMinutes(data(), data().state.now)).toBe(600);
  });

  it('hält an Gefahr und Vorbereitetem am Weg genau einmal – auch nach „Zur Kenntnis“', async () => {
    const { db, data, start, grotto, goal } = await setup();
    const way = Object.values(data().paths).find(
      (path) => path.fromId === start.id && path.toId === grotto.id,
    )!;
    db.patch('paths', way.id, {
      onTheWay: 'Ein umgestürzter Karren',
      hazard: { kind: 'slope', dc: 13, fallFeet: 40, text: '' },
    });
    const plan = planJourney(data(), data().state.placeId!, goal.id)!;
    startJourney(db, { toId: goal.id, plan, food: 10, water: 10 });

    expect(travelOn(db, dice())!.halt).toMatchObject({ kind: 'prepared', minutes: 0 });
    clearHalt(db);
    const hazard = travelOn(db, dice())!.halt;
    expect(hazard).toMatchObject({ kind: 'hazard', minutes: 0 });
    expect(hazard.text).toContain('SG 13');
    expect(hazard.text).toContain('4W6');
    // „Zur Kenntnis“ nimmt den Halt weg – danach geht es voran, nicht wieder an dieselbe Stelle.
    clearHalt(db);
    const on = travelOn(db, dice())!.halt;
    expect(on.kind).not.toBe('hazard');
    expect(on.kind).not.toBe('prepared');
    expect(on.minutes).toBeGreaterThan(0);
  });

  it('hält bei einer Begegnung aus der Tabelle der Gegend', async () => {
    const { db, data, wide, goal } = await setup();
    db.put(
      'tables',
      createRollTable({
        name: 'Begegnungen in der Dunkelweite',
        kind: 'encounter',
        placeId: wide.id,
        die: 8,
        dc: 15,
        entries: [
          { id: 'a', min: 1, max: 4, text: 'Eine Grauzwerg-Streife', refs: [] },
          { id: 'b', min: 5, max: 8, text: 'Ein hungriger Wurm', refs: [] },
        ],
      }),
    );
    const plan = planJourney(data(), data().state.placeId!, goal.id)!;
    startJourney(db, { toId: goal.id, plan });
    const view = journeyView(data(), journeyUnderway(data())!);
    expect(view.total).toBe(plan.minutes);
    // W20 = 16 (ab 15), W8 = 2: nach vier Stunden.
    const met = travelOn(db, dice(16, 2))!;
    expect(met.halt).toMatchObject({
      kind: 'encounter',
      minutes: 240,
      text: 'Eine Grauzwerg-Streife',
    });
    expect(met.halt.roll).toContain('W20 = 16 (ab 15)');
    expect(journeyUnderway(data())!.halt).toMatchObject({ kind: 'encounter' });
    expect(
      Object.values(data().chronicle).some((entry) => entry.text.includes('Grauzwerg-Streife')),
    ).toBe(true);
    // Die Nachtprüfung im Lager würfelt einmal.
    expect(campCheck(db, dice(3))).toBeNull();
    // Dazu die Stunde der Rast (W7 = 5): Die Begegnung trifft, wer dann wacht.
    const before = data().state.now;
    expect(campCheck(db, dice(20, 8, 5))).toMatchObject({ text: 'Ein hungriger Wurm', hour: 5 });
    expect(journeyUnderway(data())!.halt).toMatchObject({
      kind: 'encounter',
      at: before + 5 * 60,
    });
    expect(journeyUnderway(data())!.halt!.roll).toContain('nach 5 Stunden Rast');
  });

  it('verliert keine Prüfung, die auf die Minute eines anderen Halts fällt', async () => {
    const { db, data, wide, goal } = await setup();
    db.put(
      'tables',
      createRollTable({
        name: 'Begegnungen in der Dunkelweite',
        kind: 'encounter',
        placeId: wide.id,
        die: 8,
        dc: 15,
        entries: [{ id: 'a', min: 1, max: 8, text: 'Eine Grauzwerg-Streife', refs: [] }],
      }),
    );
    const plan = planJourney(data(), data().state.placeId!, goal.id)!;
    startJourney(db, { toId: goal.id, plan });
    // Nach vier Stunden geprüft (W20 = 3: nichts), die Prüfung nach acht Stunden fällt auf die Rast.
    const rest = travelOn(db, dice(3))!;
    expect(rest.halt).toMatchObject({ kind: 'rest', minutes: 480, quietChecks: 1 });
    expect(journeyUnderway(data())!.sinceCheck).toBe(240);
    // Weiter: Die fällige Prüfung kommt zuerst – ohne dass Zeit vergeht (W20 = 18: Begegnung).
    const met = travelOn(db, dice(18, 1))!;
    expect(met.halt).toMatchObject({ kind: 'encounter', minutes: 0 });
    expect(journeyUnderway(data())!.sinceCheck).toBe(0);
    // Danach wieder der gewohnte Gang: Gewaltmarsch in der neunten Stunde.
    expect(travelOn(db, dice())!.halt).toMatchObject({ kind: 'march', minutes: 60 });
    expect(journeyUnderway(data())!.sinceCheck).toBe(60);
  });

  it('macht aus einem Wesen der Tabelle gleich eine Begegnung mit Anzahl', async () => {
    const { db, data, wide, goal } = await setup();
    const worm = db.put(
      'creatures',
      createCreature({ name: 'Felswurm', block: { cr: '2' }, roaming: { appearing: '3', signs: '', active: null } }),
    );
    db.put(
      'tables',
      createRollTable({
        name: 'Begegnungen in der Dunkelweite',
        kind: 'encounter',
        placeId: wide.id,
        die: 2,
        dc: 15,
        entries: [{ id: 'w', min: 1, max: 2, text: 'Felswurm', refs: [], creatureId: worm.id }],
      }),
    );
    startJourney(db, { toId: goal.id, plan: planJourney(data(), data().state.placeId!, goal.id)! });
    const met = travelOn(db, dice(16, 1))!;
    expect(met.halt).toMatchObject({ kind: 'encounter', foe: { creatureId: worm.id, count: 3 } });
    const encounterId = journeyUnderway(data())!.halt!.encounterId!;
    expect(data().encounters[encounterId]!.foes).toHaveLength(3);
    met.undo();
    expect(data().encounters[encounterId]).toBeUndefined();
  });

  it('kommt am Ziel an und endet', async () => {
    const { db, data, goal } = await setup();
    const plan = planJourney(data(), data().state.placeId!, goal.id)!;
    startJourney(db, { toId: goal.id, plan });
    for (let i = 0; i < 40 && journeyUnderway(data()); i++) travelOn(db, dice());
    expect(journeyUnderway(data())).toBeNull();
    expect(data().state.placeId).toBe(goal.id);
    expect(endJourney(db, true)).toBeNull();
  });

  it('sagt der Weltleiste, dass die Gruppe unterwegs ist – auf der Reise und auf der Hexkarte', async () => {
    const { db, data, start, grotto, goal } = await setup();
    expect(partyBetween(data())).toBeNull();
    startJourney(db, { toId: goal.id, plan: planJourney(data(), start.id, goal.id)! });
    expect(partyBetween(data())).toMatchObject({ toId: goal.id });
    endJourney(db, true);
    // Auf der Hexkarte eines Weges: ein Feld ohne Ort, schon ein Schritt gegangen.
    db.setState({ placeId: grotto.id });
    const path = Object.values(data().paths).find((p) => p.fromId === grotto.id)!;
    const area = hexMapForWay(db, path.id)!;
    const open = area.hexes.find((hex) => !hex.placeId && hex.terrain)!;
    const step = (at: number) =>
      db.patch('areas', area.id, {
        party: {
          ...HexSchema.pick({ q: true, r: true }).parse(open),
          pace: 'normal',
          day: 0,
          minutes: 0,
          trail: [{ q: 0, r: 0, level: 0 }],
          level: 0,
          legs: [{ at, minutes: 60 }],
          groupId: null,
        },
      });
    step(data().state.now + 60);
    expect(partyBetween(data())).toEqual({ toId: goal.id, areaId: area.id });
    // Ein alter Stand der Hexkarte – die Gruppe ist seitdem anders angekommen: nicht unterwegs.
    step(data().state.now - 60);
    db.setState({ placeId: start.id });
    moveParty(db, grotto.id);
    expect(partyBetween(data())).toBeNull();
  });

  it('nimmt eine Stunde, wenn man nur ein Stück weiter will', async () => {
    const { db, data, goal } = await setup();
    startJourney(db, { toId: goal.id, plan: planJourney(data(), data().state.placeId!, goal.id)! });
    const hour = nextHalt(data(), journeyUnderway(data())!, dice(), 60)!;
    expect(hour).toMatchObject({ kind: 'hour', minutes: 60 });
  });
});

describe('Wegenetz, Hexkarte und Unterwegs', () => {
  it('gibt einem Weg einmal seine Hexkarte – danach bleibt sie dieselbe', async () => {
    const { db, data, grotto, goal } = await setup();
    const path = Object.values(data().paths).find((p) => p.fromId === grotto.id)!;
    const first = hexMapForWay(db, path.id)!;
    expect(first.hexes.length).toBeGreaterThan(1);
    // Beide Orte liegen unter der Erde – das Gelände dazwischen auch.
    expect(first.biome).toBe('underdark');
    expect(data().paths[path.id]!.areaId).toBe(first.id);
    expect(hexMapForWay(db, path.id)!.id).toBe(first.id);
    expect(goal.id).toBeTruthy();
  });

  it('reist einen Weg mit Hexkarte Feld für Feld, hält an Vorbereitetem und zieht die Karte mit', async () => {
    const { db, data, grotto, goal } = await setup();
    db.setState({ placeId: grotto.id });
    const path = Object.values(data().paths).find((p) => p.fromId === grotto.id)!;
    const area = hexMapForWay(db, path.id)!;
    const plan = withHexes(data(), planJourney(data(), grotto.id, goal.id)!);
    const leg = plan.legs[0]!;
    expect(leg.areaId).toBe(area.id);
    expect(leg.hexes.length).toBeGreaterThan(2);
    // Auf einem Feld in der Mitte wartet etwas Vorbereitetes.
    const middle = leg.hexes[Math.floor(leg.hexes.length / 2)]!;
    db.patch('areas', area.id, {
      hexes: data().areas[area.id]!.hexes.map((hex) =>
        hex.q === middle.q && hex.r === middle.r
          ? { ...hex, prepared: 'Ein eingestürzter Gang' }
          : hex,
      ),
    });
    startJourney(db, { toId: goal.id, plan });
    let result = travelOn(db, dice())!;
    while (result.halt.kind !== 'prepared' && journeyUnderway(data()))
      result = travelOn(db, dice())!;
    expect(result.halt).toMatchObject({ kind: 'prepared', text: 'Ein eingestürzter Gang' });
    expect(data().areas[area.id]!.party).toMatchObject({ q: middle.q, r: middle.r });
    const passed = data().areas[area.id]!.hexes.filter((hex) => hex.discovered).length;
    expect(passed).toBeGreaterThan(0);
  });
});

describe('Verirrt auf der Reise', () => {
  it('kommt in eine Richtung ab – der Umweg steht in der Chronik und auf der Hexkarte', async () => {
    const { db, data, grotto, goal } = await setup();
    db.setState({ placeId: grotto.id });
    const path = Object.values(data().paths).find((p) => p.fromId === grotto.id)!;
    const area = hexMapForWay(db, path.id)!;
    const plan = withHexes(data(), planJourney(data(), grotto.id, goal.id)!);
    startJourney(db, { toId: goal.id, plan });
    const lost = getLost(db, dice(3, 1))!;
    expect(lost.hours).toBe(3);
    expect(lost.heading).not.toBeNull();
    expect(journeyUnderway(data())!.lostHeading).toBe(lost.heading);
    const trailBefore = data().areas[area.id]!.party?.trail.length ?? 0;
    const result = travelOn(db, dice())!;
    expect(result.halt.kind).toBe('navigate');
    const line = Object.values(data().chronicle).find((entry) => entry.text.startsWith('Verirrt'));
    expect(line?.text).toMatch(/^Verirrt: nach \S+ abgekommen – etwa 3 Std\./);
    expect(journeyUnderway(data())!.lostHeading).toBeNull();
    expect(data().areas[area.id]!.party?.trail.length ?? 0).toBeGreaterThanOrEqual(trailBefore);
  });
});

describe('Simulierte Hexkarte: Flüsse, Orientierung, Sicht, Orte', () => {
  /** Die Reise über die Hexkarte zwischen Glimmergrotten und Nachtzinne, Felder ohne Straße. */
  async function hexJourney(change: (hex: Hex, index: number, line: HexCoord[]) => Hex = (h) => h) {
    const ctx = await setup();
    const { db, data, grotto, goal } = ctx;
    db.setState({ placeId: grotto.id });
    const path = Object.values(data().paths).find((p) => p.fromId === grotto.id)!;
    const area = hexMapForWay(db, path.id)!;
    const line = withHexes(data(), planJourney(data(), grotto.id, goal.id)!).legs[0]!.hexes;
    db.patch('areas', area.id, {
      hexes: data().areas[area.id]!.hexes.map((hex) => {
        const index = line.findIndex((step) => step.q === hex.q && step.r === hex.r);
        return change({ ...hex, road: 'none', river: '' }, index, line);
      }),
    });
    const plan = withHexes(data(), planJourney(data(), grotto.id, goal.id)!);
    startJourney(db, { toId: goal.id, plan });
    return { ...ctx, area, line };
  }

  /** Reist, bis die Reise nach der Orientierung fragt (an einer Kreuzung). */
  const untilNavigate = (db: CampaignDb) => {
    let result = travelOn(db, dice())!;
    while (result.halt.kind !== 'navigate' && journeyUnderway(db.getSnapshot()))
      result = travelOn(db, dice())!;
    return result;
  };

  it('fragt im Gangnetz an Kreuzungen nach der Orientierung, einmal am Tag', async () => {
    const { db, data } = await hexJourney();
    const first = untilNavigate(db);
    expect(first.halt.kind).toBe('navigate');
    expect(first.halt.text).toMatch(/Überlebenskunst\) SG \d+/);
    // Zurechtgefunden: Am selben Tag fragt keine weitere Kreuzung.
    const day = dayIndexOf(data().state.now);
    while (journeyUnderway(data())) {
      const next = travelOn(db, dice())!;
      if (next.halt.kind === 'navigate') expect(dayIndexOf(data().state.now)).not.toBe(day);
    }
  });

  it('verirrt: der Umweg kostet Zeit, die Reise kommt nicht voran', async () => {
    const { db, data } = await hexJourney();
    expect(untilNavigate(db).halt.kind).toBe('navigate');
    const lost = getLost(db, dice(3))!;
    expect(lost.hours).toBe(3);
    const t0 = data().state.now;
    const before = journeyUnderway(data())!.progress;
    const detour = travelOn(db, dice())!;
    expect(detour.halt.kind).toBe('navigate');
    expect(data().state.now).toBe(t0 + 180);
    expect(journeyUnderway(data())!.progress).toEqual(before);
    expect(journeyUnderway(data())!.lostMinutes).toBe(0);
    expect(marchedMinutes(data(), data().state.now)).toBeGreaterThanOrEqual(180);
  });

  it('fragt nie, wenn die Gegend es abgeschaltet hat (SG 0)', async () => {
    const ctx = await setup();
    ctx.db.patch('entities', ctx.wide.id, {
      place: { ...(ctx.data().entities[ctx.wide.id] as Place).place, navDc: 0 },
    });
    const { db } = ctx;
    db.setState({ placeId: ctx.grotto.id });
    const path = Object.values(ctx.data().paths).find((p) => p.fromId === ctx.grotto.id)!;
    hexMapForWay(db, path.id);
    const plan = withHexes(ctx.data(), planJourney(ctx.data(), ctx.grotto.id, ctx.goal.id)!);
    startJourney(db, { toId: ctx.goal.id, plan });
    const kinds: string[] = [];
    while (journeyUnderway(ctx.data())) kinds.push(travelOn(db, dice())!.halt.kind);
    expect(kinds).not.toContain('navigate');
  });

  it('hält an einem Fluss ohne Straße – einmal, nicht auf jedem Feld des Flusses', async () => {
    // Erst die Gänge ohne schwierige Stellen (eine Kletterei am Flussfeld hielte sonst zuerst),
    // dann den Weg bestimmen und den Fluss auf zwei Felder in seiner Mitte legen.
    const ctx = await setup();
    const { db, data, grotto, goal } = ctx;
    db.setState({ placeId: grotto.id });
    const path = Object.values(data().paths).find((p) => p.fromId === grotto.id)!;
    const area = hexMapForWay(db, path.id)!;
    const easy = (hex: Hex): Hex => ({
      ...hex,
      road: 'none',
      river: '',
      exits:
        hex.exits?.map((exit) =>
          exit.kind === 'narrow' || exit.kind === 'climb' || exit.kind === 'water'
            ? { ...exit, kind: 'open' as const }
            : exit,
        ) ?? null,
    });
    db.patch('areas', area.id, { hexes: data().areas[area.id]!.hexes.map(easy) });
    const line = withHexes(data(), planJourney(data(), grotto.id, goal.id)!).legs[0]!.hexes;
    const middle = Math.floor(line.length / 2);
    const wet = line.slice(middle, middle + 2);
    db.patch('areas', area.id, {
      hexes: data().areas[area.id]!.hexes.map((hex) =>
        wet.some((step) => sameHex(step, hex)) ? { ...hex, river: 'Schwarzwasser' } : hex,
      ),
    });
    startJourney(db, {
      toId: goal.id,
      plan: withHexes(data(), planJourney(data(), grotto.id, goal.id)!),
    });
    const halts: string[] = [];
    let result = travelOn(db, dice())!;
    while (journeyUnderway(data())) {
      halts.push(result.halt.kind);
      result = travelOn(db, dice())!;
    }
    expect(halts.filter((kind) => kind === 'river')).toHaveLength(1);
  });

  it('sieht von Bergen weit, im Wald nur das eigene Feld', async () => {
    const { data } = await setup();
    expect(sightRadius(data(), { terrain: 'mountains' })).toBe(3);
    expect(sightRadius(data(), { terrain: 'hills' })).toBe(2);
    expect(sightRadius(data(), { terrain: 'forest' })).toBe(0);
    const cell = (q: number, r: number, terrain: Hex['terrain']) =>
      HexSchema.parse({ q, r, terrain });
    const area = {
      hexes: [cell(0, 0, 'forest'), cell(1, 0, 'grassland'), cell(2, 0, 'grassland')],
    };
    expect(seenFrom(data(), area, { q: 0, r: 0 }).size).toBe(1);
    expect(seenFrom(data(), area, { q: 1, r: 0 }).size).toBe(3);
  });

  it('schlägt Orte der Gegend vor, die noch auf keinem Feld stehen', async () => {
    const { db, data, grotto, goal, wide } = await setup();
    const hidden = db.put(
      'entities',
      createEntity({ kind: 'place', name: 'Pilzhain', place: { parentId: wide.id } }),
    );
    const path = Object.values(data().paths).find((p) => p.fromId === grotto.id)!;
    const area = hexMapForWay(db, path.id)!;
    const names = placeSuggestions(data(), area).map((place) => place.name);
    expect(names).toContain('Pilzhain');
    expect(names).not.toContain(grotto.name);
    expect(names).not.toContain(goal.name);
    expect(names.indexOf('Pilzhain')).toBeLessThan(
      names.indexOf('Unterreich') === -1 ? 99 : names.indexOf('Unterreich'),
    );
    // Ohne Lage in der Welt setzt Wayfarer nichts von selbst.
    expect(placeWorldPlaces(db, area.id)!.added).toBe(0);
    expect(hidden.id).toBeTruthy();
  });
});

describe('Prüfung 27. 11.: Unterwegs', () => {
  it('kommt im Viertel an, auch wenn der Weg bei dem Ort darüber endet', async () => {
    const { db, data, goal } = await setup();
    const quarter = db.put(
      'entities',
      createEntity({ kind: 'place', name: 'Zinnenviertel', place: { parentId: goal.id } }),
    ) as Place;
    const plan = planJourney(data(), data().state.placeId!, quarter.id)!;
    expect(plan.legs[plan.legs.length - 1]!.toId).toBe(quarter.id);
    startJourney(db, { toId: quarter.id, plan });
    for (let i = 0; i < 40 && journeyUnderway(data()); i++) travelOn(db, dice());
    expect(data().state.placeId).toBe(quarter.id);
  });

  it('hält an der Gefahr auch, wenn es nach dem Vorbereiteten gleich weitergeht', async () => {
    const { db, data, start, grotto, goal } = await setup();
    const way = Object.values(data().paths).find(
      (path) => path.fromId === start.id && path.toId === grotto.id,
    )!;
    db.patch('paths', way.id, {
      onTheWay: 'Ein Bettler warnt vor dem Pass',
      hazard: { kind: 'slope', dc: 13, fallFeet: 40, text: '' },
    });
    startJourney(db, { toId: goal.id, plan: planJourney(data(), start.id, goal.id)! });
    expect(travelOn(db, dice())!.halt.kind).toBe('prepared');
    // Ohne „Zur Kenntnis“ gleich weiter: Die Gefahr kommt trotzdem.
    expect(travelOn(db, dice())!.halt).toMatchObject({ kind: 'hazard', minutes: 0 });
  });

  it('zählt schwieriges Gelände nur einmal – wie die Wege am Tisch', async () => {
    const { db, data, grotto, goal } = await setup();
    const way = Object.values(data().paths).find((path) => path.fromId === grotto.id)!;
    const atTable = () => waysFrom(data(), grotto.id).find((w) => w.toId === goal.id)!.minutes!;
    // Ein gewöhnlicher Weg in der langsamen Gegend: doppelt so lang wie bei trockenem Gelände.
    expect(planJourney(data(), grotto.id, goal.id)!.legs[0]!.minutes).toBe(2 * atTable());
    // Ein Sumpfpfad zählt sein Gelände schon selbst – die Gegend verdoppelt nicht noch einmal.
    db.patch('paths', way.id, { terrain: 'swamp' });
    expect(planJourney(data(), grotto.id, goal.id)!.legs[0]!.minutes).toBe(atTable());
  });

  it('reist auf dem Schiff ohne Gewaltmarsch', async () => {
    const { db, data, grotto, goal } = await setup();
    const way = Object.values(data().paths).find((path) => path.fromId === grotto.id)!;
    db.patch('paths', way.id, { terrain: 'water' });
    const boat = db.put('mounts', createMount({ name: 'Grottenkahn', kind: 'ship', pace: 3 }));
    db.setState({ placeId: grotto.id, travelBy: boat.id });
    startJourney(db, { toId: goal.id, plan: planJourney(data(), grotto.id, goal.id)! });
    const kinds: string[] = [];
    for (let i = 0; i < 40 && journeyUnderway(data()); i++)
      kinds.push(travelOn(db, dice())!.halt.kind);
    expect(data().state.placeId).toBe(goal.id);
    expect(kinds).not.toContain('rest');
    expect(kinds).not.toContain('march');
    expect(marchedMinutes(data(), data().state.now)).toBe(0);
  });

  it('hält nicht an einem Termin, der schon erledigt ist', async () => {
    const { db, data, goal } = await setup();
    startJourney(db, { toId: goal.id, plan: planJourney(data(), data().state.placeId!, goal.id)! });
    const now = data().state.now;
    db.put(
      'events',
      createEvent({ title: 'Der Rat tagt', at: now + 120, timed: true, done: true }),
    );
    db.put('events', createEvent({ title: 'Die Glocke schlägt', at: now + 180, timed: true }));
    expect(nextHalt(data(), journeyUnderway(data())!, dice())).toMatchObject({
      kind: 'event',
      text: 'Die Glocke schlägt',
      minutes: 180,
    });
  });

  it('nimmt das Tempo der Reise auf einen Weg mit Hexkarte mit', async () => {
    const { db, data, grotto, goal } = await setup();
    db.setState({ placeId: grotto.id });
    const path = Object.values(data().paths).find((p) => p.fromId === grotto.id)!;
    hexMapForWay(db, path.id);
    const minutes = (pace: 'slow' | 'normal' | 'fast') =>
      withHexes(data(), planJourney(data(), grotto.id, goal.id, pace)!, pace).legs[0]!.minutes;
    expect(minutes('slow')).toBeGreaterThan(minutes('normal'));
  });

  it('hält an einer Besonderheit beim Betreten – auch wenn das Feld schon zu sehen war', async () => {
    const { db, data, grotto, goal } = await setup();
    db.setState({ placeId: grotto.id });
    const path = Object.values(data().paths).find((p) => p.fromId === grotto.id)!;
    const area = hexMapForWay(db, path.id)!;
    // Gänge ohne schwierige Stellen, damit nichts anderes auf dem Feld hält.
    const easy = (hex: Hex): Hex => ({
      ...hex,
      road: 'none',
      river: '',
      prepared: '',
      feature: '',
      hazard: null,
      exits:
        hex.exits?.map((exit) =>
          exit.kind === 'open' || exit.kind === 'hidden'
            ? exit
            : { ...exit, kind: 'open' as const },
        ) ?? null,
    });
    db.patch('areas', area.id, { hexes: data().areas[area.id]!.hexes.map(easy) });
    const line = withHexes(data(), planJourney(data(), grotto.id, goal.id)!).legs[0]!.hexes;
    const spot = line[Math.floor(line.length / 2)]!;
    db.patch('areas', area.id, {
      hexes: data().areas[area.id]!.hexes.map((hex) =>
        sameHex(hex, spot)
          ? { ...hex, feature: 'Ein umgestürzter Wagen', discovered: true, placeId: null }
          : hex,
      ),
    });
    startJourney(db, {
      toId: goal.id,
      plan: withHexes(data(), planJourney(data(), grotto.id, goal.id)!),
    });
    const kinds: string[] = [];
    for (let i = 0; i < 80 && journeyUnderway(data()); i++) {
      const halt = travelOn(db, dice())!.halt;
      kinds.push(halt.kind);
      if (halt.kind === 'feature') expect(halt.text).toBe('Ein umgestürzter Wagen');
    }
    expect(kinds).toContain('feature');
  });
});
