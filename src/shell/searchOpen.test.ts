import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../data/db';
import { elarisCampaign } from '../data/seed';
import { MemoryStore } from '../data/store';
import { createEntity, createStory } from '../domain/schema';
import { createArticle } from '../features/wiki/actions';
import { closeSheet, openSheet, sheetFull, sheetStack, storySheetKey } from '../ui/sideSheet';
import { searchWorld } from './search';
import { searchOpens } from './searchOpen';

/** Eine erfundene Gegend: eine Sage ohne Eintrag, ein Turm, eine Geschichte. */
async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const tower = db.put('entities', createEntity({ kind: 'place', name: 'Nebelturm Ostwacht' }));
  const story = db.put('stories', createStory({ title: 'Die Glocke von Ostwacht' }));
  const article = createArticle(db, {
    title: 'Die Sage vom Glockengießer',
    text: 'Einst goss ein Meister die Glocke, die bei Nebel von selbst läutet.',
  })!;
  return { db, tower, story, article };
}

describe('Nachsehen aus der Suche (Vision 5.3)', () => {
  it('öffnet am Spieltisch einen Artikel über dem Tisch – die Adresse bleibt „/“', async () => {
    const { db, article } = await setup();
    const hit = searchWorld(db.getSnapshot(), 'Glockengießer').find(
      (entry) => entry.key === `article:${article.id}`,
    );
    expect(hit?.articleId).toBe(article.id);
    expect(searchOpens(hit!, '/')).toEqual({ type: 'article', id: article.id });
    // Auch über ein Wort aus dem Text.
    const inText = searchWorld(db.getSnapshot(), 'läutet').find((entry) => entry.inText);
    expect(searchOpens(inText!, '/')).toEqual({ type: 'article', id: article.id });
  });

  it('legt Einträge und Geschichten ins Seitenblatt', async () => {
    const { db, tower, story } = await setup();
    const data = db.getSnapshot();
    const storyHit = searchWorld(data, 'Glocke von').find((entry) => entry.sort === 'story');
    expect(searchOpens(storyHit!, '/faeden')).toEqual({
      type: 'sheet',
      key: storySheetKey(story.id),
    });
    expect(searchOpens({ sheetId: tower.id }, '/')).toEqual({ type: 'sheet', key: tower.id });
    // Auf dem Blatt der Geschichte selbst gibt es nichts nachzulesen.
    expect(searchOpens(storyHit!, `/geschichte/${story.id}`)).toEqual({ type: 'navigate' });
  });

  it('führt in der Welt wie bisher auf die Seite', async () => {
    const { db, article } = await setup();
    const hit = searchWorld(db.getSnapshot(), 'Glockengießer').find(
      (entry) => entry.key === `article:${article.id}`,
    );
    expect(searchOpens(hit!, '/welt')).toEqual({ type: 'navigate' });
    expect(searchOpens(hit!, '/wiki/abc')).toEqual({ type: 'navigate' });
    expect(searchOpens({}, '/')).toEqual({ type: 'navigate' });
  });

  it('„Ganze Seite“ öffnet das Blatt gleich ganz, ohne die Seite zu wechseln', () => {
    closeSheet();
    openSheet('ort');
    expect(sheetFull()).toBeNull();
    openSheet('person', { full: true });
    expect(sheetStack()).toEqual(['ort', 'person']);
    expect(sheetFull()).toBe('person');
    // Eine schon offene Seite, die nun ganz gezeigt werden soll, wird es auch.
    openSheet('ort', { full: true });
    expect(sheetStack()).toEqual(['person', 'ort']);
    expect(sheetFull()).toBe('ort');
    closeSheet();
    expect(sheetFull()).toBeNull();
  });
});
