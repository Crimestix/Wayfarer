import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { ArticleSchema, createEntity, type Article } from '../../domain/schema';
import { dropPlacement, visibleRows } from '../vorbereiten/tree';
import {
  createArticle,
  createArticleAt,
  createTemplateAt,
  deleteArticle,
  placeArticle,
  renameArticle,
} from './actions';
import {
  copiedPages,
  noteRecent,
  templateChoices,
  templateTree,
  withBlankFacts,
} from './templates';
import { placePlan, siblingsOf } from './treeOrder';

const article = (id: string, extra: Partial<Article> = {}): Article =>
  ArticleSchema.parse({ id, created: '', updated: '', title: id, ...extra });

const pageWith = (text: string) => [
  { id: 'd1', title: '', kind: 'page' as const, hidden: false, text, nodes: [], mapId: null },
];

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const template = createTemplateAt(db, 'Siedlung', { parentId: null, beforeId: null })!.article;
  const text =
    '> [!steckbrief]\n> Einwohner: \n> Herrscher: \n\n## Geschichte\n\nWas hier geschah.\n';
  db.put('articles', { ...template, docs: [{ ...template.docs[0]!, text }], icon: 'castle' });
  return { db, templateId: template.id, text };
}

describe('withBlankFacts', () => {
  it('leert die Werte des Steckbriefs und lässt den Text stehen', () => {
    const text = '> [!steckbrief]\n> Einwohner: 300\n> Herrscher: [[Jemand]]\n\nDer Text bleibt.\n';
    expect(withBlankFacts(text)).toBe(
      '> [!steckbrief]\n> Einwohner: \n> Herrscher: \n\nDer Text bleibt.\n',
    );
    expect(withBlankFacts('Nur Text.')).toBe('Nur Text.');
  });
});

describe('templateTree und templateChoices', () => {
  const articles = {
    a: article('a', { title: 'Stadt', template: true, order: 'b' }),
    b: article('b', { title: 'Dorf', template: true, order: 'a' }),
    c: article('c', { title: 'Viertel', template: true, parentId: 'a' }),
    p: article('p', { title: 'Gewöhnlich' }),
    // Eine Vorlage unter einer gewöhnlichen Seite steht ganz oben bei den Vorlagen.
    d: article('d', { title: 'Hafen', template: true, parentId: 'p', order: 'c' }),
  };
  it('baut nur aus Vorlagen einen Baum', () => {
    const roots = templateTree(articles);
    expect(roots.map((n) => n.article.id)).toEqual(['b', 'a', 'd']);
    expect(roots[1]!.children.map((n) => n.article.id)).toEqual(['c']);
  });
  it('zuletzt benutzte zuerst, Tippen filtert', () => {
    expect(templateChoices(articles).map((a) => a.title)).toEqual([
      'Dorf',
      'Stadt',
      'Viertel',
      'Hafen',
    ]);
    expect(templateChoices(articles, '', ['d', 'x', 'p']).map((a) => a.id)).toEqual([
      'd',
      'b',
      'a',
      'c',
    ]);
    expect(templateChoices(articles, 'st').map((a) => a.title)).toEqual(['Stadt']);
    expect(noteRecent(['a', 'b'], 'b')).toEqual(['b', 'a']);
  });
});

describe('copiedPages', () => {
  it('kopiert die Textseiten mit neuen Kennungen, Karten bleiben', () => {
    let n = 0;
    const source = article('s', {
      docs: [
        ...pageWith('> [!steckbrief]\n> Art: Ort\n'),
        {
          id: 'm',
          title: 'Karte',
          kind: 'map' as const,
          hidden: false,
          text: '',
          nodes: [],
          mapId: 'k',
        },
        {
          id: 'd2',
          title: 'Geheim',
          kind: 'page',
          hidden: true,
          text: 'Zweite',
          nodes: [],
          mapId: null,
        },
      ],
    });
    const docs = copiedPages({ s: source }, source, { makeId: () => `n${++n}`, blankFacts: true });
    expect(docs.map((d) => [d.id, d.title, d.hidden, d.text])).toEqual([
      ['n1', '', false, '> [!steckbrief]\n> Art: \n'],
      ['n2', 'Geheim', true, 'Zweite'],
    ]);
  });
});

describe('Vorlagen im Baum', () => {
  it('Vorlagen und Seiten sortieren je in ihrem Bereich, nie hinüber', () => {
    const articles = {
      a: article('a', { order: 'a' }),
      b: article('b', { order: 'b' }),
      t: article('t', { template: true, order: 'a' }),
      u: article('u', { template: true, order: 'b' }),
    };
    expect(siblingsOf(articles, null).map((x) => x.id)).toEqual(['a', 'b']);
    expect(siblingsOf(articles, null, true).map((x) => x.id)).toEqual(['t', 'u']);
    expect(placePlan(articles, 'u', { parentId: null, beforeId: 't' })).toEqual([
      { id: 'u', parentId: null, order: expect.any(String) },
    ]);
    expect(placePlan(articles, 'u', { parentId: 'a', beforeId: null })).toBeNull();
    expect(placePlan(articles, 'a', { parentId: 't', beforeId: null })).toBeNull();
    const rows = visibleRows(
      templateTree(articles).map((node) => node),
      new Set(),
    );
    expect(dropPlacement(articles, rows, 'u', 't', 'before')).toEqual({
      parentId: null,
      beforeId: 't',
    });
    expect(dropPlacement(articles, rows, 'a', 't', 'inside')).toBeNull();
  });
});

describe('createTemplateAt und createArticleAt aus einer Vorlage', () => {
  it('eine neue Seite bekommt Text und Symbol der Vorlage, nie die Eigenschaft Vorlage', async () => {
    const { db, templateId, text } = await setup();
    const made = createArticleAt(
      db,
      'Neue Stadt',
      { parentId: null, beforeId: null },
      { from: templateId },
    )!;
    const page = db.getSnapshot().articles[made.article.id]!;
    expect(page.template).toBe(false);
    expect(page.icon).toBe('castle');
    expect(page.docs[0]!.text).toBe(text);
    expect(page.docs[0]!.id).not.toBe(db.getSnapshot().articles[templateId]!.docs[0]!.id);
    // Noch nichts geschrieben: Rückgängig nimmt sie ganz weg.
    made.undo();
    expect(db.getSnapshot().articles[made.article.id]).toBeUndefined();
    expect(db.getSnapshot().articles[templateId]).toBeDefined();
  });
  it('eine Vorlage wird nie ein Eintrag der Welt und nimmt keinen Namen weg', async () => {
    const { db } = await setup();
    const entity = db.put('entities', createEntity({ kind: 'place', name: 'Festung' }));
    const made = createTemplateAt(db, 'Festung', { parentId: null, beforeId: null })!;
    const data = db.getSnapshot();
    expect(data.articles[made.article.id]!.template).toBe(true);
    expect(data.entities[entity.id]!.lk).toBeNull();
    // Eine Seite gleichen Namens verbindet weiter den Eintrag.
    const page = createArticleAt(db, 'Festung', { parentId: null, beforeId: null })!;
    expect(db.getSnapshot().entities[entity.id]!.lk?.resourceId).toBe(page.article.id);
  });
  it('„Als Vorlage merken“: Kopie mit leeren Werten, die Seite bleibt', async () => {
    const { db } = await setup();
    const page = createArticle(db, {
      title: 'Eine Burg',
      text: '> [!steckbrief]\n> Herrscher: Jemand\n\nAlter Text.\n',
    })!;
    const made = createTemplateAt(
      db,
      'Burg',
      { parentId: null, beforeId: null },
      { from: page.id },
    )!;
    const data = db.getSnapshot();
    expect(data.articles[made.article.id]!.docs[0]!.text).toBe(
      '> [!steckbrief]\n> Herrscher: \n\nAlter Text.\n',
    );
    expect(data.articles[page.id]!.docs[0]!.text).toContain('Herrscher: Jemand');
    expect(siblingsOf(data.articles, null, true).map((a) => a.title)).toEqual(['Siedlung', 'Burg']);
    made.undo();
    expect(db.getSnapshot().articles[made.article.id]).toBeUndefined();
  });
  it('Unterseiten einer Vorlage, umbenennen, ziehen und Papierkorb bleiben bei den Vorlagen', async () => {
    const { db, templateId } = await setup();
    const child = createTemplateAt(db, 'Viertel', { parentId: templateId, beforeId: null })!;
    expect(db.getSnapshot().articles[child.article.id]!.parentId).toBe(templateId);
    expect(renameArticle(db, child.article.id, 'Stadtviertel')).toEqual({ relinked: 0 });
    const other = createTemplateAt(db, 'Hof', { parentId: null, beforeId: null })!;
    expect(
      placeArticle(db, other.article.id, { parentId: null, beforeId: templateId }),
    ).not.toBeNull();
    expect(siblingsOf(db.getSnapshot().articles, null, true).map((a) => a.title)).toEqual([
      'Hof',
      'Siedlung',
    ]);
    const undo = deleteArticle(db, templateId)!;
    expect(siblingsOf(db.getSnapshot().articles, null, true).map((a) => a.title)).toEqual([
      'Hof',
      'Stadtviertel',
    ]);
    undo();
    expect(db.getSnapshot().articles[child.article.id]!.parentId).toBe(templateId);
  });
});
