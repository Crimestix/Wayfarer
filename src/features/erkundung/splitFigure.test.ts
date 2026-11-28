/**
 * Getrennte Wege auf der Hexkarte: Die Figur gehört einer Teilgruppe (`area.party.groupId`), nur
 * die geleitete zieht sie, und der Gewaltmarsch zählt nur für die, die marschiert. „Gruppe
 * hierher setzen“ auf ein Feld mit Ort ist ein Ortswechsel ohne Zeit, mit Rückgängig. Erfundene
 * Orte unter der Erde.
 */
import { describe, expect, it } from 'vitest';
import { leadGroup, moveParty, sendOff } from '../../data/actions';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { marchedMinutes } from '../../domain/march';
import { figureOwners, isLedFigure, partyArea } from '../../domain/partyMap';
import { AreaSchema, HexSchema, createEntity, newId, type Place } from '../../domain/schema';
import { placeParty, travelTo } from './actions';

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const place = (name: string, more: Partial<Place['place']> = {}) =>
    db.put('entities', createEntity({ kind: 'place', name, place: more })) as Place;
  const below = place('Unterreich');
  const start = place('Kesselbrück', { parentId: below.id });
  const village = place('Moosweiler', { parentId: below.id });
  const town = place('Fernhall', { parentId: below.id });
  const at = (q: number) => (q === 0 ? start.id : q === 3 ? village.id : null);
  const area = db.put(
    'areas',
    AreaSchema.parse({
      id: newId(),
      name: 'Dunkelweite',
      fromId: start.id,
      toId: village.id,
      hexes: [0, 1, 2, 3].map((q) =>
        HexSchema.parse({ q, r: 0, terrain: 'underdark', placeId: at(q) }),
      ),
    }),
  );
  const mate = (name: string) => db.put('entities', createEntity({ kind: 'character', name }));
  const arn = mate('Arn');
  const bela = mate('Bela');
  moveParty(db, start.id);
  placeParty(db, area.id, { q: 0, r: 0 });
  const data = () => db.getSnapshot();
  const figure = () => data().areas[area.id]!.party!;
  return { db, data, area, start, village, town, arn, bela, figure };
}

describe('Die Figur auf der Hexkarte gehört einer Teilgruppe', () => {
  it('nur die geleitete Teilgruppe zieht ihre Figur; der Gewaltmarsch zählt nur für sie', async () => {
    const { db, data, area, town, arn, bela, figure } = await setup();
    // Bela bleibt in der Stadt, Arn (A) erkundet die Karte.
    sendOff(db, [bela.id], town.id, 0);
    const groupA = data().state.leadId!;
    const step = travelTo(db, area.id, { q: 1, r: 0 });
    expect(typeof step).toBe('object');
    expect(figure().groupId).toBe(groupA);
    expect(marchedMinutes(data(), data().state.now)).toBeGreaterThan(0);

    // B wird geleitet: Die Figur von A steht leise da.
    const groupB = data().state.groups.find((group) => group.id !== groupA)!.id;
    leadGroup(db, groupB);
    expect(isLedFigure(data(), data().areas[area.id]!)).toBe(false);
    expect(figureOwners(data(), data().areas[area.id]!)).toContain(arn.id);
    expect(figureOwners(data(), data().areas[area.id]!)).not.toContain(bela.id);
    const now = data().state.now;
    const placeId = data().state.placeId;
    const chronicle = Object.keys(data().chronicle).length;
    expect(travelTo(db, area.id, { q: 2, r: 0 })).toBe('other-group');
    expect(data().state.now).toBe(now);
    expect(data().state.placeId).toBe(placeId);
    expect(Object.keys(data().chronicle).length).toBe(chronicle);
    expect(figure()).toMatchObject({ q: 1, r: 0 });
    expect(marchedMinutes(data(), data().state.now)).toBe(0);
    expect(partyArea(data())).toBeNull();

    // Zurück zu A: Ihr Marsch ist noch da, und sie zieht weiter.
    leadGroup(db, groupA);
    expect(marchedMinutes(data(), data().state.now)).toBeGreaterThan(0);
    expect(typeof travelTo(db, area.id, { q: 2, r: 0 })).toBe('object');
  });

  it('„Gruppe hierher setzen“ auf ein Ortsfeld setzt den Ort – ohne Zeit, Schritte bleiben', async () => {
    const { db, data, area, start, village, figure } = await setup();
    travelTo(db, area.id, { q: 1, r: 0 });
    const legs = figure().legs;
    expect(legs.length).toBe(1);
    const now = data().state.now;
    const placed = placeParty(db, area.id, { q: 3, r: 0 })!;
    expect(placed.arrivedAt).toBe(village.id);
    expect(data().state.placeId).toBe(village.id);
    expect(data().state.now).toBe(now);
    expect(partyArea(data())?.id).toBe(area.id);
    expect(figure()).toMatchObject({ q: 3, r: 0 });
    expect(figure().legs).toEqual(legs);
    const arrival = Object.values(data().chronicle).find(
      (entry) => entry.kind === 'travel' && entry.travel?.toId === village.id,
    );
    expect(arrival).toBeDefined();

    // Rückgängig: Ort und Figur wie vorher, der Ortswechsel ist fort.
    placed.undo();
    expect(data().state.placeId).toBe(start.id);
    expect(figure()).toMatchObject({ q: 1, r: 0 });
    expect(data().chronicle[arrival!.id]).toBeUndefined();
  });

  it('ein Feld ohne Ort setzt nur die Figur', async () => {
    const { db, data, area, start } = await setup();
    const placed = placeParty(db, area.id, { q: 2, r: 0 })!;
    expect(placed.arrivedAt).toBeNull();
    expect(data().state.placeId).toBe(start.id);
  });

  it('die Figur einer anderen Teilgruppe übernehmen sagt es und lässt sich zurücknehmen', async () => {
    const { db, data, area, town, arn, bela, figure } = await setup();
    sendOff(db, [bela.id], town.id, 0);
    const groupA = data().state.leadId!;
    travelTo(db, area.id, { q: 1, r: 0 });
    const legs = figure().legs;
    expect(legs.length).toBe(1);
    const groupB = data().state.groups.find((group) => group.id !== groupA)!.id;
    leadGroup(db, groupB);

    // B stellt sich auf ein Feld ohne Ort: Die Figur von A geht – das wird gemeldet.
    const placed = placeParty(db, area.id, { q: 2, r: 0 })!;
    expect(placed.arrivedAt).toBeNull();
    expect(placed.replaced).toContain(arn.id);
    expect(figure().groupId).toBe(groupB);
    leadGroup(db, groupA);
    expect(marchedMinutes(data(), data().state.now)).toBe(0);

    // Rückgängig: Die Figur von A steht wieder da, mit ihren Schritten.
    placed.undo();
    expect(figure()).toMatchObject({ q: 1, r: 0, groupId: groupA });
    expect(figure().legs).toEqual(legs);
    expect(marchedMinutes(data(), data().state.now)).toBeGreaterThan(0);
  });

  it('die eigene Figur umsetzen meldet nichts Fremdes', async () => {
    const { db, area } = await setup();
    expect(placeParty(db, area.id, { q: 2, r: 0 })!.replaced).toBeNull();
    expect(placeParty(db, area.id, null)!.replaced).toBeNull();
  });
});
