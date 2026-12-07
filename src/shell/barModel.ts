/**
 * Rechnung für den Kopf der App (ein Kopf für alle Seiten, `shell/AppBar.tsx`): wo die Gruppe
 * steht, wie das Datum in Worten heißt, wie es um die Session steht und was als Nächstes ansteht.
 * Komponenten rechnen nicht selbst.
 */
import { currentSession, placeAncestors } from '../domain/derive';
import { partyBetween } from '../domain/journey';
import { RECAP_AHEAD_DAYS, recapAhead } from '../domain/recap';
import type { CampaignData, Place } from '../domain/schema';
import {
  dayIndexOf,
  formatClock,
  formatDayMonth,
  formatYear,
  fromTime,
  weekdayName,
  type CalendarDef,
  type WorldTime,
} from '../domain/time/calendar';
import { whenLabel } from '../features/tisch/model';

export interface PlaceLine {
  /** Der Ort der Gruppe; null, wenn keiner festgelegt ist. */
  place: Place | null;
  /** Zwischen zwei Orten (Reise oder Hexkarte). */
  between: boolean;
  /** Was groß dasteht: „Unterwegs“, der Name des Ortes oder „Aufenthaltsort offen“. */
  name: string;
  /** Die Zeile darunter: von … nach …, der Ort darüber oder ein Hinweis. */
  sub: string;
  /** Ein Klick schlägt den Ort nach (sonst: Ort wechseln). */
  lookup: boolean;
  /**
   * Was im Kopf am Spieltisch in derselben Zeile leise hinter dem Namen steht: wohin die Reise
   * geht („nach …“, ohne Ziel „von …“) oder der Ort darüber; null = nichts.
   */
  aside: string | null;
}

/** Wo die Gruppe steht, in Worten für den Kopf. */
export function placeLine(data: CampaignData): PlaceLine {
  const id = data.state.placeId;
  const entity = id ? data.entities[id] : undefined;
  const place = entity?.kind === 'place' ? entity : null;
  const parent = place ? placeAncestors(data, place.id)[0] : undefined;
  const between = partyBetween(data);
  const nameOf = (other: string | null | undefined) =>
    (other ? data.entities[other]?.name : undefined) ?? '…';
  if (between)
    return {
      place,
      between: true,
      name: 'Unterwegs',
      sub: between.toId
        ? `von ${place?.name ?? '…'} nach ${nameOf(between.toId)}`
        : `von ${place?.name ?? '…'}`,
      lookup: false,
      aside: between.toId ? `nach ${nameOf(between.toId)}` : `von ${place?.name ?? '…'}`,
    };
  return {
    place,
    between: false,
    name: place?.name ?? 'Aufenthaltsort offen',
    sub: parent ? parent.name : place ? 'Aufenthaltsort der Gruppe' : 'Ort der Gruppe festlegen',
    lookup: place !== null,
    aside: parent ? parent.name : null,
  };
}

/** Wochentag und zweite Zeitrechnung: „Sonnentag · 1203 n. G.“. */
export function dateAside(cal: CalendarDef, now: WorldTime): string {
  const secondEra = cal.eras[1];
  const weekday = weekdayName(cal, now);
  if (!secondEra) return weekday;
  return `${weekday} · ${formatYear(cal, fromTime(cal, now).year, secondEra)}`;
}

/** Die Session im Kopf: läuft eine, ihre Nummer und seit wann; sonst die Einladung, zu beginnen. */
export interface SessionPiece {
  running: boolean;
  /** „Session 13“ oder „Session beginnen“. */
  label: string;
  /** „seit 19:00“ (am selben Tag der Welt) oder „seit 22. Tauwind“; ohne Session null. */
  since: string | null;
}

export function sessionPiece(data: CampaignData): SessionPiece {
  const session = currentSession(data);
  if (!session) return { running: false, label: 'Session beginnen', since: null };
  const now = data.state.now;
  const start = session.startAt;
  const since =
    start > now
      ? null
      : dayIndexOf(start) === dayIndexOf(now)
        ? `seit ${formatClock(start)}`
        : `seit ${formatDayMonth(data.campaign.calendar, start)}`;
  return { running: true, label: `Session ${session.number}`, since };
}

/** Was als Nächstes ansteht – ein Termin ohne Alltag oder der nächste Schritt einer laufenden Uhr. */
export interface NextPiece {
  kind: 'event' | 'clock';
  /** Der Titel des Termins oder der Text des Schrittes, wie geschrieben. */
  title: string;
  /** „in 3 Std.“, „morgen“, „in 4 Tagen“. */
  when: string;
  /** Für den Titel: Datum und bei einem Schritt die Uhr. */
  detail: string;
  /** Wohin ein Klick führt: der Tag im Kalender oder das Blatt der Geschichte. */
  day: number;
  storyId: string | null;
}

/** Das eine Nächste für den Kopf (aus `recapAhead`, eine Woche voraus); nichts = null. */
export function nextPiece(
  data: CampaignData,
  days: number = RECAP_AHEAD_DAYS,
  clocks = true,
): NextPiece | null {
  // Ohne Geschichten (Werkzeug aus) zählen Schritte von Uhren nicht (`tools.ts`).
  const next = clocks
    ? recapAhead(data, days, 1)[0]
    : recapAhead(data, days, Number.MAX_SAFE_INTEGER).find((piece) => piece.kind !== 'clock');
  if (!next) return null;
  const cal = data.campaign.calendar;
  const timed = next.kind === 'event' ? (data.events[next.eventId ?? '']?.timed ?? false) : true;
  const date = timed
    ? `${formatDayMonth(cal, next.at)}, ${formatClock(next.at)}`
    : formatDayMonth(cal, next.at);
  return {
    kind: next.kind,
    title: next.title || (next.kind === 'clock' ? 'Nächster Schritt' : 'Termin'),
    when: whenLabel(data.state.now, next.at, timed),
    detail: next.kind === 'clock' ? `${date} · Uhr „${next.clockTitle ?? ''}“` : date,
    day: dayIndexOf(next.at),
    storyId: next.kind === 'clock' ? (next.storyId ?? null) : null,
  };
}
