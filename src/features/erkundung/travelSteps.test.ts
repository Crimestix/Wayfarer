/**
 * Reisen und Graben auf freien Hexkarten (Prüfung am 21. 11. 2026): Ein Gang, der mit „Gang“
 * gezogen wird, ist sichtbar und begehbar; die angezeigte Dauer ist die verbrauchte; „Schritt
 * zurücknehmen“ nimmt nur den Schritt zurück.
 */
import { describe, expect, it } from 'vitest';
import { advanceTime } from '../../data/actions';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { SOLID_ROCK, kindKeyOf } from '../../domain/hexKinds';
import { exitsOf, isRock } from '../../domain/passages';
import {
  HexSchema,
  createEntity,
  type Area,
  type CampaignData,
  type Entity,
  type Hex,
  type Terrain,
} from '../../domain/schema';
import {
  digBetween,
  fillRock,
  patchHex,
  placeParty,
  searchHex,
  timeGoesBack,
  toggleShaft,
  travelTo,
} from './actions';
import { blankArea } from './freeMap';
import {
  hexMinutes,
  pathMinutes,
  planStep,
  revertStepHexes,
  roundStepMinutes,
  routeTo,
  stepMinutesTo,
} from './travel';

/** Sechs Meilen je Feld: im normalen Tempo zwei Stunden über offenes Land. */
const SIX_MILES = 9.656;

async function setup(terrain: Terrain, cols: number, rows: number, places: Entity[] = []) {
  const base = elarisCampaign();
  const area = blankArea({ name: 'Probe', cols, rows, hexKm: SIX_MILES, terrain });
  const data: CampaignData = {
    ...base,
    entities: { ...base.entities, ...Object.fromEntries(places.map((e) => [e.id, e])) },
    areas: { [area.id]: area },
  };
  const db = await CampaignDb.create(new MemoryStore(), data);
  const get = (): Area => db.getSnapshot().areas[area.id]!;
  const at = (q: number, r: number, level = 0): Hex =>
    get().hexes.find((hex) => hex.q === q && hex.r === r && hex.level === level)!;
  return { db, id: area.id, get, at };
}

describe('Zeit je Feld', () => {
  it('rundet ab fünf Minuten auf fünf, darunter auf ganze Minuten – mindestens eine', () => {
    expect(roundStepMinutes(0.3)).toBe(1);
    expect(roundStepMinutes(1.24)).toBe(1);
    expect(roundStepMinutes(4.4)).toBe(4);
    expect(roundStepMinutes(6)).toBe(5);
    expect(roundStepMinutes(124)).toBe(125);
    // 100 m je Feld: gut eine Minute im normalen Tempo, knapp zwei im langsamen.
    expect(hexMinutes(0.1, 'grassland', 'normal')).toBe(1);
    expect(hexMinutes(0.1, 'grassland', 'slow')).toBe(2);
    expect(hexMinutes(0.3, 'grassland', 'normal')).toBe(4);
    expect(hexMinutes(SIX_MILES, 'grassland', 'normal')).toBe(120);
  });
});

describe('Gang ziehen auf einer freien Karte unter der Erde', () => {
  it('macht aus Massivfels Ganggeflecht – sichtbar und begehbar, wie mit dem Pinsel', async () => {
    const { db, id, at } = await setup('underdark', 4, 3);
    expect(kindKeyOf(at(0, 0))).toBe(SOLID_ROCK);
    expect(digBetween(db, id, { q: 0, r: 0 }, { q: 1, r: 0 }, 'open')).toBe(true);
    for (const hex of [at(0, 0), at(1, 0)]) {
      expect(kindKeyOf(hex)).toBe('underdark');
      expect(isRock(hex)).toBe(false);
      expect(hex).toMatchObject({ manual: true, dug: true });
    }
    // Was nicht gegraben wurde, bleibt Massivfels.
    expect(kindKeyOf(at(2, 0))).toBe(SOLID_ROCK);

    // Zugeschüttet ist es wieder Fels; ein neuer Gang hindurch macht es wieder zum Gang.
    expect(fillRock(db, id, { q: 1, r: 0 })).toBe(true);
    expect(kindKeyOf(at(1, 0))).toBe(SOLID_ROCK);
    expect(isRock(at(0, 0))).toBe(true);
    expect(digBetween(db, id, { q: 1, r: 0 }, { q: 2, r: 0 }, 'open')).toBe(true);
    expect(kindKeyOf(at(1, 0))).toBe('underdark');
    expect(kindKeyOf(at(2, 0))).toBe('underdark');

    // Die Reise sagt dasselbe wie die Karte: durch den Gang ja, in den Fels nicht.
    placeParty(db, id, { q: 1, r: 0 });
    expect(travelTo(db, id, { q: 1, r: 1 })).toBe('wall');
    expect(typeof travelTo(db, id, { q: 2, r: 0 })).toBe('object');
  });

  it('macht auch einen Schacht in den Fels der Ebene darunter zum Gang', async () => {
    const { db, id, get, at } = await setup('underdark', 3, 1);
    const below = HexSchema.parse({
      q: 0,
      r: 0,
      level: 1,
      terrain: 'underdark',
      kind: SOLID_ROCK,
      exits: [],
    });
    db.patch('areas', id, { hexes: [...get().hexes, below] });
    expect(toggleShaft(db, id, { q: 0, r: 0 })).toBe(true);
    expect(kindKeyOf(at(0, 0))).toBe('underdark');
    expect(kindKeyOf(at(0, 0, 1))).toBe('underdark');
    expect(exitsOf(at(0, 0, 1)).map((exit) => exit.dir)).toEqual([6]);
  });
});

describe('Angezeigte Dauer = verbrauchte Zeit', () => {
  it('rechnet Straße und langsame Gegend so wie der Schritt selbst', async () => {
    const moor = createEntity({ kind: 'place', name: 'Nebelmoor' });
    if (moor.kind !== 'place') throw new Error('kein Ort');
    const slow: Entity = { ...moor, place: { ...moor.place, groundSlow: true } };
    const { db, id, get } = await setup('mountains', 4, 1, [slow]);
    patchHex(db, id, { q: 1, r: 0 }, { road: 'road' });
    patchHex(db, id, { q: 2, r: 0 }, { terrain: 'grassland', regionId: slow.id });
    placeParty(db, id, { q: 0, r: 0 });

    const data = () => db.getSnapshot();
    // Auf der Straße geht es im Tempo offenen Landes: 2 Std. statt 2 Std. 40 Min. im Gebirge.
    expect(hexMinutes(SIX_MILES, 'mountains', 'normal')).toBe(160);
    expect(stepMinutesTo(data(), get(), { q: 1, r: 0 })).toBe(120);
    // Die ganze Strecke über den Weg, den die Karte zeigt: Straße, dann die langsame Gegend.
    const route = routeTo(get(), { q: 2, r: 0 }, null, data())!;
    expect(route.minutes).toBe(120 + 240);
    expect(pathMinutes(data(), get(), route.steps)).toBe(360);
    // Ohne Daten der Welt bleibt es bei der groben Rechnung nach dem Gelände.
    expect(routeTo(get(), { q: 2, r: 0 })!.minutes).not.toBe(360);

    const first = travelTo(db, id, { q: 1, r: 0 });
    if (typeof first === 'string') throw new Error(first);
    expect(first.step.minutes).toBe(120);
    expect(stepMinutesTo(data(), get(), { q: 2, r: 0 })).toBe(240);
    const second = travelTo(db, id, { q: 2, r: 0 });
    if (typeof second === 'string') throw new Error(second);
    expect(second.step.minutes).toBe(240);
    // Nicht angrenzend: keine Dauer.
    expect(stepMinutesTo(data(), get(), { q: 0, r: 0 })).toBeNull();
  });

  it('rechnet unter der Erde mit der Art des Durchgangs und mit Schächten', async () => {
    const { db, id, get } = await setup('underdark', 3, 1);
    digBetween(db, id, { q: 0, r: 0 }, { q: 1, r: 0 }, 'narrow');
    const below = HexSchema.parse({ q: 1, r: 0, level: 1, terrain: 'underdark', exits: [] });
    db.patch('areas', id, { hexes: [...get().hexes, below] });
    toggleShaft(db, id, { q: 1, r: 0 });
    placeParty(db, id, { q: 0, r: 0 });
    const data = () => db.getSnapshot();
    // Eine Engstelle dauert doppelt so lange.
    expect(stepMinutesTo(data(), get(), { q: 1, r: 0 })).toBe(240);
    const step = travelTo(db, id, { q: 1, r: 0 });
    if (typeof step === 'string') throw new Error(step);
    expect(step.step.minutes).toBe(240);
    // Der Schacht hinab (Kletterei) nennt seine Dauer vorher.
    const down = { q: 1, r: 0, level: 1 };
    const shown = stepMinutesTo(data(), get(), down);
    const planned = planStep(data(), get(), down, data().state.now);
    if (typeof planned === 'string') throw new Error(planned);
    expect(shown).toBe(planned.minutes);
    expect(shown).toBe(120);
  });
});

describe('Schritt zurücknehmen', () => {
  it('nimmt nur den Schritt zurück – Notizen und Gemaltes von danach bleiben', async () => {
    const { db, id, get, at } = await setup('grassland', 5, 3);
    placeParty(db, id, { q: 0, r: 0 });
    const party = get().party;
    const before = db.getSnapshot().state.now;
    const result = travelTo(db, id, { q: 1, r: 0 });
    if (typeof result === 'string') throw new Error(result);
    // Der Schritt deckt (2,0) und (1,1) auf.
    expect(at(2, 0).discovered).toBe(true);
    expect(at(1, 1).discovered).toBe(true);

    // Danach ändert der Spielleiter die Karte.
    patchHex(db, id, { q: 3, r: 2 }, { note: 'Ein altes Lager.' });
    patchHex(db, id, { q: 2, r: 0 }, { terrain: 'forest' });
    patchHex(db, id, { q: 2, r: 2 }, { discovered: true });

    const undone = result.undo();
    expect(undone).toEqual({ timeBack: true, partyBack: true });
    expect(db.getSnapshot().state.now).toBe(before);
    expect(get().party).toEqual(party);
    // Was der Schritt aufgedeckt hat, ist wieder verdeckt …
    expect(at(2, 0).discovered).toBe(false);
    expect(at(1, 1).discovered).toBe(false);
    // … was seither geändert wurde, bleibt.
    expect(at(3, 2).note).toBe('Ein altes Lager.');
    expect(at(2, 0).terrain).toBe('forest');
    expect(at(2, 2).discovered).toBe(true);
    expect(at(0, 0).discovered).toBe(true);
  });

  it('lässt die Weltzeit stehen, wenn seither Zeit vergangen ist – und sagt es', async () => {
    const { db, id, get } = await setup('grassland', 3, 1);
    placeParty(db, id, { q: 0, r: 0 });
    const result = travelTo(db, id, { q: 1, r: 0 });
    if (typeof result === 'string') throw new Error(result);
    expect(timeGoesBack(db.getSnapshot(), result.time)).toBe(true);
    const later = db.getSnapshot().state.now + 10;
    advanceTime(db, later);
    expect(timeGoesBack(db.getSnapshot(), result.time)).toBe(false);
    expect(result.undo()).toEqual({ timeBack: false, partyBack: true });
    expect(db.getSnapshot().state.now).toBe(later);
    expect(get().party).toMatchObject({ q: 0, r: 0, trail: [] });
  });

  it('lässt die Gruppe stehen, wo sie inzwischen hingesetzt wurde', async () => {
    const { db, id, get } = await setup('grassland', 3, 2);
    placeParty(db, id, { q: 0, r: 0 });
    const result = travelTo(db, id, { q: 1, r: 0 });
    if (typeof result === 'string') throw new Error(result);
    placeParty(db, id, { q: 2, r: 1 });
    expect(result.undo().partyBack).toBe(false);
    expect(get().party).toMatchObject({ q: 2, r: 1 });
  });

  it('nimmt an den Feldern nur entdeckt und gesehen zurück (rein)', () => {
    const hex = (q: number, change: Partial<Hex> = {}) => HexSchema.parse({ q, r: 0, ...change });
    const before = [hex(0, { discovered: true }), hex(1), hex(2)];
    const after = [
      hex(0, { discovered: true }),
      hex(1, { discovered: true }),
      hex(2, { sighted: true }),
    ];
    const current = [
      hex(0, { discovered: true }),
      hex(1, { discovered: true, note: 'Spuren' }),
      hex(2, { sighted: true, terrain: 'hills' }),
      hex(3, { discovered: true }),
    ];
    const back = revertStepHexes(current, before, after);
    expect(back.map((h) => [h.discovered, h.sighted])).toEqual([
      [true, false],
      [false, false],
      [false, false],
      [true, false],
    ]);
    expect(back[1]!.note).toBe('Spuren');
    expect(back[2]!.terrain).toBe('hills');
    expect(back[0]).toBe(current[0]);
  });

  it('Durchsuchen zurücknehmen behält, was seither an der Karte geändert wurde', async () => {
    const { db, id, at } = await setup('grassland', 3, 1);
    placeParty(db, id, { q: 1, r: 0 });
    const result = searchHex(db, id)!;
    expect(at(1, 0).searched).toBe(true);
    patchHex(db, id, { q: 2, r: 0 }, { note: 'Ein Brunnen.' });
    result.undo();
    expect(at(1, 0).searched).toBe(false);
    expect(at(2, 0).note).toBe('Ein Brunnen.');
  });
});
