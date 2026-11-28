/**
 * Landschaften (Wunsch des Spielleiters, 17. 11. 2026: „Unsere Gelände funktionieren ähnlich wie
 * Minecrafts Biome“): Eine Landschaft ist ein Eintrag der Welt („Nebelwald“, „Schwarzmoor“), den
 * man auf Hexkarten malt. Sie sagt, welches Grundgelände für die Regeln zählt (`base`), wie sie
 * aussieht (`look`, eine Geländeart) und wer dort lebt (`dwellersOf`). „Beleben“ setzt nach festen
 * Regeln die Baue ihrer Bewohner auf die Felder (`lairPlan`) – so viele, wie ihre Reviere Platz
 * haben. Erzeugt wird nur Beiwerk: wo ein Bau liegt, nie wer dort eine Geschichte hat.
 *
 * Reine Rechnung.
 */
import { creatureChain, habitatsOf, hasStatBlock, resolveCreature } from './creature';
import { hexDistance, hexKey, sameHex, type HexCoord } from './hex';
import { hexKind, HEX_KINDS } from './hexKinds';
import { tablesAt } from './journey';
import { natureOf } from './nature';
import { isRock } from './passages';
import { rngOf, seedOf, type Rng } from './random';
import { rollAppearing } from './roaming';
import type { Area, CampaignData, Hex, Landscape, RollTable, Stock } from './schema';
import { isLairProposal } from './stock';

/** Ein Revier, wenn das Wesen keins nennt: groß genug, dass ein Wald nicht voller Baue ist. */
export const DEFAULT_TERRITORY_KM2 = 1000;

/** Fläche eines Feldes in km² – `hexKm` ist der Abstand zweier gegenüberliegender Seiten. */
export const hexAreaKm2 = (hexKm: number): number => (Math.sqrt(3) / 2) * hexKm * hexKm;

/** Alle Landschaften, nach Namen. */
export function landscapesOf(data: Pick<CampaignData, 'entities'>): Landscape[] {
  return Object.values(data.entities)
    .filter((entity): entity is Landscape => entity.kind === 'landscape')
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

const norm = (text: string) => text.trim().toLocaleLowerCase('de');

/**
 * Wie eine Landschaft aussieht: ihre eigene Geländeart, sonst die Geländeart gleichen Namens
 * („Moor“ sieht aus wie Moor), sonst ihr Grundgelände.
 */
export function landscapeLook(landscape: Landscape): string {
  const own = hexKind(landscape.landscape.look);
  if (own) return own.key;
  const named = HEX_KINDS.find((kind) => norm(kind.label) === norm(landscape.name));
  return named?.key ?? landscape.landscape.base;
}

/** Was ein Pinsel mit dieser Landschaft an einem Feld setzt. */
export function paintOfLandscape(
  landscape: Landscape,
): Pick<Hex, 'terrain' | 'kind' | 'landscapeId'> {
  const look = hexKind(landscapeLook(landscape));
  // Die Geländeart zählt nur, wenn sie zum Grundgelände der Landschaft passt.
  const kind =
    look && look.base === landscape.landscape.base && look.key !== look.base ? look.key : null;
  return { terrain: landscape.landscape.base, kind, landscapeId: landscape.id };
}

/**
 * Die Landschaft gleichen Namens wie eine Geländeart – sie tritt in der Palette an deren Stelle
 * (Entscheidung 17. 11.: „Die 46 Arten bleiben die Palette; eine Landschaft gleichen Namens
 * übernimmt“).
 */
export function landscapeOfKind(
  data: Pick<CampaignData, 'entities'>,
  kindKey: string,
): Landscape | undefined {
  const kind = hexKind(kindKey);
  if (!kind) return undefined;
  return landscapesOf(data).find((landscape) => norm(landscape.name) === norm(kind.label));
}

/** Wie ein Feld heißt: die Landschaft, wenn eine darauf gemalt ist – sonst undefined. */
export function landscapeOfHex(
  data: Pick<CampaignData, 'entities'>,
  hex: Pick<Hex, 'landscapeId'>,
): Landscape | undefined {
  const entity = hex.landscapeId ? data.entities[hex.landscapeId] : undefined;
  return entity?.kind === 'landscape' ? entity : undefined;
}

export interface Dweller {
  /** Das Wesen des Bestiariums – „Beleben“ braucht seine Werte. */
  creatureId: string;
  name: string;
  /**
   * Woher Wayfarer es weiß: „steht an der Landschaft“, „Lebensraum des Tiers oder Wesens“ oder
   * „steht in einer Begegnungstabelle“ (Feld, Karte oder Gegend).
   */
  via: 'listed' | 'habitat' | 'table';
}

/**
 * Wer in einer Landschaft lebt – in beide Richtungen verknüpft: was an der Landschaft steht
 * (Wesen, Tier mit Kampfwerten, Spezies mit ihren Wesen) und Tiere, deren Lebensraum den Namen
 * der Landschaft nennt („Lebensraum: Nebelwald“). Nur, was Kampfwerte im Bestiarium hat.
 */
export function dwellersOf(data: CampaignData, landscapeId: string): Dweller[] {
  const landscape = data.entities[landscapeId];
  if (landscape?.kind !== 'landscape') return [];
  const out = new Map<string, Dweller>();
  const add = (creatureId: string | null | undefined, via: Dweller['via']) => {
    const creature = creatureId ? data.creatures[creatureId] : undefined;
    // Ein Platzhalter-Wesen ohne Werte lebt noch nirgends – „Beleben“ setzt es nicht.
    if (!creature || out.has(creature.id) || !hasStatBlock(data.creatures, creature.id)) return;
    out.set(creature.id, { creatureId: creature.id, name: creature.name, via });
  };
  for (const id of landscape.landscape.dwellerIds) {
    if (data.creatures[id]) add(id, 'listed');
    const entity = data.entities[id];
    if (entity?.kind === 'animal') add(entity.animal.creatureId, 'listed');
    if (entity?.kind === 'species')
      for (const creature of Object.values(data.creatures))
        if (creature.speciesId === entity.id) add(creature.id, 'listed');
  }
  const name = norm(landscape.name);
  for (const entity of Object.values(data.entities)) {
    if (entity.kind !== 'animal' || !entity.animal.creatureId) continue;
    if (natureOf(entity).habitat.some((word) => norm(word) === name))
      add(entity.animal.creatureId, 'habitat');
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Das Revier eines Wesens in km² – eigene Angabe vor geerbter, sonst die Vorgabe. */
export function territoryOf(data: Pick<CampaignData, 'creatures'>, creatureId: string): number {
  let km2: number | null = null;
  for (const link of creatureChain(data.creatures, creatureId))
    if (link.roaming.territoryKm2) km2 = link.roaming.territoryKm2;
  return km2 ?? DEFAULT_TERRITORY_KM2;
}


/** Ein Bau, den „Beleben“ (oder ein Vorschlag unter der Erde) setzen würde. */
export interface LairPlan {
  /** Die Landschaft, aus der er kommt – null unter der Erde (Tabellen und Lebensraum). */
  landscapeId: string | null;
  creatureId: string;
  name: string;
  at: HexCoord & { level: number };
  count: number;
}

/** Baue auf einer Karte: was schon liegt (eigene, erzeugte und vorgeschlagene). */
export function lairsOnArea(data: Pick<CampaignData, 'stocks'>, areaId: string): Stock[] {
  return Object.values(data.stocks).filter((stock) => stock.at?.areaId === areaId);
}

/**
 * Ein vorgeschlagener Bau, dessen Wesen es im Bestiarium nicht mehr gibt: Er zählt nirgends mit –
 * weder als Vorschlag noch als besetztes Feld – und „Karte füllen“ räumt ihn weg. Angenommene
 * Bestände bleiben, wie sie sind.
 */
export function isOrphanProposal(
  data: Pick<CampaignData, 'creatures'>,
  stock: Pick<Stock, 'proposed' | 'groups'>,
): boolean {
  return (
    isLairProposal(stock) &&
    stock.groups.length > 0 &&
    stock.groups.every((group) => !data.creatures[group.creatureId])
  );
}

/** Die Baue einer Karte, die zählen: alle außer vorgeschlagenen ohne Wesen (`isOrphanProposal`). */
export function liveLairsOnArea(
  data: Pick<CampaignData, 'stocks' | 'creatures'>,
  areaId: string,
): Stock[] {
  return lairsOnArea(data, areaId).filter((stock) => !isOrphanProposal(data, stock));
}

/**
 * Baue einer Karte, die nicht mehr passen: deren Feld fehlt oder Fels ist (nach Neu würfeln, Fels
 * malen, Feld wegnehmen). `stale` sind Vorschläge – dazu solche ohne Wesen –, die Wayfarer
 * wegräumen darf; `stranded` sind angenommene, die nur gemeldet werden: Sie gehören dem
 * Spielleiter.
 */
export function strandedLairs(
  data: Pick<CampaignData, 'stocks' | 'creatures'>,
  area: Pick<Area, 'id' | 'hexes'>,
): { stale: Stock[]; stranded: Stock[] } {
  const stale: Stock[] = [];
  const stranded: Stock[] = [];
  for (const stock of lairsOnArea(data, area.id)) {
    const hex = area.hexes.find((entry) => sameHex(entry, stock.at!));
    const lost = !hex || isRock(hex);
    if (isLairProposal(stock)) {
      if (lost || isOrphanProposal(data, stock)) stale.push(stock);
    } else if (lost) stranded.push(stock);
  }
  return { stale, stranded };
}

/** Wie viele an einem Bau hausen: „wie viele man trifft“ aus dem Bestiarium, sonst einer. */
function appearingCount(data: Pick<CampaignData, 'creatures'>, creatureId: string, rng: Rng) {
  const appearing = creatureChain(data.creatures, creatureId)
    .map((link) => link.roaming.appearing.trim())
    .filter(Boolean)
    .pop();
  return (appearing && rollAppearing(appearing, (sides) => rng.int(1, sides))) || 1;
}

interface LairJob {
  landscapeId: string | null;
  dweller: Dweller;
  /** Felder, auf die ein Bau kommen darf. */
  cells: Hex[];
  /** Wie viele Baue dieses Bewohners es insgesamt sein sollen. */
  wanted: number;
  /** Baue dieses Bewohners, die schon liegen und mitzählen. */
  taken: HexCoord[];
  rng: Rng;
}

/**
 * Die gemeinsame Rechnung von „Beleben“ und den Bewohnern unter der Erde: setzt die fehlenden Baue
 * eines Bewohners auf seine Felder – in fester Reihenfolge, nie auf ein schon besetztes Feld, so
 * weit auseinander, wie sein Revier reicht (der Halbmesser in Feldern, je Ebene). `limit` begrenzt,
 * wie viele Pläne es insgesamt werden.
 */
function planLairs(
  data: CampaignData,
  area: Area,
  job: LairJob,
  existing: readonly Stock[],
  plans: LairPlan[],
  limit = Number.POSITIVE_INFINITY,
): void {
  const fieldKm2 = hexAreaKm2(area.hexKm);
  const territory = territoryOf(data, job.dweller.creatureId);
  const taken = [...job.taken];
  let wanted = job.wanted - taken.length;
  if (wanted <= 0) return;
  const apart = Math.max(1, Math.round(Math.sqrt(territory / fieldKm2 / Math.PI)));
  const order = job.cells
    .map((cell) => ({ cell, at: job.rng.next() }))
    .sort((a, b) => a.at - b.at || hexKey(a.cell).localeCompare(hexKey(b.cell)))
    .map((entry) => entry.cell);
  const occupied = new Set(existing.map((stock) => hexKey(stock.at!)));
  for (const plan of plans) occupied.add(hexKey(plan.at));
  for (const cell of order) {
    if (wanted <= 0 || plans.length >= limit) break;
    if (occupied.has(hexKey(cell))) continue;
    if (taken.some((other) => (other.level ?? 0) === cell.level && hexDistance(other, cell) < apart))
      continue;
    plans.push({
      landscapeId: job.landscapeId,
      creatureId: job.dweller.creatureId,
      name: `Bau: ${job.dweller.name}`,
      at: { q: cell.q, r: cell.r, level: cell.level },
      count: appearingCount(data, job.dweller.creatureId, job.rng),
    });
    taken.push(cell);
    occupied.add(hexKey(cell));
    wanted--;
  }
}

/** Die Baue eines Wesens unter `stocks`, die auf einem der Felder liegen (Vergleich mit Ebene). */
const lairsOf = (stocks: readonly Stock[], creatureId: string, cells: readonly Hex[]) =>
  stocks
    .filter((stock) => stock.groups.some((group) => group.creatureId === creatureId))
    .map((stock) => stock.at!)
    .filter((at) => cells.some((cell) => sameHex(cell, at)));

/**
 * Was „Beleben“ auf einer Karte setzt: je Landschaft und Bewohner so viele Baue, wie Reviere auf
 * ihre Fläche passen (gerundet; ab einem Viertel Revier einer), auf Feldern dieser Landschaft ohne
 * Ort, so weit auseinander, wie ein Revier reicht. Fest: gleiche Karte → gleiche Baue. Baue, die
 * schon auf der Karte liegen, zählen mit – es kommen nur die fehlenden dazu.
 */
export function lairPlan(data: CampaignData, area: Area): LairPlan[] {
  const fieldKm2 = hexAreaKm2(area.hexKm);
  // Ein Vorschlag, dessen Wesen gelöscht ist, besetzt weder Feld noch Revier.
  const existing = liveLairsOnArea(data, area.id);
  const plans: LairPlan[] = [];
  const byLandscape = new Map<string, Hex[]>();
  for (const hex of area.hexes) {
    if (!hex.landscapeId || hex.placeId) continue;
    // Fels trägt keinen Bau; wo der Spielleiter Bewohner weggeklickt hat, schlägt Beleben keine vor.
    if (isRock(hex) || hex.declined?.includes('dweller')) continue;
    byLandscape.set(hex.landscapeId, [...(byLandscape.get(hex.landscapeId) ?? []), hex]);
  }
  for (const [landscapeId, cells] of byLandscape) {
    const painted = area.hexes.filter((hex) => hex.landscapeId === landscapeId).length;
    const km2 = painted * fieldKm2;
    for (const dweller of dwellersOf(data, landscapeId)) {
      const share = km2 / territoryOf(data, dweller.creatureId);
      let wanted = share >= 0.25 ? Math.max(1, Math.round(share)) : 0;
      wanted = Math.min(wanted, Math.ceil(cells.length / 2));
      planLairs(
        data,
        area,
        {
          landscapeId,
          dweller,
          cells,
          wanted,
          taken: lairsOf(existing, dweller.creatureId, cells),
          rng: rngOf(seedOf(area.id, 'beleben', landscapeId, dweller.creatureId)),
        },
        existing,
        plans,
      );
    }
  }
  return plans;
}

// ── Bewohner unter der Erde ────────────────────────────────────────────────

/**
 * Lebensräume, die unter der Erde liegen: „Unterreich“, „Höhlen“, „unterirdisch“, „unter der Erde“,
 * „Gewölbe“, „Tiefe(n)“ – am Anfang eines Wortes („Höhlensee“ ja, „Tiefebene“ nein).
 */
export const UNDERGROUND_HABITATS =
  /(?:^|[^\p{L}])(?:unterreich|höhle|unterirdisch|unter der erde|gewölbe|tiefen?(?!\p{L}))/iu;

/** Ein Lebensraum unter der Erde? */
export const livesBelow = (habitat: string): boolean => UNDERGROUND_HABITATS.test(habitat);

/** Wie dicht unten Bewohner hausen: leer, spärlich (ein Bau je Revier), belebt (das Doppelte). */
export type LairDensity = 'empty' | 'sparse' | 'busy';
export const LAIR_FACTOR: Record<LairDensity, number> = { empty: 0, sparse: 1, busy: 2 };

/** Die Begegnungstabellen eines Feldes, wie sie Bewohner liefern: Feld, sonst Karte, sonst Gegend. */
function tableSources(data: CampaignData, area: Area, hex: Hex): RollTable[][] {
  const byId = (ids: readonly string[]) =>
    ids.map((id) => data.tables[id]).filter((table): table is RollTable => !!table);
  return [
    byId(hex.tableIds),
    byId(area.tableIds),
    tablesAt(data, hex.regionId ?? null, 'encounter'),
  ];
}

/**
 * Wer auf einem Feld unter der Erde hausen kann – nur Wesen des Bestiariums, nichts erfunden:
 * Zuerst die Wesen aus den Begegnungstabellen (des Feldes, sonst der Karte, sonst der Gegend –
 * die erste, die Wesen nennt, gilt). Nennt keine eins, die Wesen, deren Lebensraum unter der Erde
 * liegt (`habitatsOf` am Werteblock, bei Tieren der Welt auch ihr Lebensraum) – ohne Einzelne:
 * Wer einen eigenen Namen hat, gehört dem Spielleiter.
 */
export function caveDwellers(data: CampaignData, area: Area, hex: Hex): Dweller[] {
  const sorted = (found: Map<string, Dweller>) =>
    [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  for (const tables of tableSources(data, area, hex)) {
    const found = new Map<string, Dweller>();
    for (const table of tables)
      for (const row of table.entries) {
        const creature = row.creatureId ? data.creatures[row.creatureId] : undefined;
        if (creature && !found.has(creature.id) && hasStatBlock(data.creatures, creature.id))
          found.set(creature.id, { creatureId: creature.id, name: creature.name, via: 'table' });
      }
    if (found.size) return sorted(found);
  }
  const found = new Map<string, Dweller>();
  for (const creature of Object.values(data.creatures)) {
    if (creature.kind === 'individual' || !hasStatBlock(data.creatures, creature.id)) continue;
    const resolved = resolveCreature(data.creatures, creature.id);
    if (resolved && habitatsOf(resolved.block).some(livesBelow))
      found.set(creature.id, { creatureId: creature.id, name: creature.name, via: 'habitat' });
  }
  for (const entity of Object.values(data.entities)) {
    if (entity.kind !== 'animal' || !entity.animal.creatureId) continue;
    const creature = data.creatures[entity.animal.creatureId];
    if (!creature || found.has(creature.id) || !hasStatBlock(data.creatures, creature.id)) continue;
    if (natureOf(entity).habitat.some(livesBelow))
      found.set(creature.id, { creatureId: creature.id, name: creature.name, via: 'habitat' });
  }
  return sorted(found);
}

/**
 * Ein Feld, auf das der Spielleiter von Hand einen Bau setzen kann – oben wie unten, auch auf ein
 * Feld mit Ort (ein Lager im Dorf). Nur Fels unter der Erde nicht: Dort erreicht ihn kein Gang.
 * (Strenger ist `caveLairSpot`, das nur für Vorschläge gilt.)
 */
export function handLairSpot(hex: Pick<Hex, 'exits'>): boolean {
  return !(hex.exits !== null && isRock(hex as Hex));
}

/**
 * Was ein Bau von Hand auf einem Feld bewirkt – nie ein zweiter Bau desselben Wesens auf demselben
 * Feld, damit niemand doppelt zählt: Liegt dort schon einer mit diesem Wesen, kommen die neuen
 * Bewohner dazu (`join`); ein Vorschlag gilt danach als angenommen und zählt die eingetragene Zahl.
 * Sonst entsteht ein neuer Bestand (`new`).
 */
export type HandLair =
  | { type: 'new' }
  | { type: 'join'; stock: Stock; groups: Stock['groups']; accepted: boolean };

export function handLairPlan(
  stocks: readonly Stock[],
  at: HexCoord,
  creatureId: string,
  count: number,
): HandLair {
  const wanted = Math.max(1, Math.round(count));
  const here = stocks.filter(
    (stock) =>
      !!stock.at &&
      sameHex(stock.at, at) &&
      stock.groups.some((group) => group.creatureId === creatureId),
  );
  // Ein angenommener Bau geht einem Vorschlag vor.
  const stock = here.find((entry) => !isLairProposal(entry)) ?? here[0];
  if (!stock) return { type: 'new' };
  const proposal = isLairProposal(stock);
  let done = false;
  const groups = stock.groups.map((group) => {
    if (done || group.creatureId !== creatureId) return group;
    done = true;
    // Ein Vorschlag nennt nur eine Zahl von Wayfarer – es gilt die des Spielleiters.
    return proposal
      ? { ...group, count: wanted, lost: 0 }
      : { ...group, count: group.count + wanted };
  });
  return { type: 'join', stock, groups, accepted: proposal };
}

/** Ein Feld unter der Erde, auf dem ein Bau liegen kann: offen (kein Fels) und ohne Ort. */
export function caveLairSpot(hex: Hex): boolean {
  const below = hex.exits !== null || hex.terrain === 'underdark';
  return below && !isRock(hex) && !hex.placeId;
}

/**
 * Wo unter der Erde Bewohner hausen könnten – als Pläne für Vorschläge. Mit `at` genau ein Bau auf
 * diesem Feld (ein Wesen, das dort hausen kann, gewählt nach `nonce`; auch wenn der Spielleiter dort
 * Bewohner schon einmal weggeklickt hat – er hat ausdrücklich gefragt). Sonst für die ganze Karte:
 * offene Felder ohne Ort und Bau, auf denen er Bewohner nicht weggeklickt hat; je Wesen so viele
 * Baue, wie Reviere auf seine Felder passen (spärlich), oder doppelt so viele (belebt), höchstens
 * auf jedem vierten offenen Feld. Fest: gleiche Karte und `nonce` → gleiche Baue. Was schon liegt
 * (auch als Vorschlag), zählt mit.
 */
export function cavePlan(
  data: CampaignData,
  area: Area,
  density: LairDensity,
  opts: { at?: HexCoord; nonce?: number } = {},
): LairPlan[] {
  const nonce = opts.nonce ?? 0;
  // Ein Vorschlag, dessen Wesen gelöscht ist, besetzt weder Feld noch Platz.
  const existing = liveLairsOnArea(data, area.id);
  const busy = new Set(existing.map((stock) => hexKey(stock.at!)));
  if (opts.at) {
    const at = opts.at;
    const hex = area.hexes.find((entry) => sameHex(entry, at));
    if (!hex || !caveLairSpot(hex) || busy.has(hexKey(hex))) return [];
    const dwellers = caveDwellers(data, area, hex);
    const rng = rngOf(seedOf(area.id, 'bewohner', hexKey(hex), nonce));
    const dweller = rng.pick(dwellers);
    if (!dweller) return [];
    return [
      {
        landscapeId: null,
        creatureId: dweller.creatureId,
        name: `Bau: ${dweller.name}`,
        at: { q: hex.q, r: hex.r, level: hex.level },
        count: appearingCount(data, dweller.creatureId, rng),
      },
    ];
  }
  const factor = LAIR_FACTOR[density];
  if (!factor) return [];
  const spots = area.hexes.filter(caveLairSpot);
  const limit = Math.max(0, Math.floor(spots.length / 4) - existing.length);
  if (!limit) return [];
  const open = spots.filter(
    (hex) => !busy.has(hexKey(hex)) && !(hex.declined ?? []).includes('dweller'),
  );
  const byCreature = new Map<string, { dweller: Dweller; cells: Hex[] }>();
  for (const hex of open)
    for (const dweller of caveDwellers(data, area, hex)) {
      const entry = byCreature.get(dweller.creatureId) ?? { dweller, cells: [] };
      entry.cells.push(hex);
      byCreature.set(dweller.creatureId, entry);
    }
  const fieldKm2 = hexAreaKm2(area.hexKm);
  const plans: LairPlan[] = [];
  const all = [...byCreature.values()].sort((a, b) =>
    a.dweller.name.localeCompare(b.dweller.name, 'de'),
  );
  for (const { dweller, cells } of all) {
    const share = ((cells.length * fieldKm2) / territoryOf(data, dweller.creatureId)) * factor;
    let wanted = share >= 0.25 ? Math.max(1, Math.round(share)) : 0;
    wanted = Math.min(wanted, Math.ceil(cells.length / 4));
    planLairs(
      data,
      area,
      {
        landscapeId: null,
        dweller,
        cells,
        wanted,
        taken: lairsOf(existing, dweller.creatureId, area.hexes),
        rng: rngOf(seedOf(area.id, 'bewohner', dweller.creatureId, nonce)),
      },
      existing,
      plans,
      limit,
    );
  }
  return plans;
}
