import { describe, expect, it } from 'vitest';
import { ArticleSchema, type Article, type CampaignData } from '../../domain/schema';
import { articleTree } from '../wiki/model';
import {
  draftSlot,
  dropPlacement,
  dropZone,
  filteredNodes,
  placeBeside,
  rollStep,
  treeKeyAction,
  visibleRows,
} from './tree';

const page = (id: string, parentId: string | null, order: string): Article =>
  ArticleSchema.parse({ id, title: id, parentId, order, created: '', updated: '' });

// a ─ a1 ─ a1x
//   └ a2
// b
const articles: CampaignData['articles'] = Object.fromEntries(
  [
    page('a', null, 'a'),
    page('a1', 'a', 'a'),
    page('a1x', 'a1', 'a'),
    page('a2', 'a', 'b'),
    page('b', null, 'b'),
  ].map((a) => [a.id, a]),
);
const roots = articleTree(articles).roots;

describe('visibleRows', () => {
  it('zeigt nur Aufgeklapptes', () => {
    expect(visibleRows(roots, new Set()).map((r) => r.id)).toEqual(['a', 'b']);
    const rows = visibleRows(roots, new Set(['a']));
    expect(rows.map((r) => r.id)).toEqual(['a', 'a1', 'a2', 'b']);
    expect(rows[1]).toMatchObject({ depth: 1, parentId: 'a', hasChildren: true, expanded: false });
  });
});

describe('Ziehen', () => {
  const rows = visibleRows(roots, new Set(['a']));
  it('teilt die Zeile in davor, hinein, danach', () => {
    expect(dropZone(0.1)).toBe('before');
    expect(dropZone(0.5)).toBe('inside');
    expect(dropZone(0.9)).toBe('after');
  });
  it('rechnet das Ziel', () => {
    expect(dropPlacement(articles, rows, 'b', 'a1', 'before')).toEqual({
      parentId: 'a',
      beforeId: 'a1',
    });
    expect(dropPlacement(articles, rows, 'b', 'a1', 'after')).toEqual({
      parentId: 'a',
      beforeId: 'a2',
    });
    expect(dropPlacement(articles, rows, 'b', 'a2', 'after')).toEqual({
      parentId: 'a',
      beforeId: null,
    });
    expect(dropPlacement(articles, rows, 'b', 'a1', 'inside')).toEqual({
      parentId: 'a1',
      beforeId: null,
    });
    // Hinter einer aufgeklappten Seite: ihre erste Unterseite.
    expect(dropPlacement(articles, rows, 'b', 'a', 'after')).toEqual({
      parentId: 'a',
      beforeId: 'a1',
    });
  });
  it('nie auf sich selbst oder in den eigenen Unterbaum', () => {
    expect(dropPlacement(articles, rows, 'a', 'a', 'inside')).toBeNull();
    expect(dropPlacement(articles, rows, 'a', 'a1', 'inside')).toBeNull();
    expect(dropPlacement(articles, rows, 'a', 'a2', 'before')).toBeNull();
  });
});

describe('Neue Seite im Baum', () => {
  const rows = visibleRows(roots, new Set(['a']));
  it('daneben: hinter der Zeile auf ihrer Ebene', () => {
    expect(placeBeside(rows, 'a1')).toEqual({ parentId: 'a', beforeId: 'a2' });
    expect(placeBeside(rows, 'a')).toEqual({ parentId: null, beforeId: 'b' });
    expect(placeBeside(rows, 'b')).toEqual({ parentId: null, beforeId: null });
  });
  it('die Zeile zum Tippen steht an der richtigen Stelle', () => {
    expect(draftSlot(rows, { parentId: 'a', beforeId: null })).toEqual({ index: 3, depth: 1 });
    expect(draftSlot(rows, { parentId: null, beforeId: 'b' })).toEqual({ index: 3, depth: 0 });
    expect(draftSlot(rows, { parentId: null, beforeId: null })).toEqual({ index: 4, depth: 0 });
    expect(draftSlot(rows, { parentId: 'b', beforeId: null })).toEqual({ index: 4, depth: 1 });
  });
});

describe('Tastatur', () => {
  const rows = visibleRows(roots, new Set(['a']));
  it('wandert und klappt', () => {
    expect(treeKeyAction(rows, 'a', 'ArrowDown')).toEqual({ type: 'focus', id: 'a1' });
    expect(treeKeyAction(rows, 'a1', 'ArrowUp')).toEqual({ type: 'focus', id: 'a' });
    expect(treeKeyAction(rows, 'b', 'ArrowDown')).toEqual({ type: 'focus', id: 'b' });
    expect(treeKeyAction(rows, 'a1', 'ArrowRight')).toEqual({
      type: 'expand',
      id: 'a1',
      open: true,
    });
    expect(treeKeyAction(rows, 'a', 'ArrowRight')).toEqual({ type: 'focus', id: 'a1' });
    expect(treeKeyAction(rows, 'a', 'ArrowLeft')).toEqual({ type: 'expand', id: 'a', open: false });
    expect(treeKeyAction(rows, 'a2', 'ArrowLeft')).toEqual({ type: 'focus', id: 'a' });
    expect(treeKeyAction(rows, 'a2', 'Enter')).toEqual({ type: 'open', id: 'a2' });
    expect(treeKeyAction(rows, 'a2', 'F2')).toEqual({ type: 'rename', id: 'a2' });
    expect(treeKeyAction(rows, 'a2', 'Delete')).toEqual({ type: 'delete', id: 'a2' });
    expect(treeKeyAction(rows, 'a2', 'Backspace')).toEqual({ type: 'delete', id: 'a2' });
    expect(treeKeyAction(rows, 'a2', 'x')).toBeNull();
  });
});

describe('Rollen beim Ziehen', () => {
  it('rollt nur am Rand, näher am Rand schneller', () => {
    expect(rollStep(300, 100, 700)).toBe(0);
    expect(rollStep(102, 100, 700)).toBeLessThan(0);
    expect(rollStep(698, 100, 700)).toBeGreaterThan(rollStep(670, 100, 700));
    expect(rollStep(102, 100, 150)).toBe(0);
  });
});

describe('Filter', () => {
  it('behält den Weg zu den Treffern', () => {
    const kept = filteredNodes(roots, new Set(['a1x']));
    expect(kept.map((n) => n.article.id)).toEqual(['a']);
    expect(kept[0]!.children.map((n) => n.article.id)).toEqual(['a1']);
    expect(kept[0]!.children[0]!.children.map((n) => n.article.id)).toEqual(['a1x']);
  });
});
