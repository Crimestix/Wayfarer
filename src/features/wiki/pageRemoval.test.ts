/** Eine gelöschte Seite bleibt als Fassung; Umbenennen zieht auch die Regeln des Tisches nach. */
import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { versionsOf } from '../../domain/versions';
import {
  addPage,
  createArticle,
  removePage,
  renameArticle,
  restoreVersion,
  savePageText,
} from './actions';

async function setup() {
  return CampaignDb.create(new MemoryStore(), elarisCampaign());
}

describe('Seite löschen', () => {
  it('legt den Wortlaut als Fassung ab, von der sich die Seite zurückholen lässt', async () => {
    const db = await setup();
    const article = createArticle(db, { title: 'Hohenfurt', text: 'Ein Dorf.' })!;
    const pageId = addPage(db, article.id, 'Geschichte')!;
    savePageText(db, article.id, pageId, 'Gegründet von Fährleuten.');
    removePage(db, article.id, pageId);
    expect(db.getSnapshot().articles[article.id]!.docs.some((d) => d.id === pageId)).toBe(false);

    const kept = versionsOf(db.getSnapshot(), article.id).find((v) => v.docId === pageId);
    expect(kept?.text).toBe('Gegründet von Fährleuten.');
    const done = restoreVersion(db, kept!.id)!;
    const back = db.getSnapshot().articles[article.id]!.docs.find((d) => d.id === pageId);
    expect(back?.text).toBe('Gegründet von Fährleuten.');
    done.undo();
    expect(db.getSnapshot().articles[article.id]!.docs.some((d) => d.id === pageId)).toBe(false);
  });
});

describe('Umbenennen', () => {
  it('zieht die Verweise in den Regeln des Tisches mit', async () => {
    const db = await setup();
    const inn = createArticle(db, { title: 'Gasthaus Krug' })!;
    db.setCampaign({ tableRules: 'Rasten nur an sicheren Orten, siehe [[Gasthaus Krug]].' });
    renameArticle(db, inn.id, 'Zum Goldenen Krug');
    expect(db.getSnapshot().campaign.tableRules).toBe(
      'Rasten nur an sicheren Orten, siehe [[Zum Goldenen Krug]].',
    );
  });
});
