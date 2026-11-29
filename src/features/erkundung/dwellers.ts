/**
 * „Wer lebt in …?“ am Feld (Entwurf 28. 11., Fall l): wer in der Landschaft oder im Gebiet eines
 * Feldes lebt – mit Kästchen und „+ Wesen“, ohne die Seite zu wechseln. Geschrieben wird dorthin,
 * wo Wayfarer es liest:
 * - in einer **Landschaft** an `landscape.dwellerIds` (gelesen über `dwellersOf`, „Beleben“);
 * - in einem **Gebiet** (ein Ort, `hex.regionId`) als Zeile seiner Begegnungstabelle mit genau dem
 *   Namen des Wesens (`saveRegionRows` hängt es über `creatureNamed` an) – so lesen es Bewohner unter
 *   der Erde (`caveDwellers`) und Begegnungen mit Bau (`lairOf`).
 *
 * Zur Wahl stehen nur Wesen, die schon etwas mit dem Feld zu tun haben (eingetragen, nennen die
 * Landschaft als Lebensraum, stehen in einer Tabelle, die hier gilt, hausen auf dieser Karte) –
 * Wayfarer erfindet niemanden; „+ Wesen“ nimmt jedes Wesen des Bestiariums oder legt ein
 * Platzhalter-Wesen nur mit Namen an (Entscheidung 3: „Werte fehlen noch“).
 */
import type { CampaignDb } from '../../data/db';
import { hasStatBlock } from '../../domain/creature';
import { natureOf } from '../../domain/nature';
import {
  createCreature,
  type Area,
  type CampaignData,
  type Creature,
  type Hex,
  type Landscape,
} from '../../domain/schema';
import { regionRows, regionTable, saveRegionRows, type RegionRow } from '../reise/actions';
import { lairsOnArea } from '../../domain/landscape';
import { fieldTables } from './travel';
import { creatureIsPluralOf, namesCreature } from './quickAdd';

/** Wo die Bewohner eines Feldes eingetragen werden: Landschaft vor Gebiet. */
export type DwellerHome =
  { type: 'landscape'; id: string; name: string } | { type: 'region'; id: string; name: string };

export function dwellerHome(
  data: Pick<CampaignData, 'entities'>,
  hex: Pick<Hex, 'landscapeId' | 'regionId'>,
): DwellerHome | null {
  const land = hex.landscapeId ? data.entities[hex.landscapeId] : undefined;
  if (land?.kind === 'landscape') return { type: 'landscape', id: land.id, name: land.name };
  const region = hex.regionId ? data.entities[hex.regionId] : undefined;
  if (region?.kind === 'place') return { type: 'region', id: region.id, name: region.name };
  return null;
}

/** Eine Zeile mit Kästchen. */
export interface DwellerRow {
  /** Was das Kästchen schaltet: ein Wesen des Bestiariums oder (in einer Landschaft) Tier/Spezies. */
  id: string;
  name: string;
  checked: boolean;
  /** Nicht hier abwählbar: Das Tier nennt die Landschaft selbst als Lebensraum. */
  fixed: boolean;
  /** Ein Platzhalter-Wesen ohne Werte – „Beleben“ setzt es erst mit Werten. */
  noStats: boolean;
  /** Woher die Zeile kommt, in Worten – leer bei Eingetragenem. */
  note: string;
}

const norm = (text: string) => text.trim().toLocaleLowerCase('de');

/** Die Wesen, die auf diesem Feld etwas zu suchen haben, ohne eingetragen zu sein. */
function nearby(data: CampaignData, area: Area, hex: Hex): Map<string, string> {
  const out = new Map<string, string>();
  for (const table of fieldTables(data, area, hex)?.tables ?? [])
    for (const row of table.entries)
      if (row.creatureId && data.creatures[row.creatureId] && !out.has(row.creatureId))
        out.set(row.creatureId, 'steht in einer Begegnungstabelle hier');
  for (const stock of lairsOnArea(data, area.id))
    for (const group of stock.groups)
      if (data.creatures[group.creatureId] && !out.has(group.creatureId))
        out.set(group.creatureId, 'haust auf dieser Karte');
  return out;
}

/**
 * Die Kästchen: erst, wer eingetragen ist (angekreuzt), dann wer die Landschaft als Lebensraum
 * nennt (angekreuzt, nicht abwählbar), dann wer hier sonst vorkommt (nicht angekreuzt). Nach Namen.
 */
export function dwellerRows(
  data: CampaignData,
  area: Area,
  hex: Hex,
  home: DwellerHome,
): DwellerRow[] {
  const listed: DwellerRow[] = [];
  const seen = new Set<string>();
  const stats = (id: string | null | undefined) => !id || hasStatBlock(data.creatures, id);
  const byName = (a: DwellerRow, b: DwellerRow) => a.name.localeCompare(b.name, 'de');
  if (home.type === 'landscape') {
    const land = data.entities[home.id] as Landscape | undefined;
    if (land?.kind !== 'landscape') return [];
    for (const id of land.landscape.dwellerIds) {
      const creature = data.creatures[id];
      const entity = data.entities[id];
      if (creature) {
        listed.push(row(id, creature.name, true, false, !stats(id), ''));
        seen.add(id);
      } else if (entity?.kind === 'animal') {
        listed.push(row(id, entity.name, true, false, !stats(entity.animal.creatureId), 'Tier'));
        if (entity.animal.creatureId) seen.add(entity.animal.creatureId);
      } else if (entity?.kind === 'species') {
        listed.push(row(id, entity.name, true, false, false, 'Spezies'));
        for (const c of Object.values(data.creatures)) if (c.speciesId === id) seen.add(c.id);
      }
    }
    const habitat: DwellerRow[] = [];
    for (const entity of Object.values(data.entities)) {
      if (
        entity.kind !== 'animal' ||
        seen.has(entity.id) ||
        land.landscape.dwellerIds.includes(entity.id)
      )
        continue;
      if (!natureOf(entity).habitat.some((word) => norm(word) === norm(land.name))) continue;
      habitat.push(
        row(
          entity.id,
          entity.name,
          true,
          true,
          !stats(entity.animal.creatureId),
          'nennt sie als Lebensraum',
        ),
      );
      if (entity.animal.creatureId) seen.add(entity.animal.creatureId);
    }
    listed.sort(byName);
    habitat.sort(byName);
    listed.push(...habitat);
  } else {
    for (const entry of regionRows(regionTable(data, home.id, 'encounter'))) {
      const creature = entry.creatureId ? data.creatures[entry.creatureId] : undefined;
      if (!creature || seen.has(creature.id)) continue;
      listed.push(row(creature.id, creature.name, true, false, !stats(creature.id), ''));
      seen.add(creature.id);
    }
    listed.sort(byName);
  }
  const others: DwellerRow[] = [];
  for (const [id, note] of nearby(data, area, hex)) {
    if (seen.has(id)) continue;
    others.push(row(id, data.creatures[id]!.name, false, false, !stats(id), note));
  }
  return [...listed, ...others.sort(byName)];
}

const row = (
  id: string,
  name: string,
  checked: boolean,
  fixed: boolean,
  noStats: boolean,
  note: string,
): DwellerRow => ({ id, name, checked, fixed, noStats, note });

/** Die Liste einer Landschaft mit oder ohne `id` – Reihenfolge bleibt, nie doppelt. */
export function withDwellerId(ids: readonly string[], id: string, on: boolean): string[] {
  if (on) return ids.includes(id) ? [...ids] : [...ids, id];
  return ids.filter((entry) => entry !== id);
}

/**
 * Die Zeilen der Begegnungstabelle eines Gebiets mit oder ohne das Wesen: dazu als eine Zeile
 * „gelegentlich“ mit genau seinem Namen, weg nimmt jede Zeile, die an ihm hängt.
 */
export function withDwellerRow(
  rows: readonly RegionRow[],
  creature: Pick<Creature, 'id' | 'name'>,
  on: boolean,
): RegionRow[] {
  const hangs = (entry: RegionRow) => entry.creatureId === creature.id;
  if (!on) return rows.filter((entry) => !hangs(entry));
  if (rows.some(hangs)) return [...rows];
  return [...rows, { text: creature.name, creatureId: creature.id, weight: 2, when: null }];
}

/**
 * Kreuzt ein Wesen (in einer Landschaft auch Tier oder Spezies) an oder ab. Mit Rückgängig; null,
 * wenn sich nichts ändert.
 */
export function setDweller(
  db: CampaignDb,
  home: DwellerHome,
  id: string,
  on: boolean,
): (() => void) | null {
  const data = db.getSnapshot();
  if (home.type === 'landscape') {
    const land = data.entities[home.id];
    if (land?.kind !== 'landscape') return null;
    const before = land.landscape.dwellerIds;
    const after = withDwellerId(before, id, on);
    if (after.length === before.length && after.every((entry, i) => entry === before[i]))
      return null;
    db.put('entities', { ...land, landscape: { ...land.landscape, dwellerIds: after } });
    return () => {
      const now = db.getSnapshot().entities[home.id];
      if (now?.kind === 'landscape')
        db.put('entities', {
          ...now,
          landscape: {
            ...now.landscape,
            dwellerIds: withDwellerId(now.landscape.dwellerIds, id, !on),
          },
        });
    };
  }
  const creature = data.creatures[id];
  if (!creature) return null;
  const table = regionTable(data, home.id, 'encounter');
  const rows = regionRows(table);
  const next = withDwellerRow(rows, creature, on);
  if (next.length === rows.length) return null;
  return saveRegionRows(db, home.id, 'encounter', next, table?.dc ?? null);
}

/**
 * „+ Wesen“: das Wesen des Bestiariums, das so heißt (auch in der Mehrzahl), sonst ein neues
 * Platzhalter-Wesen nur mit Namen – und gleich angekreuzt. Mit Rückgängig (ein neues Wesen geht
 * dabei wieder); null ohne Namen oder wenn es schon dabei ist.
 */
export function addDwellerByName(
  db: CampaignDb,
  home: DwellerHome,
  name: string,
): { name: string; created: boolean; undo: () => void } | null {
  const word = name.replace(/\s+/g, ' ').trim();
  if (!word) return null;
  const data = db.getSnapshot();
  const found = creatureByName(data, word);
  return db.batch(() => {
    const creature = found ?? db.put('creatures', createCreature({ name: word }));
    const undo = setDweller(db, home, creature.id, true);
    if (!undo) {
      if (!found) db.remove('creatures', creature.id);
      return null;
    }
    return {
      name: creature.name,
      created: !found,
      undo: () =>
        db.batch(() => {
          undo();
          if (!found && db.getSnapshot().creatures[creature.id])
            db.remove('creatures', creature.id);
        }),
    };
  });
}

/**
 * Das Wesen, das genau so heißt oder dessen Mehrzahl das Wort ist – sonst eines, das in der
 * Mehrzahl des Wortes dasteht („Wölfe“ für „Wolf“); bei mehreren das erste.
 */
export function creatureByName(
  data: Pick<CampaignData, 'creatures'>,
  word: string,
): Creature | null {
  const all = Object.values(data.creatures).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return (
    all.find((creature) => norm(creature.name) === norm(word)) ??
    all.find((creature) => namesCreature(creature, word)) ??
    all.find((creature) => creatureIsPluralOf(creature, word)) ??
    null
  );
}
