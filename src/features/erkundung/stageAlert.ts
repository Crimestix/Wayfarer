/**
 * Die Hexkarte auf der Bühne des Spieltischs: Das Blatt mit Reise und Feld ist zugeklappt, damit die
 * Karte die Fläche behält. Was dort nicht untergehen darf – ein Halt der Reise, „Verirrt“, eine
 * Probe auf Orientierung, Gewaltmarsch –, sagt dieser kleine Hinweis auf der Karte; ein Klick
 * öffnet das Blatt. Nur Worte, nie ein Halt von selbst.
 */
import { HALT_LABEL } from '../../domain/journey';
import type { HaltKind } from '../../domain/schema';

export interface StageAlertInput {
  /** Der Halt einer laufenden Reise (null = sie hält gerade nicht oder es läuft keine). */
  halt: { kind: HaltKind } | null;
  /** Die Gruppe hat sich auf dieser Karte verirrt. */
  lost: boolean;
  /** Muss sich die Gruppe auf ihrem Feld zurechtfinden: der SG (null = nicht nötig). */
  navDc: number | null;
  /** Gewaltmarsch: SG des Rettungswurfs (null = kein Gewaltmarsch). */
  marchDc: number | null;
}

export interface StageAlert {
  text: string;
  /** `halt` = die Reise wartet auf eine Entscheidung; `note` = nur ein Hinweis. */
  tone: 'halt' | 'note';
}

/** Der eine Hinweis, der auf der Karte steht – der wichtigste zuerst; null = nichts. */
export function stageAlert(input: StageAlertInput): StageAlert | null {
  if (input.halt) return { text: `Halt: ${HALT_LABEL[input.halt.kind]}`, tone: 'halt' };
  if (input.lost) return { text: 'Verirrt', tone: 'halt' };
  if (input.marchDc !== null)
    return { text: `Gewaltmarsch · SG ${input.marchDc}`, tone: 'halt' };
  if (input.navDc !== null) return { text: `Orientierung · SG ${input.navDc}`, tone: 'note' };
  return null;
}
