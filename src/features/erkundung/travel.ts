/**
 * Reisen auf der Hexkarte – reine Funktionen: wie lange ein Schritt dauert, was die Gruppe dabei
 * entdeckt, wann sie ankommt und wann aus der Reise ein Gewaltmarsch wird.
 *
 * Regeln nach D&D 2024: Reisetempo 2, 3 oder 4 Meilen je Stunde (langsam, normal, schnell) bei
 * acht Stunden Reise am Tag; jede weitere Stunde ist ein Gewaltmarsch. Das Gelände begrenzt,
 * wie schnell es höchstens vorangeht.
 */
import { HEX_DIRECTIONS } from '../../domain/hex';
import { tablesAt, veerHeading } from '../../domain/journey';
import { landscapeOfHex } from '../../domain/landscape';
import { groundOf as journeyGround } from '../../domain/journey';
import { lightStatus } from '../../domain/underground';
import { hexDistance, hexKey, sameHex, type HexCoord } from '../../domain/hex';
import {
  PASSAGE_FACTOR,
  VERTICAL_MINUTES,
  cellKey,
  cheapestPath,
  dirTo,
  indexHexes,
  isRock,
  passageBetween,
  passagesFrom,
  type Passage,
} from '../../domain/passages';
import { carries, ignoresGround, meansKmh, partyMeans } from '../../domain/mounts';
import { rngOf, seedOf } from '../../domain/random';
import { sensesAt, type Sense } from '../../domain/senses';
import { markSighted, newSightings, type Sighting } from '../../domain/afar';
import { isNightAt, meetingLine, meetingOf, pickRow } from '../../domain/roaming';
import type { Area, CampaignData, Hex, Mount, Pace, RollTable, Terrain } from '../../domain/schema';
import { isLedFigure, ledFigureGroup } from '../../domain/partyMap';
import { DAY_KM } from '../../domain/terrain';
import { dayIndexOf } from '../../domain/time/calendar';
import {
  TRAVEL_HOURS,
  forcedMarch,
  marchedMinutes,
  recentLegs,
  type ForcedMarch,
} from '../../domain/march';

export { TRAVEL_HOURS, forcedMarch, type ForcedMarch } from '../../domain/march';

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
    ((!!hex.regionId && !!journeyGround(data, hex.regionId)?.slow) ||
      !!landscapeOfHex(data, hex)?.landscape.slow);
  return slow ? base * 2 : base;
}

/**
 * Wie weit die Gruppe von einem Feld aus sieht – so viele Ringe von Feldern gelten als entdeckt:
 * von Bergen drei, von Hügeln zwei, im offenen Land eins, im Wald und Sumpf nur das eigene Feld.
 * Unter der Erde hängt es am Licht (`lightStatus`): ohne Licht nur das eigene Feld.
 */
export function sightRadius(data: CampaignData, hex: Pick<Hex, 'terrain'>): number {
  switch (hex.terrain) {
    case 'mountains':
      return 3;
    case 'hills':
      return 2;
    case 'forest':
    case 'swamp':
      return 0;
    case 'underdark':
      return lightStatus(data)?.state === 'dark' ? 0 : 1;
    default:
      return 1;
  }
}

/**
 * Die Felder, die die Gruppe von `at` aus sieht (`sightRadius`). Unter der Erde sieht man nicht
 * durch Fels: nur entlang der Gänge, so weit das Licht reicht.
 */
export function seenFrom(data: CampaignData, area: Pick<Area, 'hexes'>, at: HexCoord): Set<string> {
  const here = area.hexes.find((hex) => sameHex(hex, at));
  const radius = here ? sightRadius(data, here) : 1;
  if (!here || here.exits === null)
    return new Set(
      area.hexes
        .filter((hex) => hex.level === (at.level ?? 0) && hexDistance(hex, at) <= radius)
        .map((hex) => hexKey(hex)),
    );
  const index = indexHexes(area.hexes);
  const seen = new Set([cellKey(here)]);
  let ring: Hex[] = [here];
  for (let step = 0; step < radius; step++) {
    const next: Hex[] = [];
    for (const hex of ring)
      for (const passage of passagesFrom(index, hex)) {
        const key = cellKey(passage.to);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push(passage.to);
      }
    ring = next;
  }
  return seen;
}

const find = (area: Pick<Area, 'hexes'>, coord: HexCoord): Hex | undefined =>
  area.hexes.find((hex) => sameHex(hex, coord));

/** Das Feld, auf dem die Gruppe steht. */
export const partyHex = (area: Area): Hex | undefined =>
  area.party ? find(area, area.party) : undefined;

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

/**
 * Was beim Aufstellen mit der Figur einer anderen Teilgruppe geschah (`Placed.replaced`): Sie ist
 * von der Karte gegangen, und mit ihr ihre Schritte für den Gewaltmarsch.
 */
export function replacedFigureText(names: string[]): string {
  const who = names.length ? ` (${names.join(', ')})` : '';
  return `Die Figur der anderen Teilgruppe${who} ist von der Karte gegangen; ihre Schritte hier zählen für den Gewaltmarsch nicht mehr.`;
}

export type StepProblem =
  | 'no-party'
  | 'other-group'
  | 'not-adjacent'
  | 'off-map'
  | 'impassable'
  | 'wall';

export const STEP_PROBLEM: Record<StepProblem, string> = {
  'no-party': 'Die Gruppe steht noch nicht auf dieser Karte.',
  'other-group':
    'Hier steht die Figur einer anderen Teilgruppe. Schalte am Spieltisch auf sie um, dann zieht sie weiter. „Gruppe hierher setzen“ stellt stattdessen die geleitete auf – die andere Figur geht dabei von der Karte (mit Rückgängig).',
  'not-adjacent':
    'Gereist wird Feld für Feld: Wähl ein Feld neben der Gruppe. „Gruppe hierher setzen“ stellt sie ohne Zeit hierher.',
  'off-map': 'Dort endet die Karte.',
  impassable: 'Wasser lässt sich zu Fuß nicht durchqueren – mit einem Schiff oder Boot schon.',
  wall: 'Dorthin führt kein Gang.',
};

/**
 * Warum die Gruppe ein Feld nicht in einem Schritt erreicht – oder null, wenn es geht. Mit einem
 * Schiff (`by`) ist Wasser kein Hindernis.
 */
export function stepProblem(area: Area, to: HexCoord, by: Mount | null = null): StepProblem | null {
  if (!area.party) return 'no-party';
  const target = find(area, to);
  if (!target) return 'off-map';
  const here = partyHex(area);
  if (!here || dirTo(here, target) === null) return 'not-adjacent';
  if (isRock(target) || !passageBetween(indexHexes(area.hexes), here, target)) return 'wall';
  if (hexMinutes(area.hexKm, target.terrain, area.party.pace, by) === null) return 'impassable';
  return null;
}

export interface Encounter {
  table: RollTable;
  /** Wurf der Begegnungsprüfung (W20) – null, wenn die Tabelle keine Prüfung verlangt. */
  check: number | null;
  /** Aus wie vielen Zeilen gewählt wurde (nach Tageszeit). */
  from: number;
  /** Die Zeile mit Anzahl, Spuren und Bau aus dem Bestiarium, als ein Satz. */
  text: string;
  refs: string[];
}

export interface FieldTables {
  tables: RollTable[];
  /** Woher sie kommen: vom Feld, von der Karte oder von der Gegend des Feldes (und darüber). */
  from: 'hex' | 'area' | 'region';
}

/**
 * Die Begegnungstabellen, die auf einem Feld gelten: die des Feldes, sonst die der Karte, sonst
 * die der Gegend des Feldes (`tablesAt` – wie Unterwegs). null, wenn keine gilt.
 */
export function fieldTables(data: CampaignData, area: Area, hex: Hex): FieldTables | null {
  const byId = (ids: readonly string[]) =>
    ids
      .map((id) => data.tables[id])
      .filter((table): table is RollTable => !!table && table.entries.length > 0);
  const own = byId(hex.tableIds);
  if (own.length) return { tables: own, from: 'hex' };
  const map = byId(area.tableIds);
  if (map.length) return { tables: map, from: 'area' };
  const region = tablesAt(data, hex.regionId ?? null, 'encounter');
  return region.length ? { tables: region, from: 'region' } : null;
}

/**
 * Wählt auf den Tabellen, die für ein Feld gelten (`fieldTables`: Feld, Karte, Gegend), eine
 * Zeile nach Häufigkeit – oben nach Tageszeit, unter der Erde nicht. Wiederholbar: Derselbe
 * Schritt zur selben Weltzeit ergibt dasselbe. Verlangt eine Tabelle eine Prüfung, kommt es nur
 * bei einem W20-Wurf ab ihrer Schwierigkeit zu einem Ergebnis. Baue nennt die Zeile nur, wenn
 * sie angenommen sind (`lairOf`).
 */
export function rollEncounters(data: CampaignData, area: Area, hex: Hex, at: number): Encounter[] {
  const tables = fieldTables(data, area, hex)?.tables ?? [];
  const night = hex.exits !== null || hex.terrain === 'underdark' ? null : isNightAt(at);
  const out: Encounter[] = [];
  for (const table of tables) {
    // Mit der Ebene: Zwei Felder übereinander würfeln verschieden. Auf der obersten bleibt der Wurf,
    // wie er war (kein Teil für Ebene 0).
    const level = hex.level ? [`ebene${hex.level}`] : [];
    const rng = rngOf(seedOf(area.seed ?? 0, area.id, table.id, hex.q, hex.r, ...level, at));
    const roll = (sides: number) => rng.int(1, sides);
    const check = table.dc === null ? null : rng.int(1, 20);
    if (check !== null && check < table.dc!) continue;
    const picked = pickRow(data, table, roll, night);
    if (!picked) continue;
    const meeting = meetingOf(data, picked.row, hex.regionId ?? table.placeId, roll, area);
    out.push({
      table,
      check,
      from: picked.from,
      text: meetingLine(meeting),
      refs: picked.row.refs,
    });
  }
  return out;
}

export interface TravelStep {
  /** Das Gebiet nach dem Schritt: neue Stellung, entdeckte Felder. */
  area: Area;
  target: Hex;
  minutes: number;
  /** Das Tempo, das das Gelände zugelassen hat. */
  pace: Pace;
  /** Die Gruppe wurde vom Gelände gebremst. */
  slowed: boolean;
  /** Reisezeit seit der letzten Langen Rast nach dem Schritt, in Minuten (Wege und Hexkarten). */
  marched: number;
  march: ForcedMarch | null;
  /** Felder, die mit diesem Schritt neu ins Blickfeld kamen. */
  revealed: number;
  /** Ein Ort auf dem Zielfeld – dort kommt die Gruppe an. */
  arrivedAt: string | null;
  encounters: Encounter[];
  /** Witterung: was die Gruppe von den Feldern ringsum bemerkt (`sensesAt`). */
  senses: Sense[];
  /** Was mit diesem Schritt zum ersten Mal in der Ferne auftauchte (`domain/afar.ts`). */
  sighted: Sighting[];
  /** Verirrt: wohin die Gruppe wollte und wohin sie kam (Seiten 0–5). null = wie gewollt. */
  veered: { wanted: number; went: number } | null;
}

/**
 * Wohin ein Schritt tatsächlich führt. Verirrt (Wunsch 17. 11.: „Verirren … zeigt Wayfarer an, wie
 * in einem Videospiel“): Die Gruppe will auf das gewählte Feld, kommt aber eine Seite daneben
 * heraus – fest je Zeitpunkt, und nur auf ein Feld, das sie betreten kann. Setzt voraus, dass der
 * Schritt geht (`stepProblem`).
 */
function landing(
  area: Area,
  wanted: HexCoord,
  now: number,
  by: Mount | null,
): { to: HexCoord; veered: TravelStep['veered'] } {
  const from = partyHex(area)!;
  const intended = area.party?.lost ? dirTo(from, wanted) : null;
  if (intended === null || intended >= 6) return { to: wanted, veered: null };
  const coordOf = (dir: number) => ({
    q: from.q + HEX_DIRECTIONS[dir]!.q,
    r: from.r + HEX_DIRECTIONS[dir]!.r,
    level: from.level,
  });
  const left = rngOf(seedOf(area.id, 'verirrt', now)).chance(0.5);
  const dir = veerHeading(intended, left, (d) => !stepProblem(area, coordOf(d), by));
  return dir === intended
    ? { to: wanted, veered: null }
    : { to: coordOf(dir), veered: { wanted: intended, went: dir } };
}

/** Die Minuten vom Feld der Gruppe auf ein Nachbarfeld (`passageMinutes`); der Schritt muss gehen. */
function minutesOnto(data: CampaignData, area: Area, target: Hex, by: Mount | null): number {
  const pace = area.party!.pace;
  const passage = passageBetween(indexHexes(area.hexes), partyHex(area)!, target)!;
  return (
    passageMinutes(data, area, passage, pace, by) ??
    hexMinutes(area.hexKm, target.terrain, pace, by)!
  );
}

/**
 * Wie lange der Schritt der Gruppe auf ein Feld dauert – genau die Zeit, die er danach verbraucht
 * (`planStep`): Gelände, Straße oder Pfad, langsame Gegend oder Landschaft, Art des Durchgangs,
 * Schacht hinauf oder hinab, verirrt das Feld daneben. null, wenn der Schritt nicht geht. Für
 * Knöpfe wie „Hierher ziehen · 2 Std.“ und „Weiterziehen · …“.
 */
export function stepMinutesTo(
  data: CampaignData,
  area: Area,
  to: HexCoord,
  now: number = data.state.now,
): number | null {
  const by = partyMeans(data);
  if (stepProblem(area, to, by)) return null;
  return minutesOnto(data, area, find(area, landing(area, to, now, by).to)!, by);
}

/**
 * Ein Schritt auf ein Nachbarfeld, beginnend zur Weltzeit `now`. Die Gruppe entdeckt das Feld,
 * das sie betritt, und sieht die Felder ringsum. Ändert nichts – das Ergebnis schreibt der
 * Befehl in `actions.ts`.
 */
export function planStep(
  data: CampaignData,
  area: Area,
  wanted: HexCoord,
  now: number,
): TravelStep | StepProblem {
  // Womit die Gruppe reist (`state.travelBy`) – ein Schiff trägt sie übers Wasser.
  const by = partyMeans(data);
  const problem = stepProblem(area, wanted, by);
  if (problem) return problem;
  // Getrennte Wege: Die Figur einer anderen Teilgruppe zieht nur, wer sie leitet.
  if (!isLedFigure(data, area)) return 'other-group';
  const { to, veered } = landing(area, wanted, now, by);
  const party = area.party!;
  const target = find(area, to)!;
  const pace = effectivePace(target.terrain, party.pace) ?? party.pace;
  const minutes = minutesOnto(data, area, target, by);
  const arrival = now + minutes;
  // Der Tag des Schritts und seine Minuten bleiben für ältere Fassungen des Programms stehen.
  const today = party.day === dayIndexOf(arrival) && dayIndexOf(arrival) === dayIndexOf(now);
  const legs = [...recentLegs(party.legs, arrival), { at: arrival, minutes }];

  const seen = new Set([hexKey(to), ...seenFrom(data, area, to)]);
  let revealed = 0;
  const hexes = area.hexes.map((hex) => {
    if (hex.discovered || !seen.has(hexKey(hex))) return hex;
    revealed++;
    return { ...hex, discovered: true };
  });
  // Was von hier aus zum ersten Mal in der Ferne auftaucht.
  const sighted = newSightings({ hexes }, [to]);
  const marked = markSighted(hexes, [to]);
  const trail = [...party.trail, { q: party.q, r: party.r, level: party.level }].slice(-400);
  const moved: Area = {
    ...area,
    hexes: marked,
    party: {
      ...party,
      q: to.q,
      r: to.r,
      level: target.level,
      day: dayIndexOf(arrival),
      minutes: (today ? party.minutes : 0) + minutes,
      trail,
      legs,
      // Wer zieht, dem gehört die Figur: die geleitete Teilgruppe (zusammen alle).
      groupId: ledFigureGroup(data),
    },
  };
  // Seit der letzten Langen Rast gereist – über Wege und alle Hexkarten, mit diesem Schritt.
  const marched = marchedMinutes(data, arrival, moved);
  return {
    area: moved,
    target,
    minutes,
    pace,
    slowed: pace !== party.pace,
    marched,
    march: forcedMarch(marched),
    revealed,
    arrivedAt: target.placeId && data.entities[target.placeId] ? target.placeId : null,
    encounters: rollEncounters(data, area, target, arrival),
    senses: sensesAt(data, moved, target, party),
    sighted,
    veered,
  };
}

/**
 * Wie lange es dauert, ein Feld zu durchsuchen: so lange, wie es zu Fuß im normalen Tempo zu
 * durchqueren (`stepMinutes` – Gelände, Straße, langsame Gegend). Ein Feld voll Wasser lässt sich
 * nicht durchsuchen (null).
 */
export function searchMinutes(
  data: CampaignData,
  area: Pick<Area, 'hexKm'>,
  hex: Pick<Hex, 'terrain' | 'road' | 'regionId'>,
): number | null {
  if (hex.terrain === 'water') return null;
  return stepMinutes(data, area, { ...hex, road: 'none' }, 'normal');
}

export interface SearchPlan {
  hex: Hex;
  minutes: number;
  /** Was verborgen lag – null, wenn dort nichts ist (die Spieler erfahren nur: nichts gefunden). */
  found: string | null;
  /** Begegnungen während der Suche: einmal auf den Tabellen des Feldes gewürfelt. */
  encounters: Encounter[];
}

/**
 * Die Gruppe durchsucht ihr Feld, beginnend zur Weltzeit `now`. Ändert nichts – geschrieben wird
 * über `searchHex` (`actions.ts`).
 */
export function planSearch(data: CampaignData, area: Area, now: number): SearchPlan | null {
  const hex = partyHex(area);
  if (!hex) return null;
  const minutes = searchMinutes(data, area, hex);
  if (minutes === null) return null;
  return {
    hex,
    minutes,
    found: hex.hidden.trim() || null,
    encounters: rollEncounters(data, area, hex, now + minutes),
  };
}

/** Das Feld, auf dem ein Ort liegt. */
export function hexOfPlace(area: Area, placeId: string | null): Hex | undefined {
  return placeId ? area.hexes.find((hex) => hex.placeId === placeId) : undefined;
}

export interface Route {
  /** Die Felder des Wegs ab dem ersten Schritt, das Ziel eingeschlossen. */
  steps: HexCoord[];
  /** Reisezeit in Minuten beim Tempo der Gruppe. */
  minutes: number;
}

/**
 * Der schnellste Weg von der Stellung der Gruppe zu einem Feld: über Land, um Wasser herum,
 * durch schnelles Gelände lieber als durch langsames. Null, wenn die Gruppe nicht auf der Karte
 * steht oder kein Weg hinführt; ein leerer Weg, wenn sie schon dort ist. Mit `data` rechnet jeder
 * Schritt so wie beim Ziehen (`passageMinutes`: Straße, Pfad, langsame Gegend) – ohne nur nach
 * dem Gelände.
 */
export function routeTo(
  area: Area,
  goal: HexCoord,
  by: Mount | null = null,
  data: CampaignData | null = null,
): Route | null {
  if (!area.party) return null;
  const pace = area.party.pace;
  const found = cheapestPath(indexHexes(area.hexes), area.party, goal, (passage) => {
    const rough = hexMinutes(area.hexKm, passage.to.terrain, pace, by);
    if (rough === null) return null;
    const minutes = data
      ? passageMinutes(data, area, passage, pace, by)
      : passage.dir >= 6
        ? passage.kind === 'drop'
          ? 15
          : VERTICAL_MINUTES
        : rough * PASSAGE_FACTOR[passage.kind];
    if (minutes === null || passage.dir >= 6) return minutes;
    // Bei gleicher Zeit lieber durch Gelände, das schneller sein könnte (ein Hauch Aufschlag).
    const limit = passage.to.terrain ? TERRAIN_MAX_PACE[passage.to.terrain] : 'fast';
    return minutes + (limit === 'fast' ? 0 : 0.001);
  });
  if (!found) return null;
  return {
    steps: found.steps.map((hex) => ({ q: hex.q, r: hex.r, level: hex.level })),
    minutes: Math.round(found.cost),
  };
}

/**
 * Die Reisezeit entlang eines Weges ab dem Feld der Gruppe – jeder Schritt so gerechnet wie beim
 * Ziehen (`passageMinutes`). null, wenn die Gruppe nicht auf der Karte steht oder ein Schritt
 * nicht geht. Für die Zeit bis zum Ziel über den Weg, den die Karte zeigt (`routeTo`).
 */
export function pathMinutes(
  data: CampaignData,
  area: Area,
  steps: readonly HexCoord[],
): number | null {
  if (!area.party) return null;
  const index = indexHexes(area.hexes);
  const pace = area.party.pace;
  const by = partyMeans(data);
  let from = index.get(cellKey(area.party));
  let total = 0;
  for (const step of steps) {
    const passage = from ? passageBetween(index, from, step) : null;
    const minutes = passage ? passageMinutes(data, area, passage, pace, by) : null;
    if (!passage || minutes === null) return null;
    total += minutes;
    from = passage.to;
  }
  return total;
}

/**
 * Nimmt an den Feldern nur zurück, was ein Schritt geändert hat (`before` → `after`): entdeckt und
 * in der Ferne gesehen. Was seither an den Feldern geändert wurde – Notiz, Gelände, angefügte
 * Felder –, bleibt; ein Wert, den seither jemand anders gesetzt hat, auch.
 */
export function revertStepHexes(
  current: readonly Hex[],
  before: readonly Hex[],
  after: readonly Hex[],
): Hex[] {
  const was = new Map(before.map((hex) => [hexKey(hex), hex]));
  const then = new Map(after.map((hex) => [hexKey(hex), hex]));
  return current.map((hex) => {
    const old = was.get(hexKey(hex));
    const stepped = then.get(hexKey(hex));
    if (!old || !stepped) return hex;
    const back = <K extends 'discovered' | 'sighted'>(key: K): Hex[K] =>
      stepped[key] !== old[key] && hex[key] === stepped[key] ? old[key] : hex[key];
    const discovered = back('discovered');
    const sighted = back('sighted');
    return discovered === hex.discovered && sighted === hex.sighted
      ? hex
      : { ...hex, discovered, sighted };
  });
}
