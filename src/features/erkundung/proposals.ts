/**
 * Vorschläge an einem Feld der Hexkarte – reine Funktionen.
 *
 * Was Wayfarer für ein Feld vorschlägt, liegt getrennt vom gültigen Text in `hex.proposal`
 * (Besonderheit, Witterung, von fern, verborgen). Kein Leser am Tisch sieht es – Witterung, Sicht
 * von fern, Durchsuchen und die Halte der Reise lesen nur `feature`, `sign`, `afar`, `hidden`.
 * Erst „Annehmen“ (`acceptPart`) schreibt den Vorschlag dorthin und macht das Feld zu einem von
 * Hand (`manual`), damit „Neu würfeln“ ihn behält. „ד (`declinePart`) merkt sich in
 * `hex.declined`, was weggeklickt ist – „Karte füllen“ schlägt es dort nicht wieder vor.
 *
 * Zwei Teile: die **Fundstelle** (`site`: was die Gruppe vorfindet und woran man es merkt) und das
 * **Verborgene** (`hidden`: was beim Durchsuchen auftaucht). Gewürfelt wird nur aus den
 * Würfeltabellen (`generatorTables`: eigene vor den Vorgaben), nach festen Regeln
 * (`rngOf(seedOf(…))`); der Anlass (`nonce`) kommt beim Klick aus `freshSeed()`, das Ergebnis wird
 * gespeichert und bleibt damit stabil.
 */
import { hexCenter, hexDistance, hexKey, hexNeighbors, type HexCoord } from '../../domain/hex';
import { SOLID_ROCK, kindKeyOf } from '../../domain/hexKinds';
import { liveLairsOnArea } from '../../domain/landscape';
import { isRock } from '../../domain/passages';
import { rngOf, seedOf } from '../../domain/random';
import { entryParts, hasEntryParts, pickFrom } from '../../domain/rollTable';
import type { Area, CampaignData, Hex, HexProposal, Stock } from '../../domain/schema';
import { isLairProposal } from '../../domain/stock';
import { isWideCave } from './dig';
import { DENSITY_SHARES, type Density } from './freeMap';
import { FEATURE_SHARE, SITE_SPACING, TRAVEL_SHARES } from './generate';
import { generatorTables } from './tables';

export type ProposalPart = 'site' | 'hidden';

/** Wie die Teile im Inspektor heißen. */
export const PART_LABEL: Record<ProposalPart, string> = {
  site: 'Fundstelle',
  hidden: 'Verborgenes',
};

const EMPTY: HexProposal = { feature: '', sign: '', afar: '', hidden: '' };

/** Steht für diesen Teil ein Vorschlag da? */
export function hasProposal(hex: Pick<Hex, 'proposal'>, part: ProposalPart): boolean {
  const p = hex.proposal;
  if (!p) return false;
  return part === 'site' ? !!(p.feature || p.sign || p.afar) : !!p.hidden;
}

/** Hat das Feld irgendeinen Vorschlag? */
export const hasAnyProposal = (hex: Pick<Hex, 'proposal'>): boolean =>
  hasProposal(hex, 'site') || hasProposal(hex, 'hidden');

/**
 * Steht für diesen Teil schon gültiger Text am Feld? Oben gehört die Witterung (`sign`) nicht zur
 * Fundstelle – sie ist eine eigene Zeile „Was man merkt“ und hält keinen Wurf auf.
 */
export function hasValid(
  hex: Pick<Hex, 'feature' | 'sign' | 'afar' | 'hidden'> & Partial<Pick<Hex, 'exits'>>,
  part: ProposalPart,
) {
  const sign = hex.exits === null ? '' : hex.sign;
  return part === 'site'
    ? !!(hex.feature.trim() || sign.trim() || hex.afar.trim())
    : !!hex.hidden.trim();
}

/** Der Vorschlag ohne diesen Teil – null, wenn nichts mehr übrig ist. */
function withoutPart(proposal: HexProposal | null | undefined, part: ProposalPart) {
  if (!proposal) return null;
  const next: HexProposal =
    part === 'site' ? { ...proposal, feature: '', sign: '', afar: '' } : { ...proposal, hidden: '' };
  return next.feature || next.sign || next.afar || next.hidden ? next : null;
}

const withoutDeclined = (declined: Hex['declined'], part: ProposalPart): Hex['declined'] => {
  const rest = (declined ?? []).filter((d) => d !== part);
  return rest.length ? rest : undefined;
};

/** Ein Feld mit geändertem `declined` – ohne leere Liste. */
function setDeclined(hex: Hex, declined: Hex['declined']): Hex {
  const { declined: _old, ...rest } = hex;
  return declined?.length ? { ...rest, declined } : rest;
}

/**
 * Nimmt einen Teil des Vorschlags an: Der Text steht danach in den gültigen Feldern (Fundstelle:
 * Besonderheit und Witterung bzw. von fern; Verborgenes: verborgen), das Feld gilt als von Hand
 * gemacht. Ohne Vorschlag bleibt das Feld, wie es ist.
 */
export function acceptPart(hex: Hex, part: ProposalPart): Hex {
  if (!hasProposal(hex, part)) return hex;
  const p = hex.proposal!;
  const written: Partial<Hex> =
    part === 'site'
      ? {
          feature: p.feature || hex.feature,
          sign: p.sign || hex.sign,
          afar: p.afar || hex.afar,
        }
      : { hidden: p.hidden || hex.hidden };
  return { ...hex, ...written, proposal: withoutPart(p, part), manual: true };
}

/** Nimmt alle Vorschläge des Feldes an. */
export const acceptAll = (hex: Hex): Hex => acceptPart(acceptPart(hex, 'site'), 'hidden');

/** Verwirft einen Teil: weg aus dem Vorschlag, gemerkt in `declined`. Gültiges bleibt unberührt. */
export function declinePart(hex: Hex, part: ProposalPart): Hex {
  const declined = [...new Set([...(hex.declined ?? []), part])];
  return setDeclined({ ...hex, proposal: withoutPart(hex.proposal, part) }, declined);
}

/** Verwirft alle Vorschläge des Feldes. */
export function declineAll(hex: Hex): Hex {
  let next = hex;
  for (const part of ['site', 'hidden'] as const)
    if (hasProposal(next, part)) next = declinePart(next, part);
  return next;
}

/** Zu welchem Teil ein Textfeld gehört. */
export function partOfField(field: string): ProposalPart | null {
  if (field === 'feature' || field === 'sign' || field === 'afar') return 'site';
  if (field === 'hidden') return 'hidden';
  return null;
}

/**
 * Schreibt der Spielleiter in ein Feld, gilt sein Text: Ein Vorschlag für denselben Teil fällt weg,
 * das Feld ist von Hand gemacht.
 */
export function writeField(
  hex: Hex,
  field: 'feature' | 'sign' | 'afar' | 'hidden' | 'prepared' | 'note' | 'river',
  text: string,
): Hex {
  // Oben ist die Witterung kein Teil der Fundstelle – ein Vorschlag dort bleibt stehen.
  const part = field === 'sign' && hex.exits === null ? null : partOfField(field);
  const next: Hex = { ...hex, [field]: text, manual: true };
  return part && text.trim() ? { ...next, proposal: withoutPart(hex.proposal, part) } : next;
}

/**
 * Schreibt, was die Gruppe an einem Feld vorfindet. Steht im Text „(von fern: …)“, „(von nebenan:
 * …)“ oder „(verborgen: …)“ wie in einer Würfeltabelle (`entryParts`), füllt er die Teile mit:
 * „Köhlerlager (von fern: Rauchsäule)“ schreibt „Köhlerlager“ und oben „von fern“, unter der Erde
 * „von nebenan“ (die Witterung). Ohne Klammern bleibt der Wortlaut, wie er ist (`writeField`).
 */
export function writeSiteText(hex: Hex, text: string): Hex {
  if (!hasEntryParts(text)) return writeField(hex, 'feature', text);
  const parts = entryParts(text);
  let next = writeField(hex, 'feature', parts.here);
  if (parts.afar) next = writeField(next, hex.exits === null ? 'afar' : 'sign', parts.afar);
  if (parts.hidden) next = writeField(next, 'hidden', parts.hidden);
  return next;
}

// ── Was ein Feld unter der Erde ist ────────────────────────────────────────

export type HexRole = 'cave' | 'junction' | 'deadend' | 'tunnel' | 'rock';

/**
 * Was ein Feld nach seiner Gestalt ist: Höhle (eine Art, die das Feld weit ausfüllt – auch eine
 * geschlossene), Fels (Massivfels oder ohne Ausgang), Sackgasse (ein Ausgang zur Seite), Kreuzung
 * (drei und mehr), sonst Gang. Felder ohne eigene Ausgänge (oben) gelten als Gang.
 */
export function roleOfHex(hex: Pick<Hex, 'exits' | 'kind' | 'terrain'>): HexRole {
  if (hex.exits !== null && kindKeyOf(hex) === SOLID_ROCK) return 'rock';
  if (isWideCave(hex)) return 'cave';
  if (isRock(hex)) return 'rock';
  if (hex.exits === null) return 'tunnel';
  const sides = hex.exits.filter((exit) => exit.dir < 6).length;
  if (sides === 1) return 'deadend';
  if (sides >= 3) return 'junction';
  return 'tunnel';
}

const exitsWord = (n: number) => (n === 1 ? 'einem Ausgang' : `${n} Ausgängen`);

/** In Worten, was das Feld ist: „Gang mit 2 Ausgängen“, „Sackgasse“, „Höhle mit 4 Ausgängen“. */
export function roleWords(hex: Pick<Hex, 'exits' | 'kind' | 'terrain'>): string {
  const role = roleOfHex(hex);
  const sides = (hex.exits ?? []).filter((exit) => exit.dir < 6).length;
  const up = (hex.exits ?? []).some((exit) => exit.dir === 6);
  const down = (hex.exits ?? []).some((exit) => exit.dir === 7);
  const shafts = [up && 'Schacht hinauf', down && 'Schacht hinab'].filter(Boolean).join(', ');
  const base =
    role === 'rock'
      ? 'Fels – hier führt kein Gang hindurch'
      : role === 'cave'
        ? sides
          ? `Höhle mit ${exitsWord(sides)}`
          : 'Geschlossene Höhle – noch führt kein Gang hinein'
        : role === 'deadend'
          ? 'Sackgasse'
          : role === 'junction'
            ? `Kreuzung mit ${exitsWord(sides)}`
            : `Gang mit ${exitsWord(sides)}`;
  return shafts ? `${base} · ${shafts}` : base;
}

/**
 * Wie ein Teil an diesem Feld heißt – überall dasselbe Wort (Inspektor, Übersicht): Was eine Höhle
 * oder Sackgasse auszeichnet (aus „feature:cave“/„feature:deadend“) und alles auf der Oberwelt ist
 * eine **Besonderheit**, was in Gängen und Kreuzungen liegt eine **Fundstelle**.
 */
export function partLabel(hex: Pick<Hex, 'exits' | 'kind' | 'terrain'>, part: ProposalPart): string {
  if (part === 'hidden') return PART_LABEL.hidden;
  if (hex.exits === null) return 'Besonderheit';
  const role = roleOfHex(hex);
  return role === 'tunnel' || role === 'junction' ? PART_LABEL.site : 'Besonderheit';
}

/**
 * Aus welcher Würfeltabelle eine Fundstelle an diesem Feld kommt – null im Fels. Oben die
 * „Fundstellen“ (auf dem Wasser die Besonderheiten des Wassers), ohne Gelände nichts.
 */
export function siteSlot(hex: Pick<Hex, 'exits' | 'kind' | 'terrain'>): string | null {
  if (hex.exits === null) {
    if (!hex.terrain) return null;
    return hex.terrain === 'water' ? 'feature:water' : 'site';
  }
  const role = roleOfHex(hex);
  if (role === 'rock') return null;
  if (role === 'cave') return 'feature:cave';
  if (role === 'deadend') return 'feature:deadend';
  return 'site:underdark';
}

/**
 * Aus welcher Tabelle ein neuer Wurf für die Fundstelle kommt: oben aus derselben, aus der der
 * Vorschlag am Feld stammt – eine Besonderheit des Geländes bleibt eine Besonderheit („Anderer
 * Vorschlag“) –, sonst wie `siteSlot`.
 */
export function rollSlot(
  data: Pick<CampaignData, 'tables'>,
  hex: Pick<Hex, 'exits' | 'kind' | 'terrain' | 'proposal' | 'feature' | 'afar'>,
): string | null {
  const slot = siteSlot(hex);
  if (hex.exits !== null || !slot || !hex.terrain) return slot;
  const feature = `feature:${hex.terrain}`;
  const shown = (hex.proposal?.feature || hex.feature).trim();
  if (!shown || hex.proposal?.afar || hex.afar.trim()) return slot;
  const rows = generatorTables(data).slot(feature)?.rows ?? [];
  return rows.some((row) => entryParts(row.text).here === shown) ? feature : slot;
}

export interface ProposeOptions {
  /** Ersetzt gültigen Text („Neu würfeln“) und schreibt direkt in die gültigen Felder. */
  replace?: boolean;
  /** Aus dieser Tabelle würfeln (nur die Fundstelle) – sonst `rollSlot`. */
  slot?: string;
}

/**
 * Würfelt einen Teil für ein Feld. Ohne `replace` entsteht ein Vorschlag (`hex.proposal`); steht
 * für den Teil schon gültiger Text da, bleibt das Feld, wie es ist. Mit `replace` ersetzt der Wurf
 * den gültigen Text (das Feld ist danach von Hand gemacht). Der Teil gilt danach nicht mehr als
 * weggeklickt. Fundstellen: in Höhlen aus „feature:cave“, an Sackgassen aus „feature:deadend“,
 * sonst aus „site:underdark“, oben aus „site“ oder (mit `slot`) den Besonderheiten des Geländes;
 * Verborgenes aus „hidden“. Im Fels wird nichts gewürfelt.
 */
export function proposeFor(
  data: Pick<CampaignData, 'tables'>,
  area: Pick<Area, 'seed'>,
  hex: Hex,
  part: ProposalPart,
  nonce: number,
  opts: ProposeOptions = {},
): Hex {
  if (!opts.replace && hasValid(hex, part)) return hex;
  const slot =
    part === 'site'
      ? roleOfHex(hex) === 'rock'
        ? null
        : (opts.slot ?? rollSlot(data, hex))
      : roleOfHex(hex) === 'rock'
        ? null
        : 'hidden';
  if (!slot) return hex;
  const table = generatorTables(data).slot(slot);
  const rng = rngOf(seedOf(area.seed ?? 0, 'vorschlag', hexKey(hex), part, nonce));
  const parts = table?.rows.length
    ? entryParts(pickFrom(table, rng.int))
    : { here: '', afar: '', hidden: '' };
  const below = hex.exits !== null;
  const base = setDeclined(hex, withoutDeclined(hex.declined, part));
  if (opts.replace) {
    const written: Partial<Hex> =
      part === 'site'
        ? { feature: parts.here, sign: below ? parts.afar : hex.sign, afar: below ? hex.afar : parts.afar }
        : { hidden: parts.here };
    return { ...base, ...written, proposal: withoutPart(hex.proposal, part), manual: true };
  }
  const before = withoutPart(hex.proposal, part) ?? EMPTY;
  const proposal: HexProposal =
    part === 'site'
      ? {
          ...before,
          feature: parts.here,
          sign: below ? parts.afar : '',
          afar: below ? '' : parts.afar,
          // Was eine Fundstelle verborgen mitbringt, wird Verborgenes – wenn dort noch nichts steht.
          hidden:
            before.hidden ||
            (hex.hidden.trim() || (hex.declined ?? []).includes('hidden') ? '' : parts.hidden),
        }
      : { ...before, hidden: parts.here };
  const empty = !(proposal.feature || proposal.sign || proposal.afar || proposal.hidden);
  return { ...base, proposal: empty ? null : proposal };
}

// ── Karte füllen ───────────────────────────────────────────────────────────

/**
 * Darf „Karte füllen“ an diesem Feld für diesen Teil etwas vorschlagen? Es zählt nur der Inhalt –
 * Ort, eigener Text, Notiz, Vorbereitetes, ein Vorschlag, Weggeklicktes. Ob die Gestalt von Hand
 * ist (gegraben, Höhlenart umgestellt: `manual`), spielt keine Rolle: Ein Vorschlag ändert sie nie.
 */
function fillable(hex: Hex, part: ProposalPart): boolean {
  return (
    roleOfHex(hex) !== 'rock' &&
    (hex.exits !== null || !!hex.terrain) &&
    !hex.placeId &&
    !hex.note.trim() &&
    !hex.prepared.trim() &&
    !hasValid(hex, part) &&
    !hasProposal(hex, part) &&
    !(hex.declined ?? []).includes(part)
  );
}

/** Steht für den Teil etwas da – gültig oder als Vorschlag? */
const holds = (hex: Hex, part: ProposalPart) => hasValid(hex, part) || hasProposal(hex, part);

/**
 * Wie dicht „Karte füllen“ oben füllt – wie der Erzeuger der Oberwelt (`generate.ts`): etwa jedes
 * sechste Feld eine Besonderheit, jedes elfte eine Fundstelle, jedes vierzehnte Verborgenes;
 * „Belebt“ doppelt so viel.
 */
export const SURFACE_SHARES: Record<Density, { feature: number; site: number; hidden: number }> = {
  empty: { feature: 0, site: 0, hidden: 0 },
  sparse: { feature: FEATURE_SHARE, site: TRAVEL_SHARES.site, hidden: TRAVEL_SHARES.hidden },
  busy: {
    feature: FEATURE_SHARE * 2,
    site: TRAVEL_SHARES.site * 2,
    hidden: TRAVEL_SHARES.hidden * 2,
  },
};

/** Oben: Ist das Feld eine Fundstelle – eine mit „von fern“, gültig oder vorgeschlagen? */
const seenAfar = (hex: Hex) => !!(hex.afar.trim() || hex.proposal?.afar);

/**
 * „Karte füllen“ (Auftrag 27. 11.: „würfelt Vorschläge für leere Felder nach, ohne Gemaltes oder
 * Angenommenes anzufassen“; seit 28. 11. auch oben, `SURFACE_SHARES`): bringt eine Karte unter
 * der Erde bis zur gewählten Dichte
 * (`DENSITY_SHARES`). Je Sorte – Gepräge der Höhlen und Sackgassen, Fundstellen in Gängen und
 * Kreuzungen, Verborgenes – zählt, was schon dasteht (gültig oder vorgeschlagen); gewürfelt wird
 * nur der Rest, und nur auf Feldern ohne Ort, ohne eigenen Text, Notiz oder Vorbereitetes und nie,
 * was der Spielleiter weggeklickt hat (`declined`) – gegrabene Felder bekommen Vorschläge wie
 * gewürfelte, ihre Gestalt bleibt. Ein
 * zweiter Lauf bei gleicher Dichte bringt so kaum etwas. Fundstellen halten `SITE_SPACING` Abstand
 * zu allen anderen, Verborgenes liegt nie neben Verborgenem und nie bei einer Fundstelle. Gestalt,
 * Arten und Ausgänge bleiben, wie sie sind; alles Neue ist nur Vorschlag (`proposeFor`). Fest:
 * gleiche Karte und `nonce` → dasselbe Ergebnis. Gibt alle Felder zurück, geänderte als neue
 * Objekte.
 */
export function fillPlan(
  data: Pick<CampaignData, 'tables'>,
  area: Pick<Area, 'seed' | 'hexes'>,
  density: Density,
  nonce: number,
): Hex[] {
  const shares = DENSITY_SHARES[density];
  const current = new Map(area.hexes.map((hex) => [hexKey(hex), hex]));
  const open = area.hexes.filter(
    (hex) => hex.exits !== null && roleOfHex(hex) !== 'rock' && !hex.placeId,
  );
  const order = (hexes: Hex[], part: string) =>
    hexes
      .map((hex) => ({
        hex,
        at: rngOf(seedOf(area.seed ?? 0, 'fuellen', part, hexKey(hex), nonce)).next(),
      }))
      .sort((a, b) => a.at - b.at || hexKey(a.hex).localeCompare(hexKey(b.hex)))
      .map((entry) => entry.hex);
  const now = (hex: Hex) => current.get(hexKey(hex)) ?? hex;
  const isSiteSpot = (hex: Hex) => {
    const role = roleOfHex(hex);
    return role === 'tunnel' || role === 'junction';
  };
  const sites = () => [...current.values()].filter((hex) => isSiteSpot(hex) && holds(hex, 'site'));

  const groups: { pool: Hex[]; share: number; spaced: boolean }[] = [
    {
      pool: open.filter((hex) => !isSiteSpot(hex)),
      share: shares.feature,
      spaced: false,
    },
    { pool: open.filter(isSiteSpot), share: shares.site, spaced: true },
  ];
  for (const group of groups) {
    let need = Math.round(group.share * group.pool.length) - group.pool.filter((h) => holds(h, 'site')).length;
    if (need <= 0) continue;
    const placed = group.spaced ? sites() : [];
    for (const candidate of order(group.pool, 'site')) {
      if (need <= 0) break;
      const hex = now(candidate);
      if (!fillable(hex, 'site')) continue;
      if (
        group.spaced &&
        placed.some((site) => site.level === hex.level && hexDistance(site, hex) < SITE_SPACING)
      )
        continue;
      const next = proposeFor(data, area, hex, 'site', nonce);
      if (!hasProposal(next, 'site')) continue;
      current.set(hexKey(hex), next);
      if (group.spaced) placed.push(next);
      need--;
    }
  }

  // Verborgenes: nie auf einer Fundstelle, nie neben anderem Verborgenen.
  const hiddenNear = (hex: Hex) =>
    hexNeighbors(hex).some((n) => {
      const other = current.get(hexKey({ ...n, level: hex.level }));
      return !!other && holds(other, 'hidden');
    });
  const fillHidden = (pool: Hex[], share: number) => {
    let need =
      Math.round(share * pool.length) - pool.filter((hex) => holds(now(hex), 'hidden')).length;
    for (const candidate of order(pool, 'hidden')) {
      if (need <= 0) break;
      const hex = now(candidate);
      if (!fillable(hex, 'hidden') || holds(hex, 'site') || hiddenNear(hex)) continue;
      const next = proposeFor(data, area, hex, 'hidden', nonce);
      if (!hasProposal(next, 'hidden')) continue;
      current.set(hexKey(hex), next);
      need--;
    }
  };
  fillHidden(open, shares.hidden);

  // Oben (Entscheidung des Spielleiters, 28. 11.: „Vorschläge auch oben“): Besonderheiten des
  // Geländes, nie zwei nebeneinander; Fundstellen aus „Fundstellen“ mit Abstand, nicht auf dem
  // Wasser; dann Verborgenes – alles nur als Vorschlag, wie unter der Erde.
  const land = SURFACE_SHARES[density];
  const above = area.hexes.filter((hex) => hex.exits === null && !!hex.terrain && !hex.placeId);
  if (above.length) {
    const featureNear = (hex: Hex) =>
      hexNeighbors(hex).some((n) => {
        const other = current.get(hexKey({ ...n, level: hex.level }));
        return !!other && holds(other, 'site') && !seenAfar(other);
      });
    let need =
      Math.round(land.feature * above.length) -
      above.filter((hex) => holds(hex, 'site') && !seenAfar(hex)).length;
    for (const candidate of order(above, 'feature')) {
      if (need <= 0) break;
      const hex = now(candidate);
      if (!fillable(hex, 'site') || featureNear(hex)) continue;
      const next = proposeFor(data, area, hex, 'site', nonce, { slot: `feature:${hex.terrain}` });
      if (!hasProposal(next, 'site')) continue;
      current.set(hexKey(hex), next);
      need--;
    }
    const dry = above.filter((hex) => hex.terrain !== 'water');
    let sitesNeed =
      Math.round(land.site * dry.length) - dry.filter((hex) => seenAfar(now(hex))).length;
    const placed = [...current.values()].filter((hex) => hex.exits === null && seenAfar(hex));
    for (const candidate of order(dry, 'site')) {
      if (sitesNeed <= 0) break;
      const hex = now(candidate);
      if (!fillable(hex, 'site')) continue;
      if (placed.some((site) => site.level === hex.level && hexDistance(site, hex) < SITE_SPACING))
        continue;
      const next = proposeFor(data, area, hex, 'site', nonce, { slot: 'site' });
      if (!hasProposal(next, 'site')) continue;
      current.set(hexKey(hex), next);
      placed.push(next);
      sitesNeed--;
    }
    fillHidden(above, land.hidden);
  }
  return area.hexes.map(now);
}

/**
 * „Nächster Vorschlag“ (Taste N): das nächste Feld mit Vorschlag nach `from` – in Lesefolge
 * (Ebene, dann von oben nach unten, links nach rechts), am Ende wieder von vorn. `also` sind
 * weitere Stellen mit Vorschlag (vorgeschlagene Baue). Fels zählt nicht. null, wenn nichts offen
 * ist.
 */
export function nextProposal(
  area: Pick<Area, 'hexes' | 'orientation'>,
  from: HexCoord | null,
  also: readonly HexCoord[] = [],
): HexCoord | null {
  const spots = new Map<string, HexCoord>();
  for (const hex of area.hexes)
    if (hasAnyProposal(hex) && roleOfHex(hex) !== 'rock')
      spots.set(hexKey(hex), { q: hex.q, r: hex.r, level: hex.level });
  for (const at of also) {
    const spot = { q: at.q, r: at.r, level: at.level ?? 0 };
    if (area.hexes.some((hex) => hexKey(hex) === hexKey(spot))) spots.set(hexKey(spot), spot);
  }
  if (!spots.size) return null;
  const place = (at: HexCoord) => {
    const c = hexCenter(at, area.orientation);
    return [at.level ?? 0, Math.round(c.y * 1000), Math.round(c.x * 1000)] as const;
  };
  const order = (a: HexCoord, b: HexCoord) => {
    const [la, ya, xa] = place(a);
    const [lb, yb, xb] = place(b);
    return la - lb || ya - yb || xa - xb;
  };
  const sorted = [...spots.values()].sort(order);
  if (!from) return sorted[0]!;
  const start = { q: from.q, r: from.r, level: from.level ?? 0 };
  return sorted.find((at) => order(at, start) > 0) ?? sorted[0]!;
}

/**
 * Was auf einer Karte noch Vorschlag ist: Felder mit Vorschlag und vorgeschlagene Baue – ohne
 * Vorschläge, deren Wesen es nicht mehr gibt (`liveLairsOnArea`).
 */
export function mapProposals(
  data: Pick<CampaignData, 'stocks' | 'creatures'>,
  area: Pick<Area, 'id' | 'hexes'>,
): { fields: HexCoord[]; lairs: Stock[] } {
  return {
    // Ein Vorschlag auf Fels zählt nicht (ältere Stände, zugeschüttet): Dort gilt er nie.
    fields: area.hexes
      .filter((hex) => hasAnyProposal(hex) && roleOfHex(hex) !== 'rock')
      .map((hex) => ({ q: hex.q, r: hex.r, level: hex.level })),
    lairs: liveLairsOnArea(data, area.id).filter(isLairProposal),
  };
}

/** Warum „Karte füllen“ nichts vorschlagen konnte – für eine Meldung, die weiterhilft. */
export type FillBlocker = 'no-cave' | 'all-done';

/**
 * Hat „Karte füllen“ nichts gebracht, sagt dies den Grund: Noch kein offenes Feld (reiner Fels –
 * erst graben oder ein Gangnetz würfeln), sonst ist alles schon gefüllt, beschrieben oder
 * weggeklickt.
 */
export function fillBlocker(area: Pick<Area, 'hexes'>): FillBlocker {
  const open = area.hexes.some(
    (hex) =>
      (hex.exits === null && !!hex.terrain) || (hex.exits !== null && roleOfHex(hex) !== 'rock'),
  );
  return open ? 'all-done' : 'no-cave';
}

/** Hat die Karte offene Felder unter der Erde (Gänge oder Höhlen), die man füllen kann? */
export const hasOpenCaves = (area: Pick<Area, 'hexes'>): boolean =>
  area.hexes.some((hex) => hex.exits !== null && roleOfHex(hex) !== 'rock');

/**
 * Welche Dichte eine Karte hat – gemerkt an der Karte (`area.density`), sonst geschätzt aus dem,
 * was in Höhlen und Gängen steht (gültig oder vorgeschlagen): die nächste von `DENSITY_SHARES`.
 */
export function densityOfArea(area: Pick<Area, 'hexes' | 'density'>): Density {
  if (area.density) return area.density;
  const open = area.hexes.filter((hex) => hex.exits !== null && roleOfHex(hex) !== 'rock');
  if (!open.length) return 'sparse';
  const caves = open.filter((hex) => roleOfHex(hex) === 'cave' || roleOfHex(hex) === 'deadend');
  const share = (hexes: Hex[], part: ProposalPart) =>
    hexes.length ? hexes.filter((hex) => holds(hex, part)).length / hexes.length : 0;
  const seen = { feature: share(caves, 'site'), hidden: share(open, 'hidden') };
  const distance = (d: Density) =>
    (DENSITY_SHARES[d].feature - seen.feature) ** 2 + (DENSITY_SHARES[d].hidden - seen.hidden) ** 2;
  return (['sparse', 'empty', 'busy'] as const).reduce((best, d) =>
    distance(d) < distance(best) ? d : best,
  );
}

/**
 * Nimmt aus einem frisch gewürfelten Vorschlag, was der Spielleiter an diesem Feld weggeklickt hat
 * – so bleibt Weggeklicktes auch nach „Neu würfeln“ weggeklickt.
 */
export function withoutDeclinedParts(
  proposal: HexProposal | null | undefined,
  declined: Hex['declined'],
): HexProposal | null {
  let next = proposal ?? null;
  for (const part of ['site', 'hidden'] as const)
    if ((declined ?? []).includes(part)) next = withoutPart(next, part);
  return next;
}
