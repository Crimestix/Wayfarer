/**
 * Die Bühne des Spieltischs: was jeder Reiter zeigt, was von selbst vorn liegt und wann die eigene
 * Wahl gilt. Erfundene Orte unter der Erde (dort gibt es kein Wetter, das Wege verändert).
 */
import { describe, expect, it } from 'vitest';
import { moveParty } from '../../../data/actions';
import { CampaignDb } from '../../../data/db';
import { elarisCampaign } from '../../../data/seed';
import { MemoryStore } from '../../../data/store';
import { planJourney } from '../../../domain/journey';
import { netFocus, netView, partyFocusIds } from '../../../domain/net';
import {
  AreaSchema,
  DungeonPlaySchema,
  HexSchema,
  PartyGroupSchema,
  createDungeon,
  createEncounter,
  createEntity,
  createPath,
  createStory,
  newId,
  type Place,
} from '../../../domain/schema';
import { boardFocusKeys } from '../../../domain/whiteboard';
import { placeParty } from '../../erkundung/actions';
import { startJourney } from '../../reise/actions';
import { hexMapForWay, withHexes } from '../../reise/hexway';
import { addNet, addPoint, connectPoints } from '../../wegenetz/actions';
import { beginFight, endFight } from '../../kampf/actions';
import {
  dungeonOnStage,
  hereSummary,
  stageAvailable,
  stageFront,
  stagePlan,
  stageShown,
  stageTabs,
} from '../stagePlan';

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const data = () => db.getSnapshot();
  const place = (name: string, more: Partial<Place['place']> = {}) =>
    db.put('entities', createEntity({ kind: 'place', name, place: more })) as Place;
  const below = place('Unterreich');
  const city = place('Kesselbrück', { parentId: below.id });
  const tavern = place('Zum Tropfstein', { parentId: city.id });
  const goal = place('Nachtzinne', { parentId: below.id });
  return { db, data, place, below, city, tavern, goal };
}

/** Eine Karte, auf der Kesselbrück als Feld liegt (Feld 0) und Nachtzinne (Feld 4). */
function mapWith(db: CampaignDb, cityId: string, goalId: string) {
  const at = (q: number) => (q === 0 ? cityId : q === 4 ? goalId : null);
  return db.put(
    'areas',
    AreaSchema.parse({
      id: newId(),
      name: 'Dunkelweite',
      fromId: cityId,
      toId: goalId,
      hexes: [0, 1, 2, 3, 4].map((q) =>
        HexSchema.parse({ q, r: 0, terrain: 'underdark', placeId: at(q) }),
      ),
    }),
  );
}

describe('Bühne des Spieltischs', () => {
  it('ohne Ort: Ort, Hexkarte, Wegenetz und Brett stehen da, der Ort liegt vorn', async () => {
    const { db, data } = await setup();
    db.setState({ placeId: null });
    const plan = stagePlan(data());
    expect(plan.placeId).toBeNull();
    expect(plan.hex).toBeNull();
    expect(plan.net).toBeNull();
    expect(stageFront(plan)).toBe('place');
    expect(stageTabs(data(), plan).map((tab) => tab.key)).toEqual(['place', 'hex', 'net', 'board']);
    expect(hereSummary(data())).toBeNull();
  });

  it('der Ort liegt nur über den Ort darüber auf einer Karte: Feld zum Anwählen, nicht vorn', async () => {
    const { db, data, city, tavern, goal } = await setup();
    const area = mapWith(db, city.id, goal.id);
    moveParty(db, tavern.id);
    const plan = stagePlan(data());
    expect(plan.hex).toMatchObject({
      areaId: area.id,
      onIt: false,
      placeId: city.id,
      at: { q: 0, r: 0, level: 0 },
      under: true,
    });
    expect(stageFront(plan)).toBe('place');
    expect(stageTabs(data(), plan)[1]!.sub).toBe('Unter der Erde · Dunkelweite');
  });

  it('steht die Figur auf der Karte, liegt die Hexkarte vorn', async () => {
    const { db, data, city, goal } = await setup();
    const area = mapWith(db, city.id, goal.id);
    moveParty(db, city.id);
    placeParty(db, area.id, { q: 0, r: 0 });
    const plan = stagePlan(data());
    expect(plan.hex).toMatchObject({ areaId: area.id, onIt: true, at: null });
    expect(stageFront(plan)).toBe('hex');
  });

  it('getrennte Wege: die Figur einer anderen Teilgruppe zählt nicht', async () => {
    const { db, data, city, goal } = await setup();
    const area = mapWith(db, city.id, goal.id);
    moveParty(db, city.id);
    placeParty(db, area.id, { q: 0, r: 0 });
    const now = data().state.now;
    db.setState({
      groups: [
        PartyGroupSchema.parse({ id: 'g-a', placeId: city.id, now }),
        PartyGroupSchema.parse({ id: 'g-b', placeId: city.id, now }),
      ],
      leadId: 'g-a',
    });
    db.patch('areas', area.id, { party: { ...data().areas[area.id]!.party!, groupId: 'g-b' } });
    const plan = stagePlan(data());
    expect(plan.hex).toMatchObject({ areaId: area.id, onIt: false });
    expect(stageFront(plan)).toBe('place');
  });

  it('auf einer Reise heißt der erste Reiter „Unterwegs“; mit Hexkarte liegt sie vorn', async () => {
    const { db, data, city, goal } = await setup();
    const path = db.put('paths', createPath({ fromId: city.id, toId: goal.id, distanceKm: 60 }));
    moveParty(db, city.id);
    const area = hexMapForWay(db, path.id)!;
    const plan = withHexes(data(), planJourney(data(), city.id, goal.id)!);
    startJourney(db, { toId: goal.id, plan });
    const stage = stagePlan(data());
    expect(stage.journey).toBe(true);
    expect(stageTabs(data(), stage)[0]!.label).toBe('Unterwegs');
    expect(stage.hex).toMatchObject({ areaId: area.id, onIt: true });
    expect(stageFront(stage)).toBe('hex');
  });

  it('auf einer Reise ohne Hexkarte liegt „Unterwegs“ vorn', async () => {
    const { db, data, city, goal } = await setup();
    moveParty(db, city.id);
    startJourney(db, { toId: goal.id, plan: planJourney(data(), city.id, goal.id)!, minutes: 240 });
    const stage = stagePlan(data());
    expect(stage.journey).toBe(true);
    expect(stage.hex).toBeNull();
    expect(stageFront(stage)).toBe('place');
  });

  it('mehrere Netze: das einer Geschichte im Spiel zuerst, sonst das erste nach Namen', async () => {
    const { db, data, city, tavern } = await setup();
    moveParty(db, tavern.id);
    const a = addNet(db, 'A-Netz');
    addPoint(db, a.id, city.id, null);
    const b = addNet(db, 'B-Netz');
    addPoint(db, b.id, city.id, null);
    expect(stagePlan(data()).net?.netId).toBe(a.id);
    const story = db.put('stories', createStory({ title: 'Die Tropfsteinbande', inPlay: true }));
    db.patch('nets', b.id, { storyId: story.id });
    expect(stagePlan(data()).net?.netId).toBe(b.id);
  });

  it('Dungeon: nur mit Stand am Tisch und nicht im Probelauf – vorn, solange Zeit offen ist', async () => {
    const { db, data, city } = await setup();
    moveParty(db, city.id);
    const dungeon = db.put('dungeons', createDungeon({ name: 'Gruft', placeId: city.id }));
    expect(stagePlan(data()).dungeon).toBeNull();
    db.patch('dungeons', dungeon.id, {
      play: DungeonPlaySchema.parse({ seconds: 600, synced: 0 }),
    });
    const plan = stagePlan(data());
    expect(plan.dungeon).toEqual({ dungeonId: dungeon.id, name: 'Gruft', minutes: 10 });
    expect(stageFront(plan)).toBe('dungeon');
    expect(stageTabs(data(), plan).at(-1)!.key).toBe('dungeon');
    expect(dungeonOnStage(data(), dungeon.id)).toBe(true);
    expect(dungeonOnStage(data(), 'anderer')).toBe(false);
    // Ist die Zeit übernommen, bleibt der Reiter – vorn liegt wieder der Ort.
    db.patch('dungeons', dungeon.id, {
      play: DungeonPlaySchema.parse({ seconds: 600, synced: 600 }),
    });
    const settled = stagePlan(data());
    expect(settled.dungeon?.minutes).toBe(0);
    expect(stageFront(settled)).toBe('place');
    expect(stageAvailable(settled, 'dungeon')).toBe(true);
    db.patch('dungeons', dungeon.id, { aside: { play: null } });
    expect(stagePlan(data()).dungeon).toBeNull();
  });

  it('Kampf: ein Reiter nur, solange er läuft – dann liegt er vorn, danach wieder der Ort', async () => {
    const { db, data, city } = await setup();
    moveParty(db, city.id);
    expect(stagePlan(data()).fight).toBeNull();
    expect(stageAvailable(stagePlan(data()), 'fight')).toBe(false);
    const encounter = db.put('encounters', createEncounter({ name: 'Am Brunnen' }));
    const fight = beginFight(db, encounter.id);
    if ('problem' in fight) throw new Error(fight.problem);
    let plan = stagePlan(data());
    expect(plan.fight).toEqual({ fightId: fight.id, name: 'Am Brunnen', round: 0, minutes: 0 });
    expect(stageFront(plan)).toBe('fight');
    expect(stageTabs(data(), plan).at(-1)).toMatchObject({
      key: 'fight',
      label: 'Kampf',
      sub: 'Initiative festlegen · Am Brunnen',
    });
    // Eine eigene Wahl vor dem Kampf: Beginnt er, liegt einmal er vorn.
    const before = stageShown(stagePlan(data()), { chosen: 'board', front: 'place' });
    expect(before.shown).toBe('fight');
    db.patch('fights', fight.id, { round: 3 });
    plan = stagePlan(data());
    expect(stageTabs(data(), plan).at(-1)!.label).toBe('Kampf · Runde 3');
    endFight(db, fight.id);
    plan = stagePlan(data());
    expect(plan.fight).toBeNull();
    expect(stageShown(plan, { chosen: 'fight', front: 'fight' }).shown).toBe('place');
  });

  it('die eigene Wahl gilt, bis sich die Front ändert – dann einmal die neue Front', async () => {
    const { db, data, city, goal } = await setup();
    const area = mapWith(db, city.id, goal.id);
    moveParty(db, city.id);
    const atPlace = stagePlan(data());
    let step = stageShown(atPlace, { chosen: null, front: null });
    expect(step.shown).toBe('place');
    step = stageShown(atPlace, { ...step.memo, chosen: 'board' });
    expect(step.shown).toBe('board');
    // Die Gruppe betritt die Hexkarte: einmal die Hexkarte, die Wahl ist vergessen.
    placeParty(db, area.id, { q: 0, r: 0 });
    const onMap = stagePlan(data());
    step = stageShown(onMap, step.memo);
    expect(step).toEqual({ shown: 'hex', memo: { chosen: null, front: 'hex' } });
    // Danach wählt der Spielleiter wieder selbst.
    step = stageShown(onMap, { ...step.memo, chosen: 'net' });
    expect(step.shown).toBe('net');
    // Ein Dungeon, den es nicht gibt, gilt nicht als Wahl.
    expect(stageShown(onMap, { chosen: 'dungeon', front: 'hex' }).shown).toBe('hex');
  });

  it('„hier“ zählt Personen, Wege und mehr am Ort der Gruppe', async () => {
    const { db, data, city, goal } = await setup();
    moveParty(db, city.id);
    db.put('paths', createPath({ fromId: city.id, toId: goal.id, minutes: 60 }));
    db.put(
      'entities',
      createEntity({ kind: 'person', name: 'Brann', person: { placeId: city.id } }),
    );
    const here = hereSummary(data())!;
    expect(here.name).toBe('Kesselbrück');
    expect(here.lines).toContain('1 Person hier');
    expect(here.lines.some((line) => line.includes('1 Weg'))).toBe(true);
  });

  it('„hier“ zählt wie „Wer hier ist“ auch, wer hier wohnt – und schweigt unterwegs', async () => {
    const { db, data, city, goal } = await setup();
    moveParty(db, city.id);
    // Wohnt hier, ohne dass etwas anderes bekannt ist: vermutlich zu Hause.
    db.put('entities', createEntity({ kind: 'person', name: 'Mira', person: { homeId: city.id } }));
    const lines = hereSummary(data())?.lines ?? [];
    expect(lines).toContain('1 Person hier');
    startJourney(db, { toId: goal.id, plan: planJourney(data(), city.id, goal.id)!, minutes: 240 });
    expect(data().state.placeId).toBe(city.id);
    expect(hereSummary(data())).toBeNull();
  });
});

describe('Einpassen auf der Bühne', () => {
  it('das Netz: der Punkt der Gruppe und seine direkten Nachbarn', async () => {
    const { db, data, city, goal, place } = await setup();
    const far = place('Fernhall');
    moveParty(db, city.id);
    const net = addNet(db, 'Die Tiefe');
    addPoint(db, net.id, city.id, { x: 0, y: 0 });
    addPoint(db, net.id, goal.id, { x: 200, y: 0 });
    addPoint(db, net.id, far.id, { x: 400, y: 0 });
    connectPoints(db, net.id, city.id, goal.id);
    connectPoints(db, net.id, goal.id, far.id);
    const view = netView(data(), data().nets[net.id]!);
    expect(
      netFocus(view, [city.id])
        .map((point) => point.place.name)
        .sort(),
    ).toEqual(['Kesselbrück', 'Nachtzinne']);
    // Steht die Gruppe nicht im Netz, das ganze Netz.
    moveParty(db, far.id);
    db.setState({ placeId: null });
    const away = netView(data(), data().nets[net.id]!);
    expect(netFocus(away, ['niemand'])).toHaveLength(3);
  });

  it('die Orte zum Einpassen: der Ort der Gruppe und die darüber', async () => {
    const { db, data, city } = await setup();
    moveParty(db, city.id);
    expect(partyFocusIds(data())[0]).toBe(city.id);
    db.setState({ placeId: null });
    expect(partyFocusIds(data())).toEqual([]);
  });

  it('das Brett: erst „hier steht die Gruppe“, sonst Geschichten und lose Fäden im Spiel', async () => {
    const { db, data } = await setup();
    expect(boardFocusKeys(data())).toEqual([]);
    const story = db.put('stories', createStory({ title: 'Die Tropfsteinbande', inPlay: true }));
    db.put('stories', createStory({ title: 'Vorbei', inPlay: true, closed: true }));
    expect(boardFocusKeys(data())).toEqual([`story:${story.id}`]);
    db.setState({ boardNow: [`story:${story.id}`, 'story:weg'] });
    expect(boardFocusKeys(data())).toEqual([`story:${story.id}`]);
  });
});
