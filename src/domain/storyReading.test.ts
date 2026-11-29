import { describe, expect, it } from 'vitest';
import {
  ClockStepSchema,
  StorySceneSchema,
  emptyCollections,
  createClock,
  createEntity,
  createStory,
  type CampaignData,
} from './schema';
import { storyReading } from './storyReading';

describe('Eine Geschichte zum Lesen im Seitenblatt', () => {
  it('zeigt nur, was geschrieben ist, in der Reihenfolge des Blatts', () => {
    const owner = createEntity({ kind: 'faction', name: 'Die Glockengilde' });
    const smith = createEntity({ kind: 'person', name: 'Tarn Erzhand' });
    const clock = createClock({
      title: 'Der Guss',
      start: 0,
      steps: [
        ClockStepSchema.parse({ id: 's1', text: 'Die Form ist fertig', days: 2, at: 10 }),
        ClockStepSchema.parse({ id: 's2', text: 'Die Glocke läutet', days: 3 }),
      ],
    });
    const story = createStory({
      title: 'Die Glocke von Ostwacht',
      ownerId: owner.id,
      summary: 'Die Gilde will die Glocke zurück.',
      stakes: '   ',
      memo: 'Tarn lügt.',
      clockId: clock.id,
      refs: [smith.id, owner.id],
      scenes: [
        StorySceneSchema.parse({ id: 'a', text: 'In der Gießerei' }),
        StorySceneSchema.parse({ id: 'b', text: 'Am Turm', done: true }),
      ],
      inPlay: true,
    });
    const data = {
      ...emptyCollections(),
      entities: { [owner.id]: owner, [smith.id]: smith },
      clocks: { [clock.id]: clock },
    } as unknown as CampaignData;
    const reading = storyReading(data, story);
    expect(reading.sort).toBe('Geschichte · im Spiel');
    expect(reading.owner?.id).toBe(owner.id);
    expect(reading.parts.map((part) => part.label)).toEqual(['Wer will was', 'Merkzettel']);
    expect(reading.steps).toEqual([
      { text: 'Die Form ist fertig', done: true },
      { text: 'Die Glocke läutet', done: false },
    ]);
    // Gespieltes steht nicht mehr da, der Antreiber nicht doppelt.
    expect(reading.scenes).toEqual(['In der Gießerei']);
    expect(reading.cast.map((entity) => entity.name)).toEqual(['Tarn Erzhand']);
  });
});
