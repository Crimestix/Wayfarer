/**
 * Was ein Klick, ein Strich und eine Taste beim Vorbereiten einer Hexkarte tun (Entscheidung des
 * Spielleiters, 28. 11. 2026, `docs/HEXKARTE-BELEBEN.md`; getrennt am 29. 11. 2026: „Wir brauchen
 * … nur ‚Gelände malen‘ und ‚Gelände auswählen‘ … nicht so vermischt“): **Auswählen (V)** öffnet
 * ein Feld, Strg-Klick nimmt eins dazu, Umschalt + Ziehen wählt mehrere in der Pinselgröße – dort
 * werden Orte gesetzt und gezogen. **Ein Pinsel (B und die übrigen) malt nur** und öffnet nie ein
 * Feld. Eigene Klicks behalten: das Plus am Rand, ein Klick auf eine Linie, Schacht (H), Größe (X),
 * die Pipette (Strg- oder Alt-Klick mit dem Gelände-Pinsel).
 *
 * Dazu, ob ein Ort auf ein Feld darf (`placeProblem`): Start und Ziel einer Karte zwischen zwei
 * Orten bleiben auf ihrem Feld – nie still überschreiben.
 *
 * Reine Funktionen, ohne React.
 */
import { hexKey, type HexCoord } from '../../domain/hex';
import type { Area } from '../../domain/schema';
import type { HexTool } from './HexEditor';

/** Was ein Druck auf ein Feld der Karte tut. */
export type Press =
  /** Nur das Feld öffnen (Auswählen). */
  | 'open'
  /** Das Feld zur Auswahl dazunehmen oder herausnehmen (Strg-Klick). */
  | 'add'
  /**
   * Umschalt + Ziehen: die Felder unter dem Pinsel zur Auswahl dazu – begonnen auf einem gewählten
   * Feld, heraus (`markSelection`). Gemalt wird dabei nie.
   */
  | 'mark'
  /** Die Geländeart des Feldes aufnehmen (Pipette). */
  | 'pick'
  /** Malen (der Pinsel öffnet nie ein Feld). */
  | 'paint'
  /** Das Werkzeug hat seinen eigenen Klick (Schacht, Größe) – es öffnet kein Feld. */
  | 'own';

/** Werkzeuge, deren Klick etwas Eigenes tut und kein Feld öffnet. */
const OWN_CLICK: ReadonlySet<HexTool> = new Set<HexTool>(['shaft', 'cells']);

export interface PressKeys {
  shift?: boolean;
  /** Strg oder (am Mac) Befehlstaste. */
  ctrl?: boolean;
  alt?: boolean;
}

/** Was ein Druck mit diesem Werkzeug und diesen Tasten tut. */
export function pressOf(tool: HexTool, keys: PressKeys = {}): Press {
  // Auswählen ist allein Sache von „Auswählen“ (V): öffnen, dazunehmen, mehrere wählen.
  if (tool === 'select') return keys.shift ? 'mark' : keys.ctrl ? 'add' : 'open';
  // Die Pipette: Strg- oder Alt-Klick mit dem Gelände-Pinsel nimmt die Art eines Feldes auf.
  if (tool === 'terrain' && (keys.ctrl || keys.alt)) return 'pick';
  if (OWN_CLICK.has(tool)) return 'own';
  return 'paint';
}

/** Was eine Taste beim Vorbereiten tut. */
export type KeyAction =
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'escape' }
  /** Entf oder Rücktaste: den Ort vom geöffneten Feld nehmen. */
  | { type: 'removePlace' }
  /** Eingabetaste: in die Zeile „Was ist hier?“ des geöffneten Feldes (nur beim Auswählen). */
  | { type: 'focusLine' }
  /** N: zum nächsten Feld mit Vorschlag (`nextProposal`). */
  | { type: 'nextProposal' }
  | { type: 'radius'; by: -1 | 1 }
  | { type: 'tool'; tool: HexTool };

export interface KeyInput {
  key: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  /** Die Taste kam aus einem Textfeld oder einer Auswahl – dann gehört sie dorthin. */
  inField?: boolean;
  /** Eine Auswahl hat die Taste schon genommen. */
  handled?: boolean;
}

/**
 * Was eine Taste tut: Strg+Z, Strg+Y (Strg+Umschalt+Z), Escape, Entf/Rücktaste, Eingabe, N (nächster
 * Vorschlag), „,“ und „.“ für die Pinselgröße, sonst das Werkzeug zur Taste. Nie in einem Textfeld.
 */
export function keyActionOf(
  input: KeyInput,
  context: {
    brush: boolean;
    toolOf: (key: string) => HexTool | null;
    /** Ist „Auswählen“ (V) gewählt? Nur dann gehören Entf, Eingabe und N dem geöffneten Feld. */
    selecting?: boolean;
  },
): KeyAction | null {
  if (input.inField || input.handled) return null;
  const key = input.key.toLowerCase();
  if (input.ctrl && key === 'z' && !input.shift) return { type: 'undo' };
  if (input.ctrl && (key === 'y' || (key === 'z' && input.shift))) return { type: 'redo' };
  if (key === 'escape') return { type: 'escape' };
  if (input.ctrl || input.alt) return null;
  const selecting = context.selecting ?? true;
  if (selecting && (key === 'delete' || key === 'backspace')) return { type: 'removePlace' };
  if (selecting && key === 'enter' && !input.shift) return { type: 'focusLine' };
  if (selecting && key === 'n' && !input.shift) return { type: 'nextProposal' };
  if (key === ',' && context.brush) return { type: 'radius', by: -1 };
  if (key === '.' && context.brush) return { type: 'radius', by: 1 };
  const tool = context.toolOf(key);
  return tool ? { type: 'tool', tool } : null;
}

/** Warum ein Ort nicht auf dieses Feld darf: Hier stehen Start oder Ziel der Karte. */
export type PlaceProblem = 'start' | 'goal';

/**
 * Darf `placeId` auf das Feld `at` (null: den Ort vom Feld nehmen)? Start und Ziel einer Karte
 * zwischen zwei Orten bleiben auf ihrem Feld: Ihr Feld bekommt keinen anderen Ort, und sie selbst
 * ziehen nicht auf ein anderes Feld.
 */
export function placeProblem(
  area: Pick<Area, 'hexes' | 'fromId' | 'toId'>,
  at: HexCoord,
  placeId: string | null,
): PlaceProblem | null {
  const key = hexKey({ q: at.q, r: at.r, level: at.level ?? 0 });
  const hex = area.hexes.find((entry) => hexKey(entry) === key);
  if (!hex || hex.placeId === placeId) return null;
  const roleOf = (id: string | null): PlaceProblem | null =>
    !id ? null : id === area.fromId ? 'start' : id === area.toId ? 'goal' : null;
  return roleOf(hex.placeId) ?? roleOf(placeId);
}

/** Der Hinweis zu `placeProblem` – im Feld und in der Meldung. */
export const PLACE_PROBLEM_TEXT: Record<PlaceProblem, string> = {
  start:
    'Hier beginnt die Karte. Der Start bleibt auf seinem Feld – ein anderer Ort kommt auf ein Feld daneben.',
  goal: 'Hier endet die Karte. Das Ziel bleibt auf seinem Feld – ein anderer Ort kommt auf ein Feld daneben.',
};
