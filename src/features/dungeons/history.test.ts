import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import type { DungeonLevel } from '../../domain/schema';
import { newDungeon } from './actions';
import { canUndoAt, emptyHistory, recordStep, redoStep, undoStep } from './history';

const renamed = (levels: DungeonLevel[], name: string): DungeonLevel[] =>
  levels.map((level, i) => (i === 0 ? { ...level, name } : level));

describe('Verlauf des Dungeon-Editors', () => {
  it('nimmt eigene Schritte zurück und wiederholt sie', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const dungeon = newDungeon(db, 'Gruft')!;
    const levels = () => db.getSnapshot().dungeons[dungeon.id]!.levels;
    const history = emptyHistory();
    const start = levels();
    recordStep(db, dungeon.id, history, start, renamed(start, 'Eins'));
    recordStep(db, dungeon.id, history, levels(), renamed(levels(), 'Zwei'));
    expect(levels()[0]!.name).toBe('Zwei');
    expect(undoStep(db, dungeon.id, history)).toBe(true);
    expect(levels()[0]!.name).toBe('Eins');
    expect(redoStep(db, dungeon.id, history)).toBe(true);
    expect(levels()[0]!.name).toBe('Zwei');
    expect(undoStep(db, dungeon.id, history)).toBe(true);
    expect(undoStep(db, dungeon.id, history)).toBe(true);
    expect(levels()[0]!.name).toBe(start[0]!.name);
  });

  it('nimmt nie eine Änderung von außen mit zurück', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const dungeon = newDungeon(db, 'Gruft')!;
    const levels = () => db.getSnapshot().dungeons[dungeon.id]!.levels;
    const history = emptyHistory();
    recordStep(db, dungeon.id, history, levels(), renamed(levels(), 'Im Editor'));
    // Vom anderen Rechner übernommen: die Ebenen stehen anders da.
    db.patch('dungeons', dungeon.id, { levels: renamed(levels(), 'Von außen') });
    expect(canUndoAt(history, levels())).toBe(false);
    expect(undoStep(db, dungeon.id, history)).toBe(false);
    expect(levels()[0]!.name).toBe('Von außen');
    expect(history.past).toEqual([]);
    // Ein neuer Schritt beginnt den Verlauf auf dem Stand von außen.
    const outside = levels();
    recordStep(db, dungeon.id, history, outside, renamed(outside, 'Danach'));
    expect(history.past).toHaveLength(1);
    expect(undoStep(db, dungeon.id, history)).toBe(true);
    expect(levels()[0]!.name).toBe('Von außen');
  });

  it('wiederholt nichts auf einem fremden Stand', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const dungeon = newDungeon(db, 'Gruft')!;
    const levels = () => db.getSnapshot().dungeons[dungeon.id]!.levels;
    const history = emptyHistory();
    recordStep(db, dungeon.id, history, levels(), renamed(levels(), 'Im Editor'));
    undoStep(db, dungeon.id, history);
    db.patch('dungeons', dungeon.id, { levels: renamed(levels(), 'Von außen') });
    expect(redoStep(db, dungeon.id, history)).toBe(false);
    expect(levels()[0]!.name).toBe('Von außen');
  });
});

describe('Verlauf und anderes Speichern', () => {
  it('übersteht ein Speichern, das die Ebenen nicht ändert (Name, Stand am Tisch)', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const dungeon = newDungeon(db, 'Gruft')!;
    const levels = () => db.getSnapshot().dungeons[dungeon.id]!.levels;
    const history = emptyHistory();
    const start = levels();
    recordStep(db, dungeon.id, history, start, renamed(start, 'Eins'));
    db.patch('dungeons', dungeon.id, { name: 'Alte Gruft' });
    expect(canUndoAt(history, levels())).toBe(true);
    expect(undoStep(db, dungeon.id, history)).toBe(true);
    expect(levels()[0]!.name).toBe(start[0]!.name);
  });
});
