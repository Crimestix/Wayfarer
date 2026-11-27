/**
 * Was der Feld-Inspektor rechnet – reine Funktionen:
 *
 * - **Gelände ändern wie der Pinsel** (`paintCells`): Unter der Erde gräbt es (`dig.ts`) –
 *   Massivfels schüttet zu, Höhlen wachsen zusammen, ein Gang schließt an. Nie Ausgänge an
 *   `digCave` vorbei setzen.
 * - **Ein Ort steht auf einem Feld** (`placeOnHex`): Setzt man ihn woanders hin, zieht er um.
 * - **Was ein Feld unter der Erde ist** (`caveState`): Fels, eine geschlossene Höhle, zu der noch
 *   kein Gang führt, oder offen.
 */
import { entitiesOfKind, placeSubtreeIds } from '../../domain/derive';
import { hexKey, type HexCoord } from '../../domain/hex';
import { isUnderground as isPlaceUnderground } from '../../domain/underground';
import {
  SOLID_ROCK,
  WIDE_CAVE_KINDS,
  hexKind,
  kindKeyOf,
  paintOfKind,
} from '../../domain/hexKinds';
import { isRock } from '../../domain/passages';
import type { Area, CampaignData, EntityOf, Hex } from '../../domain/schema';
import { digCave, isWideCave, joinTunnelEnd } from './dig';
import { patchMany } from './prep';

/**
 * Gibt den gewählten Feldern die Geländeart `key` – wie der Gelände-Pinsel: Auf einer Karte mit
 * Gängen gräbt eine Art des Unterreichs (jedes Feld wie ein Klick des Pinsels: anschließen,
 * zusammenwachsen, zuschütten; ein Gang, der vor etwas Offenem endet, führt hinein). Sonst ändert
 * sich nur, wie das Feld aussieht. Unbekannte Art: null.
 */
export function paintCells(
  hexes: readonly Hex[],
  coords: readonly HexCoord[],
  key: string,
): Hex[] | null {
  const paint = paintOfKind(key);
  if (!paint) return null;
  const caves = hexes.some((hex) => hex.exits !== null);
  if (!caves || hexKind(key)?.group !== 'underdark') return patchMany(hexes, coords, paint);
  let next = [...hexes];
  for (const at of coords) next = digCave(next, { at, coords: [at], kind: key, paint, from: null });
  if (!WIDE_CAVE_KINDS.has(key) && key !== SOLID_ROCK)
    for (const at of coords) next = [...joinTunnelEnd(next, at)];
  return next;
}

/**
 * Setzt einen Ort auf ein Feld (null: kein Ort mehr dort). Ein Ort steht auf einem Feld: Stand er
 * schon woanders, zieht er um – wie beim Werkzeug „Ort“.
 */
export function placeOnHex(hexes: readonly Hex[], at: HexCoord, placeId: string | null): Hex[] {
  const key = hexKey({ q: at.q, r: at.r, level: at.level ?? 0 });
  return hexes.map((hex) => {
    if (hexKey(hex) === key)
      return hex.placeId === placeId ? hex : { ...hex, placeId, manual: true };
    return placeId && hex.placeId === placeId ? { ...hex, placeId: null } : hex;
  });
}

/**
 * Was ein Textfeld am Feld schreibt: den Wortlaut, wie er dasteht – nur Leerraum gilt als leer.
 * (Nicht kürzen: Schreibt die App mitten im Tippen, etwa beim Wechsel des Fensters, ginge sonst
 * das Leerzeichen vor dem nächsten Wort verloren.)
 */
export const fieldText = (typed: string): string => (typed.trim() ? typed : '');

/**
 * Was ein Textfeld beim Verlassen schreibt – null, wenn sich nichts ändert (dann steht wieder der
 * gespeicherte Wortlaut da). Ein Name (`trim`: der Fluss) zählt ohne Leerzeichen am Rand.
 */
export function textToWrite(typed: string, stored: string, trim = false): string | null {
  const written = trim ? fieldText(typed).trim() : fieldText(typed);
  return written === stored ? null : written;
}

/**
 * Wie ein Feld unter der Erde dasteht: `rock` – Fels, durch den nichts führt (als Massivfels
 * gemalt oder ohne Ausgang); `closed` – eine Höhle, zu der noch kein Gang führt (sie steht als
 * geschlossene Kammer auf der Karte, betreten lässt sie sich noch nicht); sonst `open`. Felder ohne
 * eigene Ausgänge (oben) sind immer offen.
 */
export type CaveState = 'rock' | 'closed' | 'open';

export function caveState(hex: Pick<Hex, 'exits' | 'kind' | 'terrain'>): CaveState {
  if (hex.exits === null) return 'open';
  if (kindKeyOf(hex) === SOLID_ROCK) return 'rock';
  if (!isRock(hex)) return 'open';
  return isWideCave(hex) ? 'closed' : 'rock';
}

/** Wie viele Orte „Ort hierher“ zum schnellen Wählen zeigt. */
export const FREE_PLACES_SHOWN = 12;

/**
 * Orte unter der Erde, die noch auf keinem Feld dieser Karte stehen – für „Ort hierher“. Nur
 * geordnet, nie gefiltert: Die Auswahl daneben findet jeden Ort. Erst die Orte in den Gegenden der
 * Karte (ohne die Gegenden selbst), dann nach Namen; keine Räume, höchstens `FREE_PLACES_SHOWN`.
 */
export function freeUndergroundPlaces(data: CampaignData, area: Pick<Area, 'hexes'>): EntityOf<'place'>[] {
  const onMap = new Set(area.hexes.map((hex) => hex.placeId).filter(Boolean));
  const regions = new Set(area.hexes.map((hex) => hex.regionId).filter((id): id is string => !!id));
  const inRegion = new Set<string>();
  for (const region of regions)
    for (const id of placeSubtreeIds(data, region)) if (!regions.has(id)) inRegion.add(id);
  const free = entitiesOfKind(data, 'place').filter(
    (place) =>
      !place.place.room && !onMap.has(place.id) && isPlaceUnderground(data, place.id),
  );
  const first = free.filter((place) => inRegion.has(place.id));
  const rest = free.filter((place) => !inRegion.has(place.id));
  return [...first, ...rest].slice(0, FREE_PLACES_SHOWN);
}

/** Wie ein Feld heißt, durch das (noch) nichts führt. */
export const CAVE_STATE_LABEL: Record<Exclude<CaveState, 'open'>, string> = {
  rock: 'Fels',
  closed: 'Geschlossene Höhle',
};

/** Der Satz dazu – beim Vorbereiten und beim Spielen. */
export const CAVE_STATE_NOTE: Record<Exclude<CaveState, 'open'>, string> = {
  rock: 'Fels – hier führt kein Gang hindurch.',
  closed: 'Geschlossene Höhle – noch führt kein Gang hinein.',
};

/**
 * Warum eine Geländewahl unter der Erde nichts ändert – oder null, wenn es keinen erklärbaren
 * Grund gibt. Der Pinsel gräbt nach festen Regeln (`dig.ts`): Ein Gang macht aus einer Höhle keine
 * Höhle weniger, und das Feld eines Ortes wird nie zu Fels.
 */
export function paintRefusal(hexes: readonly Hex[], kind: string): string | null {
  // Gefragt wird nur, wenn sich nichts geändert hat. Felder, die schon sind, was gewählt ist,
  // tragen dazu nichts bei – es zählen die übrigen.
  const refused = hexes.filter(
    (hex) =>
      hex.exits !== null &&
      (kind === SOLID_ROCK ? caveState(hex) !== 'rock' : kindKeyOf(hex) !== kind),
  );
  if (!refused.length) return null;
  if (kind === SOLID_ROCK && refused.some((hex) => hex.placeId))
    return 'Auf dem Feld eines Ortes bleibt der Gang offen – nimm erst den Ort vom Feld.';
  if (!WIDE_CAVE_KINDS.has(kind) && kind !== SOLID_ROCK && refused.some((hex) => isWideCave(hex)))
    return 'Eine Höhle bleibt Höhle – schütte sie erst mit Massivfels zu, dann gräbst du hier einen Gang.';
  return null;
}
