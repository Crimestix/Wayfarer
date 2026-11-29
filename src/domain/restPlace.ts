/**
 * Wo eine Lange Rast möglich ist (Rasten nach Nimble, Hausregel des Spielleiters): nur an einem Ort,
 * den der Spielleiter als sicher bestimmt – typisch ein Gasthaus. Lager in der Wildnis oder im
 * Dungeon reichen nie. Wayfarer setzt das nie selbst; klingt ein Ort nach einer Unterkunft, schlägt
 * es das nur vor (`lodgingSuggested`, wegklickbar).
 *
 * Vererbt wird nur ins Haus hinein: Ein Raum oder eine Etage (`place.room`) ohne eigene Angabe gilt
 * wie der Ort, in dem sie liegt – das Zimmer im Gasthaus ist sicher, wenn das Gasthaus es ist. Von
 * einer Stadt oder Gegend erbt nichts: Eine sichere Stadt macht nicht jede Gasse und jeden Keller
 * darin zu einem Ort für die Nacht. Ein eigenes „nein“ am Raum gilt vor dem Haus.
 */
import { SUGGESTION, isDismissed } from './dismiss';
import { journeyUnderway } from './journey';
import { ownKindOf } from './ownKind';
import type { RestMode } from './rest';
import type { CampaignData, Place } from './schema';

type RestData = Pick<CampaignData, 'entities'>;

/** Die Wörter, nach denen ein Ort wie eine Unterkunft klingt (Kategorie, eigenes Wort, Name). */
const LODGING =
  /(gasthaus|gasthof|gasthäuser|taverne|herberge|wirtshaus|schenke|schänke|kneipe|unterkunft|\binn\b|hostel|hotel|pension|rasthaus|rasthof|rasthütte|karawanserei)/i;

/**
 * Ist an diesem Ort eine Lange Rast möglich? Die eigene Angabe, sonst bei einem Raum oder einer
 * Etage die des Hauses darüber; sonst nein.
 */
export function safeRestAt(data: RestData, placeId: string | null | undefined): boolean {
  const seen = new Set<string>();
  let current = placeId ? data.entities[placeId] : undefined;
  while (current?.kind === 'place' && !seen.has(current.id)) {
    seen.add(current.id);
    if (current.place.safeRest !== null) return current.place.safeRest;
    if (!current.place.room || !current.place.parentId) return false;
    current = data.entities[current.place.parentId];
  }
  return false;
}

/** Von wo die Angabe kommt, wenn der Ort selbst keine hat: das Haus, in dem der Raum liegt. */
export function safeRestFrom(data: RestData, place: Place): Place | null {
  if (place.place.safeRest !== null || !place.place.room) return null;
  const seen = new Set<string>([place.id]);
  let current = place.place.parentId ? data.entities[place.place.parentId] : undefined;
  while (current?.kind === 'place' && !seen.has(current.id)) {
    seen.add(current.id);
    if (current.place.safeRest !== null) return current;
    if (!current.place.room || !current.place.parentId) return null;
    current = data.entities[current.place.parentId];
  }
  return null;
}

/** Klingt dieser Ort nach einer Unterkunft (Gasthaus, Taverne, Herberge …)? */
export function soundsLikeLodging(data: Pick<CampaignData, 'campaign'>, place: Place): boolean {
  const own = ownKindOf(data, place)?.name ?? '';
  return [place.place.category, own, place.name].some((word) => LODGING.test(word));
}

/**
 * Der Vorschlag „Hier ist eine Lange Rast möglich“: nur, wenn der Ort wie eine Unterkunft klingt,
 * noch nichts festgelegt ist (auch nicht über das Haus) und der Vorschlag nicht weggeklickt wurde.
 */
export function lodgingSuggested(
  data: Pick<CampaignData, 'entities' | 'campaign' | 'state'>,
  place: Place,
): boolean {
  if (place.place.safeRest !== null || safeRestFrom(data, place)) return false;
  if (isDismissed(data, SUGGESTION.lodging(place.id))) return false;
  return soundsLikeLodging(data, place);
}

/**
 * Wo die Gruppe rastet: ihr Ort – auf einer Reise nur, wenn sie gerade an einem Ort steht (am
 * Beginn eines Abschnitts); mitten auf dem Weg ist sie nirgends.
 */
export function restSpot(
  data: Pick<CampaignData, 'entities' | 'journeys' | 'state'>,
): string | null {
  const journey = journeyUnderway(data);
  if (journey && journey.progress.minutes > 0) return null;
  return data.state.placeId;
}

/** Ist dort, wo die Gruppe gerade rastet, eine Lange Rast möglich? */
export const partyCanLongRest = (data: Pick<CampaignData, 'entities' | 'journeys' | 'state'>) =>
  safeRestAt(data, restSpot(data));

/**
 * Welche Rast vorgewählt ist: an einem sicheren Ort die Lange Rast, sonst die Kurze Rast – nachts
 * (`night`, das Nachtlager unterwegs) als Lager über Nacht. Wählbar bleibt immer alles.
 */
export function defaultRestMode(
  data: Pick<CampaignData, 'entities' | 'journeys' | 'state'>,
  night = false,
): RestMode {
  if (partyCanLongRest(data)) return 'long';
  return night ? 'camp' : 'short';
}
