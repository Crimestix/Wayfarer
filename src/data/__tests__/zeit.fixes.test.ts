/**
 * Prüfung 27. 11., Bereich „Zeit“: Termine ohne Uhrzeit am heutigen Tag, Zeit zurückstellen,
 * von Hand abgeschlossene Schritte, Meldung beim Losschicken, „ein Körper“ bei getrennter Gruppe,
 * Handwetter je Gegend, Jahre vor dem Kalenderbeginn. Erfundene Welt.
 */
import { describe, expect, it } from 'vitest';
import { linkBody } from '../../features/gruppe/actions';
import { walk } from '../../features/wege/actions';
import { setManualWeather } from '../../features/wetter/actions';
import { readDatePoint } from '../../domain/lifespan';
import { frontOf } from '../../domain/party';
import {
  createClock,
  createEntity,
  createEvent,
  createTimer,
  type Character,
} from '../../domain/schema';
import { dayIndexOf, startOfDay, toTime } from '../../domain/time/calendar';
import { weatherZone, zoneWeather } from '../../domain/weatherZone';
import {
  advanceTime,
  leadGroup,
  sendOff,
  setTime,
  settleStep,
  undoTimeAdvance,
} from '../actions';
import { CampaignDb } from '../db';
import { elarisCampaign } from '../seed';
import { MemoryStore } from '../store';

const HOUR = 60;
const DAY = 24 * HOUR;

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  for (const id of Object.keys(db.getSnapshot().events)) db.remove('events', id);
  for (const entity of Object.values(db.getSnapshot().entities))
    if (entity.kind === 'character')
      db.patch('entities', entity.id, { character: { ...entity.character, active: false } });
  // 14 Uhr am Starttag.
  const now = startOfDay(db.getSnapshot().state.now) + 14 * HOUR;
  db.setState({ now, previousNow: null });
  const town = db.put('entities', createEntity({ kind: 'place', name: 'Graufurt' }));
  const abbey = db.put('entities', createEntity({ kind: 'place', name: 'Kloster Senn' }));
  db.setState({ placeId: town.id });
  const mate = (name: string) =>
    db.put('entities', createEntity({ kind: 'character', name } as never)) as Character;
  const eventLines = (eventId: string) =>
    Object.values(db.getSnapshot().chronicle).filter((entry) => entry.eventId === eventId);
  return { db, now, town, abbey, mate, eventLines };
}

describe('Zeit: Prüfung 27. 11.', () => {
  it('ein Termin ohne Uhrzeit für heute tritt beim nächsten Sprung ein – einmal', async () => {
    const { db, now, eventLines } = await setup();
    const fire = db.put('events', createEvent({ title: 'Feuer im Hafen', at: now }));
    const result = advanceTime(db, now + 12 * HOUR);
    expect(result.occurred.map((o) => o.event.title)).toEqual(['Feuer im Hafen']);
    expect(eventLines(fire.id)).toHaveLength(1);
    expect(db.getSnapshot().events[fire.id]!.done).toBe(true);
    // Zurückgenommen steht er wieder aus …
    expect(undoTimeAdvance(db)).toBe(true);
    expect(eventLines(fire.id)).toHaveLength(0);
    expect(db.getSnapshot().events[fire.id]!.done).toBe(false);
    // … und tritt wieder ein, ohne doppelt zu stehen.
    advanceTime(db, now + HOUR);
    advanceTime(db, now + 2 * HOUR);
    expect(eventLines(fire.id)).toHaveLength(1);
  });

  it('eine Frist ohne Uhrzeit von heute tritt nicht noch einmal ein, wenn sie schon stand', async () => {
    const { db, now, eventLines } = await setup();
    const due = db.put(
      'events',
      createEvent({ title: 'Lösegeld fällig', kind: 'deadline', at: now + DAY }),
    );
    advanceTime(db, now + DAY + HOUR);
    advanceTime(db, now + DAY + 2 * HOUR);
    expect(eventLines(due.id)).toHaveLength(1);
  });

  it('Zeit zurückstellen öffnet wieder, was danach eingetreten war', async () => {
    const { db, now, eventLines } = await setup();
    const due = db.put(
      'events',
      createEvent({ title: 'Lösegeld fällig', kind: 'deadline', at: now + DAY, timed: true }),
    );
    const world = db.put(
      'events',
      createEvent({ title: 'Die Brücke stürzt ein', at: now + DAY, timed: true }),
    );
    const torch = db.put(
      'timers',
      createTimer({ label: 'Fackel', kind: 'light', start: now, end: now + HOUR }),
    );
    const clock = db.put(
      'clocks',
      createClock({
        title: 'Die Aalfischer greifen nach dem Hafen',
        start: now,
        steps: [
          { id: 'a', text: 'Der Hafenmeister verschwindet', days: 1, delay: 0, at: null },
        ].map((step) => ({ skipped: false, needs: '', runId: null, ...step })),
      }),
    );
    advanceTime(db, now + 2 * DAY);
    // Vorher eingetreten: Frist, Ereignis, Fackel, Schritt.
    expect(eventLines(due.id)).toHaveLength(1);
    expect(eventLines(world.id)).toHaveLength(1);
    expect(db.getSnapshot().timers[torch.id]!.done).toBe(true);
    expect(db.getSnapshot().clocks[clock.id]!.steps[0]!.at).not.toBeNull();
    setTime(db, now);
    const data = db.getSnapshot();
    expect(data.state.now).toBe(now);
    expect(eventLines(due.id)).toHaveLength(0);
    expect(eventLines(world.id)).toHaveLength(0);
    expect(data.events[world.id]!.done).toBe(false);
    expect(data.timers[torch.id]!.done).toBe(false);
    expect(data.clocks[clock.id]!.steps[0]!.at).toBeNull();
    advanceTime(db, now + 2 * DAY);
    expect(eventLines(due.id)).toHaveLength(1);
  });

  it('ein von Hand abgeschlossener Schritt bleibt, der Sprung davor ist nicht mehr zurückzunehmen', async () => {
    const { db, now } = await setup();
    const clock = db.put(
      'clocks',
      createClock({
        title: 'Die Aalfischer greifen nach dem Hafen',
        start: now,
        steps: [
          { id: 'a', text: 'Die Aalfischer bestechen den Hafenmeister', days: 3 },
        ].map((step) => ({ delay: 0, at: null, skipped: false, needs: '', runId: null, ...step })),
      }),
    );
    advanceTime(db, now + DAY);
    const undoSettle = settleStep(db, clock.id, false)!;
    expect(db.getSnapshot().state.previousNow).toBeNull();
    expect(undoTimeAdvance(db)).toBe(false);
    expect(db.getSnapshot().clocks[clock.id]!.steps[0]!.at).toBe(now + DAY);
    // Sein eigenes „Rückgängig“ bringt den Sprung wieder.
    undoSettle();
    expect(db.getSnapshot().state.previousNow).toBe(now);
    expect(db.getSnapshot().clocks[clock.id]!.steps[0]!.at).toBeNull();
  });

  it('wer allein losgeht, bekommt erloschene Lichter gemeldet', async () => {
    const { db, now, abbey, mate } = await setup();
    mate('Kael');
    const rhea = mate('Rhea');
    db.put('timers', createTimer({ label: 'Fackel', kind: 'light', start: now, end: now + HOUR }));
    const result = walk(db, abbey.id, 4 * HOUR, '', [rhea.id]);
    expect(result.advance?.expired.map((t) => t.label)).toEqual(['Fackel']);
  });

  it('„ein Körper“ bei getrennter Gruppe stellt die Weltzeit nie zurück', async () => {
    const { db, now, abbey, mate } = await setup();
    const kael = mate('Kael');
    const rhea = mate('Rhea');
    sendOff(db, [rhea.id], abbey.id, 4 * HOUR);
    expect(db.getSnapshot().state.groups.length).toBe(2);
    const group = db.getSnapshot().state.groups.find((g) => g.memberIds.includes(rhea.id))!;
    leadGroup(db, group.id);
    expect(db.getSnapshot().state.now).toBe(now + 4 * HOUR);
    linkBody(db, kael.id, rhea.id, kael.id);
    expect(frontOf(db.getSnapshot())).toBe(now + 4 * HOUR);
    expect(db.getSnapshot().state.now).toBe(now + 4 * HOUR);
  });

  it('von Hand gesetztes Wetter gilt nur in seiner Gegend', async () => {
    const { db, now, town } = await setup();
    const far = db.put('entities', createEntity({ kind: 'place', name: 'Weidenhof' }));
    const day = dayIndexOf(now);
    const here = weatherZone(db.getSnapshot(), town.id);
    const there = weatherZone(db.getSnapshot(), far.id);
    expect(there.climate.id).toBe(here.climate.id);
    setManualWeather(db, here, day, {
      temperature: 4,
      precipitation: 'heavy',
      wind: 'strong',
      fog: false,
      note: 'Sturm',
    });
    expect(zoneWeather(db.getSnapshot(), here, day).manual).toBe(true);
    expect(zoneWeather(db.getSnapshot(), there, day).manual).toBeFalsy();
  });

  it('Jahre vor dem Beginn der Zeitrechnung sind nicht zu lesen – ohne Absturz', async () => {
    const { db } = await setup();
    const cal = db.getSnapshot().campaign.calendar;
    const now = db.getSnapshot().state.now;
    expect(readDatePoint(cal, 'vor 30000 Jahren', now)).toBeNull();
    const early = toTime(cal, { year: 3, month: 0, day: 1, hour: 0, minute: 0 });
    expect(readDatePoint(cal, 'vor 5 Jahren', early)).toBeNull();
    expect(readDatePoint(cal, 'Alter 40', early, { age: true })).toBeNull();
    expect(readDatePoint(cal, 'vor 1 Jahr', early)).not.toBeNull();
  });
});
