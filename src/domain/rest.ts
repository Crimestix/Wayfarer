/**
 * Rast und Wachen nach D&D 2024, als reine Rechnung.
 *
 * Kurze Rast: eine Stunde. Lange Rast: acht Stunden, davon mindestens sechs Schlaf – jeder kann
 * also höchstens zwei Stunden wachen und erholt sich trotzdem. Danach sind die Trefferpunkte voll
 * und die Erschöpfung sinkt um eine Stufe. Eine Lange Rast je 24 Stunden: Die nächste beginnt
 * frühestens 16 Stunden nach dem Ende der letzten. Wird die Rast unterbrochen und fortgesetzt,
 * verlängert sie sich je Unterbrechung um eine Stunde.
 *
 * **Rasten nach Nimble** (Hausregel des Spielleiters): Eine Lange Rast gibt es nur an einem Ort,
 * den der Spielleiter als sicher bestimmt (`safeRestAt` in `domain/restPlace.ts`) – vorgewählt wird
 * sie nur dort, gewähren lässt sie sich überall. Eine Kurze Rast dauert mindestens eine Stunde,
 * danach gibt jeder beliebig viele Trefferwürfel aus. Als **Lager über Nacht** (`rest.camp`: Feuer,
 * mindestens sechs Stunden Schlaf) würfelt man sie mit Vorteil. Ein Lager beendet den Reisetag wie
 * eine Lange Rast (`lastNightRestEnd`), zählt sonst aber als Kurze Rast (Ladungen, 24-Stunden-Regel).
 */
import { entitiesOfKind } from './derive';
import { ledMembers } from './party';
import type { CampaignData, Character, Rest } from './schema';
import type { WorldTime } from './time/calendar';

export const SHORT_REST_MINUTES = 60;
export const LONG_REST_MINUTES = 480;
/** So lange darf jeder während einer Langen Rast wachen, ohne die Erholung zu verlieren. */
export const WATCH_MINUTES = 120;
/** Abstand zwischen dem Ende einer Langen Rast und dem Beginn der nächsten. */
export const LONG_REST_GAP_MINUTES = 16 * 60;
/** Je Unterbrechung verlängert sich eine fortgesetzte Rast um so viel. */
export const INTERRUPTION_PENALTY_MINUTES = 60;

/** Ein Lager über Nacht dauert in der Vorgabe acht Stunden. */
export const CAMP_MINUTES = 480;
/** So lange muss man im Lager schlafen, damit die Trefferwürfel mit Vorteil gewürfelt werden. */
export const CAMP_SLEEP_MINUTES = 360;

export type Watch = Rest['watches'][number];

/** Wie in Wayfarer gerastet wird: Kurze Rast, Lager über Nacht (eine Kurze Rast) oder Lange Rast. */
export type RestMode = 'short' | 'camp' | 'long';

/** Die Art einer gespeicherten Rast. */
export const restModeOf = (rest: Pick<Rest, 'kind' | 'camp'>): RestMode =>
  rest.kind === 'long' ? 'long' : rest.camp ? 'camp' : 'short';

/** Die gespeicherte Art (`kind`, `camp`) zu einer Art der Rast. */
export const restKindOf = (mode: RestMode): { kind: Rest['kind']; camp: boolean } =>
  mode === 'long' ? { kind: 'long', camp: false } : { kind: 'short', camp: mode === 'camp' };

/** Wie lange eine Rast dieser Art ohne eigene Angabe dauert. */
export const defaultRestMinutes = (mode: RestMode): number =>
  mode === 'long' ? LONG_REST_MINUTES : mode === 'camp' ? CAMP_MINUTES : SHORT_REST_MINUTES;

/**
 * Wie lange eine Rast dieser Art dauert: Die Lange Rast immer acht Stunden, eine Kurze Rast und
 * ein Lager so lange wie gewählt, mindestens eine Stunde.
 */
export function restMinutes(mode: RestMode, chosen?: number | null): number {
  if (mode === 'long' || chosen === undefined || chosen === null || !Number.isFinite(chosen))
    return defaultRestMinutes(mode);
  return Math.max(SHORT_REST_MINUTES, Math.round(chosen));
}

/**
 * Wie lange jemand im Lager wachen kann und trotzdem sechs Stunden schläft; bei der Langen Rast
 * gilt das Maß des Regelwerks (zwei Stunden).
 */
export const watchLimit = (mode: RestMode, minutes: number): number =>
  mode === 'camp' ? Math.max(0, minutes - CAMP_SLEEP_MINUTES) : WATCH_MINUTES;

export interface CampEffect {
  id: string;
  name: string;
  /** So lange hat er geschlafen (die Rast ohne seine Wachen). */
  sleptMinutes: number;
  /** Trefferwürfel mit Vorteil: mindestens sechs Stunden geschlafen. */
  advantage: boolean;
}

/**
 * Was ein Lager über Nacht jedem bringt: Wer mindestens sechs Stunden geschlafen hat (die Dauer
 * ohne seine Wachen), würfelt seine Trefferwürfel mit Vorteil. Das Feuer gehört zum Lager.
 */
export function campEffects(
  participants: Character[],
  minutes: number,
  watches: readonly Watch[] = [],
): CampEffect[] {
  return participants.map((c) => {
    const sleptMinutes = Math.max(0, minutes - watchMinutes(watches, c.id));
    return {
      id: c.id,
      name: c.name,
      sleptMinutes,
      advantage: sleptMinutes >= CAMP_SLEEP_MINUTES,
    };
  });
}

/**
 * Gefährten, die rasten können: die geleiteten (bei getrennten Wegen nur die Teilgruppe, die
 * gerade geleitet wird – `ledMembers`; wer in einem geteilten Körper ruht, fehlt) und nicht für
 * sich abseits.
 */
export function restingParty(data: CampaignData): Character[] {
  const led = new Set(ledMembers(data));
  return entitiesOfKind(data, 'character')
    .filter((c) => led.has(c.id) && c.character.placeId === null)
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/**
 * Vorschlag für den Wachplan einer Langen Rast: Wachen zu je zwei Stunden, die Gefährten reihum
 * verteilt. Niemand wacht länger als zwei Stunden (`limit`; im Lager so lange, dass jeder noch
 * sechs Stunden schläft) – bei wenigen Gefährten bleiben deshalb Wachen unbesetzt. `used` nennt, wie lange jemand in dieser Rast schon gewacht hat (bei einer
 * fortgesetzten Rast); wer sein Maß voll hat, wird nicht mehr eingeteilt. `ids` liefert die
 * Kennungen der Wachen.
 */
export function proposeWatches(
  start: WorldTime,
  characterIds: readonly string[],
  ids: () => string,
  minutes = LONG_REST_MINUTES,
  used: Readonly<Record<string, number>> = {},
  limit = WATCH_MINUTES,
): Watch[] {
  const count = Math.max(1, Math.round(minutes / WATCH_MINUTES));
  const watches: Watch[] = Array.from({ length: count }, (_, index) => ({
    id: ids(),
    start: start + index * WATCH_MINUTES,
    end: Math.min(start + (index + 1) * WATCH_MINUTES, start + minutes),
    characterIds: [],
  }));
  for (const id of characterIds) {
    // Die am dünnsten besetzte Wache, die das Maß des Gefährten nicht sprengt – die frühere zuerst.
    const fitting = watches
      .filter((watch) => (used[id] ?? 0) + (watch.end - watch.start) <= limit)
      .sort((a, b) => a.characterIds.length - b.characterIds.length || a.start - b.start)[0];
    fitting?.characterIds.push(id);
  }
  return watches;
}

/** Der Teil eines Wachplans, der bis zu einem Zeitpunkt tatsächlich gewacht wurde. */
export function watchesUntil(watches: readonly Watch[], time: WorldTime): Watch[] {
  return watches
    .filter((watch) => watch.start < time)
    .map((watch) => (watch.end > time ? { ...watch, end: time } : watch));
}

/** Wie viele Minuten jemand laut Wachplan wacht. */
export function watchMinutes(watches: readonly Watch[], characterId: string): number {
  return watches
    .filter((watch) => watch.characterIds.includes(characterId))
    .reduce((sum, watch) => sum + (watch.end - watch.start), 0);
}

/** Die Wache, die zu einem Zeitpunkt läuft. */
export function watchAt(watches: readonly Watch[], time: WorldTime): Watch | undefined {
  return watches.find((watch) => time >= watch.start && time < watch.end);
}

export interface WatchView {
  watch: Watch;
  characters: Character[];
  /** Die höchste Passive Wahrnehmung unter den Wachenden und wer sie hat. */
  best: { value: number; name: string } | null;
}

/** Der Wachplan zum Anzeigen: je Wache wer wacht und wie wachsam die Wache ist. */
export function watchViews(watches: readonly Watch[], characters: Character[]): WatchView[] {
  const byId = new Map(characters.map((c) => [c.id, c]));
  return watches.map((watch) => {
    const present = watch.characterIds
      .map((id) => byId.get(id))
      .filter((c): c is Character => c !== undefined);
    let best: WatchView['best'] = null;
    for (const c of present) {
      const value = c.character.passivePerception;
      if (value !== null && (!best || value > best.value)) best = { value, name: c.name };
    }
    return { watch, characters: present, best };
  });
}

export interface RestEffect {
  id: string;
  name: string;
  /** Trefferpunkte vorher und nachher; null = werden nicht mitgeführt. */
  hpBefore: number | null;
  hpAfter: number | null;
  exhaustionBefore: number;
  exhaustionAfter: number;
  /** Hat zu lange gewacht und erholt sich deshalb nicht. */
  overWatched: boolean;
}

/**
 * Was eine abgeschlossene Lange Rast bei jedem Teilnehmer ändert. Wer länger als zwei Stunden
 * gewacht hat, bekommt nichts.
 */
export function longRestEffects(
  participants: Character[],
  watches: readonly Watch[] = [],
): RestEffect[] {
  return participants.map((c) => {
    const { hp, hpMax, exhaustion } = c.character;
    const overWatched = watchMinutes(watches, c.id) > WATCH_MINUTES;
    return {
      id: c.id,
      name: c.name,
      hpBefore: hp,
      hpAfter: overWatched || hp === null || hpMax === null ? hp : hpMax,
      exhaustionBefore: exhaustion,
      exhaustionAfter: overWatched ? exhaustion : Math.max(0, exhaustion - 1),
      overWatched,
    };
  });
}

/** Ändert die Rast bei diesem Teilnehmer überhaupt etwas? */
export const changesSomething = (effect: RestEffect): boolean =>
  effect.hpAfter !== effect.hpBefore || effect.exhaustionAfter !== effect.exhaustionBefore;

/** Ende der letzten abgeschlossenen Langen Rast. */
export function lastLongRestEnd(rests: readonly Rest[]): WorldTime | null {
  let last: WorldTime | null = null;
  for (const rest of rests)
    if (rest.kind === 'long' && rest.status === 'done' && rest.end !== null)
      if (last === null || rest.end > last) last = rest.end;
  return last;
}

/**
 * Ende der letzten Nachtruhe: einer abgeschlossenen Langen Rast oder eines Lagers über Nacht. Damit
 * beginnt ein neuer Reisetag (Gewaltmarsch, „acht Stunden seit der Rast“) – das Lager ist nach
 * Nimble eine Kurze Rast, beendet den Tag unterwegs aber ebenso – wenn es mindestens sechs
 * Stunden Ruhe hatte (`CAMP_SLEEP_MINUTES`); ein kürzeres Lager ist nur eine Pause.
 */
export function lastNightRestEnd(rests: readonly Rest[]): WorldTime | null {
  let last: WorldTime | null = null;
  for (const rest of rests)
    if (
      (rest.kind === 'long' || (rest.camp && campSleptMinutes(rest) >= CAMP_SLEEP_MINUTES)) &&
      rest.status === 'done' &&
      rest.end !== null
    )
      if (last === null || rest.end > last) last = rest.end;
  return last;
}

/** Wie lange in einem abgeschlossenen Lager geruht wurde: die ganze Dauer ohne Unterbrechungen. */
export function campSleptMinutes(rest: Rest): number {
  if (rest.end === null) return 0;
  const pauses = rest.interruptions.reduce((sum, i) => sum + i.minutes, 0);
  return Math.max(0, rest.end - rest.start - pauses);
}

/**
 * Wie viele Minuten es noch dauert, bis wieder eine Lange Rast beginnen darf; 0 = jetzt.
 * Rasten, die erst nach `now` enden (Zeit zurückgestellt), zählen nicht.
 */
export function minutesUntilLongRest(rests: readonly Rest[], now: WorldTime): number {
  const last = lastLongRestEnd(rests.filter((rest) => rest.end !== null && rest.end <= now));
  return last === null ? 0 : Math.max(0, last + LONG_REST_GAP_MINUTES - now);
}

/** Wie lange in einer Rast schon geruht wurde, bis zu ihrer letzten Unterbrechung. */
export function restedMinutes(rest: Rest): number {
  const last = rest.interruptions[rest.interruptions.length - 1];
  const until = last ? last.at : (rest.end ?? rest.start);
  const pauses = rest.interruptions.slice(0, -1).reduce((sum, i) => sum + i.minutes, 0);
  return Math.max(0, until - rest.start - pauses);
}

/**
 * Wie lange eine unterbrochene Lange Rast noch dauert, wenn sie jetzt fortgesetzt wird (je
 * Unterbrechung eine Stunde mehr). Ein Lager dauert nur, was von der geplanten Zeit noch fehlt.
 */
export function remainingMinutes(rest: Rest): number {
  if (rest.kind !== 'long')
    return Math.max(0, (rest.planned ?? CAMP_MINUTES) - restedMinutes(rest));
  return Math.max(
    0,
    LONG_REST_MINUTES -
      restedMinutes(rest) +
      rest.interruptions.length * INTERRUPTION_PENALTY_MINUTES,
  );
}

/**
 * Die unterbrochene Lange Rast (oder das Lager über Nacht), die sich noch fortsetzen lässt: die
 * jüngste, sofern seither keine andere Rast begonnen wurde und die Unterbrechung nicht länger als
 * acht Stunden her ist.
 */
export function resumableRest(rests: readonly Rest[], now: WorldTime): Rest | null {
  const sorted = [...rests].sort((a, b) => b.start - a.start);
  const latest = sorted[0];
  if (!latest || restModeOf(latest) === 'short' || latest.status !== 'interrupted') return null;
  const last = latest.interruptions[latest.interruptions.length - 1];
  if (!last || last.at > now || now - last.at > LONG_REST_MINUTES) return null;
  return latest;
}
