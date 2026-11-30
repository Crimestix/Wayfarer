import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../data/db';
import { elarisCampaign } from '../data/seed';
import { MemoryStore } from '../data/store';
import { planJourney } from '../domain/journey';
import {
  AreaSchema,
  HexSchema,
  createClock,
  createEntity,
  createEvent,
  createPath,
  newId,
} from '../domain/schema';
import { MINUTES_PER_DAY } from '../domain/time/calendar';
import { endSession, startSession } from '../data/actions';
import { endJourney, startJourney } from '../features/reise/actions';
import { dateAside, nextPiece, placeLine, sessionPiece } from './barModel';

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

describe('Kopf: Session und das Nächste', () => {
  it('ohne Session lädt er ein, eine zu beginnen; sonst Nummer und seit wann', async () => {
    const { db } = await setup();
    if (db.getSnapshot().state.sessionId) endSession(db);
    expect(sessionPiece(db.getSnapshot())).toEqual({
      running: false,
      label: 'Session beginnen',
      since: null,
    });
    const started = db.getSnapshot().state.now;
    const session = startSession(db);
    const piece = sessionPiece(db.getSnapshot());
    expect(piece.running).toBe(true);
    expect(piece.label).toBe(`Session ${session.number}`);
    expect(piece.since).toMatch(/^seit \d\d:\d\d$/);
    db.setState({ now: started + 2 * MINUTES_PER_DAY });
    expect(sessionPiece(db.getSnapshot()).since).toMatch(/^seit \d+\. /);
  });

  it('nennt den nächsten Termin ohne Alltag oder den nächsten Schritt einer Uhr', async () => {
    const { db } = await setup();
    const now = db.getSnapshot().state.now;
    for (const id of Object.keys(db.getSnapshot().events)) db.remove('events', id);
    expect(nextPiece(db.getSnapshot())).toBeNull();
    db.put(
      'events',
      createEvent({ title: 'Brot backen', at: now + 60, repeat: { every: 1, unit: 'day' } }),
    );
    db.put('events', createEvent({ title: 'Markt in Hohenfurt', at: now + 2 * MINUTES_PER_DAY }));
    expect(nextPiece(db.getSnapshot())).toMatchObject({
      kind: 'event',
      title: 'Markt in Hohenfurt',
      when: 'in 2 Tagen',
      storyId: null,
    });
    db.put(
      'clocks',
      createClock({
        title: 'Die Schmuggler',
        start: now,
        steps: [{ id: newId(), text: 'Das Boot legt ab.', days: 1 } as never],
      }),
    );
    const next = nextPiece(db.getSnapshot())!;
    expect(next).toMatchObject({ kind: 'clock', title: 'Das Boot legt ab.' });
    expect(next.detail).toContain('Die Schmuggler');
    expect(next.day).toBe(Math.floor((now + MINUTES_PER_DAY) / MINUTES_PER_DAY));
  });
});
