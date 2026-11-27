/** Zusammenlegen: Verweise auf den Artikel des anderen führen danach zum Bleibenden. */
import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { createArticle, createArticleOfKind } from '../wiki/actions';
import { linkIndex, linkTargets } from '../wiki/text';
import { mergeEntities } from './merge';

describe('Zusammenlegen mit zwei Artikeln', () => {
  it('Verweise auf den alten Titel laufen nicht ins Leere', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const keep = createArticleOfKind(db, {
      title: 'Orvyndra',
      parentId: null,
      kind: 'family',
      scaffold: false,
    })!;
    const drop = createArticleOfKind(db, {
      title: 'Haus Orvyndra',
      parentId: null,
      kind: 'faction',
      scaffold: false,
    })!;
    const note = createArticle(db, { title: 'Brief', text: 'Gesiegelt von [[Haus Orvyndra]].' })!;
    mergeEntities(db, keep.entity!.id, drop.entity!.id);

    const data = db.getSnapshot();
    expect(data.articles[drop.article.id]).toBeUndefined();
    const text = data.articles[note.id]!.docs[0]!.text;
    const targets = linkTargets(text);
    expect(targets).toHaveLength(1);
    expect(linkIndex(data.articles).resolve(targets[0]!)?.id).toBe(keep.article.id);
  });
});
