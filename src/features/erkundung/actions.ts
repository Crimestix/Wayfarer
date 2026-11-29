/** Befehle des Bereichs „Erkundung“. */
import { SOLID_ROCK, kindKeyOf } from '../../domain/hexKinds';
import {
  advanceTime,
  logEntry,
  moveParty,
  undoTimeAdvance,
  type TimeAdvanceResult,
} from '../../data/actions';
import { journeyUnderway } from '../../domain/journey';
import { undoMove } from '../tisch/commands';
import { figureGroup, figureOwners, isLedFigure, ledFigureGroup } from '../../domain/partyMap';
import { markSighted } from '../../domain/afar';
import type { CampaignDb } from '../../data/db';
import { hexKey, hexNeighbors, sameHex, type HexCoord } from '../../domain/hex';
import { DIR_DOWN, across, dirTo, exitsOf, isRock, setPassage } from '../../domain/passages';
import type { PassageKind } from '../../domain/schema';
import { freshSeed } from '../../domain/random';
import {
  HexSchema,
  createStock,
  newId,
  type Area,
  type CampaignData,
  type Hex,
  type Journey,
  type Pace,
  type Place,
  type Stock,
} from '../../domain/schema';
import { placeAncestors, placeSubtreeIds } from '../../domain/derive';
import { dayIndexOf } from '../../domain/time/calendar';
import {
  cavePlan,
  handLairPlan,
  handLairSpot,
  lairPlan,
  lairsOnArea,
  strandedLairs,
  type LairDensity,
} from '../../domain/landscape';
import { isLairProposal } from '../../domain/stock';
import { addFromWriting } from '../welt/writing';
import { encounterFromMeeting } from '../bestiarium/encounterActions';
import { hasStatBlock } from '../../domain/creature';
import { SIX_MILES_KM, generateHexes, groundOf, recognize, type GenerateInput } from './generate';
import { generatorTables } from './tables';
import { unlinkAreaWays } from './wayLink';
import { caveHexes } from './freeMap';
import {
  acceptAll,
  declineAll,
  densityOfArea,
  fillPlan,
  hasValid,
  mapProposals,
  roleOfHex,
  withoutDeclinedParts,
} from './proposals';
import { patchMany, revertStep, withChange, type ManyChange } from './prep';
import {
  planSearch,
  planStep,
  revertStepHexes,
  seenFrom,
  type SearchPlan,
  type Encounter as TableEncounter,
  type StepProblem,
  type TravelStep,
} from './travel';

/** Ändert ein Feld einer Karte; fehlt die Karte oder das Feld, geschieht nichts. */
export function patchHex(
  db: CampaignDb,
  areaId: string,
  coord: HexCoord,
  change: Partial<Omit<Hex, 'q' | 'r'>>,
): void {
  const area = db.getSnapshot().areas[areaId];
  if (!area) return;
  let found = false;
  const hexes = area.hexes.map((hex) => {
    if (!sameHex(hex, coord)) return hex;
    found = true;
    return withChange(hex, change as ManyChange);
  });
  if (found) db.patch('areas', areaId, { hexes });
}

/** Deckt alle Felder auf oder wieder zu; das Feld des Startortes bleibt immer entdeckt. */
export function setAllDiscovered(db: CampaignDb, areaId: string, discovered: boolean): void {
  const area = db.getSnapshot().areas[areaId];
  if (!area) return;
  db.patch('areas', areaId, {
    hexes: area.hexes.map((hex) => ({
      ...hex,
      discovered: discovered || (hex.placeId !== null && hex.placeId === area.fromId),
    })),
  });
}

/** Die Angaben, mit denen eine erzeugte Karte neu gebaut werden kann; null, wenn sie fehlen. */
export function rerollInput(
  db: CampaignDb,
  area: Area,
  seed: number = freshSeed(),
): GenerateInput | null {
  if (!area.fromId || !area.toId || !area.biome || !area.distanceKm) return null;
  const known = recognize(db.getSnapshot(), area.fromId, area.toId);
  return {
    fromId: area.fromId,
    toId: area.toId,
    distanceKm: area.distanceKm,
    biome: area.biome,
    hexKm: area.biome === 'underdark' ? SIX_MILES_KM : area.hexKm,
    seed,
    direction: known.direction,
    between: known.between,
    ground: groundOf(db.getSnapshot(), known.origin, area.hexKm),
    route: known.route,
    tables: generatorTables(db.getSnapshot()),
    climate: known.climate,
  };
}

/**
 * Eine freie Karte mit erzeugtem Gangnetz (ohne Start und Ziel, mit Ausgangswert, unter der Erde
 * mit Ausgängen): Neu würfeln baut ihr Netz auf derselben Fläche neu (`caveHexes`).
 */
export function isFreeCaveMap(area: Pick<Area, 'fromId' | 'toId' | 'seed' | 'hexes'>): boolean {
  return (
    !area.fromId &&
    !area.toId &&
    area.seed !== null &&
    area.hexes.some((hex) => hex.exits !== null && hex.terrain === 'underdark')
  );
}

/** Ob „Neu würfeln“ auf dieser Karte etwas tut: eine Karte zwischen zwei Orten oder ein Gangnetz. */
export function canReroll(
  area: Pick<Area, 'fromId' | 'toId' | 'seed' | 'hexes' | 'biome' | 'distanceKm'>,
): boolean {
  return isFreeCaveMap(area) || !!(area.fromId && area.toId && area.biome && area.distanceKm);
}

/** Hat der Spielleiter an diesem Feld etwas eingetragen, das Neu würfeln nicht anfassen darf? */
const handMade = (hex: Hex): boolean =>
  hex.manual ||
  hex.regionId !== null ||
  hex.road !== 'none' ||
  hex.prepared.trim() !== '' ||
  hex.note.trim() !== '' ||
  hex.tableIds.length > 0;

/**
 * Würfelt das Gelände einer erzeugten Karte neu. Name und Notizen bleiben; was der Spielleiter an
 * Feldern von Hand gemacht hat (gemalt, Gegend, Straße, Vorbereitetes, Notiz, alles, was er an ein
 * Feld geschrieben hat), bleibt, wie es ist. Fundstellen und Besonderheiten kommen neu aus den
 * Tabellen.
 * Felder, die er angefügt hat, bleiben auch. `undo` stellt den alten Stand wieder her (einmal);
 * `stranded` zählt angenommene Baue, die danach im Fels liegen (zum Melden).
 */
export function rerollArea(
  db: CampaignDb,
  areaId: string,
): { undo: () => void; stranded: number } | null {
  const area = db.getSnapshot().areas[areaId];
  if (!area) return null;
  // Orte, die schon auf der Karte stehen, bleiben dort – unter der Erde mit Gängen dorthin.
  const pinned = area.hexes.flatMap((hex) =>
    hex.placeId && hex.level === 0 ? [{ q: hex.q, r: hex.r, placeId: hex.placeId }] : [],
  );
  let input: { seed: number; hexKm: number };
  let fresh: Hex[];
  if (isFreeCaveMap(area)) {
    // Eine freie Karte mit Gangnetz: dieselbe Fläche, ein neues Netz.
    const seed = freshSeed();
    input = { seed, hexKm: area.hexKm };
    fresh = caveHexes(
      area.hexes.filter((hex) => hex.level === 0),
      seed,
      generatorTables(db.getSnapshot()),
      // Mit der Dichte, mit der die Karte angelegt (oder zuletzt gefüllt) wurde.
      densityOfArea(area),
      pinned,
    );
  } else {
    const base = rerollInput(db, area);
    if (!base) return null;
    input = base;
    fresh = generateHexes({ ...base, pinned }).hexes;
  }
  // Unter der Erde entsteht das Gangnetz neu; was an Feldern eingetragen ist, bleibt am selben Feld,
  // und Gänge, Fels und Schächte, die der Spielleiter selbst gesetzt hat, bleiben auch.
  if (fresh.some((hex) => hex.exits !== null)) {
    const old = new Map(area.hexes.map((hex) => [hexKey(hex), hex]));
    const placed = new Set(fresh.flatMap((hex) => (hex.placeId ? [hex.placeId] : [])));
    const dug = (hex: Hex) => hex.dug && hex.exits !== null;
    // Fels, Höhle oder Gang: Eine eigene Art passt nur zu einem Feld derselben Gestalt.
    const shapeOf = (hex: Hex) => {
      const role = roleOfHex(hex);
      return role === 'rock' || role === 'cave' ? role : 'way';
    };
    let hexes = fresh.map((hex) => {
      const before = old.get(hexKey(hex));
      if (!before) return hex;
      const keepPlace = !hex.placeId && before.placeId && !placed.has(before.placeId);
      if (keepPlace) placed.add(before.placeId!);
      const merged: Hex = {
        ...hex,
        placeId: hex.placeId ?? (keepPlace ? before.placeId : null),
        prepared: before.prepared,
        note: before.note,
        // Was der Spielleiter ans Feld geschrieben hat, bleibt; Erzeugtes kommt neu.
        sign: before.manual ? before.sign : hex.sign,
        afar: before.manual ? before.afar : hex.afar,
        hidden: before.manual ? before.hidden : hex.hidden,
        tableIds: before.tableIds,
        regionId: before.regionId,
        // Was nur der Spielleiter einträgt, erzeugt der Wurf nie – es bleibt am Feld.
        ...(before.hazard ? { hazard: before.hazard } : {}),
        ...(before.landscapeId ? { landscapeId: before.landscapeId } : {}),
        feature: before.manual ? before.feature : hex.feature,
        // Die eigene Art bleibt nur, wo auch die Gestalt bleibt (gegraben) oder das neue Netz
        // dieselbe Gestalt hat – sonst stünde eine Höhle im Fels oder ein Gang im Massivfels.
        kind:
          before.manual && (dug(before) || shapeOf(before) === shapeOf(hex))
            ? before.kind
            : hex.kind,
        ...(before.declined?.length ? { declined: before.declined } : {}),
        manual: before.manual,
        dug: before.dug,
      };
      // Ein alter Vorschlag fällt weg (er war nicht angenommen). Neues schlägt Wayfarer nur vor, wo
      // „Karte füllen“ es auch täte: nicht auf Feldern mit Ort, Notiz oder Vorbereitetem, nicht für
      // einen Teil mit eigenem Text und kein Verborgenes bei einer eigenen Fundstelle. Was
      // weggeklickt wurde, bleibt weggeklickt.
      const own = !!merged.placeId || merged.note.trim() !== '' || merged.prepared.trim() !== '';
      const site = hasValid(merged, 'site');
      return {
        ...merged,
        proposal: withoutDeclinedParts(hex.proposal, [
          ...(before.declined ?? []),
          ...(own || site ? (['site', 'hidden'] as const) : []),
          ...(hasValid(merged, 'hidden') ? (['hidden'] as const) : []),
        ]),
      };
    });
    // Ebenen, die der Wurf nicht neu baut (eine freie Karte würfelt nur die oberste), bleiben, wie
    // sie sind – mit ihren Orten und Einträgen; ihre Schächte führen weiter nach oben und unten.
    const freshLevels = new Set(fresh.map((hex) => hex.level));
    const otherLevels = area.hexes.filter((hex) => !freshLevels.has(hex.level));
    if (otherLevels.length) {
      hexes = [...hexes, ...otherLevels];
      for (const kept of otherLevels)
        for (const exit of kept.exits ?? [])
          if (exit.dir >= 6 && hexes.some((hex) => sameHex(hex, across(kept, exit.dir))))
            hexes = setPassage(hexes, kept, exit.dir, exit.kind);
    }
    // Von Hand Gegrabenes und Zugemauertes setzen, auf beiden Seiten.
    for (const before of area.hexes.filter(dug)) {
      if (!hexes.some((hex) => sameHex(hex, before))) continue;
      const own = new Set(before.exits!.map((exit) => exit.dir));
      for (let dir = 0; dir < 8; dir++)
        if (!own.has(dir)) hexes = setPassage(hexes, before, dir, null);
      for (const exit of before.exits!) hexes = setPassage(hexes, before, exit.dir, exit.kind);
    }
    // Gestalt und Art sagen dasselbe (wie beim Graben): Massivfels, in den ein Gang führt, wird
    // Ganggeflecht; auf Fels steht kein Vorschlag.
    hexes = hexes.map((hex) => {
      if (hex.exits?.length && kindKeyOf(hex) === SOLID_ROCK) return { ...hex, kind: null };
      if (hex.proposal && roleOfHex(hex) === 'rock') return { ...hex, proposal: null };
      return hex;
    });
    const cleared = db.batch(() => {
      db.patch('areas', areaId, { hexes, seed: input.seed, hexKm: input.hexKm, party: null });
      // Vorgeschlagene Baue, die jetzt im Fels lägen, verschwinden mit dem alten Netz; angenommene
      // bleiben und werden gemeldet (`stranded`).
      return clearStrandedLairs(db, areaId, area.hexes);
    });
    return {
      stranded: cleared?.stranded ?? 0,
      undo: once(() =>
        db.batch(() => {
          cleared?.undo();
          if (db.getSnapshot().areas[areaId])
            db.patch('areas', areaId, {
              hexes: area.hexes,
              seed: area.seed,
              hexKm: area.hexKm,
              party: area.party,
            });
        }),
      ),
    };
  }
  const kept = new Map(area.hexes.filter(handMade).map((hex) => [hexKey(hex), hex]));
  const present = new Set(area.hexes.map(hexKey));
  // Was weggenommen wurde, bleibt weg; was von Hand angefügt wurde, bleibt.
  const hexes = [
    ...fresh
      .filter((hex) => present.has(hexKey(hex)) || hex.placeId !== null)
      .map((hex) => kept.get(hexKey(hex)) ?? hex),
    ...[...kept.values()].filter((hex) => !fresh.some((other) => hexKey(other) === hexKey(hex))),
  ];
  // Die Gruppe verlässt die Karte: Auf dem neuen Gelände stünde sie womöglich mitten im See.
  db.patch('areas', areaId, { hexes, seed: input.seed, party: null });
  return {
    stranded: 0,
    undo: once(() => {
      if (db.getSnapshot().areas[areaId])
        db.patch('areas', areaId, { hexes: area.hexes, seed: area.seed, party: area.party });
    }),
  };
}

/**
 * Ein Rückgängig, das nur einmal wirkt: Meldung und Verlauf dürfen dieselbe Funktion anbieten,
 * ohne dass der zweite Klick spätere Arbeit überschreibt.
 */
function once(run: () => void): () => void {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    run();
  };
}

/**
 * Räumt vorgeschlagene Baue weg, die nicht mehr passen (`strandedLairs`: Feld fehlt oder ist Fels,
 * oder das Wesen gibt es nicht mehr) – nach Neu würfeln, Fels malen, Feld wegnehmen. Angenommene
 * Baue bleiben; `stranded` zählt die, die erst durch den Schritt seit `before` im Fels liegen (zum
 * Melden). null ohne Karte.
 */
export function clearStrandedLairs(
  db: CampaignDb,
  areaId: string,
  before?: readonly Hex[],
): { removed: number; stranded: number; undo: () => void } | null {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  if (!area) return null;
  const { stale, stranded } = strandedLairs(data, area);
  const known = before
    ? new Set(strandedLairs(data, { id: areaId, hexes: [...before] }).stranded.map((s) => s.id))
    : new Set<string>();
  if (stale.length) db.batch(() => stale.forEach((stock) => db.remove('stocks', stock.id)));
  return {
    removed: stale.length,
    stranded: stranded.filter((stock) => !known.has(stock.id)).length,
    undo: () =>
      db.batch(() => {
        for (const stock of stale) if (!db.getSnapshot().stocks[stock.id]) db.put('stocks', stock);
      }),
  };
}

/**
 * Löscht eine Karte. Was an ihr hing, zieht mit: Vorgeschlagene Baue verschwinden (annehmen ließe
 * sich nur auf der Karte), angenommene bleiben Bestände, nur ohne Lage (`at: null`) – mit Ort
 * zählen sie dort weiter. `undo` holt Karte und Baue zurück.
 */
export function removeArea(db: CampaignDb, areaId: string): (() => void) | null {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  if (!area) return null;
  const lairs = lairsOnArea(data, areaId);
  // Wege, deren Gelände die Karte war, zeigen danach auf keine mehr (`wayLink.ts`).
  let relinkWays = () => {};
  db.batch(() => {
    db.remove('areas', areaId);
    relinkWays = unlinkAreaWays(db, areaId);
    for (const stock of lairs)
      if (isLairProposal(stock)) db.remove('stocks', stock.id);
      else db.patch('stocks', stock.id, { at: null });
  });
  return () =>
    db.batch(() => {
      if (!db.getSnapshot().areas[areaId]) db.put('areas', { ...area, rev: 0 });
      relinkWays();
      for (const stock of lairs) {
        const now = db.getSnapshot().stocks[stock.id];
        if (!now) db.put('stocks', { ...stock, rev: 0 });
        else if (!now.at) db.patch('stocks', stock.id, { at: stock.at });
      }
    });
}

// ── Reisen ─────────────────────────────────────────────────────────────────

/** Was „Gruppe hierher setzen“ getan hat. */
export interface Placed {
  /** Der Ort, an dem die Gruppe dabei ankam (ein Ortswechsel ohne Zeit); null = keiner. */
  arrivedAt: string | null;
  /**
   * Getrennte Wege: Stand hier die Figur einer anderen Teilgruppe, ist sie dabei von der Karte
   * gegangen – mit ihren Schritten (Gewaltmarsch). Ihre Mitglieder zum Nennen; null = keine fremde
   * Figur. Dann immer mit Rückgängig anbieten (`undo` stellt sie mit allen Schritten wieder hin).
   */
  replaced: string[] | null;
  /** Nimmt das Aufstellen zurück: Stellung, Ortswechsel und dabei Entdecktes. */
  undo: () => void;
}

/**
 * Stellt die Gruppe auf ein Feld der Karte (oder nimmt sie mit `null` von der Karte). Dabei
 * vergeht keine Zeit; das Feld und seine Nachbarn gelten als entdeckt. Der bisherige Weg beginnt
 * neu, die Schritte (Gewaltmarsch) bleiben – solange die Figur derselben Teilgruppe gehört.
 *
 * Eine Stellung: Liegt auf dem Feld ein anderer Ort als der der Gruppe, kommt sie dort an – über
 * `moveParty`, ohne Zeit. Getrennte Wege: Die Figur gehört danach der geleiteten Teilgruppe.
 */
export function placeParty(db: CampaignDb, areaId: string, coord: HexCoord | null): Placed | null {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  if (!area) return null;
  const replaced = area.party && !isLedFigure(data, area) ? figureOwners(data, area) : null;
  if (!coord) {
    db.patch('areas', areaId, { party: null });
    return {
      arrivedAt: null,
      replaced,
      undo: () => {
        if (!db.getSnapshot().areas[areaId]?.party)
          db.patch('areas', areaId, { party: area.party });
      },
    };
  }
  const here = area.hexes.find((hex) => sameHex(hex, coord));
  if (!here || isRock(here)) return null;
  const seen = new Set([hexKey(here), ...seenFrom(data, area, here)]);
  const groupId = ledFigureGroup(data);
  const same = !!area.party && figureGroup(data, area.party) === groupId;
  const placed = markSighted(
    area.hexes.map((hex) =>
      hex.discovered || !seen.has(hexKey(hex)) ? hex : { ...hex, discovered: true },
    ),
    [here],
  );
  const arrival = db.batch(() => {
    // Erst der Ortswechsel (er zieht eine Figur am Ausgangsort mit), dann die Stellung hier.
    const entry =
      here.placeId && here.placeId !== data.state.placeId && data.entities[here.placeId]
        ? moveParty(db, here.placeId, area.name ? `über die Hexkarte ${area.name}` : '')
        : null;
    db.patch('areas', areaId, {
      hexes: placed,
      party: {
        q: coord.q,
        r: coord.r,
        level: here.level,
        pace: area.party?.pace ?? 'normal',
        day: same ? area.party!.day : dayIndexOf(data.state.now),
        minutes: same ? area.party!.minutes : 0,
        trail: [],
        legs: same ? area.party!.legs : [],
        groupId,
      },
    });
    return entry;
  });
  return {
    arrivedAt: arrival ? here.placeId : null,
    replaced,
    undo: () =>
      db.batch(() => {
        const now = db.getSnapshot().areas[areaId]?.party;
        if (arrival) undoMove(db, arrival.id);
        const map = db.getSnapshot().areas[areaId];
        if (!map) return;
        // Die Stellung kommt zurück, solange die Figur noch hier steht; Entdecktes nur, was
        // seither niemand anders geändert hat.
        db.patch('areas', areaId, {
          hexes: revertStepHexes(map.hexes, area.hexes, placed),
          ...(now && sameHex(now, coord) ? { party: area.party } : {}),
        });
      }),
  };
}

/** Ändert das Reisetempo der Gruppe auf dieser Karte. */
export function setTravelPace(db: CampaignDb, areaId: string, pace: Pace): void {
  const area = db.getSnapshot().areas[areaId];
  if (area?.party) db.patch('areas', areaId, { party: { ...area.party, pace } });
}

/** Was „Schritt zurücknehmen“ getan hat. */
export interface StepUndone {
  /** Die Weltzeit ging mit zurück; false, wenn seither etwas anderes die Zeit bewegt hat. */
  timeBack: boolean;
  /** Die Gruppe steht wieder auf dem Feld davor; false, wenn sie seither woanders steht. */
  partyBack: boolean;
}

export interface TravelResult {
  step: TravelStep;
  /** Was in der Reisezeit eingetreten und abgelaufen ist. */
  time: TimeAdvanceResult;
  /**
   * Nimmt nur den Schritt zurück: Stellung, Spur, Reisezeit, durch ihn Entdecktes und die
   * vergangene Zeit. Was seither an den Feldern geändert wurde, bleibt.
   */
  undo: () => StepUndone;
}

/**
 * Ob das Zurücknehmen einer Handlung, die Zeit vergehen ließ, die Weltzeit mit zurückstellt: nur,
 * wenn seither nichts anderes die Zeit bewegt hat.
 */
export function timeGoesBack(data: CampaignData, time: TimeAdvanceResult): boolean {
  return data.state.now === time.to && data.state.previousNow === time.from;
}

/**
 * Die Gruppe zieht auf ein Nachbarfeld: Die Reisezeit vergeht (Termine treten ein, Timer laufen
 * ab), das Feld und seine Umgebung werden entdeckt. Gibt den Grund zurück, wenn der Schritt
 * nicht geht.
 *
 * Eine Stellung der Gruppe: Liegt auf dem Feld ein Ort, kommt sie dort an – ein Ortswechsel in
 * der Chronik über `moveParty`, ohne weitere Zeit (der Schritt hat sie schon gekostet). Läuft am
 * Spieltisch eine Reise der geleiteten Gruppe über diese Karte und liegt das Feld auf dem Weg
 * ihres Abschnitts, geht die Reise von dort weiter (`progress.minutes` = Minute des Feldes) – so
 * setzt „Weiter“ die Figur nie still zurück. Ein Feld abseits des Weges ändert die Reise nicht.
 */
export function travelTo(db: CampaignDb, areaId: string, to: HexCoord): TravelResult | StepProblem {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  if (!area) return 'off-map';
  const now = data.state.now;
  const step = planStep(data, area, to, now);
  if (typeof step === 'string') return step;
  const { time, journeyBefore, arrival } = db.batch(() => {
    const result = advanceTime(db, now + step.minutes);
    db.patch('areas', areaId, { hexes: step.area.hexes, party: step.area.party });
    const journey = journeyOnMap(db.getSnapshot(), areaId);
    const moved = journey ? followJourney(db, journey, step.area.party!, step.minutes) : null;
    const placeId = step.arrivedAt;
    const entry =
      placeId && db.getSnapshot().state.placeId !== placeId
        ? moveParty(db, placeId, area.name ? `über die Hexkarte ${area.name}` : '')
        : null;
    return { time: result, journeyBefore: moved, arrival: entry };
  });
  return {
    step,
    time,
    undo: () =>
      db.batch(() => {
        const current = db.getSnapshot();
        const timeBack = timeGoesBack(current, time);
        if (timeBack) undoTimeAdvance(db);
        const map = current.areas[areaId];
        if (!map) return { timeBack, partyBack: false };
        // Nur den Schritt: Wo die Gruppe stand, kommt zurück, solange sie noch dort steht, wohin er
        // sie brachte – Tempo und „verirrt“ bleiben, wie sie seither gesetzt sind.
        const kept = map.party;
        const partyBack = !!kept && !!area.party && sameHex(kept, step.area.party!);
        db.patch('areas', areaId, {
          hexes: revertStepHexes(map.hexes, area.hexes, step.area.hexes),
          ...(partyBack && kept
            ? {
                party: {
                  ...area.party!,
                  pace: kept.pace,
                  ...(kept.lost !== undefined ? { lost: kept.lost } : {}),
                },
              }
            : {}),
        });
        // Die Ankunft und der Stand der Reise gehen mit, solange seither nichts darüber hinwegging.
        if (arrival) undoMove(db, arrival.id);
        if (journeyBefore) {
          const now = db.getSnapshot().journeys[journeyBefore.before.id];
          if (now && now.progress.minutes === journeyBefore.minutes)
            db.patch('journeys', now.id, {
              progress: journeyBefore.before.progress,
              sinceCheck: journeyBefore.before.sinceCheck,
            });
        }
        return { timeBack, partyBack };
      }),
  };
}

/** Die laufende Reise der geleiteten Gruppe, wenn ihr Abschnitt gerade über diese Karte geht. */
export function journeyOnMap(data: CampaignData, areaId: string): Journey | null {
  const journey = journeyUnderway(data);
  return journey?.legs[journey.progress.leg]?.areaId === areaId ? journey : null;
}

/**
 * Ein Schritt von Hand auf der Karte einer laufenden Reise: Liegt das Feld auf dem Weg des
 * Abschnitts, steht die Reise danach dort (und die Reisezeit zählt für die nächste Prüfung auf
 * Begegnungen). Gibt den Stand davor zurück; null = das Feld liegt abseits, die Reise bleibt.
 */
function followJourney(
  db: CampaignDb,
  journey: Journey,
  at: HexCoord,
  minutes: number,
): { before: Journey; minutes: number } | null {
  const leg = journey.legs[journey.progress.leg];
  const on = leg?.hexes.find((hex) => sameHex(hex, at));
  if (!leg || !on) return null;
  const progressMinutes = Math.min(leg.minutes, on.at);
  db.patch('journeys', journey.id, {
    progress: { ...journey.progress, minutes: progressMinutes },
    sinceCheck: journey.sinceCheck + minutes,
  });
  return { before: journey, minutes: progressMinutes };
}

export interface SearchResult {
  search: SearchPlan;
  time: TimeAdvanceResult;
  undo: () => void;
}

/**
 * Die Gruppe durchsucht ihr Feld: Die Zeit vergeht (so lange wie das Durchqueren), das Feld gilt
 * als durchsucht, und was verborgen lag, steht danach in der Chronik. Gibt null zurück, wenn es
 * nicht geht (keine Gruppe auf der Karte, Wasser).
 */
export function searchHex(db: CampaignDb, areaId: string): SearchResult | null {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  if (!area) return null;
  const now = data.state.now;
  const search = planSearch(data, area, now);
  if (!search) return null;
  return db.batch(() => {
    const time = advanceTime(db, now + search.minutes);
    db.patch('areas', areaId, {
      hexes: area.hexes.map((hex) => (sameHex(hex, search.hex) ? { ...hex, searched: true } : hex)),
    });
    const line = search.found
      ? logEntry(db, {
          text: `Beim Durchsuchen gefunden: ${search.found}`,
          refs: search.hex.placeId ? [search.hex.placeId] : [],
        })
      : null;
    return {
      search,
      time,
      undo: () =>
        db.batch(() => {
          const current = db.getSnapshot();
          if (line && current.chronicle[line.id]) db.remove('chronicle', line.id);
          if (timeGoesBack(current, time)) undoTimeAdvance(db);
          // Nur „durchsucht“ dieses Feldes – was seither an der Karte geändert wurde, bleibt.
          const map = current.areas[areaId];
          if (map)
            db.patch('areas', areaId, {
              hexes: map.hexes.map((hex) =>
                sameHex(hex, search.hex) ? { ...hex, searched: search.hex.searched } : hex,
              ),
            });
        }),
    };
  });
}

/**
 * „Als Beute ausgeben“ nach einem Fund beim Durchsuchen: was im Beute-Dialog vorbelegt steht –
 * der Fund in den Worten der Tabelle bzw. des Feldes, „Beim Durchsuchen“ als Herkunft und der Ort
 * (der Ort auf dem Feld, sonst seine Gegend, sonst der Ort der Gruppe). Null ohne Fund.
 */
export function findAsLoot(
  data: Pick<CampaignData, 'areas' | 'state'>,
  areaId: string,
  at: HexCoord,
  found: string | null,
): { text: string; source: string; placeId: string | null } | null {
  const text = found?.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const hex = data.areas[areaId]?.hexes.find((entry) => sameHex(entry, at));
  return {
    text,
    source: 'Beim Durchsuchen',
    placeId: hex?.placeId ?? hex?.regionId ?? data.state.placeId,
  };
}

/**
 * Was sich aus gewürfelten Zeilen gleich als Begegnung anlegen lässt: `ready` nennt ein Wesen mit
 * Werten (wie unterwegs in `nextHalt`), `noStats` ein Platzhalter-Wesen, dem die Werte noch fehlen –
 * dort steht kein Knopf, nur ein Hinweis.
 */
export function meetingsToField<T extends Pick<TableEncounter, 'creatureId'>>(
  creatures: CampaignData['creatures'],
  found: readonly T[],
): { ready: T[]; noStats: T[] } {
  const ready: T[] = [];
  const noStats: T[] = [];
  for (const entry of found) {
    if (!entry.creatureId || !creatures[entry.creatureId]) continue;
    (hasStatBlock(creatures, entry.creatureId) ? ready : noStats).push(entry);
  }
  return { ready, noStats };
}

/**
 * „Begegnung anlegen“ nach einem Schritt oder beim Durchsuchen: Aus der gewürfelten Zeile wird
 * eine Begegnung zum Führen – mit Bau über `fieldFromStock` (die Verluste zählen dort), sonst über
 * `addFoes`, wie unterwegs (`encounterFromMeeting`). Dazu eine geheime Zeile der Chronik in der
 * Gegend des Feldes. Null, wenn die Zeile kein Wesen mit Werten nennt.
 */
export function encounterFromHex(
  db: CampaignDb,
  areaId: string,
  at: HexCoord,
  found: Pick<TableEncounter, 'creatureId' | 'count' | 'stockId' | 'text' | 'table'>,
): { encounterId: string; undo: () => void } | null {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  const creature = found.creatureId ? data.creatures[found.creatureId] : undefined;
  if (!area || !creature || !hasStatBlock(data.creatures, creature.id)) return null;
  const hex = area.hexes.find((entry) => sameHex(entry, at));
  const regionId = hex?.regionId ?? found.table.placeId ?? data.state.placeId;
  return db.batch(() => {
    const made = encounterFromMeeting(
      db,
      area.name ? `${area.name}: ${creature.name}` : creature.name,
      { creatureId: creature.id, count: found.count ?? 1, stockId: found.stockId },
      regionId,
    );
    if (!made) return null;
    // Spuren und Bau weiß nur die Spielleitung – nie im Spielerbuch.
    const line = logEntry(db, {
      text: `Begegnung: ${found.text}`,
      placeId: regionId,
      refs: hex?.placeId ? [hex.placeId] : [],
      secret: true,
      auto: true,
    });
    return {
      encounterId: made.encounterId,
      undo: () =>
        db.batch(() => {
          if (db.getSnapshot().chronicle[line.id]) db.remove('chronicle', line.id);
          made.undo();
        }),
    };
  });
}

// ── Bearbeiten: malen, Linien ziehen, anfügen, wegnehmen ───────────────────

/** Was ein Pinselstrich an einem Feld ändert. */
export type HexPaint = Partial<
  Pick<Hex, 'terrain' | 'kind' | 'regionId' | 'road' | 'river' | 'landscapeId'>
>;

/**
 * Malt auf Felder der Karte (ein Pinselstrich): Sie gelten danach als von Hand geändert. Gibt den
 * alten Stand der Felder zurück, damit ein ganzer Strich zurückgenommen werden kann.
 */
export function paintHexes(
  db: CampaignDb,
  areaId: string,
  coords: readonly HexCoord[],
  change: HexPaint,
): void {
  const area = db.getSnapshot().areas[areaId];
  if (!area || !coords.length) return;
  const keys = new Set(coords.map(hexKey));
  let changed = false;
  const hexes = area.hexes.map((hex) => {
    if (!keys.has(hexKey(hex))) return hex;
    const next = withChange(hex, change);
    if (
      next.terrain === hex.terrain &&
      next.kind === hex.kind &&
      next.regionId === hex.regionId &&
      next.road === hex.road &&
      next.river === hex.river &&
      (next.landscapeId ?? null) === (hex.landscapeId ?? null) &&
      hex.manual
    )
      return hex;
    changed = true;
    return next;
  });
  if (changed) db.patch('areas', areaId, { hexes });
}

/** Die Felder einer Karte wieder so, wie sie vor einem Strich waren. */
/** Ändert mehrere Felder zugleich (Editor-Ansicht); sie gelten danach als von Hand gemacht. */
export function patchHexes(
  db: CampaignDb,
  areaId: string,
  coords: readonly HexCoord[],
  change: ManyChange,
): void {
  const area = db.getSnapshot().areas[areaId];
  if (!area || !coords.length) return;
  db.patch('areas', areaId, { hexes: patchMany(area.hexes, coords, change) });
}

export function restoreHexes(db: CampaignDb, areaId: string, hexes: Hex[]): void {
  if (db.getSnapshot().areas[areaId]) db.patch('areas', areaId, { hexes });
}

/** Das Gelände, das unter den Nachbarn eines Platzes am häufigsten ist – sonst das der ganzen Karte. */
function terrainNear(area: Pick<Area, 'hexes'>, coord: HexCoord): Hex['terrain'] {
  const tally = (hexes: readonly Hex[]) => {
    const count = new Map<string, number>();
    for (const hex of hexes)
      if (hex.terrain) count.set(hex.terrain, (count.get(hex.terrain) ?? 0) + 1);
    return ([...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null) as Hex['terrain'];
  };
  const keys = new Set(hexNeighbors(coord).map(hexKey));
  return tally(area.hexes.filter((hex) => keys.has(hexKey(hex)))) ?? tally(area.hexes);
}

/**
 * Fügt ein Feld an, wo noch keins ist: mit dem Gelände des Pinsels (`paint`), sonst mit dem, das
 * unter seinen Nachbarn am häufigsten ist. Gibt zurück, ob eines entstand.
 */
export function addHex(
  db: CampaignDb,
  areaId: string,
  coord: HexCoord,
  paint: HexPaint | null = null,
): boolean {
  const area = db.getSnapshot().areas[areaId];
  if (!area || area.hexes.some((hex) => hexKey(hex) === hexKey(coord))) return false;
  db.patch('areas', areaId, { hexes: [...area.hexes, newHex(area, coord, paint)] });
  return true;
}

function newHex(area: Pick<Area, 'hexes'>, coord: HexCoord, paint: HexPaint | null): Hex {
  const terrain = paint?.terrain ?? terrainNear(area, coord);
  // Auf einer Karte mit Gängen ist ein neues Feld Fels, bis jemand hineingräbt.
  const caves = area.hexes.some((hex) => hex.exits !== null);
  return HexSchema.parse({
    q: coord.q,
    r: coord.r,
    ...(caves ? { exits: [] } : {}),
    terrain,
    // Unter der Erde ist, was dazukommt, erst einmal Fels – Gänge und Höhlen malt der Spielleiter.
    kind: paint?.terrain ? (paint.kind ?? null) : terrain === 'underdark' ? SOLID_ROCK : null,
    landscapeId: paint?.terrain ? (paint.landscapeId ?? null) : null,
    manual: true,
    discovered: false,
  });
}

/**
 * Füllt den leeren Rand der Karte, `rings` Felder weit, mit dem Gelände des Pinsels – die Karte
 * wächst ringsum. Gibt zurück, wie viele Felder dazukamen.
 */
export function fillRim(
  db: CampaignDb,
  areaId: string,
  rings: number,
  paint: HexPaint | null,
): number {
  const area = db.getSnapshot().areas[areaId];
  if (!area) return 0;
  const slots = rimSlots(area, rings);
  if (!slots.length) return 0;
  db.patch('areas', areaId, {
    hexes: [...area.hexes, ...slots.map((coord) => newHex(area, coord, paint))],
  });
  return slots.length;
}

/**
 * Nimmt ein Feld weg – nie das Feld von Start oder Ziel, nie das, auf dem die Gruppe steht, und nie
 * das letzte der obersten Ebene (ohne Feld gäbe es keinen Rand mehr, an dem sich anfügen ließe).
 * Gibt zurück, ob es weg ist.
 */
export function removeHex(db: CampaignDb, areaId: string, coord: HexCoord): boolean {
  const area = db.getSnapshot().areas[areaId];
  if (!area) return false;
  const hex = area.hexes.find((entry) => hexKey(entry) === hexKey(coord));
  if (!hex) return false;
  if (hex.level === 0 && !area.hexes.some((entry) => entry !== hex && entry.level === 0))
    return false;
  if (hex.placeId && (hex.placeId === area.fromId || hex.placeId === area.toId)) return false;
  if (area.party && hexKey(area.party) === hexKey(coord)) return false;
  db.patch('areas', areaId, { hexes: area.hexes.filter((entry) => entry !== hex) });
  return true;
}

/** Die freien Plätze unmittelbar am Rand: wo sich ein Feld anfügen ließe. */
export function edgeSlots(area: Pick<Area, 'hexes'>): HexCoord[] {
  return rimSlots(area, 1);
}

/**
 * Der leere Rand um die Karte, `rings` Felder weit (Rückmeldung 20. 11. 2026: „Die äußeren
 * Hexfelder, die noch kein Gelände besitzen, sollten leer sein mit einem Plus“): Plätze, die noch
 * nicht zur Karte gehören. Nur die oberste Ebene – unter der Erde ist, was fehlt, Fels.
 */
export function rimSlots(area: Pick<Area, 'hexes'>, rings: number): HexCoord[] {
  const taken = new Set(area.hexes.filter((hex) => hex.level === 0).map(hexKey));
  const out = new Map<string, HexCoord>();
  let front: HexCoord[] = area.hexes.filter((hex) => hex.level === 0);
  for (let ring = 0; ring < Math.max(1, rings); ring++) {
    const next: HexCoord[] = [];
    for (const hex of front)
      for (const n of hexNeighbors(hex)) {
        const key = hexKey(n);
        if (taken.has(key) || out.has(key)) continue;
        out.set(key, n);
        next.push(n);
      }
    front = next;
  }
  return [...out.values()];
}

/** Wie groß die Karte ist: Felder der obersten Ebene und ihre Ausdehnung in Feldern. */
export function mapExtent(area: Pick<Area, 'hexes'>): {
  cells: number;
  width: number;
  height: number;
} {
  const hexes = area.hexes.filter((hex) => hex.level === 0);
  if (!hexes.length) return { cells: 0, width: 0, height: 0 };
  // Spalten zählen quer (q und r zusammen), Reihen längs – so wie die Karte auf dem Schirm liegt.
  const cols = hexes.map((hex) => hex.q + hex.r / 2);
  const rows = hexes.map((hex) => hex.r);
  return {
    cells: hexes.length,
    width: Math.round(Math.max(...cols) - Math.min(...cols)) + 1,
    height: Math.max(...rows) - Math.min(...rows) + 1,
  };
}

// ── Orte aus der Welt ──────────────────────────────────────────────────────

/**
 * Orte, die auf diese Karte gehören könnten und noch auf keinem Feld stehen: was in den Gegenden
 * von Start und Ziel liegt (die Orte darüber und alles darunter) – die Nachbarn von Start und Ziel
 * zuerst. Räume zählen nicht. Unter der Erde haben die meisten Orte keine Lage; dann setzt der
 * Spielleiter sie mit dem Werkzeug „Ort“ selbst.
 */
export function placeSuggestions(data: CampaignData, area: Area): Place[] {
  if (!area.fromId || !area.toId) return [];
  const onMap = new Set(area.hexes.flatMap((hex) => (hex.placeId ? [hex.placeId] : [])));
  const ends = [area.fromId, area.toId];
  const parents = new Set(
    ends.map((id) =>
      data.entities[id]?.kind === 'place' ? (data.entities[id] as Place).place.parentId : null,
    ),
  );
  const roots = new Set<string>();
  for (const id of ends) {
    roots.add(id);
    // Höchstens zwei Ebenen hinauf – sonst stünde die ganze Welt zur Wahl.
    for (const place of placeAncestors(data, id).slice(0, 2)) roots.add(place.id);
  }
  const ids = new Set<string>();
  for (const root of roots) for (const id of placeSubtreeIds(data, root)) ids.add(id);
  return [...ids]
    .map((id) => data.entities[id])
    .filter(
      (entity): entity is Place =>
        entity?.kind === 'place' &&
        !entity.place.room &&
        !onMap.has(entity.id) &&
        !ends.includes(entity.id),
    )
    .sort(
      (a, b) =>
        Number(parents.has(b.place.parentId)) - Number(parents.has(a.place.parentId)) ||
        a.name.localeCompare(b.name, 'de'),
    )
    .slice(0, 40);
}

/**
 * Setzt Orte mit einer Lage in der Welt auf ihr Feld – so, wie die Karte sie beim Erzeugen
 * gesetzt hätte. Felder, auf denen schon ein Ort steht, bleiben. Gibt zurück, wie viele es waren,
 * und `undo`.
 */
export function placeWorldPlaces(
  db: CampaignDb,
  areaId: string,
): { added: number; undo: () => void } | null {
  const area = db.getSnapshot().areas[areaId];
  const input = area && area.seed !== null ? rerollInput(db, area, area.seed) : null;
  if (!area || !input) return null;
  const fresh = new Map(
    generateHexes(input)
      .hexes.filter((hex) => hex.placeId)
      .map((hex) => [hexKey(hex), hex.placeId!]),
  );
  const onMap = new Set(area.hexes.flatMap((hex) => (hex.placeId ? [hex.placeId] : [])));
  let added = 0;
  const hexes = area.hexes.map((hex) => {
    const placeId = fresh.get(hexKey(hex));
    if (!placeId || hex.placeId || onMap.has(placeId)) return hex;
    added++;
    onMap.add(placeId);
    return { ...hex, placeId };
  });
  if (added) db.patch('areas', areaId, { hexes });
  return { added, undo: () => restoreHexes(db, areaId, area.hexes) };
}

// ── Gänge unter der Erde ───────────────────────────────────────────────────

/**
 * Markiert die Felder, deren Ausgänge sich geändert haben, als von Hand gemacht. Ein Feld, das als
 * Massivfels gemalt war und jetzt einen Ausgang hat, wird Ganggeflecht – wie beim Graben mit dem
 * Pinsel (`digCave`): Karte und Reise sagen dasselbe, kein Gang liegt unsichtbar im Fels.
 */
function markManual(before: readonly Hex[], after: Hex[]): Hex[] {
  return after.map((hex, i) => {
    if (hex === before[i]) return hex;
    const opened = !!hex.exits?.length && kindKeyOf(hex) === SOLID_ROCK;
    return { ...hex, ...(opened ? { kind: null } : {}), manual: true, dug: true };
  });
}

/**
 * Gang ziehen: öffnet den Durchgang zwischen zwei angrenzenden Feldern derselben Ebene (oder
 * übereinander) mit seiner Art. Fels wird dabei zum Gang. Gibt zurück, ob sich etwas geändert hat.
 */
export function digBetween(
  db: CampaignDb,
  areaId: string,
  a: HexCoord,
  b: HexCoord,
  kind: PassageKind,
): boolean {
  const area = db.getSnapshot().areas[areaId];
  if (!area) return false;
  const dir = dirTo(a, b);
  const from = area.hexes.find((hex) => sameHex(hex, a));
  if (dir === null || !from || !area.hexes.some((hex) => sameHex(hex, b))) return false;
  if (exitsOf(from).some((exit) => exit.dir === dir && exit.kind === kind)) return false;
  db.patch('areas', areaId, {
    hexes: markManual(area.hexes, setPassage(area.hexes, from, dir, kind)),
  });
  return true;
}

/** Fels: schließt alle Ausgänge eines Feldes – auch die der Nachbarn zu ihm hin. */
export function fillRock(db: CampaignDb, areaId: string, at: HexCoord): boolean {
  const area = db.getSnapshot().areas[areaId];
  const hex = area?.hexes.find((entry) => sameHex(entry, at));
  if (!area || !hex || isRock(hex)) return false;
  // Nie das Feld eines Ortes oder der Gruppe zumauern.
  if (hex.placeId || (area.party && sameHex(area.party, hex))) return false;
  let hexes = area.hexes;
  for (const exit of exitsOf(hex)) hexes = setPassage(hexes, hex, exit.dir, null);
  // Nachbarn, die nur einseitig hierher führten (Abbruch), verlieren den Ausgang auch.
  hexes = hexes.map((entry) => {
    const back = entry.exits?.filter((exit) => !sameHex(across(entry, exit.dir), hex));
    return back && back.length !== entry.exits!.length ? { ...entry, exits: back } : entry;
  });
  // Fels ist Fels: Was vorher eine Höhle war, sieht danach nicht mehr wie eine aus – auch ihr
  // Vorschlag geht (für Fels schlägt Wayfarer nichts vor).
  hexes = hexes.map((entry) =>
    sameHex(entry, hex)
      ? { ...entry, exits: [], kind: SOLID_ROCK, landscapeId: null, proposal: null }
      : entry,
  );
  db.patch('areas', areaId, { hexes: markManual(area.hexes, hexes) });
  return true;
}

/**
 * Schacht: öffnet oder schließt den Weg hinab zum selben Feld der Ebene darunter. Gibt zurück, ob
 * er jetzt offen ist – null, wenn es darunter kein Feld gibt.
 */
export function toggleShaft(db: CampaignDb, areaId: string, at: HexCoord): boolean | null {
  const area = db.getSnapshot().areas[areaId];
  const hex = area?.hexes.find((entry) => sameHex(entry, at));
  if (!area || !hex) return null;
  if (!area.hexes.some((entry) => sameHex(entry, across(hex, DIR_DOWN)))) return null;
  const open = exitsOf(hex).some((exit) => exit.dir === DIR_DOWN);
  db.patch('areas', areaId, {
    hexes: markManual(area.hexes, setPassage(area.hexes, hex, DIR_DOWN, open ? null : 'climb')),
  });
  return !open;
}

/**
 * Verirrt oder zurechtgefunden (nach der Probe, entschieden vom Spielleiter): Solange die Gruppe
 * verirrt ist, weicht jeder Schritt eine Seite ab (`planStep`). Mit Rückgängig.
 */
export function setLost(db: CampaignDb, areaId: string, lost: boolean): (() => void) | null {
  const area = db.getSnapshot().areas[areaId];
  if (!area?.party) return null;
  const before = area.party;
  db.patch('areas', areaId, { party: { ...area.party, lost } });
  return () => {
    if (db.getSnapshot().areas[areaId]) db.patch('areas', areaId, { party: before });
  };
}

// ── Landschaften beleben ───────────────────────────────────────────────────

/**
 * „Beleben“ (Wunsch 17. 11.: „Er hat nun die Möglichkeit, diesen Wald zu beleben“): schlägt die
 * Baue der Bewohner jeder gemalten Landschaft vor (`lairPlan`) – als Bestände mit Lage auf der
 * Hexkarte, noch ohne Ort der Welt, von Wayfarer (`generated`) und als Vorschlag (`proposed`), wie
 * unter der Erde: Sie gelten erst, wenn der Spielleiter sie annimmt. Nur, was fehlt, kommt dazu;
 * schon angenommene Baue bleiben, wie sie sind. Mit Rückgängig.
 */
export function populateArea(
  db: CampaignDb,
  areaId: string,
): { added: number; undo: () => void } | null {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  if (!area) return null;
  const plans = lairPlan(data, area);
  const ids = db.batch(() =>
    plans.map(
      (plan) =>
        db.put(
          'stocks',
          createStock({
            name: plan.name,
            at: { areaId, ...plan.at },
            generated: true,
            proposed: true,
            groups: [{ id: newId(), creatureId: plan.creatureId, count: plan.count, lost: 0 }],
          }),
        ).id,
    ),
  );
  return {
    added: ids.length,
    undo: once(() =>
      db.batch(() => {
        // Nur, was noch Vorschlag ist: Einen inzwischen angenommenen Bau nimmt „Rückgängig“ nie
        // still mit (etwa über eine ältere Meldung) – er gehört dem Spielleiter.
        for (const id of ids) {
          const stock = db.getSnapshot().stocks[id];
          if (stock && isLairProposal(stock)) db.remove('stocks', id);
        }
      }),
    ),
  };
}

/**
 * Bewohner unter der Erde als Vorschlag (Auftrag 27. 11.: „Bewohner – alles als Vorschlag, bis er
 * es annimmt“): legt die Baue aus `cavePlan` als Bestände an – mit Lage auf der Hexkarte, von
 * Wayfarer (`generated`) und als Vorschlag (`proposed`), der am Tisch nicht zählt. Mit `at` genau
 * einer auf diesem Feld (auch wenn dort Bewohner weggeklickt waren – dann gilt das nicht mehr).
 * Wer dort hausen kann, kommt nur aus dem Bestiarium des Spielleiters (`caveDwellers`).
 * Mit Rückgängig; null, wenn es die Karte nicht gibt.
 */
export function proposeDwellers(
  db: CampaignDb,
  areaId: string,
  density: LairDensity,
  opts: { at?: HexCoord; nonce?: number } = {},
): { added: number; undo: () => void } | null {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  if (!area) return null;
  const plans = cavePlan(data, area, density, opts);
  const at = opts.at;
  const before = area.hexes;
  let after: Hex[] | null = null;
  const ids = db.batch(() => {
    const made = plans.map(
      (plan) =>
        db.put(
          'stocks',
          createStock({
            name: plan.name,
            at: { areaId, ...plan.at },
            generated: true,
            proposed: true,
            groups: [{ id: newId(), creatureId: plan.creatureId, count: plan.count, lost: 0 }],
          }),
        ).id,
    );
    // Ausdrücklich gefragt: Was hier weggeklickt war, gilt nicht mehr.
    if (
      at &&
      made.length &&
      before.some((hex) => sameHex(hex, at) && hex.declined?.includes('dweller'))
    ) {
      after = before.map((hex) =>
        sameHex(hex, at) && hex.declined?.includes('dweller')
          ? { ...hex, declined: hex.declined.filter((part) => part !== 'dweller') }
          : hex,
      );
      db.patch('areas', areaId, { hexes: after });
    }
    return made;
  });
  return {
    added: ids.length,
    undo: once(() =>
      db.batch(() => {
        for (const id of ids) if (db.getSnapshot().stocks[id]) db.remove('stocks', id);
        // Nur das eine Feld, und nur, wenn sich dort etwas geändert hat.
        if (after) revertHexes(db, areaId, before, after);
      }),
    ),
  };
}

/**
 * Ein Bau von Hand, an Ort und Stelle (der Spielleiter wählt das Wesen und wie viele dort hausen):
 * oben wie unter der Erde, auch auf einem Feld mit Ort – dann gehört der Bau zu ihm (ein Lager im
 * Dorf, `stock.placeId`). Nur Fels unter der Erde nicht (`handLairSpot`). Gleich gültig, kein
 * Vorschlag. Liegt dort schon ein Bau dieses Wesens, kommen die Bewohner dazu (`handLairPlan`) –
 * nie ein zweiter, damit am Tisch niemand doppelt zählt. Was an diesem Feld an Bewohnern
 * weggeklickt war, gilt nicht mehr. Mit Rückgängig; null ohne Karte, Feld, Wesen oder im Fels.
 */
export function addLairByHand(
  db: CampaignDb,
  areaId: string,
  at: HexCoord,
  creatureId: string,
  count: number,
): { stockId: string; joined: boolean; undo: () => void } | null {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  const creature = data.creatures[creatureId];
  const hex = area?.hexes.find((entry) => sameHex(entry, at));
  if (!area || !hex || !creature || !handLairSpot(hex)) return null;
  const before = area.hexes;
  const after = hex.declined?.includes('dweller')
    ? before.map((entry) =>
        sameHex(entry, hex)
          ? { ...entry, declined: entry.declined!.filter((part) => part !== 'dweller') }
          : entry,
      )
    : null;
  const plan = handLairPlan(lairsOnArea(data, areaId), hex, creatureId, count);
  const placeId = hex.placeId && data.entities[hex.placeId]?.kind === 'place' ? hex.placeId : null;
  const stockId = db.batch(() => {
    let id: string;
    if (plan.type === 'join') {
      id = plan.stock.id;
      // Ein angenommener Vorschlag trägt danach die Zahl des Spielleiters – er ist seiner.
      db.patch('stocks', id, {
        groups: plan.groups,
        proposed: false,
        ...(plan.accepted ? { generated: false } : {}),
      });
    } else
      id = db.put(
        'stocks',
        createStock({
          name: `Bau: ${creature.name}`,
          placeId,
          at: { areaId, q: hex.q, r: hex.r, level: hex.level },
          groups: [{ id: newId(), creatureId, count: Math.max(1, Math.round(count)), lost: 0 }],
        }),
      ).id;
    if (after) db.patch('areas', areaId, { hexes: after });
    return id;
  });
  return {
    stockId,
    joined: plan.type === 'join',
    undo: once(() =>
      db.batch(() => {
        if (plan.type === 'join') {
          if (db.getSnapshot().stocks[stockId]) db.put('stocks', plan.stock);
        } else if (db.getSnapshot().stocks[stockId]) db.remove('stocks', stockId);
        // Nur das eine Feld – was seither an anderen Feldern geschah, bleibt.
        if (after) revertHexes(db, areaId, before, after);
      }),
    ),
  };
}

/** Nimmt einen vorgeschlagenen Bau an: Er gilt danach wie jeder Bestand. Gibt `undo` zurück. */
export function acceptLair(db: CampaignDb, stockId: string): (() => void) | null {
  const stock = db.getSnapshot().stocks[stockId];
  if (!stock || !isLairProposal(stock)) return null;
  db.patch('stocks', stockId, { proposed: false });
  return () => {
    if (db.getSnapshot().stocks[stockId]) db.patch('stocks', stockId, { proposed: true });
  };
}

/**
 * „ד an einem vorgeschlagenen Bau: Er verschwindet, und „Karte füllen“ schlägt auf diesem Feld
 * keine Bewohner mehr vor (`hex.declined`). Ein angenommener Bau wird so nie entfernt. Mit
 * Rückgängig.
 */
export function declineLair(db: CampaignDb, stockId: string): (() => void) | null {
  const data = db.getSnapshot();
  const stock = data.stocks[stockId];
  if (!stock || !isLairProposal(stock)) return null;
  const at = stock.at;
  const area = at ? data.areas[at.areaId] : undefined;
  const before = area?.hexes;
  const after =
    area && at
      ? area.hexes.map((hex) =>
          sameHex(hex, at) && !hex.declined?.includes('dweller')
            ? { ...hex, declined: [...(hex.declined ?? []), 'dweller' as const] }
            : hex,
        )
      : null;
  db.batch(() => {
    db.remove('stocks', stockId);
    if (area && after) db.patch('areas', area.id, { hexes: after });
  });
  return once(() =>
    db.batch(() => {
      if (!db.getSnapshot().stocks[stockId]) db.put('stocks', stock);
      if (area && before && after) revertHexes(db, area.id, before, after);
    }),
  );
}

/**
 * Nimmt an einer Karte nur zurück, was ein Schritt an Feldern geändert hat (`revertStep`) – was
 * seither an anderen Feldern geschah, bleibt.
 */
function revertHexes(
  db: CampaignDb,
  areaId: string,
  before: readonly Hex[],
  after: readonly Hex[],
) {
  const now = db.getSnapshot().areas[areaId];
  if (now) db.patch('areas', areaId, { hexes: revertStep(before, after, now.hexes) });
}

/** Der Name, den „Als Ort anlegen“ vorschlägt: „Bau: Aschwolf“ → „Aschwolf-Bau“. */
export function lairPlaceName(stock: Pick<Stock, 'name'>): string {
  return stock.name.replace(/^Bau: (.+)$/, '$1-Bau').trim() || 'Bau';
}

/**
 * Macht aus einem Bau auf der Hexkarte einen Ort der Welt (Entscheidung 17. 11.: „Baue nur auf der
 * Hexkarte, bis man sie per Klick zum Ort macht“): ein Platzhalter mit dem Namen, den der
 * Spielleiter an Ort und Stelle schreibt (Vorgabe `lairPlaceName`), der auf seinem Feld steht und
 * in `parentId` liegt (das Gebiet des Feldes, `newPlaceParent`). Gibt es den Namen schon, wird der
 * vorhandene Ort genommen. Steht dort schon ein Ort, gehört der Bau zu ihm. Mit Rückgängig.
 */
export function lairToPlace(
  db: CampaignDb,
  stockId: string,
  options: { name?: string; parentId?: string | null } = {},
): { undo: () => void } | null {
  const data = db.getSnapshot();
  const stock = data.stocks[stockId];
  const area = stock?.at ? data.areas[stock.at.areaId] : undefined;
  if (!stock?.at || !area) return null;
  const at = stock.at;
  const hex = area.hexes.find((entry) => sameHex(entry, at));
  if (!hex) return null;
  const before = { stock, hexes: area.hexes };
  return db.batch(() => {
    let placeId = hex.placeId;
    let undoPlace: (() => void) | null = null;
    let after: Hex[] | null = null;
    if (!placeId) {
      const made = addFromWriting(db, {
        name: options.name?.replace(/\s+/g, ' ').trim() || lairPlaceName(stock),
        kind: 'place',
        parentId: options.parentId ?? null,
      });
      if (!made || made.entity.kind !== 'place') return null;
      placeId = made.entity.id;
      undoPlace = made.created ? made.undo : null;
      after = area.hexes.map((entry) =>
        sameHex(entry, at) ? { ...entry, placeId, manual: true } : entry,
      );
      db.patch('areas', area.id, { hexes: after });
    }
    db.patch('stocks', stock.id, { placeId, generated: false, proposed: false });
    return {
      undo: once(() =>
        db.batch(() => {
          if (db.getSnapshot().stocks[stock.id]) db.put('stocks', before.stock);
          // Nur das eine Feld, und nur, wenn hier ein Ort gesetzt wurde.
          if (after) revertHexes(db, area.id, before.hexes, after);
          undoPlace?.();
        }),
      ),
    };
  });
}

// ── Karte füllen, alle Vorschläge annehmen oder verwerfen ─────────────────

/**
 * „Karte füllen“: Vorschläge für leere Felder (`fillPlan`) und Bewohner für die fehlenden Reviere
 * (`proposeDwellers`, nur der Rest – was schon liegt, zählt mit) in einem Schritt. Vorgeschlagene
 * Baue, deren Feld inzwischen Fels ist oder fehlt, räumt es dabei weg. Gemaltes, Angenommenes,
 * Geschriebenes und Weggeklicktes bleibt. Mit Rückgängig, das Felder und Bestände wiederherstellt;
 * null ohne Karte.
 */
export function fillArea(
  db: CampaignDb,
  areaId: string,
  density: LairDensity,
  nonce: number = freshSeed(),
): { fields: number; lairs: number; cleared: number; undo: () => void } | null {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  if (!area) return null;
  const hexes = fillPlan(data, area, density, nonce);
  const fields = hexes.filter((hex, index) => hex !== area.hexes[index]).length;
  // Vorschläge auf Fels oder ohne Feld und solche, deren Wesen es nicht mehr gibt.
  const { stale } = strandedLairs(data, area);
  const dwellers = db.batch(() => {
    // Die Karte merkt sich die Dichte – „Neu würfeln“ nimmt dieselbe.
    db.patch('areas', areaId, { ...(fields ? { hexes } : {}), density });
    for (const stock of stale) db.remove('stocks', stock.id);
    return proposeDwellers(db, areaId, density, { nonce });
  });
  return {
    fields,
    lairs: dwellers?.added ?? 0,
    cleared: stale.length,
    undo: once(() =>
      db.batch(() => {
        dwellers?.undo();
        for (const stock of stale) if (!db.getSnapshot().stocks[stock.id]) db.put('stocks', stock);
        const now = db.getSnapshot().areas[areaId];
        if (!now) return;
        // Nur, was das Füllen geändert hat und seitdem so geblieben ist – spätere Arbeit bleibt.
        db.patch('areas', areaId, {
          ...(fields ? { hexes: revertStep(area.hexes, hexes, now.hexes) } : {}),
          density: area.density,
        });
      }),
    ),
  };
}

/**
 * Alle Vorschläge einer Karte auf einmal: annehmen (Felder über `acceptAll`, Baue gelten danach)
 * oder verwerfen (Felder über `declineAll`, Baue verschwinden und ihr Feld merkt es sich in
 * `declined`). Ein Schritt mit Rückgängig; null, wenn es nichts zu tun gibt.
 */
export function settleProposals(
  db: CampaignDb,
  areaId: string,
  how: 'accept' | 'decline',
): { fields: number; lairs: number; undo: () => void } | null {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  if (!area) return null;
  const { fields, lairs } = mapProposals(data, area);
  if (!fields.length && !lairs.length) return null;
  const lairAt = (hex: Hex) => lairs.some((stock) => sameHex(stock.at!, hex));
  const counted = (hex: Hex) => fields.some((at) => sameHex(at, hex));
  const hexes = area.hexes.map((hex) => {
    let next = counted(hex) ? (how === 'accept' ? acceptAll(hex) : declineAll(hex)) : hex;
    if (how === 'decline' && lairAt(hex) && !next.declined?.includes('dweller'))
      next = { ...next, declined: [...(next.declined ?? []), 'dweller' as const] };
    return next;
  });
  db.batch(() => {
    db.patch('areas', areaId, { hexes });
    for (const stock of lairs)
      if (how === 'accept') db.patch('stocks', stock.id, { proposed: false });
      else db.remove('stocks', stock.id);
  });
  return {
    fields: fields.length,
    lairs: lairs.length,
    undo: once(() =>
      db.batch(() => {
        for (const stock of lairs) {
          const now = db.getSnapshot().stocks[stock.id];
          // Verworfene kommen zurück; angenommene werden wieder Vorschlag – sonst bleibt alles,
          // was seither an ihnen geändert wurde.
          if (!now) db.put('stocks', stock);
          else if (!now.proposed) db.patch('stocks', stock.id, { proposed: true });
        }
        const now = db.getSnapshot().areas[areaId];
        if (now) db.patch('areas', areaId, { hexes: revertStep(area.hexes, hexes, now.hexes) });
      }),
    ),
  };
}
