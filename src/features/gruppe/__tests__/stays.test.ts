import { describe, expect, it } from 'vitest';
import { adoptOldStays, deleteEntity, leadGroup } from '../../../data/actions';
import { CampaignDb } from '../../../data/db';
import { demoCampaign } from '../../../data/__fixtures__/demoWorld';
import { recordEntry } from '../../../data/record';
import { MemoryStore } from '../../../data/store';
import { entitiesOfKind } from '../../../domain/derive';
import { awayPlaceOf, groupOf, ledMembers } from '../../../domain/party';
import { createStory, type CampaignData, type Character } from '../../../domain/schema';
import { moveCharacter, saveCharacter } from '../actions';

const hero = (data: CampaignData, name: string) =>
  entitiesOfKind(data, 'character').find((c) => c.name === name) as Character;
const otherPlace = (data: CampaignData) =>
  Object.values(data.entities).find((e) => e.kind === 'place' && e.id !== data.state.placeId)!;

describe('Wo ein Gefährte ist, sagt nur seine Teilgruppe', () => {
  it('Aufenthalt im Dialog: eine Teilgruppe mit Tomlin, sein Feld bleibt leer', async () => {
    const db = await CampaignDb.create(new MemoryStore(), demoCampaign());
    const tomlin = hero(db.getSnapshot(), 'Tomlin');
    const hafen = otherPlace(db.getSnapshot());
    let shown: string | undefined;
    saveCharacter(
      db,
      tomlin.id,
      {
        name: tomlin.name,
        tagline: tomlin.tagline,
        image: tomlin.image,
        character: { ...tomlin.character, placeId: hafen.id },
      },
      (outcome) => (shown = outcome && 'text' in outcome ? outcome.text : undefined),
    );
    const data = db.getSnapshot();
    expect(hero(data, 'Tomlin').character.placeId).toBeNull();
    expect(groupOf(data, tomlin.id)).toMatchObject({ memberIds: [tomlin.id], placeId: hafen.id });
    expect(ledMembers(data)).not.toContain(tomlin.id);
    expect(awayPlaceOf(data, tomlin.id)).toBe(hafen.id);
    expect(shown).toContain('eine eigene Teilgruppe');
  });

  it('wer schon abseits ist, zieht im Dialog von dort weiter', async () => {
    const db = await CampaignDb.create(new MemoryStore(), demoCampaign());
    const tomlin = hero(db.getSnapshot(), 'Tomlin');
    const places = Object.values(db.getSnapshot().entities).filter(
      (e) => e.kind === 'place' && e.id !== db.getSnapshot().state.placeId,
    );
    moveCharacter(db, tomlin.id, places[0]!.id);
    const further = moveCharacter(db, tomlin.id, places[1]!.id);
    expect(further && 'text' in further).toBe(true);
    expect(groupOf(db.getSnapshot(), tomlin.id)?.placeId).toBe(places[1]!.id);
    if (further && 'undo' in further) further.undo();
    expect(groupOf(db.getSnapshot(), tomlin.id)?.placeId).toBe(places[0]!.id);
  });

  it('wer nicht dabei ist, wird nicht abseits gestellt – nur ein Hinweis', async () => {
    const db = await CampaignDb.create(new MemoryStore(), demoCampaign());
    const tomlin = hero(db.getSnapshot(), 'Tomlin');
    db.put('entities', { ...tomlin, character: { ...tomlin.character, active: false } });
    const result = moveCharacter(db, tomlin.id, otherPlace(db.getSnapshot()).id);
    expect(result).toHaveProperty('problem');
    expect(db.getSnapshot().state.groups).toEqual([]);
  });

  it('ein Aufenthalt aus einem früheren Stand wird beim Öffnen eine Teilgruppe', async () => {
    const base = demoCampaign();
    const tomlin = hero(base, 'Tomlin');
    const hafen = otherPlace(base);
    const seed: CampaignData = {
      ...base,
      entities: {
        ...base.entities,
        [tomlin.id]: { ...tomlin, character: { ...tomlin.character, placeId: hafen.id } },
      },
    };
    const db = await CampaignDb.create(new MemoryStore(), seed);
    expect(adoptOldStays(db)).toBe(true);
    const data = db.getSnapshot();
    expect(hero(data, 'Tomlin').character.placeId).toBeNull();
    const group = groupOf(data, tomlin.id)!;
    expect(group).toMatchObject({ id: `abseits-${tomlin.id}`, memberIds: [tomlin.id] });
    expect(group.placeId).toBe(hafen.id);
    expect(group.now).toBe(seed.state.now);
    // Die geleitete Gruppe bleibt, wo sie war, und ein zweites Öffnen ändert nichts.
    expect(data.state.placeId).toBe(seed.state.placeId);
    expect(adoptOldStays(db)).toBe(false);
  });

  it('löscht den Ort einer nicht geleiteten Teilgruppe – nach dem Umschalten ist kein Ort', async () => {
    const db = await CampaignDb.create(new MemoryStore(), demoCampaign());
    const tomlin = hero(db.getSnapshot(), 'Tomlin');
    const hafen = otherPlace(db.getSnapshot());
    moveCharacter(db, tomlin.id, hafen.id);
    deleteEntity(db, hafen.id);
    const group = groupOf(db.getSnapshot(), tomlin.id)!;
    expect(group.placeId).toBeNull();
    leadGroup(db, group.id);
    expect(db.getSnapshot().state.placeId).toBeNull();
  });
  it('Festhalten → Aufenthalt: der Ortswechsel behält „Nur für dich“, Geschichte und Text', async () => {
    const db = await CampaignDb.create(new MemoryStore(), demoCampaign());
    const tomlin = hero(db.getSnapshot(), 'Tomlin');
    const hafen = otherPlace(db.getSnapshot());
    const story = createStory({ title: 'Die Probe' });
    db.put('stories', story);
    const storyId = story.id;
    const result = recordEntry(db, {
      kind: 'whereabouts',
      whereabouts: { entityId: tomlin.id, placeId: hafen.id },
      text: 'Schleicht allein zum Hafen.',
      secret: true,
      storyId,
    });
    expect(result).not.toHaveProperty('problem');
    if ('problem' in result) return;
    expect(result.entry.kind).toBe('travel');
    expect(result.entry).toMatchObject({
      secret: true,
      storyId,
      text: 'Schleicht allein zum Hafen.',
    });
    expect(result.entry.refs).toContain(tomlin.id);
    expect(groupOf(db.getSnapshot(), tomlin.id)?.placeId).toBe(hafen.id);
  });
});
