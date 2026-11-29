import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../data/db';
import { elarisCampaign } from '../data/seed';
import { MemoryStore } from '../data/store';
import { planJourney } from '../domain/journey';
import { AreaSchema, HexSchema, createEntity, createPath, newId } from '../domain/schema';
import { endJourney, startJourney } from '../features/reise/actions';
import { dateAside, placeLine } from './barModel';

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const realm = db.put('entities', createEntity({ kind: 'place', name: 'Morgenmark' }));
  const town = db.put(
    'entities',
    createEntity({ kind: 'place', name: 'Hohenfurt', place: { parentId: realm.id } }),
  );
  return { db, realm, town };
}

describe('Kopf: wo die Gruppe steht', () => {
  it('ohne Ort: offen, ein Klick wechselt den Ort', async () => {
    const { db } = await setup();
    const line = placeLine(db.getSnapshot());
    expect(line).toMatchObject({
      place: null,
      between: false,
      name: 'Aufenthaltsort offen',
      sub: 'Ort der Gruppe festlegen',
      lookup: false,
    });
  });

  it('mit Ort: der Name, darunter der Ort darüber; ein Klick schlägt nach', async () => {
    const { db, town, realm } = await setup();
    db.setState({ placeId: town.id });
    expect(placeLine(db.getSnapshot())).toMatchObject({
      name: 'Hohenfurt',
      sub: 'Morgenmark',
      lookup: true,
      aside: 'Morgenmark',
    });
    db.setState({ placeId: realm.id });
    expect(placeLine(db.getSnapshot())).toMatchObject({
      sub: 'Aufenthaltsort der Gruppe',
      aside: null,
    });
  });

  it('auf der Reise: „Unterwegs“, von wo nach wo – und das Ziel in derselben Zeile', async () => {
    const { db, town } = await setup();
    const goal = db.put('entities', createEntity({ kind: 'place', name: 'Kaltwasser' }));
    db.put('paths', createPath({ fromId: town.id, toId: goal.id, minutes: 600 }));
    db.setState({ placeId: town.id });
    const plan = planJourney(db.getSnapshot(), town.id, goal.id)!;
    startJourney(db, { toId: goal.id, plan });
    expect(placeLine(db.getSnapshot())).toMatchObject({
      between: true,
      name: 'Unterwegs',
      sub: 'von Hohenfurt nach Kaltwasser',
      aside: 'nach Kaltwasser',
      lookup: false,
    });
    endJourney(db, true);
    expect(placeLine(db.getSnapshot()).between).toBe(false);
  });

  it('auf einer Hexkarte ohne Ziel: nur „von …“', async () => {
    const { db, town } = await setup();
    db.setState({ placeId: town.id });
    db.put(
      'areas',
      AreaSchema.parse({
        id: newId(),
        name: 'Heide',
        fromId: town.id,
        hexes: [
          HexSchema.parse({ q: 0, r: 0, terrain: 'grassland', placeId: town.id }),
          HexSchema.parse({ q: 1, r: 0, terrain: 'grassland' }),
        ],
        party: {
          q: 1,
          r: 0,
          pace: 'normal',
          day: 0,
          minutes: 0,
          trail: [{ q: 0, r: 0, level: 0 }],
          level: 0,
          legs: [{ at: db.getSnapshot().state.now + 60, minutes: 60 }],
          groupId: null,
        },
      }),
    );
    expect(placeLine(db.getSnapshot())).toMatchObject({
      between: true,
      name: 'Unterwegs',
      sub: 'von Hohenfurt',
      aside: 'von Hohenfurt',
    });
  });

  it('nennt Wochentag und zweite Zeitrechnung, wenn es eine gibt', async () => {
    const { db } = await setup();
    const data = db.getSnapshot();
    const cal = data.campaign.calendar;
    const aside = dateAside(cal, data.state.now);
    expect(aside.length).toBeGreaterThan(0);
    if (cal.eras[1]) expect(aside).toContain(' · ');
    else expect(aside).not.toContain(' · ');
    expect(dateAside({ ...cal, eras: cal.eras.slice(0, 1) }, data.state.now)).not.toContain(' · ');
  });
});
