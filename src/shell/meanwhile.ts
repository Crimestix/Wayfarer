/**
 * „Währenddessen“: Was in der Welt geschehen ist, während Zeit verging – das Wichtige zuerst.
 * Eine lange Reise soll nicht mit zwanzig Markttagen antworten: Schritte von Uhren, Termine, die
 * nach `eventWeight` zählen, und abgelaufene Wirkungen stehen oben, Wiederkehrendes am Ort der
 * Gruppe darunter, Alltag wird nur gezählt. Reine Funktion.
 */
import type { TimeAdvanceResult } from '../data/actions';
import type { CampaignData } from '../domain/schema';
import { eventWeight, type EventWeight } from '../domain/weight';

export interface MeanwhileLine {
  text: string;
  /** `main` = hat die Welt verändert oder betrifft die Gruppe; `side` = Routine in der Nähe. */
  weight: 'main' | 'side';
}

export interface Meanwhile {
  lines: MeanwhileLine[];
  /** Alltag und Routinen, die nicht einzeln aufgeführt sind. */
  elsewhere: number;
}

/**
 * Gibt es etwas zu melden? Auch eine Uhr, die stehen geblieben ist, gehört in die Meldung – leise,
 * ohne Rückfrage: Was zu entscheiden ist, steht danach als Vorschlag im Weltgeschehen.
 */
export const hasNews = (
  result: Pick<TimeAdvanceResult, 'occurred' | 'expired' | 'steps'> &
    Partial<Pick<TimeAdvanceResult, 'blocked'>>,
): boolean =>
  result.occurred.length +
    result.expired.length +
    result.steps.length +
    (result.blocked?.length ?? 0) >
  0;

/** So viele Zeilen zeigt die Meldung höchstens. */
export const MEANWHILE_LINES = 7;

/** Was währenddessen geschah, geordnet nach Gewicht. */
export function meanwhile(
  data: CampaignData,
  result: Pick<TimeAdvanceResult, 'occurred' | 'expired' | 'steps'> &
    Partial<Pick<TimeAdvanceResult, 'blocked'>>,
  limit = MEANWHILE_LINES,
): Meanwhile {
  const main: string[] = [];
  for (const s of result.steps) main.push(`${s.step.text} (${s.clock.title})`);
  // Eine Uhr, die stehen bleibt, wird nur gemeldet – entschieden wird im Weltgeschehen.
  for (const b of result.blocked ?? [])
    main.push(`Steht still: ${b.clock.title} – ${b.reason} (siehe Weltgeschehen)`);

  // Was ein Termin wiegt, sagt `eventWeight`: Geschichte und Wichtiges (auch ein Fest, das
  // wiederkehrt) stehen oben, Wiederkehrendes am Ort der Gruppe darunter, Alltag wird nur gezählt.
  // Wiederkehrendes nur einmal, mit Anzahl; Einmaliges einzeln.
  const routines = new Map<string, { title: string; count: number; weight: EventWeight }>();
  for (const o of result.occurred) {
    const weight = eventWeight(data, o.event);
    if (!o.event.repeat && weight !== 'everyday') {
      main.push(`Eingetreten: ${o.event.title}`);
      continue;
    }
    const known = routines.get(o.event.id);
    if (known) known.count++;
    else routines.set(o.event.id, { title: o.event.title, count: 1, weight });
  }
  const label = (r: { title: string; count: number }) =>
    `${r.title}${r.count > 1 ? ` (${r.count}×)` : ''}`;
  // Feste Reihenfolge: nach dem Namen.
  const sorted = [...routines.values()].sort((x, y) => x.title.localeCompare(y.title, 'de'));
  for (const r of sorted)
    if (r.weight === 'story' || r.weight === 'main') main.push(`Eingetreten: ${label(r)}`);
  for (const timer of result.expired)
    main.push(`${timer.kind === 'light' ? 'Erloschen' : 'Abgelaufen'}: ${timer.label}`);

  const here = sorted.filter((r) => r.weight === 'local').map(label);
  const away = sorted.filter((r) => r.weight === 'everyday');

  const lines: MeanwhileLine[] = main.map((text) => ({ text, weight: 'main' as const }));
  // Gibt es sonst nichts zu melden, darf auch Alltag einzeln stehen.
  const side = [...here, ...(main.length + here.length === 0 ? away.splice(0).map(label) : [])];
  for (const text of side) lines.push({ text, weight: 'side' });

  const shown = lines.slice(0, Math.max(1, limit));
  const cut = lines.slice(shown.length);
  return {
    lines: shown,
    // Was nicht mehr auf die Meldung passt, zählt mit zu „weiteres“ – Wichtiges fällt dabei nie
    // vor Routinen weg, weil es zuerst steht.
    elsewhere: away.length + cut.length,
  };
}
