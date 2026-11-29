/**
 * Befehle der Reise (`domain/journey.ts`): aufbrechen, weiter bis zur nächsten Entscheidung, ein
 * Lager aufschlagen, die Reise beenden. Die Zeit läuft nur über `walk` (am Ende eines Abschnitts:
 * Ortswechsel mit Reisezeit) und `advanceTime` (mitten auf einem Abschnitt) – nie an ihnen
 * vorbei. Was unterwegs geschah, steht in der Chronik.
 */
import { advanceTime, logEntry, undoTimeAdvance } from '../../data/actions';
import type { CampaignDb } from '../../data/db';
import {
  HALT_LABEL,
  HEADING_LABEL,
  legAboard,
  legSeenKey,
  suppliesWithFound,
  veerHeading,
  journeyGroup,
  journeyUnderway,
  nextHalt,
  nightCheck,
  rollTables,
  type Halt,
  type JourneyPlan,
  type Roll,
  type TableResult,
} from '../../domain/journey';
import type { When } from '../../domain/roaming';
import {
  createJourney,
  createRollTable,
  newId,
  type CampaignData,
  type Journey,
  type Pace,
  type RollTable,
  type TableKind,
  type Yield,
} from '../../domain/schema';
import { walk } from '../wege/actions';
import { recordEntry } from '../../data/record';
import { presentGroups } from '../../domain/party';
import { ledFigureGroup } from '../../domain/partyMap';
import { encounterFromMeeting } from '../bestiarium/encounterActions';
import { markSighted } from '../../domain/afar';
import { hexMinutes, searchMinutes, seenFrom } from '../erkundung/travel';
import { hexAtProgress } from './hexway';
import { HEX_DIRECTIONS, hexKey, sameHex } from '../../domain/hex';
import { dirTo } from '../../domain/passages';
import { dayIndexOf } from '../../domain/time/calendar';
import { formatWayTime } from '../../domain/ways';

/** Bricht auf: eine laufende Reise vom Ort der Gruppe zum Ziel. Gibt die Reise und `undo` zurück. */
export function startJourney(
  db: CampaignDb,
  input: {
    toId: string;
    plan: JourneyPlan;
    /** Bei unbekannter Dauer: die Minuten, die der Spielleiter einträgt (verteilt auf die Abschnitte). */
    minutes?: number | null;
    food?: number | null;
    water?: number | null;
    /** Reisetempo (Regelwerk); ohne Angabe normal. */
    pace?: Pace;
  },
): { journey: Journey; undo: () => void } | null {
  const data = db.getSnapshot();
  const fromId = data.state.placeId;
  if (!fromId || !input.plan.legs.length) return null;
  const known = input.plan.legs.filter((leg) => leg.minutes > 0).length;
  const spread =
    input.minutes && input.minutes > 0
      ? Math.round(input.minutes / Math.max(1, input.plan.legs.length - known || 1))
      : 0;
  const legs = input.plan.legs.map((leg) => ({
    ...leg,
    id: newId(),
    minutes: leg.minutes > 0 ? leg.minutes : spread,
  }));
  if (legs.every((leg) => leg.minutes === 0)) return null;
  const to = data.entities[input.toId];
  const from = data.entities[fromId];
  return db.batch(() => {
    // Höchstens eine Reise ist unterwegs: eine alte endet hier.
    const before = journeyUnderway(db.getSnapshot());
    if (before) db.patch('journeys', before.id, { status: 'aborted', halt: null });
    const journey = db.put(
      'journeys',
      createJourney({
        name: to?.name ?? '',
        // Getrennte Wege: Die Reise gehört der Teilgruppe, die aufbricht (`journeyUnderway`).
        groupId: data.state.groups.length ? data.state.leadId : null,
        startId: fromId,
        toId: input.toId,
        legs,
        status: 'underway',
        departAt: data.state.now,
        progress: { leg: 0, minutes: 0, km: 0 },
        supplies: { food: input.food ?? null, water: input.water ?? null },
        pace: input.pace ?? 'normal',
      }),
    );
    const line = logEntry(db, {
      text: `Aufbruch${from ? ` aus ${from.name}` : ''}, Richtung ${to?.name ?? 'Ziel'}`,
      refs: [input.toId],
      auto: true,
    });
    return {
      journey,
      undo: () =>
        db.batch(() => {
          if (db.getSnapshot().journeys[journey.id]) db.remove('journeys', journey.id);
          if (db.getSnapshot().chronicle[line.id]) db.remove('chronicle', line.id);
          if (before) db.patch('journeys', before.id, { status: 'underway', halt: before.halt });
        }),
    };
  });
}

/**
 * Wer auf der Reise geht: die Mitglieder ihrer Teilgruppe, zusammen alle (leer). Da
 * `journeyUnderway` nur die Reise der geleiteten Teilgruppe liefert, rückt `advanceTime` mitten
 * auf einem Abschnitt genau deren Uhr vor.
 */
function journeyWho(data: CampaignData, journey: Journey): string[] {
  const groupId = journeyGroup(data, journey);
  if (!groupId) return [];
  return presentGroups(data).find((group) => group.id === groupId)?.memberIds ?? [];
}

/**
 * Halte, deren Zeile nur die Spielleitung sieht: Vorbereitetes am Weg, eine Gefahr und eine
 * Begegnung (mit Spuren und Bau). Für die Spieler entsteht daraus keine Zeile.
 */
export const SECRET_HALTS: ReadonlySet<Halt['kind']> = new Set(['prepared', 'hazard', 'encounter']);

export interface TravelResult {
  halt: Halt;
  journey: Journey;
  /**
   * Die Figur stand auf der Hexkarte des Abschnitts abseits des Weges der Reise (ein Schritt von
   * Hand) und steht jetzt wieder auf ihm – das sagt die Meldung, damit es nicht still geschieht.
   */
  backOnWay: boolean;
  undo: () => void;
}

/**
 * Reist bis zur nächsten Entscheidung (oder höchstens `limit` Minuten): Zeit vergeht, am Ende
 * eines Abschnitts kommt die Gruppe an (`walk`), unterwegs werden die Prüfungen gewürfelt. Was
 * eine Entscheidung braucht, steht danach als Halt an der Reise und als Zeile in der Chronik.
 */
export function travelOn(
  db: CampaignDb,
  roll: Roll,
  limit: number | null = null,
): TravelResult | null {
  const data = db.getSnapshot();
  const journey = journeyUnderway(data);
  if (!journey) return null;
  // Verirrt: Erst kostet der Umweg seine Zeit, ohne dass die Reise vorankommt.
  if (journey.lostMinutes > 0) return detour(db, journey);
  const halt = nextHalt(data, journey, roll, limit);
  if (!halt) return null;
  const leg = journey.legs[journey.progress.leg]!;
  const left = Math.max(0, leg.minutes - journey.progress.minutes);
  const aboard = legAboard(data, leg);
  const areaBefore = leg.areaId ? data.areas[leg.areaId] : undefined;
  const figure = areaBefore?.party;
  const backOnWay =
    !!figure && leg.hexes.length > 0 && !leg.hexes.some((hex) => sameHex(hex, figure));
  return db.batch(() => {
    const undos: (() => void)[] = [];
    let progress = { ...journey.progress };
    let steps = journey.steps;
    let status = journey.status;
    if (halt.minutes > 0 || halt.arrives) {
      if (halt.arrives && leg.toId) {
        const path = leg.pathId ? db.getSnapshot().paths[leg.pathId] : undefined;
        // Die Zeit des Abschnitts ist Reisezeit – an Bord eines Schiffes kein Marsch.
        const walked = walk(
          db,
          leg.toId,
          left,
          path?.name ? `über ${path.name}` : 'unterwegs',
          journeyWho(data, journey),
          { march: aboard ? 0 : left, pathIds: leg.pathId ? [leg.pathId] : [] },
        );
        undos.push(walked.undo);
        progress = { leg: journey.progress.leg + 1, minutes: 0, km: 0 };
        if (progress.leg >= journey.legs.length) status = 'arrived';
      } else {
        const start = db.getSnapshot().state.now;
        advanceTime(db, start + halt.minutes);
        undos.push(() => undoTimeAdvance(db));
        progress = { ...progress, minutes: progress.minutes + halt.minutes };
        if (!aboard)
          steps = [...steps, { at: start + halt.minutes, minutes: halt.minutes }].slice(-20);
      }
    }
    // Die Hexkarte des Weges zieht mit: Die Gruppe steht dort, wo die Reise ist.
    syncArea(db, leg, halt.arrives ? leg.minutes : progress.minutes);
    const now = db.getSnapshot().state.now;
    const lineFor: Partial<Record<Halt['kind'], string>> = {
      encounter: `Begegnung unterwegs: ${halt.text}`,
      discovery: `Entdeckung unterwegs: ${halt.text}`,
      prepared: `Am Weg: ${halt.text}`,
      hazard: `Gefahr am Weg: ${halt.text}`,
      feature: `Unterwegs: ${halt.text}`,
      light: `Licht erlischt: ${halt.text}`,
      river: `Am Fluss: ${halt.text}`,
      sighted: `In Sicht: ${halt.text}`,
      rest: 'Acht Stunden unterwegs seit der letzten Rast',
    };
    const text = lineFor[halt.kind];
    // Die Zeile steht in der Gegend des Abschnitts – angekommen am Ort, an dem die Gruppe jetzt ist.
    const placeId = halt.arrives ? undefined : (leg.regionId ?? undefined);
    const discovered =
      halt.kind === 'sighted' || halt.kind === 'discovery' ? (halt.placeIds ?? []) : [];
    const lines: string[] = [];
    if (text && discovered.length) {
      // Ein Ort kam in Sicht oder wurde entdeckt: eine Entdeckung je Ort (für das Spielerbuch).
      for (const id of discovered) {
        const made = recordEntry(db, {
          kind: 'discovery',
          text,
          placeId: id,
          refs: [id],
          auto: true,
        });
        if ('entry' in made) lines.push(made.entry.id);
      }
    } else if (text)
      lines.push(
        logEntry(db, {
          text,
          refs: leg.toId ? [leg.toId] : [],
          placeId,
          auto: true,
          // Was am Weg wartet, eine Gefahr und eine Begegnung mit Spuren und Bau weiß nur die
          // Spielleitung – nie im Spielerbuch.
          secret: SECRET_HALTS.has(halt.kind),
        }).id,
      );
    // Eine Begegnung mit einem Wesen des Bestiariums wird gleich eine Begegnung zum Führen:
    // mit Anzahl und eigenen Trefferpunkten (Bestiarium → Begegnungen).
    // Kommen sie aus einem Bau, stehen sie über `fieldFromStock` darin – die Verluste zählen dort.
    // Am Weg Vorbereitetes bringt seine Begegnung mit (`path.encounterId`).
    let encounterId: string | null =
      halt.kind === 'prepared' && halt.encounterId && data.encounters[halt.encounterId]
        ? halt.encounterId
        : null;
    if (halt.kind === 'encounter' && halt.foe && data.creatures[halt.foe.creatureId]) {
      const creature = data.creatures[halt.foe.creatureId]!;
      const made = encounterFromMeeting(
        db,
        `Unterwegs: ${creature.name}`,
        halt.foe,
        leg.regionId ?? data.state.placeId,
      );
      if (made) {
        encounterId = made.encounterId;
        undos.push(made.undo);
      }
    }
    const next = db.patch('journeys', journey.id, {
      progress,
      steps,
      status,
      sinceCheck: halt.sinceCheck ?? journey.sinceCheck + halt.minutes,
      navDay: halt.kind === 'navigate' ? dayIndexOf(now) : journey.navDay,
      fedDay: halt.kind === 'hunger' || halt.kind === 'thirst' ? dayIndexOf(now) : journey.fedDay,
      // Vorbereitetes und eine Gefahr zu Beginn eines Abschnitts halten genau einmal.
      ...((halt.kind === 'prepared' || halt.kind === 'hazard') &&
      halt.minutes === 0 &&
      journey.progress.minutes === 0
        ? {
            legSeen: [...(journey.legSeen ?? []), legSeenKey(journey.progress.leg, halt.kind)],
          }
        : {}),
      halt:
        status === 'arrived'
          ? null
          : { kind: halt.kind, text: halt.text, at: now, roll: halt.roll, encounterId },
    })!;
    return {
      halt,
      journey: next,
      backOnWay,
      undo: () =>
        db.batch(() => {
          for (const id of lines) if (db.getSnapshot().chronicle[id]) db.remove('chronicle', id);
          for (const undo of undos.reverse()) undo();
          db.put('journeys', journey);
          if (areaBefore) db.put('areas', areaBefore);
        }),
    };
  });
}

export interface JourneySearch {
  minutes: number;
  /** Was verborgen lag – null: nichts gefunden. */
  found: string | null;
  /** Die eine Begegnungsprüfung während der Suche. */
  encounter: TableResult | null;
  undo: () => void;
}

/**
 * Das Feld durchsuchen, auf dem die Reise gerade steht: Es dauert so lange wie das Durchqueren
 * (`searchMinutes`), die Reise kommt dabei nicht voran, und einmal wird auf den Begegnungen der
 * Gegend geprüft (wie im Lager). Was verborgen lag, findet die Gruppe und steht in der Chronik.
 */
export function searchOnJourney(db: CampaignDb, roll: Roll): JourneySearch | null {
  const data = db.getSnapshot();
  const journey = journeyUnderway(data);
  if (!journey) return null;
  const leg = journey.legs[journey.progress.leg];
  const spot = hexAtProgress(journey);
  const area = spot ? data.areas[spot.areaId] : undefined;
  const hex = area?.hexes.find((entry) => sameHex(entry, spot!.hex));
  if (!leg || !area || !hex) return null;
  const minutes = searchMinutes(data, area, hex);
  if (minutes === null) return null;
  const encounter = rollTables(data, hex.regionId ?? leg.regionId ?? leg.toId, 'encounter', roll);
  const found = hex.hidden.trim() || null;
  return db.batch(() => {
    const start = db.getSnapshot().state.now;
    advanceTime(db, start + minutes);
    db.patch('areas', area.id, {
      hexes: area.hexes.map((entry) => (entry === hex ? { ...entry, searched: true } : entry)),
    });
    const line = logEntry(db, {
      text: found
        ? `Beim Durchsuchen gefunden: ${found}`
        : 'Die Gegend durchsucht – nichts gefunden',
      refs: leg.toId ? [leg.toId] : [],
      placeId: hex.regionId ?? leg.regionId ?? undefined,
      auto: true,
    });
    const at = db.getSnapshot().state.now;
    db.patch('journeys', journey.id, {
      halt: found
        ? { kind: 'search', text: found, at, roll: '', encounterId: null }
        : encounter
          ? {
              kind: 'encounter',
              text: encounter.text,
              at,
              roll: `Beim Durchsuchen · ${encounter.table.name}: ${encounter.rolled}`,
              encounterId: null,
            }
          : null,
    });
    return {
      minutes,
      found,
      encounter,
      undo: () =>
        db.batch(() => {
          if (db.getSnapshot().chronicle[line.id]) db.remove('chronicle', line.id);
          undoTimeAdvance(db);
          db.put('journeys', journey);
          if (db.getSnapshot().areas[area.id]) db.patch('areas', area.id, { hexes: area.hexes });
        }),
    };
  });
}

/** Der Umweg nach dem Verirren: Zeit vergeht, die Reise kommt nicht voran. */
function detour(db: CampaignDb, journey: Journey): TravelResult {
  const minutes = journey.lostMinutes;
  return db.batch(() => {
    const start = db.getSnapshot().state.now;
    const areaBefore = (() => {
      const leg = journey.legs[journey.progress.leg];
      return leg?.areaId ? db.getSnapshot().areas[leg.areaId] : undefined;
    })();
    advanceTime(db, start + minutes);
    wanderOnMap(db, journey, minutes);
    const heading =
      journey.lostHeading !== null && journey.lostHeading !== undefined
        ? `nach ${HEADING_LABEL[journey.lostHeading]} abgekommen – `
        : '';
    const region = journey.legs[journey.progress.leg]?.regionId;
    const line = logEntry(db, {
      text: `Verirrt: ${heading}etwa ${formatWayTime(minutes)} Umweg`,
      placeId: region ?? undefined,
      auto: true,
    });
    const next = db.patch('journeys', journey.id, {
      lostMinutes: 0,
      lostHeading: null,
      steps: [...journey.steps, { at: start + minutes, minutes }].slice(-20),
      sinceCheck: journey.sinceCheck + minutes,
      halt: {
        kind: 'navigate',
        text: 'Wieder auf Kurs.',
        at: start + minutes,
        roll: '',
        encounterId: null,
      },
    })!;
    return {
      halt: {
        kind: 'navigate',
        minutes,
        text: 'Umweg gegangen – wieder auf Kurs.',
        roll: '',
        quietChecks: 0,
        arrives: false,
      },
      journey: next,
      backOnWay: false,
      undo: () =>
        db.batch(() => {
          if (db.getSnapshot().chronicle[line.id]) db.remove('chronicle', line.id);
          undoTimeAdvance(db);
          db.put('journeys', journey);
          if (areaBefore && db.getSnapshot().areas[areaBefore.id])
            db.patch('areas', areaBefore.id, { hexes: areaBefore.hexes, party: areaBefore.party });
        }),
    };
  });
}

/**
 * Verirrt (nach einer misslungenen Orientierung, entschieden vom Spielleiter): Wayfarer würfelt
 * den Umweg – 1W6 Stunden –, den die nächste Etappe kostet. Gibt die Stunden und `undo` zurück.
 */
export function getLost(
  db: CampaignDb,
  roll: Roll,
): { hours: number; heading: number | null; undo: () => void } | null {
  const data = db.getSnapshot();
  const journey = journeyUnderway(data);
  if (!journey) return null;
  const hours = roll(6);
  const heading = lostHeadingOf(data, journey, roll(2) === 1);
  db.patch('journeys', journey.id, { lostMinutes: hours * 60, lostHeading: heading, halt: null });
  return { hours, heading, undo: () => db.put('journeys', journey) };
}

/**
 * Wohin die Gruppe abkommt: Auf einer Hexkarte eine Seite neben der Richtung, in die sie gerade
 * will (das nächste Feld des Abschnitts) – nur auf ein Feld, das es gibt. null ohne Hexkarte.
 */
function lostHeadingOf(data: CampaignData, journey: Journey, left: boolean): number | null {
  const leg = journey.legs[journey.progress.leg];
  const area = leg?.areaId ? data.areas[leg.areaId] : undefined;
  if (!leg || !area || leg.hexes.length < 2) return null;
  const passed = leg.hexes.filter((hex) => hex.at <= journey.progress.minutes);
  const here = passed[passed.length - 1] ?? leg.hexes[0]!;
  const next = leg.hexes[leg.hexes.indexOf(here) + 1];
  const intended = next ? dirTo(here, next) : null;
  if (intended === null || intended >= 6) return null;
  const exists = (dir: number) =>
    area.hexes.some(
      (hex) =>
        hex.q === here.q + HEX_DIRECTIONS[dir]!.q &&
        hex.r === here.r + HEX_DIRECTIONS[dir]!.r &&
        hex.level === here.level,
    );
  return veerHeading(intended, left, exists);
}

/**
 * Der Umweg auf der Hexkarte: von der Stelle der Gruppe in die Richtung, in die sie abkam – so
 * weit, wie die halbe verlorene Zeit reicht, höchstens sechs Felder –, und wieder zurück. Die
 * Felder sind danach entdeckt und stehen in der Spur; die Gruppe steht wieder, wo sie war.
 */
function wanderOnMap(db: CampaignDb, journey: Journey, minutes: number): void {
  const heading = journey.lostHeading;
  const leg = journey.legs[journey.progress.leg];
  const area = leg?.areaId ? db.getSnapshot().areas[leg.areaId] : undefined;
  if (heading === null || heading === undefined || !leg || !area?.party) return;
  const party = area.party;
  const perHex = hexMinutes(area.hexKm, 'grassland', 'normal') ?? 60;
  const steps = Math.max(1, Math.min(6, Math.round(minutes / 2 / perHex)));
  const path: { q: number; r: number; level: number }[] = [];
  let at = { q: party.q, r: party.r, level: party.level };
  for (let i = 0; i < steps; i++) {
    const next = {
      q: at.q + HEX_DIRECTIONS[heading]!.q,
      r: at.r + HEX_DIRECTIONS[heading]!.r,
      level: at.level,
    };
    if (!area.hexes.some((hex) => sameHex(hex, next))) break;
    path.push(next);
    at = next;
  }
  if (!path.length) return;
  const seen = new Set<string>();
  for (const hex of path) for (const key of seenFrom(db.getSnapshot(), area, hex)) seen.add(key);
  for (const hex of path) seen.add(hexKey(hex));
  db.patch('areas', area.id, {
    hexes: area.hexes.map((hex) =>
      !hex.discovered && seen.has(hexKey(hex)) ? { ...hex, discovered: true } : hex,
    ),
    party: {
      ...party,
      trail: [...party.trail, ...path, ...[...path].reverse().slice(1)].slice(-400),
    },
  });
}

/**
 * Stellt die Gruppe auf der Hexkarte eines Abschnitts dorthin, wo die Reise nach `minutes` ist:
 * das letzte erreichte Feld; was sie dabei durchquert hat, ist entdeckt und steht in ihrer Spur.
 */
function syncArea(db: CampaignDb, leg: Journey['legs'][number], minutes: number): void {
  if (!leg.areaId || !leg.hexes.length) return;
  const area = db.getSnapshot().areas[leg.areaId];
  if (!area) return;
  const passed = leg.hexes.filter((hex) => hex.at <= minutes);
  const at = passed[passed.length - 1] ?? leg.hexes[0]!;
  // Entdeckt ist, was die Gruppe von jedem durchquerten Feld aus sieht (`seenFrom`).
  const seen = new Set<string>();
  for (const hex of passed) for (const key of seenFrom(db.getSnapshot(), area, hex)) seen.add(key);
  const before = area.party;
  const trail = [
    ...(before?.trail ?? []),
    ...passed.map(({ q, r, level }) => ({ q, r, level })),
  ].filter((hex, index, all) => all.findIndex((other) => sameHex(other, hex)) === index);
  db.patch('areas', area.id, {
    party: {
      q: at.q,
      r: at.r,
      level: at.level,
      pace: before?.pace ?? 'normal',
      day: before?.day ?? 0,
      minutes: before?.minutes ?? 0,
      trail,
      legs: before?.legs ?? [],
      // Die Reise zieht die Figur ihrer Teilgruppe (zusammen: aller).
      groupId: ledFigureGroup(db.getSnapshot()),
    },
    // Was dabei in der Ferne auftauchte, gilt als gesehen (`hex.sighted`).
    hexes: markSighted(
      area.hexes.map((hex) =>
        seen.has(hexKey(hex)) && !hex.discovered ? { ...hex, discovered: true } : hex,
      ),
      passed,
    ),
  });
}

/** Was die Nachtprüfung im Lager ergab: die Zeile, die Stunde der Rast und die Begegnung dazu. */
export interface CampResult extends TableResult {
  /** Nach so vielen Stunden der Rast geschieht es (1–7) – daraus folgt, wer gerade wacht. */
  hour: number;
  /** Die Begegnung zum Führen, wenn die Zeile ein Wesen des Bestiariums nennt. */
  encounterId: string | null;
  /** Nimmt die Nachtprüfung zurück: die Begegnung weg, die Reise wie davor. */
  undo: () => void;
}

/** Das Lager dauert in der Vorgabe acht Stunden: Eine Störung fällt auf das Ende der ersten bis siebten Stunde. */
const NIGHT_HOURS = 7;

/**
 * Ein Lager unterwegs: die Nachtprüfung auf den Begegnungen der Gegend (nur ein Vorschlag) – mit
 * der Stunde, in der es geschieht, damit die Rast zeigt, wer dann wacht. Die Rast selbst läuft
 * über den Dialog der Rast; in die Chronik schreibt erst sie (mit der Störung). Gibt das Ergebnis
 * zurück – null, wenn nichts geschieht.
 */
export function campCheck(db: CampaignDb, roll: Roll): CampResult | null {
  const data = db.getSnapshot();
  const journey = journeyUnderway(data);
  if (!journey) return null;
  const found = nightCheck(data, journey, roll);
  if (!found) {
    db.patch('journeys', journey.id, { sinceCheck: 0, halt: null });
    return null;
  }
  const hour = Math.max(1, Math.min(NIGHT_HOURS, roll(NIGHT_HOURS)));
  return db.batch(() => {
    const creature = found.creatureId ? data.creatures[found.creatureId] : undefined;
    // Ein Platzhalter-Wesen ohne Werte wird keine Begegnung – nur die Zeile (wie unterwegs). Aus
    // einem Bau stehen sie darin (`fieldFromStock`).
    const made = creature
      ? encounterFromMeeting(
          db,
          `Nachts im Lager: ${creature.name}`,
          {
            creatureId: creature.id,
            count: found.meeting.count ?? 1,
            stockId: found.meeting.lair?.stock.id ?? null,
          },
          db.getSnapshot().state.placeId,
        )
      : null;
    const encounterId = made?.encounterId ?? null;
    db.patch('journeys', journey.id, {
      sinceCheck: 0,
      halt: {
        kind: 'encounter',
        text: found.text,
        at: data.state.now + hour * 60,
        roll: `Nachts, nach ${hour === 1 ? 'einer Stunde' : `${hour} Stunden`} Rast · ${found.table.name}: ${found.rolled}`,
        encounterId,
      },
    });
    return {
      ...found,
      hour,
      encounterId,
      // Bricht die Rast ab, geht die Begegnung wieder weg – und die Reise steht wie davor.
      undo: () =>
        db.batch(() => {
          made?.undo();
          if (db.getSnapshot().journeys[journey.id]) db.put('journeys', journey);
        }),
    };
  });
}

/** Nimmt den Halt zur Kenntnis („Trotzdem weiter“ ohne zu reisen). */
export function clearHalt(db: CampaignDb): void {
  const journey = journeyUnderway(db.getSnapshot());
  if (journey?.halt) db.patch('journeys', journey.id, { halt: null });
}

/** Beendet die Reise hier – angekommen oder abgebrochen. Gibt `undo` zurück. */
export function endJourney(db: CampaignDb, arrived: boolean): (() => void) | null {
  const journey = journeyUnderway(db.getSnapshot());
  if (!journey) return null;
  db.patch('journeys', journey.id, { status: arrived ? 'arrived' : 'aborted', halt: null });
  return () => db.put('journeys', journey);
}

export { HALT_LABEL };

// ── Gegenden: Gelände und Tabellen ─────────────────────────────────────────

/** Gelände und Tempo einer Gegend – gilt für alles darunter. */
export function setPlaceGround(
  db: CampaignDb,
  placeId: string,
  change: { word?: string; slow?: boolean },
): void {
  const place = db.getSnapshot().entities[placeId];
  if (place?.kind !== 'place') return;
  db.patch('entities', placeId, {
    place: {
      ...place.place,
      ...(change.word !== undefined ? { ground: change.word.replace(/\s+/g, ' ').trim() } : {}),
      ...(change.slow !== undefined ? { groundSlow: change.slow } : {}),
    },
  });
}

/** Was eine Gegend für die Nahrungssuche hergibt und ob es Trinkwasser gibt (null = nicht festgelegt). */
export function setPlaceBounty(
  db: CampaignDb,
  placeId: string,
  change: { yield?: Yield | null; water?: boolean | null },
): void {
  const entity = db.getSnapshot().entities[placeId];
  if (entity?.kind === 'place')
    db.patch('entities', placeId, { place: { ...entity.place, ...change } });
  else if (entity?.kind === 'landscape')
    db.patch('entities', placeId, { landscape: { ...entity.landscape, ...change } });
}

/** Der Schwierigkeitsgrad der Orientierung in einer Gegend (null = Vorschlag nach Gelände, 0 = nie). */
export function setPlaceNav(db: CampaignDb, placeId: string, dc: number | null): void {
  const place = db.getSnapshot().entities[placeId];
  if (place?.kind !== 'place') return;
  db.patch('entities', placeId, { place: { ...place.place, navDc: dc } });
}

/** Die Tabelle einer Gegend für eine Art (die erste, die es gibt) – null, wenn keine. */
export function regionTable(
  data: ReturnType<CampaignDb['getSnapshot']>,
  placeId: string,
  kind: TableKind,
): RollTable | null {
  return (
    Object.values(data.tables).find((table) => table.placeId === placeId && table.kind === kind) ??
    null
  );
}

/** Eine Zeile einer Begegnungstabelle, wie die Tabelle an der Gegend sie zeigt. */
export interface RegionRow {
  text: string;
  /** Wesen des Bestiariums mit genau diesem Namen (sonst null). */
  creatureId: string | null;
  weight: number;
  when: When | null;
}

/** Das Wesen des Bestiariums, das genau so heißt (ohne Groß/Klein) – sonst null. */
export function creatureNamed(data: CampaignData, name: string): string | null {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  return Object.values(data.creatures).find((c) => c.name.trim().toLowerCase() === key)?.id ?? null;
}

/** Die Zeilen der Tabelle einer Gegend. */
export function regionRows(table: RollTable | null): RegionRow[] {
  return (table?.entries ?? []).map((row) => ({
    text: row.text,
    creatureId: row.creatureId,
    weight: row.max - row.min + 1,
    when: row.when,
  }));
}

/**
 * Schreibt die Tabelle einer Gegend Zeile für Zeile (Was, Häufigkeit, Wann). Trägt eine Zeile genau
 * den Namen eines Wesens im Bestiarium, hängt es daran – Anzahl, Spuren und Bau kommen dann von
 * dort. Keine Zeile mehr nimmt die Tabelle weg. `dc`: ab welchem W20 etwas geschieht (null = jede
 * Prüfung wählt eine Zeile). Gibt `undo` zurück.
 */
export function saveRegionRows(
  db: CampaignDb,
  placeId: string,
  kind: TableKind,
  rows: readonly RegionRow[],
  dc: number | null,
): () => void {
  const data = db.getSnapshot();
  const place = data.entities[placeId];
  const existing = regionTable(data, placeId, kind);
  const undo = () => {
    const now = regionTable(db.getSnapshot(), placeId, kind);
    if (now) db.remove('tables', now.id);
    if (existing) db.put('tables', { ...existing, rev: 0 });
  };
  if (!place) return () => {};
  let next = 1;
  const entries = rows
    .filter((row) => row.text.trim())
    .map((row) => {
      const weight = Math.max(1, Math.min(99, Math.round(row.weight) || 1));
      const entry = {
        id: newId(),
        min: next,
        max: next + weight - 1,
        text: row.text.trim(),
        refs: [] as string[],
        creatureId: creatureNamed(data, row.text),
        when: row.when,
      };
      next += weight;
      return entry;
    });
  if (!entries.length) {
    if (existing) db.remove('tables', existing.id);
    return undo;
  }
  const die = Math.max(2, next - 1);
  const name = `${kind === 'encounter' ? 'Begegnungen' : 'Entdeckungen'} – ${place.name}`;
  if (existing) db.patch('tables', existing.id, { entries, die, dc, name });
  else db.put('tables', createRollTable({ name, kind, placeId, die, dc, entries }));
  return undo;
}

/** Ändert nur, ab welchem W20 auf der Tabelle einer Gegend etwas geschieht. */
export function setRegionTableDc(
  db: CampaignDb,
  placeId: string,
  kind: TableKind,
  dc: number | null,
): void {
  const table = regionTable(db.getSnapshot(), placeId, kind);
  if (table) db.patch('tables', table.id, { dc });
}

/**
 * Was die Nahrungssuche gebracht hat (vom Spielleiter nach der Probe eingetragen): Tage Proviant
 * und Wasser für die Gruppe kommen zu den Vorräten der Reise; die Zeile steht in der Chronik.
 * Gibt `undo` zurück.
 */
export function addSupplies(db: CampaignDb, food: number, water: number): (() => void) | null {
  const journey = journeyUnderway(db.getSnapshot());
  if (!journey || (food <= 0 && water <= 0)) return null;
  const before = journey.supplies;
  return db.batch(() => {
    db.patch('journeys', journey.id, {
      supplies: suppliesWithFound(journey, db.getSnapshot().state.now, food, water),
    });
    const found = [
      food > 0 ? `${food} ${food === 1 ? 'Tag' : 'Tage'} Proviant` : '',
      water > 0 ? `${water} ${water === 1 ? 'Tag' : 'Tage'} Wasser` : '',
    ].filter(Boolean);
    const line = logEntry(db, { text: `Nahrungssuche: ${found.join(' und ')} gefunden` });
    return () =>
      db.batch(() => {
        if (db.getSnapshot().journeys[journey.id])
          db.patch('journeys', journey.id, { supplies: before });
        if (db.getSnapshot().chronicle[line.id]) db.remove('chronicle', line.id);
      });
  });
}

/**
 * Rasten nach Nimble: Ist an diesem Ort eine Lange Rast möglich? `null` nimmt die eigene Angabe
 * weg (ein Raum gilt dann wieder wie sein Haus). Gelesen wird über `safeRestAt`. Gibt „Rückgängig“.
 */
export function setSafeRest(db: CampaignDb, placeId: string, value: boolean | null): () => void {
  const place = db.getSnapshot().entities[placeId];
  if (place?.kind !== 'place') return () => {};
  const before = place.place.safeRest;
  db.patch('entities', placeId, { place: { ...place.place, safeRest: value } });
  return () => {
    const now = db.getSnapshot().entities[placeId];
    if (now?.kind === 'place' && now.place.safeRest === value)
      db.patch('entities', placeId, { place: { ...now.place, safeRest: before } });
  };
}
