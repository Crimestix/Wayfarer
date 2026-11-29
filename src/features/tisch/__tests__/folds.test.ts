/**
 * Die Fächer der rechten Spalte: was jede Kopfzeile sagt, welches Fach von selbst offen ist und
 * wie ein Klick wirkt. Dazu ein kurzer Gang durch einen erfundenen Abend.
 */
import { describe, expect, it } from 'vitest';
import { logEntry, moveParty, startSession } from '../../../data/actions';
import { CampaignDb } from '../../../data/db';
import { elarisCampaign } from '../../../data/seed';
import { MemoryStore } from '../../../data/store';
import { planJourney } from '../../../domain/journey';
import { createEntity, type Place } from '../../../domain/schema';
import { patchPrep, setStartDone } from '../../abend/actions';
import { newStory, patchStory, setInPlay } from '../../faeden/actions';
import { startJourney } from '../../reise/actions';
import {
  defaultFold,
  foldAfterStart,
  foldInput,
  foldLines,
  hereMode,
  shownFold,
  toggleFold,
  type FoldInput,
  type FoldKey,
} from '../folds';

const input = (over: Partial<FoldInput> = {}): FoldInput => ({
  play: { count: 0, lead: null, next: null },
  here: null,
  hereMode: 'none',
  evening: { blank: true, started: false, line: '' },
  agenda: { count: 0, overdue: 0, first: null },
  log: { count: 0, session: null },
  ...over,
});

const lineOf = (heads: ReturnType<typeof foldLines>, key: FoldKey) =>
  heads.find((head) => head.key === key)!;

describe('Kopfzeilen der Fächer', () => {
  it('stehen in fester Reihenfolge und sagen leer, was fehlt', () => {
    const heads = foldLines(input());
    expect(heads.map((head) => head.label)).toEqual([
      'Im Spiel',
      'Hier',
      'Dieser Abend',
      'Sonst noch',
      'Verlauf',
    ]);
    expect(heads.map((head) => head.line)).toEqual([
      'noch keine Geschichte im Spiel',
      'kein Ort',
      'noch nichts vorbereitet',
      'nichts in den nächsten 7 Tagen',
      'noch nichts festgehalten',
    ]);
    expect(heads.every((head) => head.count === null)).toBe(true);
  });

  it('nennen die erste Geschichte mit „Als Nächstes“, Ort, Abend, Überfälliges und Verlauf', () => {
    const heads = foldLines(
      input({
        play: { count: 3, lead: 'Die stumme Glocke', next: 'In 2 Tagen: Der Turm fällt' },
        here: { name: 'Kesselbrück', lines: ['3 Personen hier', '2 Szenen'] },
        hereMode: 'place',
        evening: { blank: false, started: false, line: 'Einstieg · 2 Szenen' },
        agenda: { count: 4, overdue: 1, first: 'Zoll fällig' },
        log: { count: 12, session: 7 },
      }),
    );
    expect(lineOf(heads, 'play')).toMatchObject({
      line: 'Die stumme Glocke: In 2 Tagen: Der Turm fällt',
      count: 3,
    });
    expect(lineOf(heads, 'here').line).toBe('3 Personen hier · 2 Szenen');
    expect(lineOf(heads, 'evening').line).toBe('Einstieg · 2 Szenen');
    expect(lineOf(heads, 'agenda')).toMatchObject({
      line: '1 überfällig · Zoll fällig',
      count: 4,
      overdue: true,
    });
    expect(lineOf(heads, 'log')).toMatchObject({ line: '12 Einträge in Session 7', count: 12 });
  });

  it('sagen nur „auf der Bühne“, wenn der Ort dort groß steht – und unterwegs, dass kein Ort da ist', () => {
    const here = { name: 'Kesselbrück', lines: ['3 Personen hier'] };
    expect(lineOf(foldLines(input({ here, hereMode: 'stage' })), 'here').line).toBe(
      'steht auf der Bühne',
    );
    // Auch wenn noch ein Ort mitkäme: unterwegs ist die Gruppe an keinem.
    expect(lineOf(foldLines(input({ here, hereMode: 'journey' })), 'here').line).toBe(
      'unterwegs, an keinem Ort',
    );
  });

  it('„Hier“ zeigt den Ort nur, wenn er nicht auf der Bühne steht und keine Reise läuft', () => {
    expect(hereMode({ placeId: 'p', journey: false }, 'place')).toBe('stage');
    expect(hereMode({ placeId: 'p', journey: false }, 'hex')).toBe('place');
    expect(hereMode({ placeId: 'p', journey: true }, 'hex')).toBe('journey');
    expect(hereMode({ placeId: 'p', journey: true }, 'place')).toBe('journey');
    expect(hereMode({ placeId: null, journey: false }, 'net')).toBe('none');
  });
});

describe('Welches Fach offen ist', () => {
  it('von selbst: Im Spiel › Dieser Abend › Hier › Verlauf', () => {
    const here = { name: 'Kesselbrück', lines: [] };
    expect(defaultFold(input({ play: { count: 1, lead: 'A', next: null } }))).toBe('play');
    expect(
      defaultFold(input({ evening: { blank: false, started: false, line: 'Einstieg' } })),
    ).toBe('evening');
    expect(defaultFold(input({ here, hereMode: 'place' }))).toBe('here');
    // Steht der Ort auf der Bühne, sagte das Fach „Hier“ nur das; unterwegs ist da kein Ort.
    expect(defaultFold(input({ here, hereMode: 'stage' }))).toBe('log');
    expect(defaultFold(input({ here, hereMode: 'journey' }))).toBe('log');
    expect(defaultFold(input())).toBe('log');
  });

  it('ist der Einstieg gespielt, klappt „Dieser Abend“ zu', () => {
    const evening = { blank: false, started: true, line: 'Einstieg gespielt' };
    expect(defaultFold(input({ evening }))).toBe('log');
    expect(foldAfterStart('evening')).toBeUndefined();
    expect(foldAfterStart(undefined)).toBeUndefined();
    expect(foldAfterStart('agenda')).toBe('agenda');
    expect(foldAfterStart(null)).toBeNull();
  });

  it('ein Kampf: sein Logbuch steht oben und ist von selbst offen – endet er, gilt wieder die Vorgabe', () => {
    const fight = { round: 3, fallen: 2, steps: 9 };
    const heads = foldLines(input({ fight }));
    expect(heads[0]).toMatchObject({ key: 'fight', label: 'Kampf', line: 'Runde 3 · 2 gefallen' });
    expect(
      lineOf(foldLines(input({ fight: { round: 0, fallen: 0, steps: 0 } })), 'fight').line,
    ).toBe('Initiative wird festgelegt');
    expect(defaultFold(input({ fight, play: { count: 1, lead: 'A', next: null } }))).toBe('fight');
    expect(shownFold(undefined, input({ fight }))).toBe('fight');
    expect(shownFold('log', input({ fight }))).toBe('log');
    expect(shownFold('fight', input())).toBe('log');
    expect(shownFold(null, input())).toBeNull();
  });

  it('höchstens eines; ein Klick auf das offene schließt es', () => {
    expect(toggleFold(null, 'here')).toBe('here');
    expect(toggleFold('play', 'here')).toBe('here');
    expect(toggleFold('here', 'here')).toBeNull();
  });
});

describe('Eingaben aus dem Spielstand', () => {
  it('zählt, was die Fächer zeigen', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const data = () => db.getSnapshot();
    const city = db.put(
      'entities',
      createEntity({ kind: 'place', name: 'Kesselbrück', place: {} }),
    ) as Place;
    moveParty(db, city.id);
    let got = foldInput(data(), 'place');
    expect(got.play.count).toBe(0);
    expect(got.here?.name).toBe('Kesselbrück');
    expect(got.evening.blank).toBe(true);

    const story = newStory(db, { inPlay: false });
    patchStory(db, story.id, { title: 'Die stumme Glocke' });
    setInPlay(db, `story:${story.id}`, true);
    startSession(db);
    logEntry(db, { text: 'Die Glocke schweigt.' });
    got = foldInput(data(), 'stage');
    expect(got.play).toMatchObject({ count: 1, lead: 'Die stumme Glocke' });
    expect(got.log.count).toBe(1);
    expect(got.log.session).not.toBeNull();
    expect(defaultFold(got)).toBe('play');
  });
});

describe('Unterwegs und Abend aus dem Spielstand', () => {
  it('unterwegs zeigt „Hier“ den Ort nicht, von dem die Gruppe aufbrach', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const data = () => db.getSnapshot();
    const place = (name: string) =>
      db.put('entities', createEntity({ kind: 'place', name, place: {} })) as Place;
    const from = place('Kesselbrück');
    const to = place('Nachtzinne');
    moveParty(db, from.id);
    db.put(
      'entities',
      createEntity({ kind: 'person', name: 'Brann', person: { placeId: from.id } }),
    );
    startJourney(db, { toId: to.id, plan: planJourney(data(), from.id, to.id)!, minutes: 240 });
    // Der Ort der Gruppe ist noch der Abreiseort – sie ist aber unterwegs.
    expect(data().state.placeId).toBe(from.id);
    const got = foldInput(data(), hereMode({ placeId: from.id, journey: true }, 'hex'));
    expect(got.here).toBeNull();
    expect(lineOf(foldLines(got), 'here').line).toBe('unterwegs, an keinem Ort');
    expect(defaultFold(got)).toBe('log');
  });

  it('ist der Einstieg gespielt, öffnet sich „Dieser Abend“ nicht mehr von selbst', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const data = () => db.getSnapshot();
    patchPrep(db, { start: 'Die Glocke schlägt dreizehn.' });
    let got = foldInput(data(), 'none');
    expect(got.evening).toMatchObject({ blank: false, started: false });
    expect(defaultFold(got)).toBe('evening');
    setStartDone(db, true);
    got = foldInput(data(), 'none');
    expect(got.evening).toMatchObject({ blank: false, started: true });
    expect(defaultFold(got)).toBe('log');
  });
});
