/**
 * Wo ein Ort der Welt auf den Hexkarten steht – gelesen, nie gespeichert. Gespeichert ist nur, was
 * am Feld steht: `hex.placeId` (der Ort steht auf dem Feld) und `hex.regionId` (das Feld gehört zur
 * Gegend). Die Seite eines Ortes, eines Dungeons und eines Baus fragt hier, wohin der Sprung führt.
 *
 * Reine Rechnung.
 */
import type { CampaignData, Dungeon, Place } from './schema';

/**
 * Die Dungeons, die ein Ort sind (`dungeon.placeId`), nach Namen. Feld und Dungeon hängen nur über
 * den Ort zusammen: Das Feld trägt `hex.placeId`, der Dungeon `placeId`.
 */
export function dungeonsOfPlace(
  data: Pick<CampaignData, 'dungeons'>,
  placeId: string | null,
): Dungeon[] {
  if (!placeId) return [];
  return Object.values(data.dungeons)
    .filter((dungeon) => dungeon.placeId === placeId)
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

export interface HexSpot {
  areaId: string;
  areaName: string;
  /** Das Feld des Ortes – bei einer Gegend das erste ihrer Felder (oberste Ebene, oben links). */
  at: { q: number; r: number; level: number };
  /** `place`: Der Ort steht auf dem Feld. `region`: Felder gehören zu ihm als Gegend. */
  as: 'place' | 'region';
  /** Wie viele Felder es sind (bei `place` eins je Feld). */
  cells: number;
}

/**
 * Die Felder eines Ortes auf allen Hexkarten: je Feld, auf dem er steht, ein Eintrag; als Gegend
 * je Karte einer mit der Zahl ihrer Felder. Nach dem Namen der Karte, das Feld vor der Gegend.
 */
export function hexSpotsOf(data: Pick<CampaignData, 'areas'>, placeId: string): HexSpot[] {
  const out: HexSpot[] = [];
  for (const area of Object.values(data.areas)) {
    let region: HexSpot | null = null;
    for (const hex of area.hexes) {
      const at = { q: hex.q, r: hex.r, level: hex.level };
      if (hex.placeId === placeId)
        out.push({ areaId: area.id, areaName: area.name, at, as: 'place', cells: 1 });
      if (hex.regionId !== placeId) continue;
      if (!region) {
        region = { areaId: area.id, areaName: area.name, at, as: 'region', cells: 0 };
        out.push(region);
      }
      region.cells++;
      const first = region.at;
      if (
        at.level < first.level ||
        (at.level === first.level && (at.r < first.r || (at.r === first.r && at.q < first.q)))
      )
        region.at = at;
    }
  }
  return out.sort(
    (a, b) =>
      a.areaName.localeCompare(b.areaName, 'de') ||
      a.areaId.localeCompare(b.areaId) ||
      (a.as === b.as ? 0 : a.as === 'place' ? -1 : 1),
  );
}

/** Der Ort selbst und die Orte darüber, von innen nach außen (nie im Kreis). */
function placeAndAbove(data: Pick<CampaignData, 'entities'>, placeId: string): Place[] {
  const out: Place[] = [];
  const seen = new Set<string>();
  let current = data.entities[placeId];
  while (current?.kind === 'place' && !seen.has(current.id)) {
    out.push(current);
    seen.add(current.id);
    current = current.place.parentId ? data.entities[current.place.parentId] : undefined;
  }
  return out;
}

export interface TableHexSpot {
  spot: HexSpot;
  /** Der Ort, dessen Feld es ist – der Ort der Gruppe oder der nächste darüber. */
  placeId: string;
  /** Ist es das Feld des Ortes selbst (nicht eines Ortes darüber)? */
  own: boolean;
}

/**
 * Wohin „Hexkarte“ am Spieltisch springt: zum Feld des Ortes der Gruppe, sonst zum Feld des
 * nächsten Ortes darüber, der auf einer Hexkarte steht. Je Ort zählt das Feld, auf dem er steht,
 * vor seinem Gebiet; bei mehreren Karten die erste nach Namen. Ohne Treffer null.
 */
export function tableHexSpot(
  data: Pick<CampaignData, 'areas' | 'entities'>,
  placeId: string | null,
): TableHexSpot | null {
  if (!placeId) return null;
  for (const place of placeAndAbove(data, placeId)) {
    const spots = hexSpotsOf(data, place.id);
    const spot = spots.find((s) => s.as === 'place') ?? spots[0];
    if (spot) return { spot, placeId: place.id, own: place.id === placeId };
  }
  return null;
}

/**
 * Die Dungeons zum Ort der Gruppe am Spieltisch: die des Ortes selbst; steht die Gruppe in einem
 * Raum oder auf einer Etage (`place.room`), die des nächsten Ortes darüber, der welche hat – das
 * Haus oder die Festung, zu der der Raum gehört. Über einen gewöhnlichen Ort hinaus wird nicht
 * gesucht: Der Dungeon einer Stadt gehört nicht an jede Schänke darin.
 */
export function tableDungeons(
  data: Pick<CampaignData, 'dungeons' | 'entities'>,
  placeId: string | null,
): Dungeon[] {
  if (!placeId) return [];
  for (const place of placeAndAbove(data, placeId)) {
    const found = dungeonsOfPlace(data, place.id);
    if (found.length) return found;
    if (!place.place.room) break;
  }
  return [];
}

/** „Grenzland · Feld“ oder „Gebiet auf Grenzland (12 Felder)“. */
export function hexSpotLine(spot: HexSpot): string {
  if (spot.as === 'place') return `${spot.areaName} · Feld`;
  return `Gebiet auf ${spot.areaName} (${spot.cells} ${spot.cells === 1 ? 'Feld' : 'Felder'})`;
}
