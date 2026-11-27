/**
 * Eine Stellung der Gruppe: Der Ort der Gruppe (`state.placeId`) und ihre Figur auf der Hexkarte
 * (`area.party`) sagen dasselbe. Wechselt die Gruppe den Ort und liegt das Ziel auf der Hexkarte,
 * auf der sie gerade steht, zieht die Figur still mit (ohne Zeit) – `followOnMap`, angewandt in
 * `moveParty` und `undoMove`. Umgekehrt kommt die Gruppe an, wenn sie auf der Hexkarte ein Feld
 * mit Ort betritt (`travelTo` in `features/erkundung/actions.ts`).
 */
import { markSighted } from './afar';
import { sameHex } from './hex';
import { partyBetween } from './journey';
import type { Area, CampaignData } from './schema';

type MapData = Pick<CampaignData, 'journeys' | 'areas' | 'entities' | 'state' | 'chronicle'>;

/** Wann die Gruppe auf einer Karte zuletzt einen Schritt getan hat (für die Reihenfolge). */
const lastStepAt = (area: Area) =>
  area.party?.legs[area.party.legs.length - 1]?.at ?? Number.NEGATIVE_INFINITY;

/**
 * Die Hexkarte, auf der die Gruppe gerade steht: die einer laufenden Reise oder die, auf der sie
 * zwischen zwei Orten unterwegs ist (`partyBetween`); sonst die Karte, auf der ihre Figur auf dem
 * Feld ihres Ortes steht (bei mehreren die mit dem jüngsten Schritt). null = auf keiner.
 */
export function partyArea(data: MapData): Area | null {
  const between = partyBetween(data);
  const walking = between?.areaId ? data.areas[between.areaId] : undefined;
  if (walking?.party) return walking;
  const here = data.state.placeId;
  if (!here) return null;
  return (
    Object.values(data.areas)
      .filter((area) =>
        area.hexes.some((hex) => hex.placeId === here && !!area.party && sameHex(hex, area.party)),
      )
      .sort((a, b) => lastStepAt(b) - lastStepAt(a) || b.updated.localeCompare(a.updated))[0] ??
    null
  );
}

/**
 * Die Figur auf das Feld eines Ortes stellen: Stellung und Ebene wechseln, das Feld gilt als
 * entdeckt; Spur, Tempo, Reisezeit und Schritte (Gewaltmarsch) bleiben. Ohne Zeit. null = der Ort
 * liegt nicht auf der Karte, die Gruppe steht nicht darauf oder schon auf seinem Feld.
 */
export function followOnMap(
  area: Pick<Area, 'hexes' | 'party'>,
  placeId: string | null,
): Pick<Area, 'hexes' | 'party'> | null {
  const party = area.party;
  if (!party || !placeId) return null;
  const level = party.level ?? 0;
  const fields = area.hexes.filter((hex) => hex.placeId === placeId);
  const target = fields.find((hex) => hex.level === level) ?? fields[0];
  if (!target || sameHex(target, party)) return null;
  return {
    hexes: markSighted(
      area.hexes.map((hex) =>
        hex === target && !hex.discovered ? { ...hex, discovered: true } : hex,
      ),
      [target],
    ),
    party: { ...party, q: target.q, r: target.r, level: target.level },
  };
}
