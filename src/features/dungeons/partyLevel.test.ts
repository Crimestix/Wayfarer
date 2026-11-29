import { describe, expect, it } from 'vitest';
import { addLevel } from '../../domain/dungeon';
import { createDungeon, DungeonPlaySchema, DungeonTokenSchema } from '../../domain/schema';
import { partyLevelId } from './editor';

describe('Vision 5.4: Der Dungeon öffnet beim Spielen die Ebene der Figuren', () => {
  it('nimmt die Ebene, auf der die Gruppe steht – nicht die oberste', () => {
    const one = addLevel(createDungeon({ name: 'Turm' }), 'above', 'Ebene 1');
    const two = addLevel(one.dungeon, 'below', 'Ebene 2');
    let n = 0;
    const hero = (levelId: string, kind: 'hero' | 'foe' = 'hero') =>
      DungeonTokenSchema.parse({ id: `figur-${++n}`, levelId, x: 0, y: 0, kind });
    const dungeon = {
      ...two.dungeon,
      play: DungeonPlaySchema.parse({
        tokens: [
          hero(two.level.id),
          hero(two.level.id),
          hero(one.level.id),
          hero(one.level.id, 'foe'),
          hero(one.level.id, 'foe'),
        ],
      }),
    };
    expect(partyLevelId(dungeon)).toBe(two.level.id);
    // Ohne aufgestellte Gruppe gibt es keine Ebene der Figuren.
    expect(partyLevelId({ ...dungeon, play: null })).toBeNull();
    // Figuren auf einer Ebene, die es nicht mehr gibt, zählen nicht.
    expect(partyLevelId({ ...dungeon, levels: [one.level] })).toBe(one.level.id);
  });
});
