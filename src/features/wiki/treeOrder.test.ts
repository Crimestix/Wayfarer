import { describe, expect, it } from 'vitest';
import { ArticleSchema, type Article, type CampaignData } from '../../domain/schema';
import { evenKeys, keyBetween, placePlan, siblingsOf } from './treeOrder';

const page = (id: string, parentId: string | null, order: string, title = id): Article =>
  ArticleSchema.parse({ id, title, parentId, order, created: '', updated: '' });

const pages = (...list: Article[]): CampaignData['articles'] =>
  Object.fromEntries(list.map((a) => [a.id, a]));

describe('keyBetween', () => {
  it('liegt echt zwischen den Nachbarn', () => {
    for (const [low, high] of [
      ['', null],
      ['', 'V'],
      ['V', null],
      ['a', 'b'],
      ['V', 'VV'],
      ['a0', 'a1'],
      ['', '!'],
      ['abc', 'abd'],
    ] as const) {
      const key = keyBetween(low, high);
      expect(key, `${low}|${high}`).not.toBeNull();
      expect(low < key!).toBe(true);
      if (high !== null) expect(key! < high).toBe(true);
    }
  });
  it('gibt bei gleichen Schlüsseln auf', () => {
    expect(keyBetween('a', 'a')).toBeNull();
    expect(keyBetween('b', 'a')).toBeNull();
  });
  it('bleibt kurz, wenn man immer wieder davor einfügt', () => {
    let high = 'V';
    for (let i = 0; i < 30; i += 1) {
      const key = keyBetween('', high)!;
      expect(key < high).toBe(true);
      high = key;
    }
    expect(high.length).toBeLessThan(40);
  });
});

describe('evenKeys', () => {
  it('sortiert als Text in der richtigen Reihe', () => {
    const keys = evenKeys(12);
    expect([...keys].sort()).toEqual(keys);
  });
});

describe('placePlan', () => {
  const articles = pages(
    page('a', null, 'a'),
    page('b', null, 'b'),
    page('c', null, 'c'),
    page('a1', 'a', 'a'),
    page('a2', 'a', 'b'),
  );
  it('setzt eine Seite vor eine andere', () => {
    const plan = placePlan(articles, 'c', { parentId: null, beforeId: 'a' })!;
    expect(plan).toHaveLength(1);
    const next = { ...articles, c: { ...articles.c!, order: plan[0]!.order } };
    expect(siblingsOf(next, null).map((a) => a.id)).toEqual(['c', 'a', 'b']);
  });
  it('legt hinein ans Ende', () => {
    const plan = placePlan(articles, 'b', { parentId: 'a', beforeId: null })!;
    expect(plan[0]).toMatchObject({ id: 'b', parentId: 'a' });
    expect(plan[0]!.order > 'b').toBe(true);
  });
  it('nie in sich selbst oder den eigenen Unterbaum', () => {
    expect(placePlan(articles, 'a', { parentId: 'a', beforeId: null })).toBeNull();
    expect(placePlan(articles, 'a', { parentId: 'a1', beforeId: null })).toBeNull();
  });
  it('tut nichts, wenn sie schon dort steht', () => {
    expect(placePlan(articles, 'b', { parentId: null, beforeId: 'c' })).toEqual([]);
    expect(placePlan(articles, 'c', { parentId: null, beforeId: null })).toEqual([]);
  });
  it('nummeriert die Reihe neu, wenn Schlüssel gleich sind', () => {
    const same = pages(
      page('x', null, 'V', 'Alpha'),
      page('y', null, 'V', 'Beta'),
      page('z', null, 'V', 'Gamma'),
    );
    const plan = placePlan(same, 'z', { parentId: null, beforeId: 'y' })!;
    const next = { ...same };
    for (const w of plan) next[w.id] = { ...next[w.id]!, order: w.order, parentId: w.parentId };
    expect(siblingsOf(next, null).map((a) => a.id)).toEqual(['x', 'z', 'y']);
  });
});
