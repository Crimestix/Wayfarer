import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { createEntity, createPath, type TravelPath } from '../../domain/schema';
import { removeArea } from './actions';
import { generateArea } from './generate';
import { addAreaWithWay, areaWay, linkAreaToWay, wayLinkPlan } from './wayLink';

async function setup(
  paths: TravelPath[] = [],
  extra: (a: string, b: string) => TravelPath[] = () => [],
) {
  const a = createEntity({ kind: 'place', name: 'Hohenfurt' });
  const b = createEntity({ kind: 'place', name: 'Graufels' });
  const base = elarisCampaign();
  const all = [...paths, ...extra(a.id, b.id)];
  const data = {
    ...base,
    entities: { ...base.entities, [a.id]: a, [b.id]: b },
    paths: Object.fromEntries(all.map((p) => [p.id, p])),
  };
  const area = generateArea(data, {
    fromId: a.id,
    toId: b.id,
    distanceKm: 120,
    biome: 'forest',
    hexKm: 10,
    seed: 7,
  });
  const db = await CampaignDb.create(new MemoryStore(), data);
  return { db, a, b, area };
}

describe('Hexkarte zwischen zwei Orten und ihr Weg', () => {
  it('legt den Weg mit der Länge der Karte an, wenn es keinen gibt – Rückgängig nimmt beides', async () => {
    const { db, area, a, b } = await setup();
    const done = addAreaWithWay(db, area);
    expect(done.way?.plan.kind).toBe('create');
    const path = done.way!.path!;
    expect(db.getSnapshot().paths[path.id]).toMatchObject({
      fromId: a.id,
      toId: b.id,
      distanceKm: 120,
      areaId: area.id,
    });
    const view = areaWay(db.getSnapshot(), area.id)!;
    expect(view.label).toBe('Hohenfurt – Graufels');
    expect(view.minutes).toBeGreaterThan(0);
    done.undo();
    expect(db.getSnapshot().paths[path.id]).toBeUndefined();
    expect(db.getSnapshot().areas[area.id]).toBeUndefined();
  });

  it('hängt sich an einen vorhandenen Weg ohne Hexkarte (auch in Gegenrichtung)', async () => {
    const { db, area } = await setup([], (a, b) => [
      createPath({ fromId: b, toId: a, minutes: 600 }),
    ]);
    const existing = Object.values(db.getSnapshot().paths)[0]!;
    const done = addAreaWithWay(db, area);
    expect(done.way?.plan.kind).toBe('link');
    expect(Object.keys(db.getSnapshot().paths)).toHaveLength(1);
    expect(db.getSnapshot().paths[existing.id]).toMatchObject({ areaId: area.id, minutes: 600 });
    done.undo();
    expect(db.getSnapshot().paths[existing.id]).toMatchObject({ areaId: null, distanceKm: null });
  });

  it('lässt einen Weg mit anderer Hexkarte, wie er ist, und sagt es nur', async () => {
    const { db, area } = await setup();
    const other = { ...area, id: 'andere-karte', name: 'Alte Karte' };
    db.put('areas', other);
    const { a, b } = { a: area.fromId!, b: area.toId! };
    const path = db.put('paths', createPath({ fromId: a, toId: b, areaId: other.id }));
    const done = addAreaWithWay(db, area);
    expect(done.way?.plan.kind).toBe('taken');
    expect(done.way?.path).toBeNull();
    expect(done.way?.note).toContain('Alte Karte');
    expect(db.getSnapshot().paths[path.id]!.areaId).toBe(other.id);
    expect(Object.keys(db.getSnapshot().paths)).toHaveLength(1);
  });

  it('zählt einen Weg, der auf eine gelöschte Karte zeigt, als frei', async () => {
    const { db, area } = await setup();
    const path = db.put(
      'paths',
      createPath({ fromId: area.fromId!, toId: area.toId!, areaId: 'weg-ist-weg' }),
    );
    expect(wayLinkPlan(db.getSnapshot(), area)?.kind).toBe('link');
    const done = addAreaWithWay(db, area);
    expect(db.getSnapshot().paths[path.id]!.areaId).toBe(area.id);
    expect(Object.keys(db.getSnapshot().paths)).toHaveLength(1);
    done.undo();
    expect(db.getSnapshot().paths[path.id]!.areaId).toBe('weg-ist-weg');
  });

  it('tut nichts ohne zwei Orte', async () => {
    const { db, area } = await setup();
    const free = { ...area, id: 'frei', fromId: null, toId: null };
    expect(wayLinkPlan(db.getSnapshot(), free)).toBeNull();
    db.put('areas', free);
    expect(linkAreaToWay(db, free.id)).toBeNull();
  });

  it('removeArea löst den Weg, Rückgängig hängt ihn wieder an', async () => {
    const { db, area } = await setup();
    const path = addAreaWithWay(db, area).way!.path!;
    const undo = removeArea(db, area.id)!;
    expect(db.getSnapshot().paths[path.id]!.areaId).toBeNull();
    expect(areaWay(db.getSnapshot(), area.id)).toBeNull();
    undo();
    expect(db.getSnapshot().areas[area.id]).toBeDefined();
    expect(db.getSnapshot().paths[path.id]!.areaId).toBe(area.id);
  });
});
