import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { sameHex } from '../../domain/hex';
import { dungeonsOfPlace, hexSpotsOf } from '../../domain/hexSpots';
import { AreaSchema, createEntity } from '../../domain/schema';
import { dungeonOnHex, newDungeon, setDungeonPlace } from './actions';

/** Eine erfundene Karte mit drei Feldern und ein Dungeon „Schwarzgrube“. */
async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const area = db.put(
    'areas',
    AreaSchema.parse({
      id: 'karte',
      created: '',
      updated: '',
      name: 'Untere Gänge',
      hexes: [0, 1, 2].map((q) => ({ q, r: 0, terrain: 'underdark', exits: [{ dir: 1 }] })),
    }),
  );
  const dungeon = newDungeon(db, 'Schwarzgrube')!;
  return { db, data: () => db.getSnapshot(), area, dungeon };
}

const at = { q: 1, r: 0, level: 0 };

describe('Dungeon auf der Hexkarte', () => {
  it('legt einen Platzhalter an, wenn es den Ort noch nicht gibt – Rückgängig stellt alles her', async () => {
    const { db, data, area, dungeon } = await setup();
    const before = Object.keys(data().entities).length;
    const done = dungeonOnHex(db, area.id, at, dungeon.id)!;
    if ('problem' in done) throw new Error(done.problem);
    expect(done.created).toBe(true);
    const place = data().entities[done.placeId]!;
    expect(place).toMatchObject({ kind: 'place', name: 'Schwarzgrube', stub: true });
    expect(data().dungeons[dungeon.id]!.placeId).toBe(place.id);
    const field = data().areas[area.id]!.hexes.find((h) => sameHex(h, at))!;
    expect(field.placeId).toBe(place.id);
    expect(dungeonsOfPlace(data(), place.id).map((d) => d.id)).toEqual([dungeon.id]);
    expect(hexSpotsOf(data(), place.id)[0]).toMatchObject({ areaId: area.id, as: 'place' });
    done.undo();
    expect(data().entities[place.id]).toBeUndefined();
    expect(Object.keys(data().entities)).toHaveLength(before);
    expect(data().dungeons[dungeon.id]!.placeId ?? null).toBeNull();
    expect(data().areas[area.id]!.hexes.every((h) => h.placeId === null)).toBe(true);
  });

  it('nimmt den Ort gleichen Namens oder den eigenen Ort des Dungeons – nie einen zweiten', async () => {
    const { db, data, area, dungeon } = await setup();
    const pit = db.put('entities', createEntity({ kind: 'place', name: 'Schwarzgrube' }));
    const done = dungeonOnHex(db, area.id, at, dungeon.id)!;
    if ('problem' in done) throw new Error(done.problem);
    expect(done).toMatchObject({ created: false, placeId: pit.id });
    done.undo();
    expect(data().entities[pit.id]).toBeDefined();
    // Gehört er schon zu einem Ort, kommt der aufs Feld.
    const hall = db.put('entities', createEntity({ kind: 'place', name: 'Halle der Stille' }));
    const undo = setDungeonPlace(db, dungeon.id, hall.id)!;
    const again = dungeonOnHex(db, area.id, at, dungeon.id)!;
    if ('problem' in again) throw new Error(again.problem);
    expect(again.placeId).toBe(hall.id);
    again.undo();
    undo();
    expect(data().dungeons[dungeon.id]!.placeId ?? null).toBeNull();
  });

  it('nimmt keinen Eintrag anderer Kategorie als Ort', async () => {
    const { db, area, dungeon } = await setup();
    db.put('entities', createEntity({ kind: 'person', name: 'Schwarzgrube' }));
    const done = dungeonOnHex(db, area.id, at, dungeon.id)!;
    expect('problem' in done).toBe(true);
  });
});
