/**
 * Die Hexkarte lesbar machen (Bauplan Schritt 3, `docs/HEXKARTE-BELEBEN.md`): Namen der Gebiete in
 * der Mitte ihrer Fläche (`regionLabels`, wie `namedLines` für Wege und Flüsse), die Beschriftung
 * eines Baus („Wolf · 3“, `lairLabel`) und die ruhige Zeile unter der Karte für das Feld unter dem
 * Zeiger (`hoverText`) – sie ersetzt die Tooltips der Felder.
 *
 * Reine Funktionen, ohne React.
 */
import { hexKey, type HexCoord } from '../../domain/hex';
import { kindLabelOf } from '../../domain/hexKinds';
import { PASSAGE_LABEL, isRock } from '../../domain/passages';
import { isLairProposal } from '../../domain/stock';
import { liveLairsOnArea } from '../../domain/landscape';
import type { Area, CampaignData, Hex, Stock } from '../../domain/schema';
import { SOLID_ROCK, WIDE_CAVE_KINDS, kindKeyOf } from '../../domain/hexKinds';

/** Ein Gebiet auf einer Ebene der Karte: wo sein Name steht und welche Felder dazugehören. */
export interface RegionLabel {
  regionId: string;
  level: number;
  /** Das Feld des Gebiets, das der Mitte seiner Fläche am nächsten liegt – dort steht der Name. */
  at: Hex;
  hexes: Hex[];
}

/**
 * Die Gebiete (`hex.regionId`) der gezeigten Felder – je Gebiet und Ebene eins, der Name auf dem
 * Feld, das der Mitte am nächsten liegt (so steht er nie neben einer gebogenen Fläche im Leeren).
 * Größere Gebiete zuerst.
 */
export function regionLabels(hexes: readonly Hex[]): RegionLabel[] {
  const groups = new Map<string, Hex[]>();
  for (const hex of hexes) {
    if (!hex.regionId) continue;
    const key = `${hex.regionId}:${hex.level}`;
    const list = groups.get(key);
    if (list) list.push(hex);
    else groups.set(key, [hex]);
  }
  const out: RegionLabel[] = [];
  for (const list of groups.values()) {
    const cq = list.reduce((sum, hex) => sum + hex.q, 0) / list.length;
    const cr = list.reduce((sum, hex) => sum + hex.r, 0) / list.length;
    let at = list[0]!;
    let best = Infinity;
    for (const hex of list) {
      const dq = hex.q - cq;
      const dr = hex.r - cr;
      // Abstand im Hexraster (axial): q² + r² + q·r.
      const far = dq * dq + dr * dr + dq * dr;
      if (far < best - 1e-9) {
        best = far;
        at = hex;
      }
    }
    out.push({ regionId: list[0]!.regionId!, level: list[0]!.level, at, hexes: list });
  }
  return out.sort((a, b) => b.hexes.length - a.hexes.length || a.regionId.localeCompare(b.regionId));
}

/** Alle Felder eines Gebiets auf der Karte (jede Ebene) – zum Wählen mit einem Klick. */
export function regionCoords(hexes: readonly Hex[], regionId: string): HexCoord[] {
  return hexes
    .filter((hex) => hex.regionId === regionId)
    .map(({ q, r, level }) => ({ q, r, level }));
}

/** Die Gebiete der Karte nach Größe, mit Zahl der Felder – für „Gebiete auf dieser Karte“. */
export function regionsOnMap(hexes: readonly Hex[]): { regionId: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const hex of hexes) if (hex.regionId) counts.set(hex.regionId, (counts.get(hex.regionId) ?? 0) + 1);
  return [...counts.entries()]
    .map(([regionId, count]) => ({ regionId, count }))
    .sort((a, b) => b.count - a.count || a.regionId.localeCompare(b.regionId));
}

/** Wer in einem Bau noch lebt, je Wesen: „Wolf 3“. */
function lairGroups(data: Pick<CampaignData, 'creatures'>, stock: Stock, join: string): string[] {
  return stock.groups
    .map((group) => ({
      name: data.creatures[group.creatureId]?.name ?? 'Wesen',
      left: Math.max(0, group.count - group.lost),
    }))
    .map((entry) => `${entry.name}${join}${entry.left}`);
}

/**
 * Die Beschriftung der Baue eines Feldes auf der Karte: „Wolf · 3“, mehrere Wesen mit Komma. Ohne
 * Wesen der Name des Bestands.
 */
export function lairLabel(data: Pick<CampaignData, 'creatures'>, stocks: readonly Stock[]): string {
  const parts = stocks.flatMap((stock) => {
    const groups = lairGroups(data, stock, ' · ');
    return groups.length ? groups : [stock.name];
  });
  return parts.join(', ');
}

/** Wohin von einem Feld unter der Erde Gänge führen, in Worten. */
export function exitWords(hex: Hex): string {
  const exits = hex.exits ?? [];
  const sides = exits.filter((exit) => exit.dir < 6).length;
  const kinds = [...new Set(exits.map((exit) => exit.kind).filter((k) => k !== 'open'))].map(
    (kind) => PASSAGE_LABEL[kind],
  );
  return [
    `${sides} ${sides === 1 ? 'Ausgang' : 'Ausgänge'}`,
    exits.some((exit) => exit.dir === 6) && 'Schacht hinauf',
    exits.some((exit) => exit.dir === 7) && 'Schacht hinab',
    ...kinds,
  ]
    .filter(Boolean)
    .join(', ');
}

/** Ein langer Text für die Zeile: höchstens etwa 80 Zeichen. */
function shortened(text: string, max = 80): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()} …` : line;
}

/** Fels unter der Erde, durch den nichts führt (wie `isSolid` in `HexLayers`). */
function solid(hex: Hex): boolean {
  if (!(hex.exits !== null || hex.terrain === 'underdark')) return false;
  const kind = kindKeyOf(hex);
  if (kind === SOLID_ROCK) return true;
  return isRock(hex) && !(kind && WIDE_CAVE_KINDS.has(kind));
}

/**
 * Die ruhige Zeile unter der Karte für ein Feld: Gelände (oder Landschaft), Gebiet, Ort,
 * Besonderheit, Baue, dann Seltenes – „Wald · Grauforst · Köhlerlager (Vorschlag) · Wolf 3“.
 * Beim Vorbereiten (`prep`) stehen Vorschläge mit „(Vorschlag)“ dabei; beim Spielen zählen sie nie.
 */
export function hoverText(
  data: Pick<CampaignData, 'entities' | 'creatures' | 'stocks'>,
  area: Pick<Area, 'id'>,
  hex: Hex,
  prep: boolean,
): string {
  const name = (id: string | null | undefined) => (id ? data.entities[id]?.name : undefined);
  const proposal = prep ? hex.proposal : null;
  const proposed = (text: string | undefined) => (text?.trim() ? `${shortened(text)} (Vorschlag)` : '');
  const key = hexKey(hex);
  const lairs = liveLairsOnArea(data, area.id).filter(
    (stock) =>
      hexKey({ q: stock.at!.q, r: stock.at!.r, level: stock.at!.level }) === key &&
      (prep || !isLairProposal(stock)),
  );
  const lairWords = lairs.flatMap((stock) => {
    const groups = lairGroups(data, stock, ' ');
    const words = groups.length ? groups : [stock.name];
    return isLairProposal(stock) ? words.map((word) => `${word} (Vorschlag)`) : words;
  });
  return [
    solid(hex) ? 'Fels' : name(hex.landscapeId) || kindLabelOf(hex),
    name(hex.regionId),
    name(hex.placeId),
    hex.feature.trim() ? shortened(hex.feature) : proposed(proposal?.feature),
    ...lairWords,
    hex.exits !== null && !isRock(hex) && exitWords(hex),
    hex.river && (hex.river === 'Fluss' ? 'ein Fluss' : `Fluss ${hex.river}`),
    hex.afar.trim()
      ? `von fern: ${shortened(hex.afar)}${hex.sighted && !hex.discovered ? ' (gesehen)' : ''}`
      : proposal?.afar.trim() && `von fern: ${proposed(proposal.afar)}`,
    hex.hidden.trim()
      ? `verborgen: ${shortened(hex.hidden)}`
      : proposal?.hidden.trim() && `verborgen: ${proposed(proposal.hidden)}`,
    hex.prepared.trim() && `wartet: ${shortened(hex.prepared)}`,
    hex.note.trim() && `Notiz: ${shortened(hex.note)}`,
    hex.searched && 'durchsucht',
    !prep && !hex.discovered && 'noch nicht entdeckt',
  ]
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join(' · ');
}

/** Die Zeile über einem leeren Platz am Rand. */
export const SLOT_HOVER = 'Noch kein Feld der Karte – ein Klick fügt es an, der Gelände-Pinsel malt darauf';
