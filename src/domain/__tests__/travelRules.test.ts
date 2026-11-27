import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { addSupplies, startJourney, travelOn } from '../../features/reise/actions';
import { wayWithHexMap } from '../../features/reise/hexway';
import { walk } from '../../features/wege/actions';
import {
  bodyHalts,
  bountyOf,
  journeyUnderway,
  journeyView,
  nextHalt,
  planJourney,
  suppliesWithFound,
} from '../journey';
import { marchedMinutes, travelMinutesOf } from '../march';
import { createEntity, createMount, createPath, type Place } from '../schema';
import { MINUTES_PER_DAY, dayIndexOf } from '../time/calendar';
import {
  animalFeedText,
  bodyCheckOf,
  fallDice,
  hazardLine,
  heatDc,
  hungerText,
  marchDc,
  thirstText,
  thirstToo,
} from '../travelRules';

const dice = () => () => 20;

/**
 * Zwei erfundene Orte über der Erde, ein langer Weg dazwischen (eine gepflasterte Straße – das
 * Wetter verschlammt sie nicht, die Tests bleiben fest); es ist Mittag.
 */
async function setup(minutes = 3000) {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const place = (name: string, more: Partial<Place['place']> = {}) =>
    db.put('entities', createEntity({ kind: 'place', name, place: more })) as Place;
  const heath = place('Graue Heide', { yield: 'poor', water: false });
  const from = place('Kesselfurt', { parentId: heath.id });
  const to = place('Ostwacht', { parentId: heath.id });
  const path = db.put(
    'paths',
    createPath({ fromId: from.id, toId: to.id, minutes, terrain: 'urban' }),
  );
  const noon = dayIndexOf(db.getSnapshot().state.now) * MINUTES_PER_DAY + 12 * 60;
  db.setState({ placeId: from.id, now: noon });
  return { db, data: () => db.getSnapshot(), from, to, heath, path };
}

describe('Regeln der Reise', () => {
  it('rechnen SG und Sturz nach dem Regelwerk', () => {
    expect(marchDc(1)).toBe(11);
    expect(marchDc(3)).toBe(13);
    expect(heatDc(1)).toBe(5);
    expect(heatDc(4)).toBe(8);
    expect(fallDice(35)).toBe('3W6 Wucht');
    expect(fallDice(500)).toBe('20W6 Wucht');
    expect(hazardLine({ kind: 'slope', dc: 13, fallFeet: 40, text: 'Der Krähenhang' })).toBe(
      'Der Krähenhang – Geschicklichkeit (Akrobatik) SG 13 – wer scheitert, stürzt 40 Fuß: 4W6 Wucht',
    );
  });

  it('liest, was eine Gegend hergibt – auch von der Gegend darüber', async () => {
    const { data, from } = await setup();
    expect(bountyOf(data(), from.id)).toEqual({ yield: 'poor', water: false });
  });

  it('hält, wenn es dunkel wird, und um Mitternacht, wenn Proviant oder Wasser fehlen', async () => {
    const { db, data, from, to } = await setup();
    startJourney(db, {
      toId: to.id,
      plan: planJourney(data(), from.id, to.id)!,
      food: 0,
      water: 0,
    });
    const halts = bodyHalts(data(), journeyUnderway(data())!, data().state.now, 24 * 60);
    const kinds = halts.map((halt) => [halt.kind, halt.at]);
    // Mittag: Um 20 Uhr wird es dunkel, um Mitternacht fehlen Wasser und Proviant.
    expect(kinds).toContainEqual(['dark', 8 * 60]);
    // Hunger und Durst zugleich: ein Halt – Rettungswurf für den Hunger, Durst für alle.
    expect(kinds).toContainEqual(['hunger', 12 * 60]);
    const hunger = halts.find((halt) => halt.kind === 'hunger')!.text;
    expect(hunger).toContain('SG 10');
    expect(hunger).toContain('Durst');
  });

  it('hält an einer Gefahr am Weg – einmal, zu Beginn', async () => {
    const { db, data, from, to, path } = await setup();
    db.patch('paths', path.id, {
      hazard: { kind: 'climb', dc: 15, fallFeet: 20, text: '' },
    });
    startJourney(db, { toId: to.id, plan: planJourney(data(), from.id, to.id)! });
    const first = travelOn(db, dice())!;
    expect(first.halt).toMatchObject({ kind: 'hazard', minutes: 0 });
    expect(first.halt.text).toContain('Stärke (Athletik) SG 15');
    // Danach geht es weiter, ohne noch einmal zu halten.
    expect(nextHalt(data(), journeyUnderway(data())!, dice())?.kind).not.toBe('hazard');
  });

  it('rechnet die Strecke nach dem Tempo – feste Dauern gelten immer, ganze Tage als Reisetage', async () => {
    const { data, from, to } = await setup();
    // 3000 Minuten = 2 Tage 2 Std.: zwei Reisetage zu acht Stunden und zwei Stunden.
    const fixed = planJourney(data(), from.id, to.id, 'fast')!;
    expect(fixed.minutes).toBe(2 * 8 * 60 + 120);
    expect(planJourney(data(), from.id, to.id, 'slow')!.minutes).toBe(fixed.minutes);
  });

  it('versteht „1 Tag“ als Reisetag: ohne Gewaltmarsch, auch über die Wegeliste', async () => {
    const { db, data, from, to } = await setup(MINUTES_PER_DAY);
    expect(travelMinutesOf(MINUTES_PER_DAY)).toBe(8 * 60);
    expect(travelMinutesOf(MINUTES_PER_DAY + 4 * 60)).toBe(12 * 60);
    expect(planJourney(data(), from.id, to.id)!.minutes).toBe(8 * 60);
    // Über die Wegeliste gegangen: Die Nacht ist Rast, der letzte Tag zählt mit acht Stunden.
    walk(db, to.id, MINUTES_PER_DAY);
    expect(marchedMinutes(data(), data().state.now)).toBe(8 * 60);
  });

  it('zählt Hunger und Durst zugleich richtig: Rettungswürfe für den Hunger, Durst für alle', () => {
    const both = `${hungerText(1)} ${thirstText()}`;
    expect(bodyCheckOf('hunger', both)).toBe('save');
    expect(thirstToo('hunger', both)).toBe(true);
    // Ab fünf Tagen ohne Nahrung gibt es keinen Rettungswurf mehr – der Durst kommt dazu.
    const starving = `${hungerText(5)} ${thirstText()}`;
    expect(bodyCheckOf('hunger', starving)).toBe('automatic');
    expect(thirstToo('hunger', starving)).toBe(true);
    expect(bodyCheckOf('hunger', hungerText(2))).toBe('save');
    expect(thirstToo('hunger', hungerText(2))).toBe(false);
  });

  it('reist eine freie Strecke mit dem Mittel der Gruppe – Fliegendes bremst kein Gelände', async () => {
    const { db, data, from, to, heath, path } = await setup();
    db.remove('paths', path.id);
    db.patch('entities', from.id, { place: { ...from.place, geo: { lon: 0, lat: 0 } } });
    db.patch('entities', to.id, { place: { ...to.place, geo: { lon: 0.5, lat: 0 } } });
    db.patch('entities', heath.id, { place: { ...heath.place, groundSlow: true } });
    const onFoot = planJourney(data(), from.id, to.id)!;
    expect(onFoot.free).toBe(true);
    const griffin = db.put(
      'mounts',
      createMount({ name: 'Greif', kind: 'mount', pace: 60, flies: true }),
    );
    db.setState({ travelBy: griffin.id });
    const flying = planJourney(data(), from.id, to.id)!;
    const km = onFoot.legs[0]!.distanceKm!;
    // 60 Meilen je Stunde, ohne Verdoppeln durch das langsame Gelände.
    expect(flying.minutes).toBeLessThan(onFoot.minutes / 10);
    expect(Math.abs(flying.minutes - (km / (60 * 1.609344)) * 60)).toBeLessThan(2);
  });

  it('lässt Gefundenes ab heute zählen, wenn die Vorräte schon aufgebraucht sind', async () => {
    const { db, data, from, to } = await setup();
    startJourney(db, { toId: to.id, plan: planJourney(data(), from.id, to.id)!, food: 2 });
    // Sechs Tage später: Der Proviant ist seit vier Tagen aufgebraucht.
    db.setState({ now: data().state.now + 6 * MINUTES_PER_DAY });
    addSupplies(db, 2, 0);
    const journey = journeyUnderway(data())!;
    expect(journeyView(data(), journey).food).toBe(2);
    expect(suppliesWithFound({ supplies: { food: 2, water: null }, departAt: 0 }, 0, 1, 1)).toEqual(
      { food: 3, water: 1 },
    );
  });

  it('legt Gefundenes zu den Vorräten – mit Zeile in der Chronik und Rückgängig', async () => {
    const { db, data, from, to } = await setup();
    startJourney(db, { toId: to.id, plan: planJourney(data(), from.id, to.id)!, food: 1 });
    const undo = addSupplies(db, 2, 1)!;
    expect(journeyUnderway(data())!.supplies).toEqual({ food: 3, water: 1 });
    expect(Object.values(data().chronicle).some((e) => e.text.startsWith('Nahrungssuche'))).toBe(
      true,
    );
    undo();
    expect(journeyUnderway(data())!.supplies).toEqual({ food: 1, water: null });
  });

  it('legt eine Landschaft auf die Hexkarte einer freien Strecke', async () => {
    const { db, data, from, to } = await setup();
    const forest = db.put(
      'entities',
      createEntity({ kind: 'landscape', name: 'Nebelforst', landscape: { base: 'forest' } }),
    );
    const path = wayWithHexMap(db, from.id, to.id, 60, {
      landscape: forest.kind === 'landscape' ? forest : null,
    })!;
    const area = data().areas[path.areaId!]!;
    expect(area.biome).toBe('forest');
    expect(area.hexes.some((hex) => hex.landscapeId === forest.id)).toBe(true);
  });

  it('hält am Morgen nach, wenn um Mitternacht etwas anderes hielt', async () => {
    const { db, data, from, to } = await setup();
    startJourney(db, { toId: to.id, plan: planJourney(data(), from.id, to.id)!, water: 0 });
    // Die Nacht vergeht im Lager – ohne die Reise.
    db.setState({ now: data().state.now + 20 * 60 });
    const halt = nextHalt(data(), journeyUnderway(data())!, dice());
    expect(halt).toMatchObject({ kind: 'thirst', minutes: 0 });
    // Einmal am Tag: nach dem Halt nicht noch einmal.
    travelOn(db, dice());
    expect(nextHalt(data(), journeyUnderway(data())!, dice())?.kind).not.toBe('thirst');
  });

  it('erinnert an Futter und Wasser für Tiere – nie für ein Schiff', () => {
    expect(animalFeedText(null, 'rich', true)).toBeNull();
    expect(animalFeedText({ kind: 'ship', name: 'Kahn' }, 'rich', true)).toBeNull();
    const horse = animalFeedText({ kind: 'mount', name: 'Reitpferde' }, 'modest', false)!;
    expect(horse).toContain('Reitpferde');
    expect(horse).toContain('4 Pfund, 4 Gallonen');
    expect(horse).toContain('grasen');
    expect(horse).toContain('Wasser gibt es hier keins');
    expect(animalFeedText({ kind: 'vehicle', name: 'Karren' }, 'poor', null)).toContain(
      'Die Zugtiere (Karren)',
    );
  });
});
