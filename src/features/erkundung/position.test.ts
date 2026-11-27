/**
 * Eine Stellung der Gruppe: Ort der Gruppe, Figur auf der Hexkarte und laufende Reise sagen
 * dasselbe – und eine Reise gehört der Teilgruppe, die aufgebrochen ist. Erfundene Orte unter der
 * Erde (dort gibt es kein Wetter, das Wege verändert).
 */
import { describe, expect, it } from 'vitest';
import { leadGroup, moveParty, sendOff } from '../../data/actions';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { hexNeighbors, sameHex } from '../../domain/hex';
import { journeyUnderway, partyBetween, planJourney, type Roll } from '../../domain/journey';
import { followOnMap, partyArea } from '../../domain/partyMap';
import {
  AreaSchema,
  HexSchema,
  newId,
  createEntity,
  createJourney,
  createPath,
  type Place,
} from '../../domain/schema';
import { startJourney, travelOn } from '../reise/actions';
import { hexMapForWay, withHexes } from '../reise/hexway';
import { undoMove } from '../tisch/commands';
import { placeParty, travelTo, type TravelResult } from './actions';

const dice = (): Roll => () => 1;

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const place = (name: string, more: Partial<Place['place']> = {}) =>
    db.put('entities', createEntity({ kind: 'place', name, place: more })) as Place;
  const below = place('Unterreich');
  const start = place('Kesselbrück', { parentId: below.id });
  const village = place('Moosweiler', { parentId: below.id });
  const goal = place('Nachtzinne', { parentId: below.id });
  const elsewhere = place('Fernhall', { parentId: below.id });
  // Eine Reihe von fünf Feldern: Start, Wildnis, Dorf, Wildnis, Ziel.
  const at = (q: number) => (q === 0 ? start.id : q === 2 ? village.id : q === 4 ? goal.id : null);
  const area = db.put(
    'areas',
    AreaSchema.parse({
      id: newId(),
      name: 'Dunkelweite',
      fromId: start.id,
      toId: goal.id,
      hexes: [0, 1, 2, 3, 4].map((q) =>
        HexSchema.parse({ q, r: 0, terrain: 'underdark', placeId: at(q) }),
      ),
    }),
  );
  moveParty(db, start.id);
  placeParty(db, area.id, { q: 0, r: 0 });
  const figure = () => db.getSnapshot().areas[area.id]!.party!;
  return { db, data: () => db.getSnapshot(), area, start, village, goal, elsewhere, figure };
}

describe('Eine Stellung: Ortswechsel und Hexkarte', () => {
  it('ein Ortswechsel zu einem Ort auf der Karte stellt die Figur auf sein Feld – ohne Zeit', async () => {
    const { db, data, area, goal, figure } = await setup();
    const now = data().state.now;
    expect(partyArea(data())?.id).toBe(area.id);
    const entry = moveParty(db, goal.id)!;
    expect(figure()).toMatchObject({ q: 4, r: 0 });
    expect(data().state.now).toBe(now);
    // Rückgängig stellt sie wieder auf das Feld des Ausgangsorts.
    expect(undoMove(db, entry.id)).toBe(true);
    expect(figure()).toMatchObject({ q: 0, r: 0 });
  });

  it('ein Ort, der nicht auf der Karte liegt, lässt die Figur stehen', async () => {
    const { db, elsewhere, figure } = await setup();
    moveParty(db, elsewhere.id);
    expect(figure()).toMatchObject({ q: 0, r: 0 });
    expect(followOnMap({ hexes: [], party: null }, elsewhere.id)).toBeNull();
  });

  it('ein Schritt auf ein Feld mit Ort ist eine Ankunft – in der Chronik, ohne weitere Zeit', async () => {
    const { db, data, area, start, village, goal, figure } = await setup();
    const now = data().state.now;
    const one = travelTo(db, area.id, { q: 1, r: 0 }) as TravelResult;
    expect(data().state.placeId).toBe(start.id);
    // Zwischen zwei Orten unterwegs.
    expect(partyBetween(data())).toMatchObject({ areaId: area.id });
    const two = travelTo(db, area.id, { q: 2, r: 0 }) as TravelResult;
    expect(data().state.placeId).toBe(village.id);
    expect(data().state.now).toBe(now + one.step.minutes + two.step.minutes);
    const arrival = Object.values(data().chronicle).find(
      (entry) => entry.kind === 'travel' && entry.travel?.toId === village.id,
    );
    expect(arrival?.text).toContain('Dunkelweite');
    expect(partyBetween(data())).toBeNull();
    // Vom Dorf weiter: wieder unterwegs, Richtung Ziel der Karte.
    const three = travelTo(db, area.id, { q: 3, r: 0 }) as TravelResult;
    expect(partyBetween(data())).toEqual({ toId: goal.id, areaId: area.id });
    three.undo();
    // Den Schritt ins Dorf zurücknehmen: Ort, Eintrag und Figur gehen mit.
    two.undo();
    expect(data().state.placeId).toBe(start.id);
    expect(data().chronicle[arrival!.id]).toBeUndefined();
    expect(figure()).toMatchObject({ q: 1, r: 0 });
  });
});

/** Eine Strecke mit Hexkarte, wie die Reise sie geht (`hexMapForWay`). */
async function journeySetup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const place = (name: string, more: Partial<Place['place']> = {}) =>
    db.put('entities', createEntity({ kind: 'place', name, place: more })) as Place;
  const below = place('Unterreich');
  const grotto = place('Glimmergrotten', { parentId: below.id });
  const goal = place('Nachtzinne', { parentId: below.id });
  const path = db.put('paths', createPath({ fromId: grotto.id, toId: goal.id, distanceKm: 60 }));
  moveParty(db, grotto.id);
  const area = hexMapForWay(db, path.id)!;
  const plan = withHexes(db.getSnapshot(), planJourney(db.getSnapshot(), grotto.id, goal.id)!);
  return { db, data: () => db.getSnapshot(), area, plan, grotto, goal };
}

describe('Schritte von Hand während einer Reise', () => {
  it('ein Feld am Weg der Reise: die Reise geht von dort weiter, „Weiter“ setzt nicht zurück', async () => {
    const { db, data, area, plan, goal } = await journeySetup();
    startJourney(db, { toId: goal.id, plan });
    travelOn(db, dice(), 60);
    const leg = data().journeys[journeyUnderway(data())!.id]!.legs[0]!;
    const index = leg.hexes.findIndex((hex) => sameHex(hex, data().areas[area.id]!.party!));
    expect(index).toBeGreaterThanOrEqual(0);
    const next = leg.hexes[index + 1]!;
    const step = travelTo(db, area.id, next);
    expect(typeof step).toBe('object');
    expect(journeyUnderway(data())!.progress.minutes).toBe(next.at);
    travelOn(db, dice(), 60);
    const after = leg.hexes.findIndex((hex) => sameHex(hex, data().areas[area.id]!.party!));
    expect(after).toBeGreaterThanOrEqual(index + 1);
  });

  it('nimmt der Schritt sich zurück, steht auch die Reise wieder davor', async () => {
    const { db, data, area, plan, goal } = await journeySetup();
    startJourney(db, { toId: goal.id, plan });
    travelOn(db, dice(), 60);
    const before = journeyUnderway(data())!;
    const leg = before.legs[0]!;
    const index = leg.hexes.findIndex((hex) => sameHex(hex, data().areas[area.id]!.party!));
    const step = travelTo(db, area.id, leg.hexes[index + 1]!) as TravelResult;
    step.undo();
    expect(journeyUnderway(data())!.progress).toEqual(before.progress);
    expect(journeyUnderway(data())!.sinceCheck).toBe(before.sinceCheck);
  });

  it('ein Feld abseits des Weges: die Reise bleibt, „Weiter“ sagt, dass die Figur zurückgeht', async () => {
    const { db, data, area, plan, goal } = await journeySetup();
    startJourney(db, { toId: goal.id, plan });
    const first = travelOn(db, dice(), 60)!;
    expect(first.backOnWay).toBe(false);
    const before = journeyUnderway(data())!;
    const leg = before.legs[0]!;
    // Unter der Erde ist nicht jedes Nachbarfeld offen – hier stehen alle Seiten offen.
    db.patch('areas', area.id, {
      hexes: data().areas[area.id]!.hexes.map((hex) => ({ ...hex, exits: null })),
    });
    const map = data().areas[area.id]!;
    const off = hexNeighbors(map.party!).find(
      (spot) =>
        map.hexes.some((hex) => sameHex(hex, spot)) && !leg.hexes.some((hex) => sameHex(hex, spot)),
    );
    expect(off).toBeDefined();
    expect(typeof travelTo(db, area.id, off!)).toBe('object');
    expect(journeyUnderway(data())!.progress).toEqual(before.progress);
    const next = travelOn(db, dice(), 60)!;
    expect(next.backOnWay).toBe(true);
    const figure = data().areas[area.id]!.party!;
    expect(leg.hexes.some((hex) => sameHex(hex, figure))).toBe(true);
  });
});

describe('Eine Reise gehört der Teilgruppe, die aufgebrochen ist', () => {
  async function split() {
    const w = await journeySetup();
    const mate = (name: string) => w.db.put('entities', createEntity({ kind: 'character', name }));
    const arn = mate('Arn');
    const bela = mate('Bela');
    // Bela bleibt in den Grotten, Arn wird weiter geleitet.
    sendOff(w.db, [bela.id], w.grotto.id, 0);
    return { ...w, arn, bela };
  }

  it('wer gerade geleitet wird, sieht nur seine Reise; die andere geht nicht mit', async () => {
    const { db, data, plan, goal } = await split();
    const ledArn = data().state.leadId!;
    const started = startJourney(db, { toId: goal.id, plan })!;
    expect(started.journey.groupId).toBe(ledArn);
    const other = data().state.groups.find((group) => group.id !== ledArn)!;
    leadGroup(db, other.id);
    expect(journeyUnderway(data())).toBeNull();
    const now = data().state.now;
    expect(travelOn(db, dice())).toBeNull();
    expect(data().state.now).toBe(now);
    leadGroup(db, ledArn);
    expect(journeyUnderway(data())?.id).toBe(started.journey.id);
  });

  it('am Ende eines Abschnitts kommt nur die reisende Teilgruppe an', async () => {
    const { db, data, plan, goal, grotto, arn, bela } = await split();
    startJourney(db, { toId: goal.id, plan });
    for (let i = 0; i < 60 && journeyUnderway(data()); i++) travelOn(db, dice());
    expect(data().state.placeId).toBe(goal.id);
    const arrival = Object.values(data().chronicle).find(
      (entry) => entry.kind === 'travel' && entry.travel?.toId === goal.id,
    );
    expect(arrival?.travel?.who).toContain(arn.id);
    expect(arrival?.travel?.who).not.toContain(bela.id);
    const stayed = data().state.groups.find((group) => group.id !== data().state.leadId);
    expect(stayed?.placeId).toBe(grotto.id);
  });

  it('eine Reise aller zusammen geht mit, wer bei der geleiteten bleibt; ältere zählen als zusammen', async () => {
    const w = await journeySetup();
    const bela = w.db.put('entities', createEntity({ kind: 'character', name: 'Bela' }));
    const started = startJourney(w.db, { toId: w.goal.id, plan: w.plan })!;
    expect(started.journey.groupId).toBeNull();
    expect(journeyUnderway(w.data())?.id).toBe(started.journey.id);
    // Bela geht als Späher voraus – die Reise bleibt bei Arn, der geleitet wird.
    sendOff(w.db, [bela.id], w.grotto.id, 30);
    expect(journeyUnderway(w.data())?.id).toBe(started.journey.id);
    expect(w.data().journeys[started.journey.id]!.groupId).toBe(w.data().state.leadId);
    // Eine ältere Reise ohne Teilgruppe gilt, solange alle zusammen sind.
    const old = await journeySetup();
    old.db.put(
      'journeys',
      createJourney({
        name: 'Alt',
        status: 'underway',
        legs: old.plan.legs.map((l) => ({ ...l, id: 'x' })),
      }),
    );
    expect(journeyUnderway(old.data())?.name).toBe('Alt');
  });
});
