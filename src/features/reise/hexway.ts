/**
 * Wegenetz, Hexkarte und Unterwegs greifen ineinander (Wunsch des Spielleiters, 17. 11.): Das
 * Wegenetz ist die Übersicht, eine Hexkarte das Gelände einer Verbindung („Gelände dazwischen“,
 * `path.areaId`), und Unterwegs reist einen solchen Weg Feld für Feld. Die Hexkarte wird einmal
 * erzeugt – mit einem Ausgangswert aus dem Weg, damit sie bei jedem Erzeugen gleich ausfällt.
 */
import type { CampaignDb } from '../../data/db';
import { hexKey, type HexCoord } from '../../domain/hex';
import type { JourneyPlan, LegPlan } from '../../domain/journey';
import { TRAVEL_HOURS } from '../../domain/march';
import { partyMeans } from '../../domain/mounts';
import { seedOf } from '../../domain/random';
import {
  createPath,
  type Area,
  type CampaignData,
  type Journey,
  type Landscape,
  type Pace,
  type Terrain,
  type TravelPath,
} from '../../domain/schema';
import { paintOfLandscape } from '../../domain/landscape';
import { wayWeather } from '../../domain/ways';
import { DAY_KM } from '../../domain/terrain';
import { areaLine, generateArea, groundOf, recognize, suggestHexKm } from '../erkundung/generate';
import { hexMinutes, hexOfPlace, passageMinutes, stepMinutes } from '../erkundung/travel';
import { cheapestPath, indexHexes, passagesFrom } from '../../domain/passages';

/** Minuten je km zu Fuß im normalen Tempo. */
const MINUTES_PER_KM = (TRAVEL_HOURS * 60) / DAY_KM.normal;

/** Die Länge eines Weges in km: eingetragen, aus der Welt gelesen oder aus seiner Dauer. */
function wayKm(data: CampaignData, path: TravelPath): number | null {
  if (path.distanceKm) return path.distanceKm;
  const known = recognize(data, path.fromId, path.toId).distanceKm;
  if (known) return known;
  return path.minutes ? Math.max(1, Math.round(path.minutes / MINUTES_PER_KM)) : null;
}

/** Erzeugt die Hexkarte zwischen zwei Orten – gleicher Ausgangswert, gleiche Karte. */
/** Was unterwegs liegt, wenn der Spielleiter es sagt: eine Landschaft deiner Welt oder ein Gelände. */
export type WayGround = { landscape?: Landscape | null; terrain?: Terrain | null };

function makeArea(
  data: CampaignData,
  fromId: string,
  toId: string,
  km: number,
  seedKey: string,
  ground: WayGround = {},
): Area {
  const known = recognize(data, fromId, toId);
  const biome = ground.landscape?.landscape.base ?? ground.terrain ?? known.biome;
  const hexKm = suggestHexKm(km, biome);
  const area = generateArea(data, {
    fromId,
    toId,
    distanceKm: km,
    biome,
    hexKm,
    seed: seedOf('weg', seedKey),
    direction: known.direction,
    between: known.between,
    ground: groundOf(data, known.origin, hexKm),
    route: known.route,
  });
  // Eine Landschaft deiner Welt liegt auf allem, was ihr Gelände hat – der Rest bleibt erzeugt.
  const land = ground.landscape;
  if (!land) return area;
  const paint = paintOfLandscape(land);
  return {
    ...area,
    hexes: area.hexes.map((hex) =>
      hex.terrain === land.landscape.base && !hex.placeId ? { ...hex, ...paint } : hex,
    ),
  };
}

/**
 * „Gelände dazwischen“: die Hexkarte eines Weges – die vorhandene, sonst wird sie erzeugt und am
 * Weg festgehalten. null, wenn die Länge des Weges nicht bekannt ist.
 */
export function hexMapForWay(db: CampaignDb, pathId: string): Area | null {
  const data = db.getSnapshot();
  const path = data.paths[pathId];
  if (!path) return null;
  const existing = path.areaId ? data.areas[path.areaId] : undefined;
  if (existing) return existing;
  const km = wayKm(data, path);
  if (!km || km > 5000) return null;
  return db.batch(() => {
    const area = db.put('areas', makeArea(data, path.fromId, path.toId, km, path.id));
    db.patch('paths', path.id, { areaId: area.id, distanceKm: path.distanceKm ?? Math.round(km) });
    return area;
  });
}

/**
 * Eine freie Strecke bekommt einen Weg mit Hexkarte: Danach ist sie Teil des Wegenetzes und wird
 * Feld für Feld gereist. Gibt den Weg zurück – null, wenn die Länge fehlt.
 */
export function wayWithHexMap(
  db: CampaignDb,
  fromId: string,
  toId: string,
  km: number,
  ground: WayGround = {},
): TravelPath | null {
  if (!km || km > 5000) return null;
  return db.batch(() => {
    const path = db.put('paths', createPath({ fromId, toId, distanceKm: Math.round(km) }));
    const area = db.put('areas', makeArea(db.getSnapshot(), fromId, toId, km, path.id, ground));
    return db.patch('paths', path.id, { areaId: area.id }) ?? path;
  });
}

/**
 * Die Felder eines Abschnitts auf der Hexkarte seines Weges, mit den Minuten ab Beginn. In
 * Gegenrichtung gegangen, läuft die Linie rückwärts. Schwieriges Gelände der Gegend verdoppelt.
 */
export function hexTrail(
  data: CampaignData,
  area: Area,
  reverse: boolean,
  slow: boolean,
  pace: Pace = 'normal',
): { hexes: { q: number; r: number; level: number; at: number }[]; minutes: number } {
  if (area.hexes.some((hex) => hex.exits !== null))
    return caveTrail(data, area, reverse, slow, pace);
  const line = areaLine(area);
  const ordered: HexCoord[] = reverse ? [...line].reverse() : line;
  const byKey = new Map(area.hexes.map((hex) => [hexKey(hex), hex]));
  const by = partyMeans(data);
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
): { hexes: { q: number; r: number; level: number; at: number }[]; minutes: number } {
  const from = hexOfPlace(area, reverse ? area.toId : area.fromId);
  const to = hexOfPlace(area, reverse ? area.fromId : area.toId);
  const by = partyMeans(data);
  if (!from || !to) return { hexes: [], minutes: 0 };
  const found = cheapestPath(indexHexes(area.hexes), from, to, (passage) => {
    const minutes = passageMinutes(data, area, passage, pace, by);
    if (minutes === null) return null;
    const double = slow && passage.dir < 6 && !passage.to.regionId && passage.to.road === 'none';
    return minutes * (double ? 2 : 1);
  });
  if (!found) return { hexes: [], minutes: 0 };
  const hexes = [{ q: from.q, r: from.r, level: from.level, at: 0 }];
  let at = 0;
  let prev = from;
  const index = indexHexes(area.hexes);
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
 * Nimmt in einen Reiseplan die Hexkarten der Wege auf: Solche Abschnitte gehen Feld für Feld – im
 * Tempo der Reise (`pace`) und so viel langsamer, wie das Wetter den Weg gemacht hat.
 */
export function withHexes(
  data: CampaignData,
  plan: JourneyPlan,
  pace: Pace = 'normal',
): JourneyPlan {
  const legs = plan.legs.map((leg): LegPlan => {
    const path = leg.pathId ? data.paths[leg.pathId] : undefined;
    const area = path?.areaId ? data.areas[path.areaId] : undefined;
    if (!path || !area) return leg;
    const trail = hexTrail(data, area, leg.reverse, leg.slow, pace);
    if (trail.hexes.length < 2 || trail.minutes <= 0) return leg;
    // Eine feste Dauer am Weg gilt weiter (wie `planJourney` sie rechnet: Reisetage, Wetter); die
    // Felder teilen sie dann gleichmäßig auf. Sonst bremst das Wetter jedes Feld.
    const fixed = path.minutes !== null && leg.minutes > 0 ? leg.minutes : null;
    const scale = fixed ? fixed / trail.minutes : (wayWeather(data, path)?.factor ?? 1);
    return {
      ...leg,
      areaId: area.id,
      hexes: trail.hexes.map((hex) => ({ ...hex, at: Math.round(hex.at * scale) })),
      minutes: fixed ?? Math.round(trail.minutes * scale),
    };
  });
  return { ...plan, legs, minutes: legs.reduce((sum, leg) => sum + leg.minutes, 0) };
}

/** Das Feld, auf dem die Reise gerade steht (letztes erreichtes Feld des Abschnitts). */
export function hexAtProgress(
  journey: Journey,
): { areaId: string; hex: HexCoord; passed: HexCoord[] } | null {
  const leg = journey.legs[journey.progress.leg];
  if (!leg?.areaId || !leg.hexes.length) return null;
  const passed = leg.hexes.filter((hex) => hex.at <= journey.progress.minutes);
  const hex = passed[passed.length - 1] ?? leg.hexes[0]!;
  return { areaId: leg.areaId, hex: { q: hex.q, r: hex.r, level: hex.level }, passed };
}
