/**
 * Befehle der Dungeons: anlegen, umbenennen, löschen, die Ebenen schreiben. Was sich an einer
 * Ebene ändert, rechnet `domain/dungeon.ts`; hier wird nur gespeichert. Mit der Welt verbunden ist
 * ein Dungeon über seinen Ort (`dungeon.placeId`) – und über den Ort mit einem Feld der Hexkarte.
 */
import type { CampaignDb } from '../../data/db';
import { addLevel, healStairs } from '../../domain/dungeon';
import { endTrial, startTrial } from '../../domain/dungeonPlay';
import { sameHex, type HexCoord } from '../../domain/hex';
import { createDungeon, type Dungeon, type DungeonLevel } from '../../domain/schema';
import { placeOnHex } from '../erkundung/inspect';
import { addFromWriting } from '../welt/writing';
import { pastsAside, pastsBack } from './pasts';

/** Ein neuer Dungeon mit einer ersten, leeren Ebene. Ohne Namen entsteht nichts. */
export function newDungeon(db: CampaignDb, name: string): Dungeon | null {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  const { dungeon } = addLevel({ levels: [] as DungeonLevel[] }, 'above');
  return db.put('dungeons', createDungeon({ name: clean, levels: dungeon.levels }));
}

export function patchDungeon(
  db: CampaignDb,
  id: string,
  change: Partial<Pick<Dungeon, 'name' | 'note' | 'cellFeet'>>,
): void {
  const dungeon = db.getSnapshot().dungeons[id];
  if (!dungeon) return;
  const name = change.name === undefined ? undefined : change.name.replace(/\s+/g, ' ').trim();
  if (name === '') return;
  db.patch('dungeons', id, { ...change, ...(name === undefined ? {} : { name }) });
}

/** Schreibt die Ebenen eines Dungeons; Etagenwechsel ohne Gegenstück verlieren dabei ihr Ziel. */
export function saveLevels(db: CampaignDb, id: string, levels: DungeonLevel[]): void {
  if (!db.getSnapshot().dungeons[id]) return;
  db.patch('dungeons', id, { levels: healStairs({ levels }).levels });
}

/**
 * Probelauf beginnen: Der Stand am Tisch liegt gespeichert beiseite (`dungeon.aside`), samt seinem
 * Verlauf für „Zurück“. Gibt false zurück, wenn schon einer läuft oder es den Dungeon nicht gibt.
 */
export function beginTrial(db: CampaignDb, id: string): boolean {
  const dungeon = db.getSnapshot().dungeons[id];
  const change = dungeon && startTrial(dungeon);
  if (!change) return false;
  pastsAside(id);
  db.patch('dungeons', id, change);
  return true;
}

/** Probelauf beenden: Der Stand am Tisch und sein Verlauf liegen wieder da wie vorher. */
export function finishTrial(db: CampaignDb, id: string): boolean {
  const dungeon = db.getSnapshot().dungeons[id];
  const change = dungeon && endTrial(dungeon);
  if (!change) return false;
  pastsBack(id);
  db.patch('dungeons', id, change);
  return true;
}

/** Löscht einen Dungeon. `undo` legt ihn wieder hin. */
export function removeDungeon(db: CampaignDb, id: string): (() => void) | null {
  const dungeon = db.getSnapshot().dungeons[id];
  if (!dungeon) return null;
  db.remove('dungeons', id);
  return () => {
    if (!db.getSnapshot().dungeons[id]) db.put('dungeons', dungeon);
  };
}

/**
 * „Gehört zu“: der Ort der Welt, der dieser Dungeon ist (null: keiner). Gibt `undo` zurück – null,
 * wenn es den Dungeon nicht gibt.
 */
export function setDungeonPlace(
  db: CampaignDb,
  dungeonId: string,
  placeId: string | null,
): (() => void) | null {
  const dungeon = db.getSnapshot().dungeons[dungeonId];
  if (!dungeon) return null;
  const before = dungeon.placeId ?? null;
  if (before === placeId) return () => {};
  db.patch('dungeons', dungeonId, { placeId });
  return () => {
    if (db.getSnapshot().dungeons[dungeonId]) db.patch('dungeons', dungeonId, { placeId: before });
  };
}

export type DungeonOnHex =
  | {
      placeId: string;
      /** Der Ort entstand dabei als Platzhalter (sonst war er schon da). */
      created: boolean;
      placeName: string;
      undo: () => void;
    }
  | { problem: string };

/**
 * Legt einen Dungeon auf ein Feld der Hexkarte: Hat er schon einen Ort, kommt der aufs Feld; sonst
 * wird der Ort seines Namens genommen oder als Platzhalter angelegt (`addFromWriting` – nie ein
 * zweiter). Der Dungeon gehört danach zu diesem Ort, das Feld trägt ihn (`placeOnHex`: steht er
 * woanders auf dieser Karte, zieht er um). Mit Rückgängig für Dungeon, Feld und Ort. null, wenn
 * Karte, Feld oder Dungeon fehlen.
 */
export function dungeonOnHex(
  db: CampaignDb,
  areaId: string,
  at: HexCoord,
  dungeonId: string,
  /** Wo ein dabei neu angelegter Ort liegt (Gebiet des Feldes, `erkundung/quickAdd.ts`). */
  parentId: string | null = null,
): DungeonOnHex | null {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  const dungeon = data.dungeons[dungeonId];
  if (!area || !dungeon || !area.hexes.some((hex) => sameHex(hex, at))) return null;
  const own = dungeon.placeId ? data.entities[dungeon.placeId] : undefined;
  const beforeHexes = area.hexes;
  const beforePlace = dungeon.placeId ?? null;
  return db.batch((): DungeonOnHex => {
    let place = own?.kind === 'place' ? own : null;
    let undoPlace: (() => void) | null = null;
    let created = false;
    if (!place) {
      const made = addFromWriting(db, { name: dungeon.name, kind: 'place', parentId });
      if (!made || made.entity.kind !== 'place')
        return {
          problem: made
            ? `„${dungeon.name}“ gibt es schon als Eintrag einer anderen Kategorie. Wähl unter „Gehört zu“ den Ort des Dungeons.`
            : 'Der Dungeon braucht einen Namen.',
        };
      place = made.entity;
      created = made.created;
      undoPlace = made.created ? made.undo : null;
    }
    const placeId = place.id;
    db.patch('dungeons', dungeonId, { placeId });
    db.patch('areas', areaId, { hexes: placeOnHex(beforeHexes, at, placeId) });
    return {
      placeId,
      created,
      placeName: place.name,
      undo: () =>
        db.batch(() => {
          if (db.getSnapshot().dungeons[dungeonId])
            db.patch('dungeons', dungeonId, { placeId: beforePlace });
          if (db.getSnapshot().areas[areaId]) db.patch('areas', areaId, { hexes: beforeHexes });
          undoPlace?.();
        }),
    };
  });
}
