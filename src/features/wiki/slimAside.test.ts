import { describe, expect, it } from 'vitest';
import type { ArticleNode } from '../legendkeeper/model';
import { slimAside } from './text';

const box = (children: ArticleNode[]): ArticleNode => ({ type: 'infobox', beside: true, children });
const image: ArticleNode = {
  type: 'image',
  url: 'wfmedia://haus.webp',
  alt: 'Properties',
  caption: 'Properties',
};
const facts: ArticleNode = {
  type: 'facts',
  title: 'Properties',
  rows: [{ key: 'Sitz', value: [{ type: 'text', text: 'Duskhafen' }] }],
};

describe('Steckbrief in Vorbereiten', () => {
  it('zeigt das Bild nicht noch einmal, wenn die Seite eines hat – Felder bleiben', () => {
    const out = slimAside([box([image, facts])], { picture: true });
    expect(out).toEqual([box([{ ...facts, title: undefined }])]);
  });

  it('behält das Bild ohne eigenes Bild der Seite, ohne den englischen Vorgabenamen', () => {
    const out = slimAside([box([image])], { picture: false });
    expect(out).toEqual([box([{ type: 'image', url: 'wfmedia://haus.webp', alt: '' }])]);
  });

  it('lässt einen Steckbrief weg, der nur noch das Bild hatte', () => {
    expect(slimAside([box([image])], { picture: true })).toEqual([]);
    const titled: ArticleNode = { type: 'group', title: 'PROPERTIES', children: [] };
    expect(slimAside([box([titled])], { picture: false })).toEqual([]);
  });

  it('eigene Überschriften des Spielleiters bleiben', () => {
    const own: ArticleNode = { type: 'facts', title: 'Wappen', rows: [] };
    expect(slimAside([box([own])], { picture: true })).toEqual([box([own])]);
  });
});
