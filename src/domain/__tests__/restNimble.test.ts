/**
 * Rasten nach Nimble (Hausregel): Lange Rast nur am sicheren Ort, Kurze Rast mindestens eine
 * Stunde, Lager über Nacht mit Vorteil – und das Lager beendet den Reisetag wie eine Lange Rast.
 * Erfundene Welt.
 */
import { describe, expect, it } from 'vitest';
import { marchStart } from '../march';
import { emptyMagic, rechargesDue } from '../magicItem';
import {
  CAMP_MINUTES,
  campEffects,
  lastLongRestEnd,
  lastNightRestEnd,
  minutesUntilLongRest,
  proposeWatches,
  remainingMinutes,
  restKindOf,
  restMinutes,
  restModeOf,
  resumableRest,
  watchLimit,
} from '../rest';
import {
  defaultRestMode,
  lodgingSuggested,
  partyCanLongRest,
  restSpot,
  safeRestAt,
  safeRestFrom,
  soundsLikeLodging,
} from '../restPlace';
import {
  JourneySchema,
  RestSchema,
  createEntity,
  emptyCollections,
  type CampaignData,
  type Character,
  type Entity,
  type Place,
  type Rest,
} from '../schema';
import { SUGGESTION } from '../dismiss';

const place = (id: string, name: string, more: Partial<Place['place']> = {}): Place => ({
  ...(createEntity({ kind: 'place', name, place: more }) as Place),
  id,
});
const hero = (id: string, name: string): Character => ({
  ...(createEntity({ kind: 'character', name }) as Character),
  id,
});

function world(entities: Entity[], more: Partial<CampaignData['state']> = {}): CampaignData {
  const data = emptyCollections();
  for (const entity of entities) data.entities[entity.id] = entity;
  return {
    ...data,
    campaign: { ownKinds: [] },
    state: { now: 10_000, placeId: null, dismissed: [], groups: [], leadId: null, ...more },
  } as unknown as CampaignData;
}

const rest = (more: Partial<Rest>): Rest =>
  RestSchema.parse({ id: 'r1', start: 1000, end: 1480, status: 'done', ...more });

describe('Sicherer Ort für eine Lange Rast', () => {
  const inn = place('inn', 'Zum Grauen Kessel', { category: 'Gasthaus', safeRest: true });
  const room = place('zimmer', 'Gästezimmer', { parentId: 'inn', room: true });
  const cellar = place('keller', 'Keller', { parentId: 'inn', room: true, safeRest: false });
  const town = place('town', 'Brakwasser', { category: 'Stadt', safeRest: true });
  const alley = place('gasse', 'Fischgasse', { parentId: 'town' });
  const data = world([inn, room, cellar, town, alley]);

  it('gilt nur, wo der Spielleiter es bestimmt hat – ein Raum wie sein Haus', () => {
    expect(safeRestAt(data, 'inn')).toBe(true);
    expect(safeRestAt(data, 'zimmer')).toBe(true);
    expect(safeRestFrom(data, room)?.id).toBe('inn');
    // Ein eigenes „nein“ am Raum gilt vor dem Haus.
    expect(safeRestAt(data, 'keller')).toBe(false);
    expect(safeRestFrom(data, cellar)).toBeNull();
    // Von einer Stadt erbt die Gasse nichts.
    expect(safeRestAt(data, 'gasse')).toBe(false);
    expect(safeRestAt(data, null)).toBe(false);
    expect(safeRestAt(data, 'fehlt')).toBe(false);
  });

  it('schlägt Unterkünfte nur vor, nie von selbst, und lässt sich wegklicken', () => {
    const tavern = place('tav', 'Krähennest', { category: 'Taverne' });
    const forge = place('forge', 'Schmiede Brann', { category: 'Schmiede' });
    const named = place('herb', 'Herberge am Pass');
    const open = world([tavern, forge, named]);
    expect(soundsLikeLodging(open, tavern)).toBe(true);
    expect(soundsLikeLodging(open, named)).toBe(true);
    expect(soundsLikeLodging(open, forge)).toBe(false);
    expect(lodgingSuggested(open, tavern)).toBe(true);
    expect(safeRestAt(open, 'tav')).toBe(false);
    // Weggeklickt oder schon festgelegt: kein Vorschlag mehr.
    const gone = world([tavern], { dismissed: [SUGGESTION.lodging('tav')] });
    expect(lodgingSuggested(gone, tavern)).toBe(false);
    const decided = place('tav', 'Krähennest', { category: 'Taverne', safeRest: false });
    expect(lodgingSuggested(world([decided]), decided)).toBe(false);
    // Ein Raum eines festgelegten Hauses fragt nicht noch einmal.
    const room2 = place('z2', 'Schankraum', { parentId: 'inn', room: true, category: 'Taverne' });
    expect(lodgingSuggested(world([inn, room2]), room2)).toBe(false);
  });

  it('erkennt auch eine eigene Unterkategorie', () => {
    const lodge = { ...place('l', 'Zum Hirschen'), ownKindId: 'k1' } as Place;
    const data2 = {
      ...world([lodge]),
      campaign: { ownKinds: [{ id: 'k1', name: 'Wirtshaus', plural: '', base: 'place' }] },
    } as unknown as CampaignData;
    expect(soundsLikeLodging(data2, lodge)).toBe(true);
  });

  it('wählt am sicheren Ort die Lange Rast vor, sonst Kurze Rast oder nachts das Lager', () => {
    expect(defaultRestMode(world([inn], { placeId: 'inn' }))).toBe('long');
    expect(defaultRestMode(world([inn, alley, town], { placeId: 'gasse' }))).toBe('short');
    expect(defaultRestMode(world([inn, alley, town], { placeId: 'gasse' }), true)).toBe('camp');
  });

  it('mitten auf einer Reise ist die Gruppe nirgends – am Ort am Weg schon', () => {
    const journey = JourneySchema.parse({
      id: 'j1',
      status: 'underway',
      progress: { leg: 1, minutes: 90 },
    });
    const away = { ...world([inn], { placeId: 'inn' }), journeys: { j1: journey } };
    expect(restSpot(away)).toBeNull();
    expect(partyCanLongRest(away)).toBe(false);
    expect(defaultRestMode(away, true)).toBe('camp');
    const atInn = {
      ...away,
      journeys: { j1: { ...journey, progress: { leg: 1, minutes: 0, km: 0 } } },
    };
    expect(restSpot(atInn)).toBe('inn');
    expect(defaultRestMode(atInn, true)).toBe('long');
  });
});

describe('Kurze Rast und Lager über Nacht', () => {
  it('kennt drei Arten und ihre Dauer', () => {
    expect(restModeOf({ kind: 'long', camp: false })).toBe('long');
    expect(restModeOf({ kind: 'short', camp: true })).toBe('camp');
    expect(restModeOf({ kind: 'short', camp: false })).toBe('short');
    expect(restKindOf('camp')).toEqual({ kind: 'short', camp: true });
    expect(restMinutes('short')).toBe(60);
    expect(restMinutes('short', 20)).toBe(60);
    expect(restMinutes('short', 180)).toBe(180);
    expect(restMinutes('camp')).toBe(CAMP_MINUTES);
    expect(restMinutes('camp', 600)).toBe(600);
    // Die Lange Rast dauert immer acht Stunden.
    expect(restMinutes('long', 120)).toBe(480);
  });

  it('gibt Vorteil, wer sechs Stunden geschlafen hat', () => {
    const a = hero('a', 'Alia');
    const b = hero('b', 'Bren');
    expect(watchLimit('camp', 480)).toBe(120);
    expect(watchLimit('camp', 600)).toBe(240);
    expect(watchLimit('camp', 300)).toBe(0);
    expect(watchLimit('long', 600)).toBe(120);
    const watches = [
      { id: 'w1', start: 0, end: 120, characterIds: ['a'] },
      { id: 'w2', start: 120, end: 300, characterIds: ['b'] },
    ];
    expect(campEffects([a, b], 480, watches).map((e) => [e.id, e.advantage])).toEqual([
      ['a', true],
      ['b', false],
    ]);
    // Unter sechs Stunden hat niemand Vorteil.
    expect(campEffects([a, b], 300).every((e) => !e.advantage)).toBe(true);
    // Der Vorschlag für den Wachplan hält jedem sechs Stunden Schlaf frei.
    let n = 0;
    const plan = proposeWatches(0, ['a', 'b'], () => `w${++n}`, 480, {}, 120);
    expect(campEffects([a, b], 480, plan).every((e) => e.advantage)).toBe(true);
  });

  it('ein Lager beendet den Reisetag, ist aber keine Lange Rast', () => {
    const camp = rest({ kind: 'short', camp: true, start: 1000, end: 1480 });
    expect(lastNightRestEnd([camp])).toBe(1480);
    expect(lastLongRestEnd([camp])).toBeNull();
    // Die 24-Stunden-Regel der Langen Rast bleibt unberührt.
    expect(minutesUntilLongRest([camp], 1500)).toBe(0);
    // Der Gewaltmarsch zählt ab dem Ende des Lagers.
    expect(marchStart({ rests: { r1: camp } }, 1600)).toBe(1480);
    // Eine Kurze Rast am Tag beendet ihn nicht.
    const pause = rest({ kind: 'short', camp: false, start: 1000, end: 1060 });
    expect(lastNightRestEnd([pause])).toBeNull();
    expect(marchStart({ rests: { r1: pause } }, 1600)).toBe(1600 - 1440);
    // Ein unterbrochenes Lager zählt erst, wenn es abgeschlossen ist.
    expect(lastNightRestEnd([{ ...camp, status: 'interrupted' }])).toBeNull();
    // Ein Lager von einer Stunde ist keine Nacht: Der Reisetag geht weiter.
    const nap = rest({ kind: 'short', camp: true, start: 1000, end: 1060 });
    expect(lastNightRestEnd([nap])).toBeNull();
    expect(marchStart({ rests: { r1: nap } }, 1600)).toBe(1600 - 1440);
    // Fortgesetzt zählt die Ruhe ohne die Unterbrechung.
    const resumed = rest({
      kind: 'short',
      camp: true,
      start: 1000,
      end: 1460,
      interruptions: [{ at: 1200, minutes: 120, text: '' }],
    });
    expect(lastNightRestEnd([resumed])).toBeNull();
    expect(lastNightRestEnd([{ ...resumed, end: 1480 }])).toBe(1480);
  });

  it('ein unterbrochenes Lager lässt sich fortsetzen, ohne Strafstunde', () => {
    const broken = rest({
      kind: 'short',
      camp: true,
      planned: 480,
      start: 1000,
      end: 1180,
      status: 'interrupted',
      interruptions: [{ at: 1180, minutes: 0, text: 'Wölfe' }],
    });
    expect(resumableRest([broken], 1200)?.id).toBe('r1');
    expect(remainingMinutes(broken)).toBe(300);
    // Eine gewöhnliche Kurze Rast setzt man nicht fort.
    expect(resumableRest([{ ...broken, camp: false }], 1200)).toBeNull();
  });

  it('frischt nach einem Lager nur Ladungen auf, die eine Kurze Rast nennen', () => {
    const charges = (recharge: string) => ({ max: 3, current: 0, recharge, spentAt: 900 });
    const wand = (id: string, recharge: string) =>
      ({
        ...createEntity({
          kind: 'item',
          name: id,
          item: {
            holderId: 'party',
            magic: emptyMagic({ rarity: 'uncommon', charges: charges(recharge) }),
          },
        }),
        id,
      }) as Entity;
    const data = {
      ...world([
        wand('Stab', 'alle nach einer Langen Rast'),
        wand('Ring', '1W3 nach einer Kurzen Rast'),
      ]),
      rests: { r1: rest({ kind: 'short', camp: true }) },
      state: { now: 1500 },
    } as unknown as CampaignData;
    const due = rechargesDue(data).map((d) => [d.item.name, d.reason]);
    expect(due).toEqual([['Ring', 'Kurze Rast']]);
  });
});
