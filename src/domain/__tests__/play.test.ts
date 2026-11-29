/**
 * „Als Nächstes“ und die eine Zeile einer zugeklappten Geschichte im Spiel – erfundene Stücke,
 * nur in der Form, die die Rechnung liest.
 */
import { describe, expect, it } from 'vitest';
import { nextUp, playLine, type NextUpSource, type PlayLineSource } from '../play';
import { MINUTES_PER_DAY } from '../time/calendar';

const NOW = 1_000_000;

const source = (over: Partial<NextUpSource> = {}): NextUpSource => ({
  card: { clock: null },
  scenes: [],
  hints: [],
  entries: [],
  ...over,
});

const clock = (paused: boolean, inDays: number, sign = '') => ({
  card: {
    clock: {
      paused,
      next: { at: NOW + inDays * MINUTES_PER_DAY, step: { text: 'Die Brücke fällt', sign } },
    },
  },
});

describe('nextUp', () => {
  it('nimmt zuerst den nächsten Schritt der Uhr – mit Frist und woran man es merkt', () => {
    const up = nextUp(
      source({
        ...clock(false, 3, 'Rauch über dem Pass'),
        scenes: [{ text: 'Ein Bote', encounterId: null }],
      }),
      NOW,
    );
    expect(up).toEqual({
      from: 'clock',
      text: 'In 3 Tagen: Die Brücke fällt',
      sign: 'Rauch über dem Pass',
    });
  });

  it('sagt bei einer angehaltenen Uhr, wovor sie steht', () => {
    expect(nextUp(source(clock(true, 3)), NOW)!.text).toBe('Angehalten vor: Die Brücke fällt');
  });

  it('nimmt ohne offenen Schritt die nächste Szene, auch eine Begegnung ohne Text', () => {
    const done = { card: { clock: { paused: false, next: null } } };
    expect(
      nextUp(source({ ...done, scenes: [{ text: 'Ein Bote wartet', encounterId: null }] }), NOW),
    ).toEqual({ from: 'scene', text: 'Szene: Ein Bote wartet', sign: '' });
    expect(
      nextUp(source({ scenes: [{ text: '', encounterId: 'e1' }] }), NOW, {
        e1: { name: 'Überfall am Steg' },
      })!.text,
    ).toBe('Szene: Überfall am Steg');
    // Eine Begegnung, die es nicht mehr gibt, zählt nicht.
    expect(nextUp(source({ scenes: [{ text: '', encounterId: 'weg' }] }), NOW)).toBeNull();
  });

  it('nimmt sonst einen Hinweis und dann nur einen passenden Einstieg', () => {
    expect(
      nextUp(source({ hints: [{ hint: { text: 'Ein Siegel im Schlamm' } }] }), NOW)!.text,
    ).toBe('Hinweis hier: Ein Siegel im Schlamm');
    expect(
      nextUp(
        source({ entries: [{ entry: { text: 'Der Wirt bittet um Hilfe' }, fits: false }] }),
        NOW,
      ),
    ).toBeNull();
    expect(
      nextUp(
        source({ entries: [{ entry: { text: 'Der Wirt bittet um Hilfe' }, fits: true }] }),
        NOW,
      )!.from,
    ).toBe('entry');
  });

  it('ist leer, wenn nichts dasteht', () => {
    expect(nextUp(source(), NOW)).toBeNull();
  });
});

describe('playLine', () => {
  const line = (over: Partial<PlayLineSource> = {}): PlayLineSource => ({
    where: 'weit weg',
    card: { story: {}, pace: 'running', threads: [] },
    hints: [],
    entries: [],
    threads: [],
    promises: [],
    present: [],
    ...over,
  });

  it('sagt Nähe, Uhr, Bereitliegendes, Fäden, Abmachungen und wer hier ist', () => {
    expect(
      playLine(
        line({
          hints: [1],
          entries: [2],
          threads: [1, 2],
          promises: [1],
          present: [{ name: 'Mira' }, { name: 'Tavik' }],
        }),
      ),
    ).toBe(
      'weit weg · Uhr läuft · 2 Sachen liegen hier bereit · 2 Fäden · 1 Abmachung · Mira, Tavik',
    );
  });

  it('lässt eine Geschichte ohne Uhr ohne Uhr und nennt einen losen Faden als solchen', () => {
    expect(playLine(line({ card: { story: {}, pace: 'none', threads: [] } }))).toBe('weit weg');
    expect(
      playLine(
        line({ where: '', card: { story: null, pace: 'none', threads: [{ state: 'active' }] } }),
      ),
    ).toBe('loser Faden, aktiv');
  });

  it('lässt die Nähe weg, wenn sie schon im Kopf steht', () => {
    expect(playLine(line({ threads: [1] }), { where: false })).toBe('Uhr läuft · 1 Faden');
  });
});
