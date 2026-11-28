import { describe, expect, it } from 'vitest';
import { emptyCampaign } from '../data/seed';
import { createDungeon, createEntity, createStory, type CampaignData } from '../domain/schema';
import { blankArea } from '../features/erkundung/freeMap';
import { ELARIS_CALENDAR, ELARIS_START } from '../domain/time/elaris';
import { backLink, cameFrom, pageBack, stepTrail } from './trail';

describe('Zurück in der Welt', () => {
  it('überspringt Adressen, die nur auf dieselbe Seite weiterleiten', () => {
    let trail: string[] = [];
    for (const step of ['/faeden', '/wiki/text', '/welt/mira']) trail = stepTrail(trail, step);
    // „/wiki/text“ leitet zur Seite von Mira – zurück geht es zum Fadenbrett, nicht im Kreis.
    expect(cameFrom(trail, '/welt/mira', (step) => step === '/wiki/text')).toBe('/faeden');
    expect(cameFrom(trail, '/welt/mira')).toBe('/wiki/text');
    expect(cameFrom(['/wiki/text', '/welt/mira'], '/welt/mira', () => true)).toBeNull();
  });

  it('führt ohne bekannte Herkunft zur gewünschten Seite und nennt weitere Bereiche', () => {
    const base = emptyCampaign('Testwelt', ELARIS_CALENDAR, ELARIS_START) as CampaignData;
    const mira = createEntity({ kind: 'person', name: 'Mira Tannhaus' });
    const data = { ...base, entities: { [mira.id]: mira } };
    const overview = { href: '/welt', label: 'Übersicht der Welt' };
    expect(backLink(data, null, overview)).toEqual(overview);
    expect(backLink(data, '/welt/gibtsnicht', overview)).toEqual(overview);
    expect(backLink(data, `/welt/${mira.id}`, overview).label).toBe('Mira Tannhaus');
    expect(backLink(data, '/bestiarium', overview)).toEqual({
      href: '/bestiarium',
      label: 'Bestiarium',
    });
    // Ohne Vorgabe bleibt es beim Fadenbrett.
    expect(backLink(data, null)).toEqual({ href: '/faeden', label: 'Fadenbrett' });
  });

  it('Vision 1.5: von der Geschichte zur Hexkarte, zum Dungeon, zu den Handouts – und zurück', () => {
    const base = emptyCampaign('Testwelt', ELARIS_CALENDAR, ELARIS_START) as CampaignData;
    const story = createStory({ title: 'Die Brutkammer' });
    const area = blankArea({ name: 'Gänge', cols: 2, rows: 2, hexKm: 9.66, terrain: 'underdark' });
    const dungeon = createDungeon({ name: 'Keller' });
    const data = {
      ...base,
      stories: { [story.id]: story },
      areas: { [area.id]: area },
      dungeons: { [dungeon.id]: dungeon },
    };
    const sheet = `/geschichte/${story.id}`;
    for (const page of [`/erkundung/${area.id}`, `/dungeons/${dungeon.id}`, '/handouts']) {
      const trail = stepTrail(stepTrail([], sheet), page);
      expect(pageBack(data, trail, page)).toEqual({ href: sheet, label: 'Die Brutkammer' });
    }
    // Von der Karte zurück zur Geschichte – und auf ihrem Blatt steht die Karte als Herkunft.
    expect(backLink(data, `/erkundung/${area.id}`).label).toBe('Hexkarte „Gänge“');
    expect(backLink(data, `/dungeons/${dungeon.id}`).label).toBe('Dungeon „Keller“');
    expect(backLink(data, '/handouts').label).toBe('Handouts');
    // Zwischen zwei Hexkarten führt die Liste der Seite – kein Rückweg; ohne Herkunft auch nicht.
    const other = `/erkundung/${area.id}x`;
    expect(pageBack(data, [`/erkundung/${area.id}`, other], other)).toBeNull();
    expect(pageBack(data, [], '/handouts')).toBeNull();
  });
});
