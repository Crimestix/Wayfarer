/**
 * Die Fächer der rechten Spalte: was jede Kopfzeile sagt, welches Fach von selbst offen ist und
 * wie ein Klick wirkt. Dazu ein kurzer Gang durch einen erfundenen Abend.
 */
import { describe, expect, it } from 'vitest';
import { logEntry, moveParty, startSession } from '../../../data/actions';
import { CampaignDb } from '../../../data/db';
import { elarisCampaign } from '../../../data/seed';
import { MemoryStore } from '../../../data/store';
import { createEntity, type Place } from '../../../domain/schema';
import { newStory, patchStory, setInPlay } from '../../faeden/actions';
import {
  defaultFold,
  foldInput,
  foldLines,
  toggleFold,
  type FoldInput,
  type FoldKey,
} from '../folds';

const input = (over: Partial<FoldInput> = {}): FoldInput => ({
  play: { count: 0, lead: null, next: null },
  here: null,
  placeOnStage: false,
  journey: false,
  evening: { blank: true, line: '' },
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
        evening: { blank: false, line: 'Einstieg · 2 Szenen' },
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
    expect(lineOf(foldLines(input({ here, placeOnStage: true })), 'here').line).toBe(
      'steht auf der Bühne',
    );
    expect(lineOf(foldLines(input({ journey: true })), 'here').line).toBe(
      'unterwegs, an keinem Ort',
    );
  });
});

describe('Welches Fach offen ist', () => {
  it('von selbst: Im Spiel › Dieser Abend › Hier › Verlauf', () => {
    const here = { name: 'Kesselbrück', lines: [] };
    expect(defaultFold(input({ play: { count: 1, lead: 'A', next: null } }))).toBe('play');
    expect(defaultFold(input({ evening: { blank: false, line: 'Einstieg' } }))).toBe('evening');
    expect(defaultFold(input({ here }))).toBe('here');
    // Steht der Ort auf der Bühne, sagte das Fach „Hier“ nur das.
    expect(defaultFold(input({ here, placeOnStage: true }))).toBe('log');
    expect(defaultFold(input())).toBe('log');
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
    let got = foldInput(data(), { placeOnStage: false, journey: false });
    expect(got.play.count).toBe(0);
    expect(got.here?.name).toBe('Kesselbrück');
    expect(got.evening.blank).toBe(true);

    const story = newStory(db, { inPlay: false });
    patchStory(db, story.id, { title: 'Die stumme Glocke' });
    setInPlay(db, `story:${story.id}`, true);
    startSession(db);
    logEntry(db, { text: 'Die Glocke schweigt.' });
    got = foldInput(data(), { placeOnStage: true, journey: false });
    expect(got.play).toMatchObject({ count: 1, lead: 'Die stumme Glocke' });
    expect(got.log.count).toBe(1);
    expect(got.log.session).not.toBeNull();
    expect(defaultFold(got)).toBe('play');
  });
});
