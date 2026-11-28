/**
 * Die Dauer auf einer Hexkarte – reine Funktionen: wie lange ein Schritt auf ein Feld dauert
 * (Gelände, Straße, langsame Gegend, Fortbewegungsmittel) und wie lange ein Weg dauert, dessen
 * Gelände eine Hexkarte ist (`path.areaId`). Dieselbe Rechnung gilt am Spieltisch (`wayMinutes`),
 * beim Antreten einer Reise (`withHexes`) und beim Ziehen auf der Karte – so steht überall
 * dieselbe Dauer.
 *
 * Regeln nach D&D 2024: Reisetempo 2, 3 oder 4 Meilen je Stunde (langsam, normal, schnell) bei
 * acht Stunden Reise am Tag. Das Gelände begrenzt, wie schnell es höchstens vorangeht.
 */
import { placeAncestors } from './derive';
import { hexKey, hexLine, type HexCoord } from './hex';
import { TRAVEL_HOURS } from './march';
import { carries, ignoresGround, meansKmh } from './mounts';
import {
  PASSAGE_FACTOR,
  VERTICAL_MINUTES,
  cheapestPath,
  indexHexes,
  passagesFrom,
  type Passage,
} from './passages';
import type { Area, CampaignData, Hex, Mount, Pace, Terrain, TravelPath } from './schema';
import { DAY_KM } from './terrain';

/** Das Gelände einer Gegend der Welt (`place.ground`, `place.groundSlow`). */
export interface Ground {
  regionId: string;
  word: string;
  slow: boolean;
}

/**
 * Das Gelände an einem Ort: das eigene oder das des nächsten Ortes darüber, der eines hat. null,
 * wenn nirgends eines eingetragen ist.
 */
export function groundOf(data: CampaignData, placeId: string | null): Ground | null {
  if (!placeId) return null;
  const self = data.entities[placeId];
  const chain = [...(self?.kind === 'place' ? [self] : []), ...placeAncestors(data, placeId)];
  for (const place of chain)
    if (place.place.ground.trim() || place.place.groundSlow)
      return { regionId: place.id, word: place.place.ground.trim(), slow: place.place.groundSlow };
  return null;
}

/**
 * Das höchste Tempo, das ein Gelände zulässt (Regelwerk 2024, Reisen nach Gelände); null = zu
 * Fuß nicht zu durchqueren. Ohne eingetragenes Gelände gilt freies Feld.
 */
export const TERRAIN_MAX_PACE: Record<Terrain, Pace | null> = {
  grassland: 'fast',
  arctic: 'fast',
  coast: 'normal',
  desert: 'normal',
  forest: 'normal',
  hills: 'normal',
  underdark: 'normal',
  urban: 'normal',
  mountains: 'slow',
  swamp: 'slow',
  water: null,
};

const PACE_ORDER: Pace[] = ['slow', 'normal', 'fast'];

/** Das Tempo, mit dem die Gruppe ein Feld tatsächlich durchquert; null = unpassierbar. */
export function effectivePace(terrain: Terrain | null, pace: Pace): Pace | null {
  const limit = terrain ? TERRAIN_MAX_PACE[terrain] : 'fast';
  if (limit === null) return null;
  return PACE_ORDER[Math.min(PACE_ORDER.indexOf(pace), PACE_ORDER.indexOf(limit))]!;
}

/**
 * Rundet die Zeit für ein Feld: ab fünf Minuten auf fünf Minuten, darunter auf ganze Minuten,
 * mindestens eine – auf feinen Karten (100 m je Feld) dauert ein Schritt so lange wie die Strecke.
 */
export const roundStepMinutes = (minutes: number): number =>
  minutes < 5 ? Math.max(1, Math.round(minutes)) : Math.round(minutes / 5) * 5;

/**
 * Minuten, um ein Feld zu durchqueren, gerundet (`roundStepMinutes`); null = unpassierbar. Mit einem
 * Fortbewegungsmittel (`by`, `domain/mounts.ts`), wo es das Feld trägt: ein Schiff auf dem
 * Wasser, Fliegendes überall (beide ohne Rücksicht aufs Gelände), ein Reittier mit eigenem Tempo
 * an Land – dort begrenzt das Gelände weiter das Tempo.
 */
export function hexMinutes(
  hexKm: number,
  terrain: Terrain | null,
  pace: Pace,
  by: Mount | null = null,
): number | null {
  const used = by && carries(by, { terrain: terrain ?? 'grassland' }) ? by : null;
  const actual = effectivePace(terrain, pace);
  if (used && ignoresGround(used)) {
    // Ohne eingetragenes Tempo so schnell wie die Gruppe im normalen Tempo.
    const kmh = meansKmh(used, pace) ?? DAY_KM.normal / TRAVEL_HOURS;
    return roundStepMinutes((hexKm / kmh) * 60);
  }
  if (!actual) return null;
  const kmPerHour = (used && meansKmh(used, actual)) ?? DAY_KM[actual] / TRAVEL_HOURS;
  return roundStepMinutes((hexKm / kmPerHour) * 60);
}

/** Die Landschaft, die auf ein Feld gemalt ist (`hex.landscapeId`). */
function landscapeSlow(data: Pick<CampaignData, 'entities'>, hex: Pick<Hex, 'landscapeId'>) {
  const entity = hex.landscapeId ? data.entities[hex.landscapeId] : undefined;
  return entity?.kind === 'landscape' && entity.landscape.slow;
}

/**
 * Die Minuten für einen Schritt auf ein Feld, mit dem, was der Spielleiter gemalt hat: Auf einer
 * Straße oder einem Pfad geht es im Tempo offenen Landes; in einer Gegend, die schwer zu
 * durchqueren ist (`groundOf`), doppelt so lange – außer auf der Straße. null = unpassierbar.
 */
export function stepMinutes(
  data: CampaignData,
  area: Pick<Area, 'hexKm'>,
  hex: Pick<Hex, 'terrain' | 'road' | 'regionId' | 'landscapeId'>,
  pace: Pace,
  by: Mount | null = null,
): number | null {
  const onRoad = hex.road !== 'none' && hex.terrain !== 'water';
  const base = hexMinutes(area.hexKm, onRoad ? 'grassland' : hex.terrain, pace, by);
  if (base === null) return null;
  // Schwer zu durchqueren: eine langsame Gegend – oder eine Landschaft, die es sagt.
  const slow =
    !onRoad &&
    ((!!hex.regionId && !!groundOf(data, hex.regionId)?.slow) || landscapeSlow(data, hex));
  return slow ? base * 2 : base;
}

/**
 * Die Minuten für einen Durchgang: das Feld dahinter nach Gelände, Straße und Gegend
 * (`stepMinutes`), mal der Art des Durchgangs (Engstelle, Kletterei, Wasser doppelt). Ein Schacht
 * hinauf oder hinab bleibt im selben Feld und kostet eine Stunde (ein Abbruch eine Viertelstunde).
 */
export function passageMinutes(
  data: CampaignData,
  area: Pick<Area, 'hexKm'>,
  passage: Passage,
  pace: Pace,
  by: Mount | null = null,
): number | null {
  if (passage.dir >= 6)
    return passage.kind === 'drop' ? 15 : VERTICAL_MINUTES * PASSAGE_FACTOR[passage.kind];
  const base = stepMinutes(data, area, passage.to, pace, by);
  return base === null ? null : base * PASSAGE_FACTOR[passage.kind];
}

/** Das Feld, auf dem ein Ort liegt. */
export function hexOfPlace(area: Pick<Area, 'hexes'>, placeId: string | null): Hex | undefined {
  return placeId ? area.hexes.find((hex) => hex.placeId === placeId) : undefined;
}

/** Die Felder von Start zu Ziel einer Karte, als Linie (leer, wenn eines fehlt). */
export function areaLine(area: Pick<Area, 'hexes' | 'fromId' | 'toId'>): HexCoord[] {
  const start = area.hexes.find((h) => h.placeId !== null && h.placeId === area.fromId);
  const end = area.hexes.find((h) => h.placeId !== null && h.placeId === area.toId);
  return start && end ? hexLine(start, end) : [];
}

/** Die Felder eines Abschnitts mit den Minuten ab Beginn – und die Dauer im Ganzen. */
export interface HexTrail {
  hexes: { q: number; r: number; level: number; at: number }[];
  minutes: number;
}

/**
 * Die Felder eines Abschnitts auf der Hexkarte seines Weges, mit den Minuten ab Beginn. In
 * Gegenrichtung gegangen, läuft die Linie rückwärts. Schwieriges Gelände der Gegend (`slow`)
 * verdoppelt, wo kein Feld eine eigene Gegend oder Straße hat. `by`: das Mittel der Gruppe.
 */
export function hexTrail(
  data: CampaignData,
  area: Area,
  reverse: boolean,
  slow: boolean,
  pace: Pace = 'normal',
  by: Mount | null = null,
): HexTrail {
  if (area.hexes.some((hex) => hex.exits !== null))
    return caveTrail(data, area, reverse, slow, pace, by);
  const line = areaLine(area);
  const ordered: HexCoord[] = reverse ? [...line].reverse() : line;
  const byKey = new Map(area.hexes.map((hex) => [hexKey(hex), hex]));
  let at = 0;
  const hexes = ordered.map((coord, index) => {
    if (index > 0) {
      const hex = byKey.get(hexKey(coord));
      // Gemalte Gegend und Straße zählen (`stepMinutes`); ohne eigene Gegend gilt die des Weges.
      const own = hex ? stepMinutes(data, area, hex, pace, by) : null;
      const step = own ?? hexMinutes(area.hexKm, hex?.terrain ?? null, pace, by) ?? 0;
      at += step * (slow && !hex?.regionId && hex?.road === 'none' ? 2 : 1);
    }
    return { q: coord.q, r: coord.r, level: 0, at: Math.round(at) };
  });
  return { hexes, minutes: Math.round(at) };
}

/**
 * Unter der Erde geht es nicht geradeaus, sondern durch die Gänge: der schnellste Weg vom Feld
 * des Startortes zum Feld des Zielortes über die Ausgänge (ohne verborgene, die noch niemand
 * gefunden hat), auch über andere Ebenen. Ohne Weg bleibt der Abschnitt ohne Felder.
 */
function caveTrail(
  data: CampaignData,
  area: Area,
  reverse: boolean,
  slow: boolean,
  pace: Pace,
  by: Mount | null,
): HexTrail {
  const from = hexOfPlace(area, reverse ? area.toId : area.fromId);
  const to = hexOfPlace(area, reverse ? area.fromId : area.toId);
  if (!from || !to) return { hexes: [], minutes: 0 };
  const index = indexHexes(area.hexes);
  const found = cheapestPath(index, from, to, (passage) => {
    const minutes = passageMinutes(data, area, passage, pace, by);
    if (minutes === null) return null;
    const double = slow && passage.dir < 6 && !passage.to.regionId && passage.to.road === 'none';
    return minutes * (double ? 2 : 1);
  });
  if (!found) return { hexes: [], minutes: 0 };
  const hexes = [{ q: from.q, r: from.r, level: from.level, at: 0 }];
  let at = 0;
  let prev = from;
  for (const hex of found.steps) {
    const passage = passagesFrom(index, prev).find((p) => p.to === hex);
    const minutes = passage ? (passageMinutes(data, area, passage, pace, by) ?? 0) : 0;
    const double = slow && passage && passage.dir < 6 && !hex.regionId && hex.road === 'none';
    at += minutes * (double ? 2 : 1);
    hexes.push({ q: hex.q, r: hex.r, level: hex.level, at: Math.round(at) });
    prev = hex;
  }
  return { hexes, minutes: Math.round(at) };
}

/**
 * Ist der Weg schwer zu gehen, weil die Gegend an seinem Ziel (sonst an seinem Anfang) es ist?
 * Dieselbe Regel wie beim Antreten einer Reise.
 */
export function waySlow(data: CampaignData, fromId: string, toId: string): boolean {
  return !!(groundOf(data, toId) ?? groundOf(data, fromId))?.slow;
}

/**
 * Die Dauer eines Weges über seine Hexkarte (`path.areaId`), in Minuten bei trockenem Wetter –
 * Feld für Feld wie unterwegs. null, wenn der Weg keine Karte hat oder die Karte keine Spur von
 * Start zu Ziel kennt. Eine feste Dauer am Weg rechnet hier nicht: Sie gilt immer.
 */
export function trailMinutes(
  data: CampaignData,
  path: Pick<TravelPath, 'areaId' | 'fromId' | 'toId'>,
  pace: Pace,
  by: Mount | null,
  reverse = false,
): number | null {
  const area = path.areaId ? data.areas[path.areaId] : undefined;
  if (!area) return null;
  const [fromId, toId] = reverse ? [path.toId, path.fromId] : [path.fromId, path.toId];
  const trail = hexTrail(data, area, reverse, waySlow(data, fromId, toId), pace, by);
  return trail.hexes.length >= 2 && trail.minutes > 0 ? trail.minutes : null;
}
