import { describe, expect, it } from 'vitest';
import {
  addMarker,
  addRoom,
  addStair,
  addZone,
  healStairs,
  linkStairs,
  toggleMarkerLink,
  canPass,
  edgeBetween,
  edgeKeyBetween,
  paintTiles,
  rectCells,
  setEdge,
} from '../dungeon';
import {
  caveAfterPaint,
  climbBetween,
  copyRegion,
  cutRegion,
  pasteStampIn,
  fallWords,
  generateCave,
  heightPlateaus,
  isSlow,
  mirrorStamp,
  pasteStamp,
  rotateStamp,
  setCave,
  setCorner,
  setHeights,
  setRough,
} from '../dungeonTerrain';
import { DungeonLevelSchema, type DungeonLevel } from '../schema';

const blank = (): DungeonLevel => DungeonLevelSchema.parse({ id: 'eins', name: 'eins' });
const hall = () => addRoom(blank(), rectCells({ x: 0, y: 0 }, { x: 3, y: 2 }), 'Halle').level;

describe('Gelände', () => {
  it('schwieriges Gelände kommt von der Art oder vom Häkchen', () => {
    const level = setRough(
      hall(),
      [
        { x: 1, y: 1 },
        { x: 9, y: 9 },
      ],
      true,
    );
    expect(isSlow(level, { x: 1, y: 1 })).toBe(true);
    expect(isSlow(level, { x: 0, y: 0 })).toBe(false);
    expect(level.rough).toEqual(['1,1']);
    expect(isSlow({ ...level, tiles: { ...level.tiles, '0,0': 'mud' } }, { x: 0, y: 0 })).toBe(
      true,
    );
  });

  it('eine Stufe geht man, hinauf klettert man, zehn Fuß hinab sind ein Sturz', () => {
    const level = setHeights(setHeights(hall(), [{ x: 1, y: 0 }], 5), [{ x: 2, y: 0 }], 20);
    expect(climbBetween(level, { x: 0, y: 0 }, { x: 1, y: 0 }).kind).toBe('level');
    expect(climbBetween(level, { x: 1, y: 0 }, { x: 2, y: 0 })).toEqual({
      diff: 15,
      extra: 15,
      kind: 'climb',
    });
    expect(climbBetween(level, { x: 2, y: 0 }, { x: 1, y: 0 }).kind).toBe('drop');
    expect(fallWords(25)).toBe('2W6 Wucht');
  });

  it('eine schräge Wand sperrt die beiden Seiten ihrer Ecke', () => {
    const level = setCorner(hall(), { x: 1, y: 1 }, 'nw');
    expect(edgeBetween(level, { x: 1, y: 1 }, { x: 1, y: 0 }).kind).toBe('rock');
    expect(canPass(level, { x: 0, y: 1 }, { x: 1, y: 1 })).toBe(false);
    expect(canPass(level, { x: 1, y: 1 }, { x: 2, y: 1 })).toBe(true);
    // Dieselbe Ecke noch einmal nimmt sie weg.
    expect(setCorner(level, { x: 1, y: 1 }, 'nw').corners).toEqual({});
  });

  it('eine Einbahntür geht nur in ihre Richtung', () => {
    const key = edgeKeyBetween({ x: 1, y: 0 }, { x: 2, y: 0 })!;
    const level = setEdge(hall(), key, { kind: 'door', oneWay: 'ab' });
    expect(canPass(level, { x: 1, y: 0 }, { x: 2, y: 0 })).toBe(true);
    expect(canPass(level, { x: 2, y: 0 }, { x: 1, y: 0 })).toBe(false);
  });
});

describe('Höhlen', () => {
  it('gleicher Ausgangswert, gleiche Höhle – zusammenhängend und im Rechteck', () => {
    const rect = { x: 3, y: 4, w: 16, h: 12 };
    const cave = generateCave(rect, 'probe');
    expect(generateCave(rect, 'probe')).toEqual(cave);
    expect(generateCave(rect, 'andere')).not.toEqual(cave);
    expect(cave.length).toBeGreaterThan(20);
    expect(cave.every((c) => c.x >= 3 && c.x < 19 && c.y >= 4 && c.y < 16)).toBe(true);
    // Zusammenhängend: Von einem Feld aus sind alle zu erreichen.
    const keys = new Set(cave.map((c) => `${c.x},${c.y}`));
    const seen = new Set([`${cave[0]!.x},${cave[0]!.y}`]);
    const queue = [cave[0]!];
    while (queue.length) {
      const c = queue.pop()!;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const key = `${c.x + dx},${c.y + dy}`;
        if (keys.has(key) && !seen.has(key)) {
          seen.add(key);
          queue.push({ x: c.x + dx, y: c.y + dy });
        }
      }
    }
    expect(seen.size).toBe(cave.length);
  });
});

describe('Ausschnitte', () => {
  it('kopiert einen Raum mit seiner Tür, und die Kopie ist ein eigener Raum', () => {
    const key = edgeKeyBetween({ x: 1, y: 0 }, { x: 2, y: 0 })!;
    const level = setEdge(hall(), key, { kind: 'door' });
    const stamp = copyRegion(level, { x: 0, y: 0, w: 4, h: 3 });
    const pasted = pasteStamp(level, stamp, { x: 10, y: 5 });
    expect(pasted.tiles['13,7']).toBe('floor');
    expect(pasted.edges[edgeKeyBetween({ x: 11, y: 5 }, { x: 12, y: 5 })!]?.kind).toBe('door');
    expect(pasted.rooms).toHaveLength(2);
    expect(new Set(pasted.rooms.map((r) => r.id)).size).toBe(2);
  });

  it('dreht und spiegelt – viermal gedreht ist wieder dasselbe', () => {
    const key = edgeKeyBetween({ x: 1, y: 0 }, { x: 2, y: 0 })!;
    const level = setCorner(setEdge(hall(), key, { kind: 'door' }), { x: 0, y: 0 }, 'nw');
    const stamp = copyRegion(level, { x: 0, y: 0, w: 4, h: 3 });
    const turned = rotateStamp(stamp);
    expect([turned.w, turned.h]).toEqual([3, 4]);
    // Die Ecke oben links liegt nach der Drehung oben rechts.
    expect(turned.corners['2,0']).toBe('ne');
    // Die Tür zwischen (1,0) und (2,0) liegt jetzt zwischen (2,1) und (2,2).
    expect(turned.edges['2,2,n']?.kind).toBe('door');
    const full = rotateStamp(rotateStamp(rotateStamp(turned)));
    expect(full.tiles).toEqual(stamp.tiles);
    expect(full.edges).toEqual(stamp.edges);
    expect(full.corners).toEqual(stamp.corners);
    expect(mirrorStamp(mirrorStamp(stamp)).edges).toEqual(stamp.edges);
    expect(mirrorStamp(stamp).corners['3,0']).toBe('ne');
  });
});

describe('Höhle bleibt Höhle', () => {
  const cells = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
  ];
  const base = (): DungeonLevel => setCave(paintTiles(blank(), cells, 'floor'), cells, true);

  it('Wasser in einer Höhle lässt sie Höhle', () => {
    const before = base();
    const after = caveAfterPaint(before, paintTiles(before, cells, 'water'), cells, 'water', false);
    expect(after.cave).toHaveLength(2);
  });

  it('blanker Boden ohne Höhlenform macht gebauten Boden daraus', () => {
    const before = base();
    const after = caveAfterPaint(before, paintTiles(before, cells, 'floor'), cells, 'floor', false);
    expect(after.cave).toHaveLength(0);
  });

  it('mit Höhlenform wird alles Gemalte Höhle', () => {
    const before = paintTiles(blank(), cells, 'floor');
    const after = caveAfterPaint(before, paintTiles(before, cells, 'mud'), cells, 'mud', true);
    expect(after.cave).toHaveLength(2);
  });
});

describe('Höhen als Flächen', () => {
  it('fasst zusammen, was Seite an Seite gleich hoch liegt – die Zahl steht einmal in der Mitte', () => {
    const heights: Record<string, number> = {};
    // Ein Podest von drei mal drei Feldern, zehn Fuß hoch.
    for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) heights[`${x},${y}`] = 10;
    // Daneben eine Stufe von fünf Fuß und, nur über Eck berührt, eine Grube.
    heights['3,0'] = 5;
    heights['3,1'] = 5;
    heights['4,2'] = -10;
    const plateaus = heightPlateaus(heights)
      .map((p) => [p.feet, p.cells.length, `${p.at.x},${p.at.y}`])
      .sort((a, b) => Number(b[0]) - Number(a[0]));
    expect(plateaus).toEqual([
      [10, 9, '1,1'],
      [5, 2, '3,0'],
      [-10, 1, '4,2'],
    ]);
  });

  it('trennt gleich hohe Flächen, die sich nicht berühren', () => {
    expect(heightPlateaus({ '0,0': 10, '2,0': 10, '1,1': 10 })).toHaveLength(3);
    expect(heightPlateaus({})).toEqual([]);
  });
});

describe('Ausschneiden und Einfügen verlegt mit allem', () => {
  it('Treppe, Auslöser und Hebel kommen mit; das Gegenstück zeigt wieder auf die Treppe', () => {
    const doorKey = edgeKeyBetween({ x: 1, y: 0 }, { x: 2, y: 0 })!;
    let up = setEdge(hall(), doorKey, { kind: 'door' });
    const stair = addStair(up, { x: 0, y: 2 });
    up = stair.level;
    const zone = addZone(up, [{ x: 3, y: 2 }]);
    up = zone.level;
    const lever = addMarker(up, { x: 3, y: 0 }, 'lever');
    up = toggleMarkerLink(lever.level, lever.marker.id, { kind: 'edge', levelId: up.id, ref: doorKey });
    up = toggleMarkerLink(up, lever.marker.id, { kind: 'zone', levelId: up.id, ref: zone.zone.id });
    const cellar = addRoom(
      DungeonLevelSchema.parse({ id: 'zwei', name: 'zwei', order: -1 }),
      rectCells({ x: 0, y: 0 }, { x: 2, y: 2 }),
      'Keller',
    ).level;
    let d = linkStairs(
      { levels: [up, cellar] },
      { levelId: up.id, stairId: stair.stair.id },
      { levelId: cellar.id, x: 1, y: 1 },
    );
    const rect = { x: 0, y: 0, w: 4, h: 3 };
    const clip = copyRegion(d.levels[0]!, rect, true);
    d = healStairs({ levels: [cutRegion(d.levels[0]!, rect), d.levels[1]!] });
    expect(d.levels[0]!.zones).toHaveLength(0);
    expect(d.levels[1]!.stairs[0]!.to).toBeNull();
    const placed = pasteStampIn(d, up.id, clip, { x: 10, y: 5 });
    const [top, below] = placed.levels;
    const moved = top!.stairs.find((s) => s.id === stair.stair.id)!;
    expect([moved.x, moved.y]).toEqual([10, 7]);
    expect(below!.stairs[0]!.to).toEqual({ levelId: up.id, stairId: stair.stair.id });
    expect(top!.zones[0]!.cells).toEqual([{ x: 13, y: 7 }]);
    const pulled = top!.markers[0]!;
    expect(pulled.links).toEqual([
      expect.objectContaining({ kind: 'edge', ref: edgeKeyBetween({ x: 11, y: 5 }, { x: 12, y: 5 }) }),
      expect.objectContaining({ kind: 'zone', ref: zone.zone.id }),
    ]);
    // Ein zweites Einfügen ist eine Kopie: eigene Kennungen, Treppe ohne Ziel, Hebel wirkt auf die Kopie.
    const again = pasteStampIn(placed, up.id, clip, { x: 20, y: 5 }).levels[0]!;
    const copy = again.markers.find((m) => m.x === 23)!;
    expect(copy.id).not.toBe(pulled.id);
    expect(again.stairs.find((s) => s.x === 20)!.to).toBeNull();
    const copyZone = again.zones.find((z) => z.cells[0]!.x === 23)!;
    expect(copy.links[1]!.ref).toBe(copyZone.id);
    expect(copy.links[0]!.ref).toBe(edgeKeyBetween({ x: 21, y: 5 }, { x: 22, y: 5 }));
  });

  it('auf eine andere Ebene verlegt, zeigt das Gegenstück dorthin – auch ungeheilt', () => {
    const stair = addStair(hall(), { x: 0, y: 2 });
    const cellar = addRoom(
      DungeonLevelSchema.parse({ id: 'zwei', name: 'zwei', order: -1 }),
      rectCells({ x: 0, y: 0 }, { x: 2, y: 2 }),
      'Keller',
    ).level;
    const attic = DungeonLevelSchema.parse({ id: 'drei', name: 'drei', order: 1 });
    const d = linkStairs(
      { levels: [stair.level, cellar, attic] },
      { levelId: stair.level.id, stairId: stair.stair.id },
      { levelId: cellar.id, x: 1, y: 1 },
    );
    const rect = { x: 0, y: 0, w: 4, h: 3 };
    const clip = copyRegion(d.levels[0]!, rect, true);
    const cut = { levels: [cutRegion(d.levels[0]!, rect), d.levels[1]!, d.levels[2]!] };
    const placed = pasteStampIn(cut, attic.id, clip, { x: 4, y: 4 });
    expect(placed.levels[1]!.stairs[0]!.to).toEqual({ levelId: attic.id, stairId: stair.stair.id });
  });
});
