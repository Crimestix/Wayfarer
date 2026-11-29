import { describe, expect, it } from 'vitest';
import { emptyCampaign } from '../data/seed';
import {
  createCreature,
  createDungeon,
  createEncounter,
  createEntity,
  createStock,
  createStory,
  type CampaignData,
} from '../domain/schema';
import { blankArea } from '../features/erkundung/freeMap';
import { ELARIS_CALENDAR, ELARIS_START } from '../domain/time/elaris';
import { backFrom, backLink, cameFrom, pageBack, stepTrail } from './trail';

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

  it('Vision 5.4: aus Begegnung, Bestand, Wesen und der Welt an einem Tag führt ein Klick zurück', () => {
    const base = emptyCampaign('Testwelt', ELARIS_CALENDAR, ELARIS_START) as CampaignData;
    const creature = createCreature({ name: 'Sporenläufer' });
    const encounter = createEncounter({ name: 'Am Pilzhang' });
    const stock = createStock({ name: 'Brutkammer' });
    const data = {
      ...base,
      creatures: { [creature.id]: creature },
      encounters: { [encounter.id]: encounter },
      stocks: { [stock.id]: stock },
    };
    // Begegnung vom Tisch → „Zurück: Spieltisch“.
    const page = `/begegnungen/${encounter.id}`;
    expect(pageBack(data, stepTrail(stepTrail([], '/'), page), page)).toEqual({
      href: '/',
      label: 'Spieltisch',
    });
    // Die Seiten selbst stehen mit Namen in der Spur.
    expect(backLink(data, page).label).toBe('Begegnung „Am Pilzhang“');
    expect(backLink(data, `/bestaende/${stock.id}`).label).toBe('Bestand „Brutkammer“');
    expect(backLink(data, `/bestiarium/${creature.id}`).label).toBe('Sporenläufer');
    expect(backLink(data, `/bestiarium/${creature.id}/bearbeiten`).label).toBe('Sporenläufer');
    expect(backLink(data, '/damals/123456').label).toBe('Welt an einem Tag');
    expect(backLink(data, '/damals').label).toBe('Welt an einem Tag');
    // Von der Begegnung zum Wesen und zurück: zwischen Bestiarium und Begegnungen gibt es den Weg.
    const beast = `/bestiarium/${creature.id}`;
    expect(pageBack(data, [page, beast], beast)?.label).toBe('Begegnung „Am Pilzhang“');
    // Innerhalb der Begegnungen führt die Liste der Seite.
    expect(pageBack(data, ['/begegnungen', page], page)).toBeNull();
    // Was es nicht mehr gibt, hat keinen Rückweg.
    expect(backFrom(data, '/begegnungen/weg')).toBeNull();
  });
});
