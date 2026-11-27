/**
 * Gelände eines Dungeons (Wunsch des Spielleiters, 18. 11. 2026: „verschiedene Geländearten,
 * difficult terrain, … Höhlen“; Höhen in Fuß, Höhlen gemalt und erzeugt): was ein Feld für die
 * Regeln bedeutet, Höhen und Kletterei, schräge Wände, Höhlen, und Ausschnitte zum Kopieren,
 * Spiegeln und Drehen. Reine Rechnung; erzeugt wird nur Gestalt, nach festen Regeln
 * (`domain/random.ts`), nie Inhalt.
 */
import { cellKey, cellOfKey, cellsOfEdge, keyOf, paintTiles, rectCells } from './dungeon';
import { rngOf, seedOf } from './random';
import {
  newId,
  type Dungeon,
  type DungeonCell,
  type DungeonEffect,
  type DungeonLevel,
  type DungeonSave,
  type DungeonTile,
} from './schema';

// ── Was ein Feld bedeutet ──────────────────────────────────────────────────

export interface TileRule {
  /** Schwieriges Gelände: Jeder Schritt kostet doppelt. */
  slow: boolean;
  /** Man sieht nicht hindurch (nur hinein). */
  veil: boolean;
  /** Licht reicht nicht hinein; auch Dunkelsicht sieht dort nichts. */
  lightless: boolean;
  /** Löscht offene Flammen (Fackeln), wenn man hineingerät. */
  douses: boolean;
  /** Was beim Betreten zu entscheiden ist – der Weg meidet solche Felder, wenn es anders geht. */
  danger: { title: string; save: DungeonSave; dc: number | null; damage: string } | null;
}

const plain: TileRule = { slow: false, veil: false, lightless: false, douses: false, danger: null };

/** Die Regeln je Geländeart. Schaden und SG sind Vorgaben in eigenen Worten – der Spielleiter entscheidet. */
export const TILE_RULE: Record<DungeonTile, TileRule> = {
  floor: plain,
  secret: plain,
  bridge: plain,
  chasm: plain,
  air: plain,
  rubble: { ...plain, slow: true },
  water: { ...plain, slow: true },
  mud: { ...plain, slow: true },
  deep: {
    ...plain,
    slow: true,
    douses: true,
    danger: { title: 'Tiefes Wasser – schwimmen', save: 'str', dc: 10, damage: '' },
  },
  ice: {
    ...plain,
    danger: { title: 'Eis – rutschig', save: 'dex', dc: 10, damage: 'sonst liegend' },
  },
  lava: {
    ...plain,
    slow: true,
    danger: { title: 'Lava', save: 'none', dc: null, damage: '10W10 Feuer beim Betreten' },
  },
  acid: {
    ...plain,
    slow: true,
    danger: { title: 'Säure', save: 'none', dc: null, damage: '2W6 Säure beim Betreten' },
  },
  thorns: {
    ...plain,
    slow: true,
    danger: { title: 'Dornen', save: 'none', dc: null, damage: '1W4 Stich je Feld' },
  },
  web: {
    ...plain,
    slow: true,
    danger: { title: 'Spinnweben', save: 'str', dc: 12, damage: 'sonst festgehalten' },
  },
  fog: { ...plain, veil: true },
  dark: { ...plain, veil: true, lightless: true },
};

export const isRough = (level: DungeonLevel, cell: DungeonCell): boolean =>
  level.rough.includes(keyOf(cell));

/** Ist das Feld schwieriges Gelände – nach seiner Art oder weil der Spielleiter es so gesetzt hat? */
export function isSlow(level: DungeonLevel, cell: DungeonCell): boolean {
  const tile = level.tiles[keyOf(cell)];
  return (tile !== undefined && TILE_RULE[tile].slow) || isRough(level, cell);
}

/** Setzt oder nimmt schwieriges Gelände auf Bodenfeldern. */
export function setRough(
  level: DungeonLevel,
  cells: readonly DungeonCell[],
  on: boolean,
): DungeonLevel {
  const set = new Set(level.rough);
  for (const cell of cells) {
    const key = keyOf(cell);
    if (level.tiles[key] === undefined) continue;
    if (on) set.add(key);
    else set.delete(key);
  }
  return set.size === level.rough.length && [...set].every((k) => level.rough.includes(k))
    ? level
    : { ...level, rough: [...set] };
}

// ── Höhen ──────────────────────────────────────────────────────────────────

export const heightAt = (level: DungeonLevel, cell: DungeonCell): number =>
  level.heights[keyOf(cell)] ?? 0;

/** Setzt die Höhe von Bodenfeldern in Fuß; 0 nimmt den Eintrag weg. */
export function setHeights(
  level: DungeonLevel,
  cells: readonly DungeonCell[],
  feet: number,
): DungeonLevel {
  const heights = { ...level.heights };
  for (const cell of cells) {
    const key = keyOf(cell);
    if (level.tiles[key] === undefined) continue;
    if (feet === 0) delete heights[key];
    else heights[key] = Math.round(feet);
  }
  return { ...level, heights };
}

export interface HeightPlateau {
  feet: number;
  cells: DungeonCell[];
  /** Das Feld der Fläche, das ihrer Mitte am nächsten liegt – dort steht ihre Zahl. */
  at: DungeonCell;
}

/**
 * Zusammenhängende Flächen gleicher Höhe (Rückmeldung des Spielleiters, 19. 11. 2026: Höhere
 * Felder „sehen komisch aus, durch die +10 auf den einzelnen Feldern“): Die Zahl steht einmal je
 * Fläche, nicht auf jedem Feld. Zusammen hängt, was Seite an Seite liegt.
 */
export function heightPlateaus(heights: Readonly<Record<string, number>>): HeightPlateau[] {
  const seen = new Set<string>();
  const out: HeightPlateau[] = [];
  for (const [start, feet] of Object.entries(heights)) {
    if (seen.has(start) || !feet) continue;
    seen.add(start);
    const cells: DungeonCell[] = [];
    const stack = [cellOfKey(start)];
    while (stack.length) {
      const cell = stack.pop()!;
      cells.push(cell);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const key = cellKey(cell.x + dx, cell.y + dy);
        if (seen.has(key) || heights[key] !== feet) continue;
        seen.add(key);
        stack.push({ x: cell.x + dx, y: cell.y + dy });
      }
    }
    const cx = cells.reduce((sum, cell) => sum + cell.x, 0) / cells.length;
    const cy = cells.reduce((sum, cell) => sum + cell.y, 0) / cells.length;
    let at = cells[0]!;
    let best = Infinity;
    for (const cell of cells) {
      const far = (cell.x - cx) ** 2 + (cell.y - cy) ** 2;
      // Bei gleichem Abstand das Feld weiter oben links – so steht die Zahl fest.
      if (
        far < best - 1e-9 ||
        (Math.abs(far - best) <= 1e-9 && (cell.y < at.y || (cell.y === at.y && cell.x < at.x)))
      ) {
        best = far;
        at = cell;
      }
    }
    out.push({ feet, cells, at });
  }
  return out;
}

/** Bis zu diesem Unterschied geht man einfach weiter: eine Stufe, eine Rampe. */
export const STEP_FEET = 5;
/** Ab dieser Tiefe ist ein Schritt hinab ein Sturz. */
export const FALL_FEET = 10;

export interface Climb {
  /** Höhenunterschied in Fuß (positiv: hinauf). */
  diff: number;
  /** Zusätzliche Bewegung in Fuß: Klettern kostet doppelt. */
  extra: number;
  kind: 'level' | 'climb' | 'drop';
}

/** Was der Schritt von einem Feld ins andere an Höhe bedeutet. */
export function climbBetween(level: DungeonLevel, a: DungeonCell, b: DungeonCell): Climb {
  const diff = heightAt(level, b) - heightAt(level, a);
  if (Math.abs(diff) <= STEP_FEET) return { diff, extra: 0, kind: 'level' };
  if (diff > 0) return { diff, extra: diff, kind: 'climb' };
  return { diff, extra: 0, kind: -diff >= FALL_FEET ? 'drop' : 'level' };
}

/** Sturzschaden in Worten: 1W6 je zehn Fuß, höchstens 20W6. */
export function fallWords(feet: number): string {
  const dice = Math.min(20, Math.floor(Math.abs(feet) / 10));
  return dice > 0 ? `${dice}W6 Wucht` : 'kein Schaden';
}

// ── Schräge Wände ──────────────────────────────────────────────────────────

export type Corner = 'nw' | 'ne' | 'sw' | 'se';

/** Setzt die Fels-Ecke eines Bodenfelds (eine schräge Wand) oder nimmt sie weg. */
export function setCorner(
  level: DungeonLevel,
  cell: DungeonCell,
  corner: Corner | null,
): DungeonLevel {
  const key = keyOf(cell);
  if (level.tiles[key] === undefined) return level;
  const corners = { ...level.corners };
  if (corner === null || corners[key] === corner) delete corners[key];
  else corners[key] = corner;
  return { ...level, corners };
}

/** Die Ecke eines Feldes, der eine Stelle im Feld (Anteile 0–1) am nächsten liegt. */
export const cornerNear = (fx: number, fy: number): Corner =>
  `${fy < 0.5 ? 'n' : 's'}${fx < 0.5 ? 'w' : 'e'}` as Corner;

// ── Höhlen ─────────────────────────────────────────────────────────────────

/** Markiert Bodenfelder als Höhle (unregelmäßiger Rand) oder nimmt die Markierung weg. */
/**
 * Welche der gemalten Felder danach Höhle sind. Mit „als Höhle zeichnen“ alle. Ohne bleibt Höhle,
 * was Höhle war – Wasser in einer Höhle ist weiter Höhle –, außer es wird blanker Boden gemalt:
 * Der macht aus der Stelle gebauten Boden.
 */
export function caveAfterPaint(
  before: DungeonLevel,
  after: DungeonLevel,
  cells: readonly DungeonCell[],
  tile: DungeonTile,
  asCave: boolean,
): DungeonLevel {
  if (asCave) return setCave(after, cells, true);
  if (tile !== 'floor') return after;
  const was = new Set(before.cave);
  return setCave(
    after,
    cells.filter((cell) => was.has(keyOf(cell))),
    false,
  );
}

export function setCave(
  level: DungeonLevel,
  cells: readonly DungeonCell[],
  on: boolean,
): DungeonLevel {
  const set = new Set(level.cave);
  for (const cell of cells) {
    const key = keyOf(cell);
    if (on && level.tiles[key] !== undefined) set.add(key);
    else if (!on) set.delete(key);
  }
  return { ...level, cave: [...set] };
}

/**
 * Erzeugt die Gestalt einer Höhle in einem Rechteck – nach fester Regel, gleicher Ausgangswert
 * gibt dieselbe Höhle: zufällig gefüllt, mehrfach geglättet, dann nur das größte
 * zusammenhängende Stück. Kammern, Engstellen und Sackgassen entstehen von selbst.
 */
export function generateCave(
  rect: { x: number; y: number; w: number; h: number },
  seed: string,
): DungeonCell[] {
  const { w, h } = rect;
  if (w < 3 || h < 3) return [];
  const rng = rngOf(seedOf('höhle', seed, rect.x, rect.y, w, h));
  let open: boolean[][] = [];
  for (let y = 0; y < h; y++) {
    open.push([]);
    for (let x = 0; x < w; x++) open[y]!.push(rng.chance(0.56));
  }
  const at = (grid: boolean[][], x: number, y: number) =>
    x >= 0 && y >= 0 && x < w && y < h ? grid[y]![x]! : false;
  for (let pass = 0; pass < 4; pass++) {
    const next: boolean[][] = [];
    for (let y = 0; y < h; y++) {
      next.push([]);
      for (let x = 0; x < w; x++) {
        let around = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && at(open, x + dx, y + dy)) around++;
        next[y]!.push(around >= 5 || (at(open, x, y) && around >= 4));
      }
    }
    open = next;
  }
  // Das größte zusammenhängende Stück.
  const seen = new Set<string>();
  let best: DungeonCell[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!open[y]![x] || seen.has(cellKey(x, y))) continue;
      const part: DungeonCell[] = [];
      const queue: DungeonCell[] = [{ x, y }];
      seen.add(cellKey(x, y));
      while (queue.length > 0) {
        const cell = queue.pop()!;
        part.push(cell);
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nx = cell.x + dx;
          const ny = cell.y + dy;
          const key = cellKey(nx, ny);
          if (!at(open, nx, ny) || seen.has(key)) continue;
          seen.add(key);
          queue.push({ x: nx, y: ny });
        }
      }
      if (part.length > best.length) best = part;
    }
  return best.map((cell) => ({ x: cell.x + rect.x, y: cell.y + rect.y }));
}

// ── Ausschnitte: kopieren, spiegeln, drehen, einfügen ──────────────────────

type Stamped = Pick<
  DungeonLevel,
  | 'tiles'
  | 'roomOf'
  | 'rooms'
  | 'edges'
  | 'traps'
  | 'markers'
  | 'dwellers'
  | 'heights'
  | 'rough'
  | 'cave'
  | 'corners'
  | 'stairs'
  | 'zones'
>;

/**
 * Wirkungen auf Kanten im Ausschnitt tragen diese Ebene: Ihr `ref` ist die Kante im Ausschnitt;
 * `zone.edgeRef` einer solchen Kante beginnt mit `~`.
 */
export const IN_STAMP = '~';

/** Ein Ausschnitt einer Ebene, gemessen von seiner linken oberen Ecke. */
export interface Stamp extends Stamped {
  w: number;
  h: number;
  /** Die Ebene, aus der er stammt. */
  fromLevelId: string;
  /** Kante im Ausschnitt → ihr Schlüssel an der alten Stelle (zum Umhängen nach dem Ausschneiden). */
  edgeFrom: Record<string, string>;
  /** Ausgeschnitten: Beim ersten Einfügen bleibt es dasselbe Ding – mit Treppen und Wirkungen. */
  cut: boolean;
}

/** Eine Kante, deren Felder beide um `at` verschoben sind („x,y,n“ hängt am Feld b). */
function shiftEdgeKey(key: string, at: DungeonCell): string {
  const { b, side } = cellsOfEdge(key);
  return `${b.x + at.x},${b.y + at.y},${side}`;
}

/** Hebt alles in einem Rechteck als Ausschnitt heraus – die Ebene bleibt, wie sie ist. */
export function copyRegion(
  level: DungeonLevel,
  rect: { x: number; y: number; w: number; h: number },
  cut = false,
): Stamp {
  const inside = (c: DungeonCell) =>
    c.x >= rect.x && c.y >= rect.y && c.x < rect.x + rect.w && c.y < rect.y + rect.h;
  const rel = <T extends DungeonCell>(c: T): T => ({ ...c, x: c.x - rect.x, y: c.y - rect.y });
  const relKey = (key: string) => keyOf(rel(cellOfKey(key)));
  const pickKeys = <V>(record: Record<string, V>): Record<string, V> =>
    Object.fromEntries(
      Object.entries(record)
        .filter(([key]) => inside(cellOfKey(key)))
        .map(([key, value]) => [relKey(key), value]),
    );
  const edges: Stamp['edges'] = {};
  const edgeFrom: Record<string, string> = {};
  const relEdge = new Map<string, string>();
  for (const [key, edge] of Object.entries(level.edges)) {
    const { a, b, side } = cellsOfEdge(key);
    // Nur Kanten, deren beide Felder im Ausschnitt liegen – Türen nach draußen bleiben draußen.
    if (!inside(a) || !inside(b)) continue;
    const moved = rel(b);
    const relKey = `${moved.x},${moved.y},${side}`;
    edges[relKey] = edge;
    edgeFrom[relKey] = key;
    relEdge.set(key, relKey);
  }
  // Wirkungen auf Kanten im Ausschnitt gehen mit ihnen.
  const relLinks = (links: DungeonEffect[]): DungeonEffect[] =>
    links.map((e) =>
      e.kind === 'edge' && e.levelId === level.id && relEdge.has(e.ref)
        ? { ...e, levelId: IN_STAMP, ref: relEdge.get(e.ref)! }
        : e,
    );
  const roomOf = pickKeys(level.roomOf);
  const used = new Set(Object.values(roomOf));
  return {
    w: rect.w,
    h: rect.h,
    fromLevelId: level.id,
    edgeFrom,
    cut,
    stairs: level.stairs.filter(inside).map(rel),
    zones: level.zones
      .filter((zone) => zone.cells.length > 0 && zone.cells.every(inside))
      .map((zone) => ({
        ...zone,
        cells: zone.cells.map(rel),
        links: relLinks(zone.links),
        edgeRef: relEdge.has(zone.edgeRef) ? IN_STAMP + relEdge.get(zone.edgeRef)! : zone.edgeRef,
      })),
    tiles: pickKeys(level.tiles),
    roomOf,
    rooms: level.rooms.filter((room) => used.has(room.id)),
    edges,
    traps: level.traps
      .filter((trap) => trap.cells.every(inside))
      .map((trap) => ({
        ...trap,
        cells: trap.cells.map(rel),
        spots: trap.spots.filter(inside).map(rel),
      })),
    markers: level.markers
      .filter(inside)
      .map((m) => ({ ...rel(m), links: relLinks(m.links) })),
    dwellers: level.dwellers
      .filter(inside)
      .map((d) => ({ ...rel(d), route: d.route.filter(inside).map(rel) })),
    heights: pickKeys(level.heights),
    rough: level.rough.filter((key) => inside(cellOfKey(key))).map(relKey),
    cave: level.cave.filter((key) => inside(cellOfKey(key))).map(relKey),
    corners: pickKeys(level.corners),
  };
}

const ROT_CORNER: Record<Corner, Corner> = { nw: 'ne', ne: 'se', se: 'sw', sw: 'nw' };
const FLIP_CORNER: Record<Corner, Corner> = { nw: 'ne', ne: 'nw', sw: 'se', se: 'sw' };

/** Bildet einen Ausschnitt ab: jedes Feld und jede Kante über dieselbe Regel. */
function mapStamp(
  stamp: Stamp,
  size: { w: number; h: number },
  cell: (c: DungeonCell) => DungeonCell,
  corner: (c: Corner) => Corner,
): Stamp {
  const mapCell = <T extends DungeonCell>(c: T): T => ({ ...c, ...cell(c) });
  const mapKey = (key: string) => keyOf(cell(cellOfKey(key)));
  const mapRecord = <V>(record: Record<string, V>): Record<string, V> =>
    Object.fromEntries(Object.entries(record).map(([key, value]) => [mapKey(key), value]));
  const mapEdge = (key: string): { key: string; swapped: boolean } => {
    const { a, b } = cellsOfEdge(key);
    const na = cell(a);
    const nb = cell(b);
    const vertical = na.y === nb.y;
    const first = vertical ? (na.x < nb.x ? na : nb) : na.y < nb.y ? na : nb;
    const second = first === na ? nb : na;
    return { key: `${second.x},${second.y},${vertical ? 'w' : 'n'}`, swapped: first !== na };
  };
  const edges: Stamp['edges'] = {};
  for (const [key, edge] of Object.entries(stamp.edges)) {
    const mapped = mapEdge(key);
    // Eine Einbahntür zeigt weiter in dieselbe Richtung, auch wenn ihre Felder die Plätze tauschen.
    const oneWay =
      edge.oneWay === 'none' || !mapped.swapped
        ? edge.oneWay
        : edge.oneWay === 'ab'
          ? 'ba'
          : 'ab';
    edges[mapped.key] = { ...edge, oneWay };
  }
  const mapLinks = (links: DungeonEffect[]): DungeonEffect[] =>
    links.map((e) =>
      e.kind === 'edge' && e.levelId === IN_STAMP ? { ...e, ref: mapEdge(e.ref).key } : e,
    );
  return {
    ...size,
    fromLevelId: stamp.fromLevelId,
    cut: stamp.cut,
    edgeFrom: Object.fromEntries(
      Object.entries(stamp.edgeFrom).map(([key, from]) => [mapEdge(key).key, from]),
    ),
    stairs: stamp.stairs.map(mapCell),
    zones: stamp.zones.map((z) => ({
      ...z,
      cells: z.cells.map(mapCell),
      links: mapLinks(z.links),
      edgeRef: z.edgeRef.startsWith(IN_STAMP)
        ? IN_STAMP + mapEdge(z.edgeRef.slice(IN_STAMP.length)).key
        : z.edgeRef,
    })),
    tiles: mapRecord(stamp.tiles),
    roomOf: mapRecord(stamp.roomOf),
    // Rund bleibt ein Raum nur ungedreht – sonst ist er ein Raum aus seinen Feldern.
    rooms: stamp.rooms.map((room) => ({ ...room, round: null })),
    edges,
    traps: stamp.traps.map((t) => ({
      ...t,
      cells: t.cells.map(mapCell),
      spots: t.spots.map(mapCell),
    })),
    markers: stamp.markers.map((m) => ({ ...mapCell(m), links: mapLinks(m.links) })),
    dwellers: stamp.dwellers.map((d) => ({ ...mapCell(d), route: d.route.map(mapCell) })),
    heights: mapRecord(stamp.heights),
    rough: stamp.rough.map(mapKey),
    cave: stamp.cave.map(mapKey),
    corners: Object.fromEntries(
      Object.entries(stamp.corners).map(([key, c]) => [mapKey(key), corner(c)]),
    ),
  };
}

/** Dreht einen Ausschnitt um ein Viertel im Uhrzeigersinn. */
export const rotateStamp = (stamp: Stamp): Stamp =>
  mapStamp(
    stamp,
    { w: stamp.h, h: stamp.w },
    (c) => ({ x: stamp.h - 1 - c.y, y: c.x }),
    (c) => ROT_CORNER[c],
  );

/** Spiegelt einen Ausschnitt an seiner senkrechten Mitte (links und rechts tauschen). */
export const mirrorStamp = (stamp: Stamp): Stamp =>
  mapStamp(
    stamp,
    { w: stamp.w, h: stamp.h },
    (c) => ({ x: stamp.w - 1 - c.x, y: c.y }),
    (c) => FLIP_CORNER[c],
  );

/** Die Kennungen der Dinge in einem Ausschnitt. */
const stampIds = (stamp: Stamp): Set<string> =>
  new Set([
    ...stamp.traps.map((t) => t.id),
    ...stamp.markers.map((m) => m.id),
    ...stamp.dwellers.map((d) => d.id),
    ...stamp.zones.map((z) => z.id),
    ...stamp.stairs.map((s) => s.id),
  ]);

/**
 * Legt einen Ausschnitt auf die Ebene – was dort lag, weicht. Räume, Fallen, Einrichtung,
 * Bewohner, Auslöser und Etagenwechsel bekommen neue Kennungen: Es ist eine Kopie, nie dasselbe
 * Ding zweimal; ein kopierter Etagenwechsel hat noch kein Ziel. Wirkungen innerhalb des
 * Ausschnitts zeigen auf die Kopie. Mit `keep` (ausgeschnitten, `pasteStampIn`) bleibt jedes Ding,
 * was es war.
 */
export function pasteStamp(
  level: DungeonLevel,
  stamp: Stamp,
  at: DungeonCell,
  keep = false,
): DungeonLevel {
  const own = stampIds(stamp);
  const fresh = new Map<string, string>();
  const idOf = (id: string) => {
    if (keep) return id;
    if (!fresh.has(id)) fresh.set(id, newId());
    return fresh.get(id)!;
  };
  const links = (list: DungeonEffect[]): DungeonEffect[] =>
    list.map((e) =>
      e.kind === 'edge' && e.levelId === IN_STAMP
        ? { ...e, levelId: level.id, ref: shiftEdgeKey(e.ref, at) }
        : e.levelId === stamp.fromLevelId && own.has(e.ref)
          ? { ...e, levelId: level.id, ref: idOf(e.ref) }
          : e,
    );
  const move = <T extends DungeonCell>(c: T): T => ({ ...c, x: c.x + at.x, y: c.y + at.y });
  const moveKey = (key: string) => keyOf(move(cellOfKey(key)));
  const inside = (c: DungeonCell) =>
    c.x >= at.x && c.y >= at.y && c.x < at.x + stamp.w && c.y < at.y + stamp.h;
  const outsideKeys = <V>(record: Record<string, V>): Record<string, V> =>
    Object.fromEntries(Object.entries(record).filter(([key]) => !inside(cellOfKey(key))));
  const placed = <V>(record: Record<string, V>): Record<string, V> =>
    Object.fromEntries(Object.entries(record).map(([key, value]) => [moveKey(key), value]));
  const roomIds = new Map(stamp.rooms.map((room) => [room.id, newId()]));
  const edges = Object.fromEntries(
    Object.entries(level.edges).filter(([key]) => {
      const { a, b } = cellsOfEdge(key);
      return !inside(a) && !inside(b);
    }),
  );
  for (const [key, edge] of Object.entries(stamp.edges)) {
    const { b, side } = cellsOfEdge(key);
    const moved = move(b);
    edges[`${moved.x},${moved.y},${side}`] = edge;
  }
  const roomOf = {
    ...outsideKeys(level.roomOf),
    ...Object.fromEntries(
      Object.entries(stamp.roomOf).map(([key, id]) => [moveKey(key), roomIds.get(id) ?? id]),
    ),
  };
  const used = new Set(Object.values(roomOf));
  return {
    ...level,
    tiles: { ...outsideKeys(level.tiles), ...placed(stamp.tiles) },
    roomOf,
    rooms: [
      ...level.rooms.filter((room) => used.has(room.id)),
      ...stamp.rooms.map((room) => ({ ...room, id: roomIds.get(room.id)!, spanId: null })),
    ],
    edges,
    traps: [
      ...level.traps
        .map((t) => ({
          ...t,
          cells: t.cells.filter((c) => !inside(c)),
          spots: t.spots.filter((c) => !inside(c)),
        }))
        .filter((t) => t.cells.length > 0),
      ...stamp.traps.map((t) => ({
        ...t,
        id: idOf(t.id),
        cells: t.cells.map(move),
        spots: t.spots.map(move),
      })),
    ],
    stairs: [
      ...level.stairs.filter((s) => !inside(s)),
      ...stamp.stairs.map((s) => ({ ...move(s), id: idOf(s.id), to: keep ? s.to : null })),
    ],
    markers: [
      ...level.markers.filter((m) => !inside(m)),
      ...stamp.markers.map((m) => ({ ...move(m), id: idOf(m.id), links: links(m.links) })),
    ],
    dwellers: [
      ...level.dwellers.filter((d) => !inside(d)),
      ...stamp.dwellers.map((d) => ({ ...move(d), id: idOf(d.id), route: d.route.map(move) })),
    ],
    zones: [
      ...level.zones
        .map((z) => ({ ...z, cells: z.cells.filter((c) => !inside(c)) }))
        .filter((z, i) => z.cells.length > 0 || level.zones[i]!.cells.length === 0),
      ...stamp.zones.map((z) => ({
        ...z,
        id: idOf(z.id),
        cells: z.cells.map(move),
        links: links(z.links),
        edgeRef: z.edgeRef.startsWith(IN_STAMP)
          ? shiftEdgeKey(z.edgeRef.slice(IN_STAMP.length), at)
          : z.edgeRef,
        dwellerRef: z.dwellerRef && own.has(z.dwellerRef) ? idOf(z.dwellerRef) : z.dwellerRef,
      })),
    ],
    heights: { ...outsideKeys(level.heights), ...placed(stamp.heights) },
    rough: [...level.rough.filter((key) => !inside(cellOfKey(key))), ...stamp.rough.map(moveKey)],
    cave: [...level.cave.filter((key) => !inside(cellOfKey(key))), ...stamp.cave.map(moveKey)],
    corners: { ...outsideKeys(level.corners), ...placed(stamp.corners) },
  };
}

/**
 * Schneidet ein Rechteck aus: Es wird Fels, Auslöser ganz darin verschwinden mit ihm (sie liegen
 * im Ausschnitt, `copyRegion(…, true)`).
 */
export function cutRegion(
  level: DungeonLevel,
  rect: { x: number; y: number; w: number; h: number },
): DungeonLevel {
  const inside = (c: DungeonCell) =>
    c.x >= rect.x && c.y >= rect.y && c.x < rect.x + rect.w && c.y < rect.y + rect.h;
  const rock = paintTiles(
    level,
    rectCells(rect, { x: rect.x + rect.w - 1, y: rect.y + rect.h - 1 }),
    null,
  );
  return {
    ...rock,
    zones: rock.zones
      .filter((z) => z.cells.length === 0 || !z.cells.every(inside))
      .map((z) => (z.cells.some(inside) ? { ...z, cells: z.cells.filter((c) => !inside(c)) } : z)),
  };
}

/**
 * Fügt einen Ausschnitt auf einer Ebene des Dungeons ein. Ist er ausgeschnitten und liegt noch
 * nirgends, ist es ein Verlegen: Dinge behalten ihre Kennung, Etagenwechsel ihr Gegenstück (das
 * wieder auf sie zeigt), und Schalter und Auslöser auf allen Ebenen, die auf seine Türen oder Dinge
 * wirkten, wirken danach auf sie an der neuen Stelle. Sonst ist es eine Kopie (`pasteStamp`).
 */
export function pasteStampIn<D extends Pick<Dungeon, 'levels'>>(
  dungeon: D,
  levelId: string,
  stamp: Stamp,
  at: DungeonCell,
): D {
  const target = dungeon.levels.find((l) => l.id === levelId);
  if (!target) return dungeon;
  const own = stampIds(stamp);
  const present = new Set(
    dungeon.levels.flatMap((l) => [
      ...l.traps.map((t) => t.id),
      ...l.markers.map((m) => m.id),
      ...l.dwellers.map((d) => d.id),
      ...l.zones.map((z) => z.id),
      ...l.stairs.map((s) => s.id),
    ]),
  );
  const keep = stamp.cut && ![...own].some((id) => present.has(id));
  const pasted = pasteStamp(target, stamp, at, keep);
  if (!keep)
    return { ...dungeon, levels: dungeon.levels.map((l) => (l.id === levelId ? pasted : l)) };
  const from = stamp.fromLevelId;
  const edgeTo = new Map(
    Object.entries(stamp.edgeFrom).map(([rel, old]) => [old, shiftEdgeKey(rel, at)] as const),
  );
  const relink = (list: DungeonEffect[]): DungeonEffect[] =>
    list.map((e) =>
      e.levelId !== from
        ? e
        : e.kind === 'edge'
          ? edgeTo.has(e.ref)
            ? { ...e, levelId, ref: edgeTo.get(e.ref)! }
            : e
          : own.has(e.ref)
            ? { ...e, levelId }
            : e,
    );
  const back = new Map(
    stamp.stairs.filter((s) => s.to).map((s) => [s.to!.stairId, s.id] as const),
  );
  const levels = dungeon.levels.map((l) => {
    const level = l.id === levelId ? pasted : l;
    return {
      ...level,
      // Die eingefügten Dinge sind schon umgehängt.
      markers: level.markers.map((m) => (own.has(m.id) ? m : { ...m, links: relink(m.links) })),
      zones: level.zones.map((z) =>
        own.has(z.id)
          ? z
          : {
              ...z,
              links: relink(z.links),
              edgeRef:
                level.id === from && from === levelId && edgeTo.has(z.edgeRef)
                  ? edgeTo.get(z.edgeRef)!
                  : z.edgeRef,
            },
      ),
      // Das Gegenstück eines verlegten Etagenwechsels zeigt wieder auf ihn.
      stairs: level.stairs.map((s) =>
        // Auch wenn es noch auf die alte Ebene zeigt (der Stand wurde zwischendurch nicht geheilt).
        back.has(s.id) && (s.to === null || s.to.stairId === back.get(s.id))
          ? { ...s, to: { levelId, stairId: back.get(s.id)! } }
          : s,
      ),
    };
  });
  return { ...dungeon, levels };
}
