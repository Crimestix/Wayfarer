/**
 * „Was ist hier?“ – die Zeile oben im Feld der Hexkarte (Entwurf `docs/HEXKARTE-BELEBEN.md`,
 * Schritt 2): Ein Name wird zum Ort (vorhanden oder als Platzhalter), ein Dungeon zum Dungeon,
 * „3 Wölfe“ zum Bau. Freier Text wird Fundstelle, Verborgenes oder Notiz – aber nur, wenn der
 * Spielleiter diese Zeile wählt. Nach dem Muster von `domain/pick.ts` (`pickRows`/`enterAction`):
 * Die Eingabetaste nimmt nur den genauen Namen oder die markierte Zeile, nie einen ähnlichen
 * Treffer; ohne genauen Treffer die erste Zeile zum Anlegen. Wayfarer rät nie.
 *
 * Dazu, wohin ein neuer Ort gehört (`newPlaceParent`: Gebiet des Feldes, sonst Ort der Karte, sonst
 * die gemeinsame Gegend von Start und Ziel), welche Orte noch nicht auf der Karte stehen
 * (`unplacedPlaces`) und was das Ziehen eines Ortspunkts tut (`dropOutcome`, `dropPlace`).
 *
 * Reine Funktionen, ohne React. Geschrieben wird über `quickAddActions.ts`.
 */
import { orderPicks, hasName, nameKey } from '../../domain/pick';
import { hasStatBlock } from '../../domain/creature';
import {
  entitiesOfKind,
  placeAncestors,
  placeSubtreeIds,
  searchEntities,
} from '../../domain/derive';
import { hexKey, sameHex, type HexCoord } from '../../domain/hex';
import { isRock } from '../../domain/passages';
import type {
  Area,
  CampaignData,
  Creature,
  Dungeon,
  Entity,
  Hex,
  Place,
} from '../../domain/schema';
import { isUnderground as isPlaceUnderground } from '../../domain/underground';
import { placeProblem, type PlaceProblem } from './press';

/** Was freier Text am Feld werden kann – nur, wenn der Spielleiter es wählt. */
export type HexTextField = 'feature' | 'hidden' | 'note';

export type HexAddRow =
  /**
   * Ein Ort der Welt auf dieses Feld. `dungeon`: der Dungeon, der zu diesem Ort gehört;
   * `elsewhere`: Er steht schon auf einem anderen Feld dieser Karte – er zieht hierher.
   */
  | { type: 'place'; place: Place; dungeon: Dungeon | null; elsewhere: boolean }
  /** „„X“ neu als Ort“ – ein Platzhalter, gleich auf dem Feld. */
  | { type: 'newPlace'; name: string }
  /** Ein Dungeon, der noch keinem Ort dieses Namens gehört. */
  | { type: 'dungeon'; dungeon: Dungeon }
  /** „„X“ neu als Dungeon“. */
  | { type: 'newDungeon'; name: string }
  /** Ein Bau: ein Wesen des Bestiariums mit Anzahl. `exact`: Der Name passt genau (auch als Mehrzahl). */
  | { type: 'lair'; creature: Creature; count: number; exact: boolean; noStats: boolean }
  /** „„X“ neu als Wesen“ (nur mit Namen – Werte fehlen noch) mit einem Bau. */
  | { type: 'newCreature'; name: string; count: number }
  /** Den Namen gibt es schon, aber nicht als Ort – nur ein Hinweis. */
  | { type: 'taken'; entity: Entity }
  /** Der Text als Fundstelle, Verborgenes oder Notiz. */
  | { type: 'text'; field: HexTextField; text: string };

/** Wie viele Treffer je Sorte die Zeile höchstens zeigt. */
const PLACE_ROWS = 6;
const DUNGEON_ROWS = 3;
const CREATURE_ROWS = 3;

const NUMBER_WORDS: Record<string, number> = {
  ein: 1,
  eine: 1,
  einen: 1,
  zwei: 2,
  drei: 3,
  vier: 4,
  fünf: 5,
  sechs: 6,
  sieben: 7,
  acht: 8,
  neun: 9,
  zehn: 10,
  elf: 11,
  zwölf: 12,
};

/**
 * Liest eine Anzahl vor dem Namen: „3 Wölfe“, „3× Wolf“, „drei Wölfe“. Ohne Anzahl: null. Die
 * Anzahl liegt zwischen 1 und 999.
 */
export function readCount(query: string): { count: number; name: string } | null {
  const text = query.replace(/\s+/g, ' ').trim();
  const digits =
    /^(\d{1,3})\s*[x×]?\s+(.+)$/i.exec(text) ?? /^(\d{1,3})\s*[x×]\s*(.+)$/i.exec(text);
  if (digits) {
    const count = Number(digits[1]);
    return count >= 1 ? { count, name: digits[2]!.trim() } : null;
  }
  const word = /^(\S+)\s+(.+)$/.exec(text);
  const count = word ? NUMBER_WORDS[word[1]!.toLocaleLowerCase('de')] : undefined;
  return count && word ? { count, name: word[2]!.trim() } : null;
}

const plain = (text: string): string =>
  nameKey(text).replace(/äu/g, 'au').replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u');

/** Die Formen eines Wortes ohne die üblichen Endungen der Mehrzahl: „Wölfe“ → „wolf“, „Ratten“ → „ratte“. */
function singulars(word: string): Set<string> {
  const key = plain(word);
  const out = new Set([key]);
  for (const end of ['nen', 'en', 'er', 'e', 'n', 's'])
    if (key.length > end.length + 2 && key.endsWith(end)) out.add(key.slice(0, -end.length));
  return out;
}

/** Heißt das Wesen so – genau oder in der Mehrzahl („Wölfe“ für „Wolf“)? */
export function namesCreature(creature: Pick<Creature, 'name'>, word: string): boolean {
  if (nameKey(creature.name) === nameKey(word)) return true;
  return singulars(word).has(plain(creature.name));
}

/**
 * Steht das Wesen in der Mehrzahl des Wortes da („Wölfe“ für „Wolf“)? So findet „1 Wolf“ ein
 * Platzhalter-Wesen, das aus „/kampf 3 Wölfe“ entstand – nur als letzter Ausweg (`creatureByName`).
 */
export const creatureIsPluralOf = (creature: Pick<Creature, 'name'>, word: string): boolean =>
  singulars(creature.name).has(plain(word));

/** Liegt das Feld im Fels (eine Karte mit Gängen, durch dieses Feld führt keiner)? */
const inRock = (hex: Hex): boolean => hex.exits !== null && isRock(hex);

/**
 * Liegt das Feld unter der Erde (Gänge oder Grundgelände Unterreich)? Wie `placesBelowOnHexes`:
 * Ein Ort, der hier entsteht, liegt unter der Erde.
 */
export const fieldBelow = (hex: Pick<Hex, 'exits' | 'terrain'>): boolean =>
  hex.exits !== null || hex.terrain === 'underdark';

/** Liegt die Karte unter der Erde – hat sie Gänge oder ist jedes Feld Unterreich? */
export const mapBelow = (area: Pick<Area, 'hexes'>): boolean =>
  area.hexes.length > 0 &&
  (area.hexes.some((hex) => hex.exits !== null) || area.hexes.every(fieldBelow));

/**
 * Die Zeilen unter „Was ist hier?“, von oben nach unten. Mit einer Anzahl („3 Wölfe“) stehen die
 * Wesen vorn, sonst die Orte. Leer ohne Text.
 */
export function hexAddRows(
  data: CampaignData,
  area: Pick<Area, 'hexes'>,
  hex: Hex,
  query: string,
): HexAddRow[] {
  const name = query.replace(/\s+/g, ' ').trim();
  if (!name) return [];
  const key = nameKey(name);
  const counted = readCount(name);

  const places = orderPicks(
    data,
    searchEntities(data, name, { kinds: ['place'], limit: Number.MAX_SAFE_INTEGER }),
    name,
  )
    .filter((entity): entity is Place => entity.kind === 'place' && entity.id !== hex.placeId)
    .slice(0, PLACE_ROWS);
  const dungeonOf = (placeId: string) =>
    Object.values(data.dungeons).find((dungeon) => dungeon.placeId === placeId) ?? null;
  const onMap = new Set(area.hexes.flatMap((entry) => (entry.placeId ? [entry.placeId] : [])));
  const placeRows: HexAddRow[] = places.map((place) => ({
    type: 'place',
    place,
    dungeon: dungeonOf(place.id),
    elsewhere: onMap.has(place.id),
  }));
  const shownPlaces = new Set(places.map((place) => place.id));

  const dungeons = Object.values(data.dungeons)
    .filter(
      (dungeon) =>
        nameKey(dungeon.name).includes(key) &&
        !(dungeon.placeId && (shownPlaces.has(dungeon.placeId) || dungeon.placeId === hex.placeId)),
    )
    .sort(
      (a, b) =>
        Number(nameKey(b.name) === key) - Number(nameKey(a.name) === key) ||
        a.name.localeCompare(b.name, 'de'),
    )
    .slice(0, DUNGEON_ROWS);
  const dungeonRows: HexAddRow[] = dungeons.map((dungeon) => ({ type: 'dungeon', dungeon }));

  const creatureWord = counted?.name ?? name;
  const creatureKey = nameKey(creatureWord);
  // Im Fels haust niemand – dort steht kein Bau zur Wahl (`handLairSpot`).
  const creatures = Object.values(data.creatures)
    .filter(
      (creature) =>
        !inRock(hex) &&
        (namesCreature(creature, creatureWord) || nameKey(creature.name).includes(creatureKey)),
    )
    .sort(
      (a, b) =>
        Number(namesCreature(b, creatureWord)) - Number(namesCreature(a, creatureWord)) ||
        a.name.localeCompare(b.name, 'de'),
    )
    .slice(0, CREATURE_ROWS);
  const lairRows: HexAddRow[] = creatures.map((creature) => ({
    type: 'lair',
    creature,
    count: counted?.count ?? 1,
    exact: namesCreature(creature, creatureWord),
    noStats: !hasStatBlock(data.creatures, creature.id),
  }));

  // Wer genau so heißt, aber kein Ort ist: nur ein Hinweis – nie ein zweiter Eintrag des Namens.
  const named = Object.values(data.entities).filter((entity) => hasName(entity, key));
  const taken: HexAddRow[] = named
    .filter((entity) => entity.kind !== 'place')
    .map((entity) => ({ type: 'taken', entity }));
  const create: HexAddRow[] = [];
  if (
    counted &&
    !inRock(hex) &&
    !creatures.some((creature) => namesCreature(creature, creatureWord))
  )
    create.push({ type: 'newCreature', name: counted.name, count: counted.count });
  if (!named.length) create.push({ type: 'newPlace', name });
  const dungeonNamed = Object.values(data.dungeons).some(
    (dungeon) => nameKey(dungeon.name) === key,
  );
  // Ein neuer Dungeon braucht einen Ort: den des Feldes, einen Ort dieses Namens oder einen neuen.
  if (!dungeonNamed && (hex.placeId || named.every((entity) => entity.kind === 'place')))
    create.push({ type: 'newDungeon', name });

  const text: HexAddRow[] = (['feature', 'hidden', 'note'] as const)
    .filter((field) => field === 'note' || !inRock(hex))
    .map((field) => ({ type: 'text', field, text: name }));

  return counted
    ? [...lairRows, ...placeRows, ...dungeonRows, ...taken, ...create, ...text]
    : [...placeRows, ...dungeonRows, ...lairRows, ...taken, ...create, ...text];
}

/** Lässt sich die Zeile mit den Pfeiltasten markieren und nehmen? */
export const isHexAddChoice = (row: HexAddRow): boolean => row.type !== 'taken';

/** Die nächste markierbare Zeile; von „nichts markiert“ aus die erste bzw. letzte. */
export function moveHexAddMark(
  rows: readonly HexAddRow[],
  marked: number | null,
  step: 1 | -1,
): number | null {
  const choices = rows
    .map((row, index) => (isHexAddChoice(row) ? index : -1))
    .filter((i) => i >= 0);
  if (!choices.length) return null;
  const at = marked === null ? -1 : choices.indexOf(marked);
  if (at < 0) return step > 0 ? choices[0]! : choices[choices.length - 1]!;
  return choices[(at + step + choices.length) % choices.length]!;
}

/**
 * Was die Eingabetaste tut: die markierte Zeile; sonst der eine Treffer, der genau so heißt (Ort,
 * Dungeon, mit Anzahl ein Wesen – auch in der Mehrzahl); sonst die erste Zeile zum Anlegen. Mehrere
 * genaue Treffer: nichts – dann wählt der Spielleiter mit den Pfeiltasten. Freier Text wird nie von
 * selbst Fundstelle, Verborgenes oder Notiz.
 */
export function hexAddAction(
  rows: readonly HexAddRow[],
  marked: number | null,
  query: string,
): HexAddRow | null {
  if (marked !== null) {
    const row = rows[marked];
    return row && isHexAddChoice(row) ? row : null;
  }
  const name = query.replace(/\s+/g, ' ').trim();
  const key = nameKey(name);
  if (!key) return null;
  const counted = readCount(name) !== null;
  const exact = rows.filter(
    (row) =>
      (row.type === 'place' && hasName(row.place, key)) ||
      (row.type === 'dungeon' && nameKey(row.dungeon.name) === key) ||
      (row.type === 'lair' && row.exact && (counted || nameKey(row.creature.name) === key)),
  );
  if (exact.length === 1) return exact[0]!;
  if (exact.length > 1) return null;
  return (
    rows.find(
      (row) => row.type === 'newCreature' || row.type === 'newPlace' || row.type === 'newDungeon',
    ) ?? null
  );
}

// ── Wohin ein neuer Ort gehört ─────────────────────────────────────────────

const placeIdOf = (data: CampaignData, id: string | null | undefined): string | null =>
  id && data.entities[id]?.kind === 'place' ? id : null;

/** Die Orte von `id` aufwärts – er selbst zuerst. */
const chainOf = (data: CampaignData, id: string): string[] => [
  id,
  ...placeAncestors(data, id).map((place) => place.id),
];

/** Der nächste Ort, in dem Start und Ziel beide liegen (einer kann der andere sein). */
export function commonRegion(
  data: CampaignData,
  fromId: string | null,
  toId: string | null,
): string | null {
  const from = placeIdOf(data, fromId);
  const to = placeIdOf(data, toId);
  if (!from || !to) return null;
  const up = new Set(chainOf(data, to));
  return chainOf(data, from).find((id) => up.has(id)) ?? null;
}

/**
 * Der Ort, zu dem die ganze Karte gehört: Ist sie aus einem Feld hineingezoomt (`area.parent`),
 * der Ort oder das Gebiet dieses Feldes (sonst weiter hinauf); sonst die gemeinsame Gegend von
 * Start und Ziel. null auf einer freien Karte ohne beides.
 */
export function mapPlace(
  data: CampaignData,
  area: Pick<Area, 'parent' | 'fromId' | 'toId'>,
  depth = 0,
): string | null {
  if (area.parent && depth < 8) {
    const up = data.areas[area.parent.areaId];
    const at = up?.hexes.find((hex) => sameHex(hex, area.parent!));
    if (up && at) {
      const own = placeIdOf(data, at.placeId) ?? placeIdOf(data, at.regionId);
      if (own) return own;
      const higher = mapPlace(data, up, depth + 1);
      if (higher) return higher;
    }
  }
  return commonRegion(data, area.fromId, area.toId);
}

/**
 * Wo ein neuer Ort auf diesem Feld liegt (Entscheidung des Spielleiters, 28. 11. 2026): im Gebiet
 * des Feldes, sonst im Ort der Karte, sonst in der gemeinsamen Gegend von Start und Ziel. Nur ein
 * Vorschlag für die Zeile – sichtbar und änderbar; ein vorhandenes „Liegt in“ überschreibt er nie.
 */
export function newPlaceParent(
  data: CampaignData,
  area: Pick<Area, 'parent' | 'fromId' | 'toId'>,
  hex: Pick<Hex, 'regionId'>,
): string | null {
  return placeIdOf(data, hex.regionId) ?? mapPlace(data, area);
}

// ── Noch nicht auf der Karte ───────────────────────────────────────────────

/** Wie viele Orte „Noch nicht auf der Karte“ höchstens zeigt. */
export const UNPLACED_SHOWN = 40;

/**
 * Orte, die auf diese Karte gehören könnten und noch auf keinem Feld stehen: was in den Gebieten
 * der Karte liegt, im Ort der Karte, in der Gegend von Start und Ziel (`mapPlace`), auf einer Karte
 * unter der Erde dazu jeder Ort unter der Erde; `first` (eben eingetragene Namen) vorn. Die Gebiete
 * selbst, Start, Ziel und Räume nicht. Mit Suchwort: alle Orte der Welt, die so heißen und noch nicht
 * auf der Karte stehen. Nur geordnet – die Suche findet jeden Ort.
 */
export function unplacedPlaces(
  data: CampaignData,
  area: Pick<Area, 'hexes' | 'parent' | 'fromId' | 'toId'>,
  query = '',
  first: readonly string[] = [],
): Place[] {
  const onMap = new Set(area.hexes.flatMap((hex) => (hex.placeId ? [hex.placeId] : [])));
  const regions = new Set(
    area.hexes.flatMap((hex) => (placeIdOf(data, hex.regionId) ? [hex.regionId!] : [])),
  );
  const skip = (place: Place) =>
    place.place.room ||
    onMap.has(place.id) ||
    regions.has(place.id) ||
    place.id === area.fromId ||
    place.id === area.toId;
  if (query.trim())
    return orderPicks(
      data,
      searchEntities(data, query, { kinds: ['place'], limit: Number.MAX_SAFE_INTEGER }),
      query,
    )
      .filter((entity): entity is Place => entity.kind === 'place' && !skip(entity))
      .slice(0, UNPLACED_SHOWN);

  const owner = mapPlace(data, area);
  const roots = new Set([...regions, ...(owner ? [owner] : [])]);
  // Höchstens zwei Ebenen über Start und Ziel – sonst stünde die ganze Welt zur Wahl.
  for (const end of [area.fromId, area.toId]) {
    const id = placeIdOf(data, end);
    if (!id) continue;
    roots.add(id);
    for (const place of placeAncestors(data, id).slice(0, 2)) roots.add(place.id);
  }
  const near = new Set<string>();
  for (const root of roots) for (const id of placeSubtreeIds(data, root)) near.add(id);
  const caves = mapBelow(area);
  const picked = new Map<string, Place>();
  const take = (place: Place | undefined) => {
    if (place && !skip(place) && !picked.has(place.id)) picked.set(place.id, place);
  };
  for (const id of first) {
    const entity = data.entities[id];
    take(entity?.kind === 'place' ? entity : undefined);
  }
  const places = entitiesOfKind(data, 'place');
  const inRegion = places.filter((place) => near.has(place.id));
  for (const place of inRegion) take(place);
  if (caves) for (const place of places) if (isPlaceUnderground(data, place.id)) take(place);
  return [...picked.values()].slice(0, UNPLACED_SHOWN);
}

/** „Namen eintragen“: ein Name je Zeile, ohne Leerzeilen und doppelte. */
export function namesFromLines(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const name = line
      .replace(/^[\s\-–•*]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    const key = nameKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

// ── Ortspunkte ziehen ──────────────────────────────────────────────────────

export type DropOutcome =
  /** Nichts zu tun: Der Ort steht schon dort, oder das Feld gibt es nicht. */
  | { type: 'none' }
  /** Das Feld ist frei: Der Ort zieht hin. */
  | { type: 'move' }
  /** Auf dem Feld steht schon ein Ort: Tauschen (nur wenn der gezogene schon auf der Karte stand) oder Ersetzen. */
  | { type: 'ask'; otherId: string; canSwap: boolean }
  /** Start oder Ziel bleiben auf ihrem Feld. */
  | { type: 'problem'; problem: PlaceProblem };

/** Was das Ablegen von `placeId` auf dem Feld `to` täte. */
export function dropOutcome(
  area: Pick<Area, 'hexes' | 'fromId' | 'toId'>,
  placeId: string,
  to: HexCoord,
): DropOutcome {
  const hex = area.hexes.find((entry) => sameHex(entry, to));
  if (!hex || hex.placeId === placeId) return { type: 'none' };
  const problem = placeProblem(area, to, placeId);
  if (problem) return { type: 'problem', problem };
  if (!hex.placeId) return { type: 'move' };
  const from = area.hexes.find((entry) => entry.placeId === placeId);
  return { type: 'ask', otherId: hex.placeId, canSwap: !!from };
}

/**
 * Legt `placeId` auf das Feld `to`. `replace`: Ein Ort, der dort stand, kommt vom Feld (er bleibt in
 * der Welt); `swap`: Er zieht auf das Feld, von dem der gezogene kam. Ein Ort steht auf einem Feld.
 */
export function dropPlace(
  hexes: readonly Hex[],
  placeId: string,
  to: HexCoord,
  mode: 'replace' | 'swap' = 'replace',
): Hex[] {
  const target = hexes.find((hex) => sameHex(hex, to));
  if (!target || target.placeId === placeId) return [...hexes];
  const other = target.placeId;
  const fromKey = hexes.find((hex) => hex.placeId === placeId);
  const toKey = hexKey(target);
  return hexes.map((hex) => {
    if (hexKey(hex) === toKey) return { ...hex, placeId, manual: true };
    if (fromKey && hexKey(hex) === hexKey(fromKey))
      return mode === 'swap' && other
        ? { ...hex, placeId: other, manual: true }
        : { ...hex, placeId: null };
    return hex;
  });
}
