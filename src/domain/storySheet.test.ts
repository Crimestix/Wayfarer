/** Vision 1.3: Die Mappe einer Geschichte zählt überall – Kommt vor in, Schauplätze, Karten. */
import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../data/db';
import { elarisCampaign } from '../data/seed';
import { MemoryStore } from '../data/store';
import { newStory } from '../features/faeden/actions';
import { materialChoices, materialEnter, pinMaterial, pinnedIn } from '../features/welt/material';
import { AreaSchema, DungeonSchema, createEntity, newId, type Place } from './schema';
import { storyNodes } from './story';
import { storiesOf, storyMaps, storyPlaces } from './storySheet';

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const data = () => db.getSnapshot();
  const place = (name: string) =>
    db.put('entities', createEntity({ kind: 'place', name, place: {} })) as Place;
  const stamp = new Date().toISOString();
  const area = (name: string, placeId: string | null = null) =>
    db.put(
      'areas',
      AreaSchema.parse({
        id: newId(),
        created: stamp,
        updated: stamp,
        name,
        hexes: [{ q: 0, r: 0, placeId }],
      }),
    );
  const dungeon = (name: string, placeId: string | null = null) =>
    db.put(
      'dungeons',
      DungeonSchema.parse({ id: newId(), created: stamp, updated: stamp, name, placeId }),
    );
  return { db, data, place, area, dungeon };
}

describe('Vision 1.3: die Mappe einer Geschichte', () => {
  it('ein Eintrag nur in der Mappe gehört zur Geschichte: Kommt vor in, Rückweg', async () => {
    const { db, data } = await setup();
    const story = newStory(db, { title: 'Die stille Brut' });
    const varek = db.put(
      'entities',
      createEntity({ kind: 'person', name: 'Hauptmann Varek', stub: true }),
    );
    expect(storiesOf(data(), varek.id)).toEqual([]);

    pinMaterial(db, { type: 'story', id: story.id }, { type: 'entity', id: varek.id });
    expect(storyNodes(data(), data().stories[story.id]!)).toContain(varek.id);
    expect(storiesOf(data(), varek.id).map((row) => row.story.id)).toEqual([story.id]);
    expect(pinnedIn(data(), { type: 'entity', id: varek.id }).map((item) => item.title)).toEqual([
      'Die stille Brut',
    ]);
  });

  it('ein Artikel der Geschichte zählt als sein Eintrag', async () => {
    const { db, data, place } = await setup();
    const keep = place('Grauwacht');
    const articleId = newId();
    db.patch('entities', keep.id, { lk: { resourceId: articleId, title: 'Grauwacht' } });
    const story = newStory(db, { title: 'Die stille Brut' });
    db.patch('stories', story.id, { articleIds: [articleId] });
    expect(storiesOf(data(), keep.id).map((row) => row.story.id)).toEqual([story.id]);
  });

  it('ein Ort in der Mappe ist Schauplatz; Hexkarten und Dungeons aus Mappe und Orten', async () => {
    const { db, data, place, area, dungeon } = await setup();
    const story = newStory(db, { title: 'Die stille Brut' });
    const owner = { type: 'story' as const, id: story.id };
    const keep = place('Grauwacht');
    const under = area('Unterreich');
    const vault = dungeon('Brutkammer');
    const plain = area('Grenzland', keep.id);
    const tower = dungeon('Wachturm', keep.id);
    area('Fremde Karte');

    pinMaterial(db, owner, { type: 'area', id: under.id });
    pinMaterial(db, owner, { type: 'dungeon', id: vault.id });
    expect(storyMaps(data(), data().stories[story.id]!).map((m) => [m.name, m.href])).toEqual([
      ['Unterreich', `/erkundung/${under.id}`],
      ['Brutkammer', `/dungeons/${vault.id}`],
    ]);

    pinMaterial(db, owner, { type: 'entity', id: keep.id });
    const now = data().stories[story.id]!;
    expect(storyPlaces(data(), now).map((row) => [row.place.name, row.via, row.own])).toEqual([
      ['Grauwacht', ['material'], true],
    ]);
    const maps = storyMaps(data(), now);
    expect(maps.map((m) => [m.name, m.from])).toEqual([
      ['Unterreich', ['Mappe']],
      ['Brutkammer', ['Mappe']],
      ['Grenzland', ['Grauwacht']],
      ['Wachturm', ['Grauwacht']],
    ]);
    expect(maps.find((m) => m.id === plain.id)?.type).toBe('area');
    expect(maps.find((m) => m.id === tower.id)?.type).toBe('dungeon');
  });

  it('die Eingabetaste heftet nur den genauen Namen oder die markierte Zeile an', async () => {
    const { db, data, place } = await setup();
    const story = newStory(db, { title: 'Die stille Brut' });
    place('Grauwacht');
    place('Grauwachtturm');
    const choices = materialChoices(data()).filter((c) => c.title.startsWith('Grauwacht'));
    // Nur ähnlich: nichts.
    expect(materialEnter(choices, null, 'Grauw')).toBeNull();
    expect(materialEnter(choices, null, '  ')).toBeNull();
    // Genau so geheißen, auch mit anderer Schreibung.
    expect(materialEnter(choices, null, 'grauwacht ')?.id).toBe(
      choices.find((c) => c.title === 'Grauwacht')!.ref.id,
    );
    // Die markierte Zeile gilt immer.
    expect(materialEnter(choices, 1, 'Grauw')).toEqual(choices[1]!.ref);
    expect(data().stories[story.id]!.material).toEqual([]);
  });
});
