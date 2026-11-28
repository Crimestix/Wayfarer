import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../data/db';
import type { AppConfig } from '../data/platform';
import { MemoryStore } from '../data/store';
import { elarisCampaign } from '../data/seed';
import { createEntity, createStory } from '../domain/schema';
import {
  noteResumeLocation,
  offerResume,
  resumeLine,
  resumeOffer,
  routeMemory,
  setRouteMemory,
} from './resume';

async function world() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const story = createStory({ title: 'Die stille Brut' });
  db.put('stories', story);
  const varek = createEntity({ kind: 'person', name: 'Hauptmann Varek' });
  db.put('entities', varek);
  return { data: db.getSnapshot(), story, varek };
}

describe('Weiterarbeiten nach dem Neustart', () => {
  it('nennt die gemerkte Adresse mit ihrem Titel', async () => {
    const { data, story, varek } = await world();
    expect(resumeLine(data, `/geschichte/${story.id}`)).toEqual({
      href: `/geschichte/${story.id}`,
      label: 'Die stille Brut',
    });
    expect(resumeLine(data, `/welt/${varek.id}`)?.label).toBe('Hauptmann Varek');
    expect(resumeLine(data, '/abend')).toEqual({ href: '/abend', label: 'Abend vorbereiten' });
  });

  it('schweigt am Spieltisch, ohne Adresse und bei Fremdem', async () => {
    const { data } = await world();
    expect(resumeLine(data, null)).toBeNull();
    expect(resumeLine(data, '/')).toBeNull();
    expect(resumeLine(data, 'kaputt')).toBeNull();
    expect(resumeLine(data, '/geschichte/gibtsnicht')).toBeNull();
  });

  it('führt bei einem fremden Ding seines Bereichs zur Seite des Bereichs', async () => {
    const { data } = await world();
    expect(resumeLine(data, '/bestiarium/abc')).toEqual({ href: '/bestiarium', label: 'Bestiarium' });
  });

  it('merkt die Adresse neben dem Ordner – nur für diesen Ordner, jede nur einmal', async () => {
    let config: AppConfig = { campaignDir: 'D:/Elaris' };
    let writes = 0;
    const port = {
      get: async () => config,
      set: async (next: AppConfig) => {
        writes++;
        config = next;
      },
    };
    const memory = routeMemory('D:/Elaris', port);
    await memory.note('/geschichte/abc');
    await memory.note('/geschichte/abc');
    expect(config).toEqual({ campaignDir: 'D:/Elaris', lastRoute: '/geschichte/abc' });
    expect(writes).toBe(1);
    // In den Einstellungen ein anderer Ordner gewählt: nichts mehr schreiben.
    config = { campaignDir: 'D:/Andere' };
    await memory.note('/welt');
    expect(config).toEqual({ campaignDir: 'D:/Andere' });
  });

  it('der Spieltisch beim Start überschreibt die gemerkte Adresse nicht', async () => {
    let config: AppConfig = { campaignDir: 'D:/Elaris', lastRoute: '/geschichte/abc' };
    const port = { get: async () => config, set: async (next: AppConfig) => void (config = next) };
    setRouteMemory(routeMemory('D:/Elaris', port));
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    offerResume('/geschichte/abc');
    noteResumeLocation('/');
    await settle();
    expect(resumeOffer()).toBe('/geschichte/abc');
    expect(config.lastRoute).toBe('/geschichte/abc');
    // Erst ein Schritt woanders hin beendet das Angebot – ab dann zählt jede Adresse.
    noteResumeLocation('/welt');
    await settle();
    expect(resumeOffer()).toBeNull();
    expect(config.lastRoute).toBe('/welt');
    noteResumeLocation('/');
    await settle();
    expect(config.lastRoute).toBe('/');
    setRouteMemory(null);
  });
});
