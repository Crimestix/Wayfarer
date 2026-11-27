import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { DungeonPlaySchema } from '../../domain/schema';
import { beginTrial, finishTrial, newDungeon, removeDungeon } from './actions';
import { hasPast, rememberPast, takePast } from './pasts';

describe('Probelauf', () => {
  it('„Zurück“ nach dem Probelauf führt in den Verlauf am Tisch, nie in den Probelauf', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const dungeon = newDungeon(db, 'Gruft')!;
    const earlier = { ...DungeonPlaySchema.parse({}), seconds: 60 };
    const real = { ...DungeonPlaySchema.parse({}), seconds: 2400 };
    rememberPast(dungeon.id, earlier);
    db.patch('dungeons', dungeon.id, { play: real });
    expect(beginTrial(db, dungeon.id)).toBe(true);
    expect(db.getSnapshot().dungeons[dungeon.id]!.play).toBeNull();
    expect(db.getSnapshot().dungeons[dungeon.id]!.aside).toEqual({ play: real });
    // Im Probelauf: eigener Verlauf.
    expect(hasPast(dungeon.id)).toBe(false);
    rememberPast(dungeon.id, null);
    expect(finishTrial(db, dungeon.id)).toBe(true);
    expect(db.getSnapshot().dungeons[dungeon.id]!.play).toEqual(real);
    expect(db.getSnapshot().dungeons[dungeon.id]!.aside).toBeNull();
    expect(takePast(dungeon.id)).toEqual(earlier);
    expect(takePast(dungeon.id)).toBeUndefined();
  });

  it('der beiseitegelegte Stand ist gespeichert, und ein gelöschter Dungeon wirft beim Beenden nicht', async () => {
    const store = new MemoryStore();
    const db = await CampaignDb.create(store, elarisCampaign());
    const dungeon = newDungeon(db, 'Gruft')!;
    const real = { ...DungeonPlaySchema.parse({}), seconds: 600 };
    db.patch('dungeons', dungeon.id, { play: real });
    beginTrial(db, dungeon.id);
    db.patch('dungeons', dungeon.id, { play: { ...real, seconds: 0 } });
    await db.flush();
    const again = await CampaignDb.open(store);
    expect(again.getSnapshot().dungeons[dungeon.id]!.aside).toEqual({ play: real });
    removeDungeon(db, dungeon.id);
    expect(() => finishTrial(db, dungeon.id)).not.toThrow();
    expect(finishTrial(db, dungeon.id)).toBe(false);
  });
});
