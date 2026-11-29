/**
 * Rechnung für den Kopf der App (Weltleiste und Kopf am Spieltisch): wo die Gruppe steht und wie
 * das Datum in Worten heißt. Komponenten rechnen nicht selbst.
 */
import { placeAncestors } from '../domain/derive';
import { partyBetween } from '../domain/journey';
import type { CampaignData, Place } from '../domain/schema';
import {
  formatYear,
  fromTime,
  weekdayName,
  type CalendarDef,
  type WorldTime,
} from '../domain/time/calendar';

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
