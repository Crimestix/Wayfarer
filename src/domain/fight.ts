/**
 * Kampf (`fights/`): ein Lauf einer Begegnung – Reihe, Runde, wer dran ist, Zustände mit Dauer,
 * Konzentration, Todesrettungswürfe, Logbuch und Rückgängig (`docs/KAMPF.md`).
 *
 * Grundsätze:
 * - **Trefferpunkte nie doppelt.** Exemplare führen sie an der Begegnung bzw. am Einzelnen
 *   (`foeHpOf`), Gefährten an `character.hp`. Nur wer sonst keinen Platz hat (freie Figur,
 *   Gefährte ohne TP-Wert, Wesen ohne Werte), trägt sie im Kampf (`combatant.own`).
 * - **Rein.** Jede Änderung ist ein `FightChange`: der neue Kampf, was außerhalb zu schreiben ist
 *   (`world`), die Zeile fürs Logbuch und Meldungen. `withStep` hängt den Schritt mit dem an,
 *   was er überschrieb; `undoPlan` nimmt ihn zurück – nur, solange draußen noch steht, was er
 *   schrieb. Geschrieben wird über `features/kampf/actions.ts`.
 * - **Nie entscheiden.** Wayfarer rechnet vor und meldet (`FightNote`); alles bleibt von Hand
 *   überschreibbar, und was Geschichte ist (ein Tod), bestätigt der Spielleiter.
 *
 * Zug und Runde stehen in `domain/fightTurn.ts`, Schaden und Abwehr in `domain/damage.ts`.
 */
import { bodyPartner } from './body';
import {
  applyDamage,
  cleanDeath,
  concentrationDc,
  damageAfter,
  deathFromDamage,
  deathSave,
  defenseOf,
  defenseWords,
  DAMAGE_TYPES,
  FRESH_DEATH,
  heal,
  isMassive,
  NO_DEFENSE,
  setTemp,
  type DamageFactor,
  type DamageType,
  type DeathState,
  type Defense,
  type HpState,
} from './damage';
import {
  attackMath,
  foeHpOf,
  hasStatBlock,
  resolveCreature,
  saveDcOf,
  statsOf,
  type Resolved,
} from './creature';
import { activeParty, runningTimers } from './derive';
import {
  createFight,
  newId,
  type CampaignData,
  type Character,
  type Combatant,
  type Encounter,
  type Fight,
  type FightCondition,
  type FightCore,
  type FightEnds,
  type FightPending,
  type FightStep,
  type FightStepKind,
  type FightWorld,
} from './schema';

/** Eine Zahl von 1 bis `sides`. Am Tisch `fairDie`, im Test fest. */
export type Die = (sides: number) => number;

/** Der Kopf eines Einzelnen: Gefährte, freie Figur. */
export const SELF = 'self';
/** Die Zeile der Hortaktion in der Reihe. */
export const LAIR = 'lair';
/** Die Hortaktion steht bei Initiative 20 und verliert jeden Gleichstand. */
export const LAIR_INIT = 20;
/** Sekunden je Runde. */
export const ROUND_SECONDS = 6;
/** Wie viele Schritte „Zurück“ nehmen kann – ältere behalten nur ihre Zeile. */
export const UNDO_DEPTH = 30;
/** Wie viele Zeilen das Logbuch höchstens hat. */
export const LOG_LIMIT = 500;

// ── Meldungen und Änderungen ───────────────────────────────────────────────

export type FightNoteKind =
  | 'concentration'
  | 'concentration-lost'
  | 'death-save'
  | 'dead'
  | 'massive'
  | 'down'
  | 'revived'
  | 'stable'
  | 'defense'
  | 'temp-kept'
  | 'untracked'
  | 'recharge'
  | 'condition-ended'
  | 'lair'
  | 'join'
  | 'delayed-missed'
  | 'troop';

/** Eine Meldung im Moment des Auslösers – mit fertigem Wert, nur ein Hinweis. */
export interface FightNote {
  kind: FightNoteKind;
  text: string;
  combatantId: string | null;
  /** Der SG, wo es einen gibt (Konzentration). */
  dc?: number;
  /** Der Zustand, der gerade endete – für „Trotzdem behalten“. */
  condition?: FightCondition;
  /** Die Fähigkeit beim Aufladen. */
  featureId?: string;
  /** Der offene Hinweis, der zu dieser Meldung gespeichert ist (`fight.pending`). */
  pendingId?: string;
  /** Welcher Kopf (TP nicht geführt) – für „TP hier führen“ an der Meldung. */
  head?: string;
  /** Der Schaden eben an diesem Kopf (TP nicht geführt). */
  amount?: number;
}

/** Hängt einen offenen Hinweis an den Kampf und gibt ihn zurück. */
export function addPending(
  fight: Fight,
  input: Pick<FightPending, 'kind' | 'combatantId' | 'text'> &
    Partial<Pick<FightPending, 'dc' | 'condition'>>,
): { fight: Fight; pending: FightPending } {
  const pending: FightPending = {
    id: newId(),
    round: fight.round,
    dc: input.dc ?? null,
    condition: input.condition ?? null,
    kind: input.kind,
    combatantId: input.combatantId,
    text: input.text,
  };
  return { fight: { ...fight, pending: [...fight.pending, pending] }, pending };
}

/** Nimmt offene Hinweise weg, auf die `drop` zutrifft. */
export const dropPending = (fight: Fight, drop: (p: FightPending) => boolean): Fight =>
  fight.pending.some(drop) ? { ...fight, pending: fight.pending.filter((p) => !drop(p)) } : fight;

/** Einen offenen Hinweis wegklicken (die Entscheidung fiel am Tisch). */
export function dismissPending(fight: Fight, pendingId: string): FightResult {
  const pending = fight.pending.find((p) => p.id === pendingId);
  if (!pending) return { problem: 'Dieser Hinweis ist schon erledigt.' };
  return change(
    dropPending(fight, (p) => p.id === pendingId),
    'note',
    `Erledigt: ${pending.text}`,
  );
}

/** Hält eine Zahl in den Grenzen (ganzzahlig). */
export const clampInt = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, Math.round(Number.isFinite(value) ? value : 0)));
/** Grenzen der Initiative und des Bonus wie im Schema. */
export const INIT_MIN = -20;
export const INIT_MAX = 99;
export const BONUS_MIN = -20;
export const BONUS_MAX = 40;
const clampBonus = (value: number) => clampInt(value, BONUS_MIN, BONUS_MAX);

const EMPTY_WORLD = (): FightWorld => ({ foes: {}, characters: {}, timers: {} });

/** Was eine Handlung am Kampf ändert – noch ohne Schritt im Logbuch (`withStep`). */
export interface FightChange {
  fight: Fight;
  /** Was außerhalb des Kampfes zu schreiben ist. */
  world: FightWorld;
  kind: FightStepKind;
  text: string;
  notes: FightNote[];
}

export type FightResult = FightChange | { problem: string };

const change = (
  fight: Fight,
  kind: FightStepKind,
  text: string,
  notes: FightNote[] = [],
  world: FightWorld = EMPTY_WORLD(),
): FightChange => ({ fight, world, kind, text, notes });

/** Der Kern des Kampfes, den ein Schritt zurücknehmen kann. */
export const coreOf = (fight: Fight): FightCore => ({
  round: fight.round,
  turn: fight.turn,
  acted: fight.acted,
  begun: fight.begun,
  pending: fight.pending,
  combatants: fight.combatants,
  lair: fight.lair,
});

const patchCombatant = (fight: Fight, id: string, patch: Partial<Combatant>): Fight => ({
  ...fight,
  combatants: fight.combatants.map((c) => (c.id === id ? { ...c, ...patch } : c)),
});

export const combatantById = (fight: Fight, id: string | null): Combatant | null =>
  (id && fight.combatants.find((c) => c.id === id)) || null;

// ── Wer im Kampf steht ─────────────────────────────────────────────────────

/** Der laufende Kampf – der jüngste, wenn es mehrere gibt. */
export function runningFight(data: Pick<CampaignData, 'fights'>): Fight | null {
  return (
    Object.values(data.fights)
      .filter((fight) => fight.status === 'running')
      .sort((a, b) => b.startedAt - a.startedAt || b.created.localeCompare(a.created))[0] ?? null
  );
}

/**
 * Der Gefährte hinter einer Zeile. Zwei in einem Körper: wer gerade die Kontrolle hat – wechselt
 * der Körper mitten im Kampf, zieht die Zeile mit.
 */
export function characterOf(data: CampaignData, c: Combatant): Character | null {
  if (c.ref.kind !== 'character') return null;
  const self = data.entities[c.ref.id];
  if (self?.kind !== 'character') return null;
  if (self.character.resting) {
    const partner = bodyPartner(data, self.id);
    if (partner && !partner.character.resting) return partner;
  }
  return self;
}

const encounterOf = (data: CampaignData, fight: Fight): Encounter | null =>
  data.encounters[fight.encounterId] ?? null;

/** Das Wesen einer Zeile aus der Begegnung (bei einer Truppe das des ersten Kopfes). */
export function creatureIdOf(data: CampaignData, fight: Fight, c: Combatant): string | null {
  if (c.ref.kind !== 'foes') return null;
  const encounter = encounterOf(data, fight);
  const first = c.ref.foeIds
    .map((foeId) => encounter?.foes.find((foe) => foe.id === foeId))
    .find(Boolean);
  return first?.creatureId ?? null;
}

export function resolvedOf(data: CampaignData, fight: Fight, c: Combatant): Resolved | null {
  const creatureId = creatureIdOf(data, fight, c);
  return creatureId ? resolveCreature(data.creatures, creatureId) : null;
}

/** Ein Kopf einer Zeile: ein Gefährte, eine freie Figur oder ein Exemplar einer Truppe. */
export interface Head {
  /** 'self' oder die Kennung des Exemplars. */
  key: string;
  label: string;
  /** null = Trefferpunkte werden nicht geführt. */
  hp: number | null;
  max: number | null;
  /** Der Höchstwert ist bekannt (ein Gefährte mit TP, aber ohne Höchstwert: nur geschätzt). */
  maxKnown: boolean;
  temp: number;
  /** Wo die Trefferpunkte stehen. */
  where: 'foe' | 'character' | 'own' | 'none';
  down: boolean;
  /** Das Exemplar steht nicht mehr in der Begegnung. */
  gone: boolean;
}

/**
 * Die Köpfe einer Zeile mit ihren Trefferpunkten – gelesen, wo sie stehen. `written` ist, was ein
 * Schritt schon geschrieben hat, aber noch nicht draußen steht (mehrere Ziele in einem Schritt).
 */
export function headsOf(
  data: CampaignData,
  fight: Fight,
  c: Combatant,
  written: FightWorld | null = null,
): Head[] {
  const own = (key: string, label: string, gone = false): Head => {
    const held = c.own[key];
    return {
      key,
      label,
      hp: held ? held.hp : null,
      max: held ? held.max : null,
      maxKnown: !!held,
      temp: c.temp[key] ?? 0,
      where: held ? 'own' : 'none',
      down: !!held && held.hp <= 0,
      gone,
    };
  };
  if (c.ref.kind === 'free') return [own(SELF, c.name)];
  if (c.ref.kind === 'character') {
    const character = characterOf(data, c);
    const { hp, hpMax } = character?.character ?? { hp: null, hpMax: null };
    if (!character || (hp === null && hpMax === null)) return [own(SELF, c.name)];
    const stored = written?.characters[character.id];
    const now = (stored !== undefined ? stored : hp) ?? hpMax ?? 0;
    return [
      {
        key: SELF,
        label: character.name,
        hp: now,
        max: hpMax ?? Math.max(1, now),
        maxKnown: hpMax !== null,
        temp: c.temp[SELF] ?? 0,
        where: 'character',
        down: now <= 0,
        gone: false,
      },
    ];
  }
  const encounter = encounterOf(data, fight);
  return c.ref.foeIds.map((foeId) => {
    const foe = encounter?.foes.find((entry) => entry.id === foeId);
    if (!foe) return own(foeId, 'nicht mehr in der Begegnung', true);
    const resolved = resolveCreature(data.creatures, foe.creatureId);
    if (!resolved || !hasStatBlock(data.creatures, foe.creatureId)) return own(foeId, foe.name);
    const max = statsOf(resolved.block).hp;
    const stored = written?.foes[foeId];
    const hp = Math.min(max, stored ?? foeHpOf(data.creatures, foe) ?? max);
    return {
      key: foeId,
      label: foe.name,
      hp,
      max,
      maxKnown: true,
      temp: c.temp[foeId] ?? 0,
      where: 'foe',
      down: hp <= 0,
      gone: false,
    };
  });
}

/**
 * Ist die Zeile aus dem Kampf? Von Hand herausgenommen, ein Gefährte mit drei Fehlschlägen, oder
 * jeder Kopf einer Truppe liegt (bzw. fehlt). Ein Gefährte bei 0 bleibt – er würfelt.
 */
export function isOut(data: CampaignData, fight: Fight, c: Combatant): boolean {
  if (c.out) return true;
  if (c.ref.kind === 'character') return (c.death?.fail ?? 0) >= 3;
  const heads = headsOf(data, fight, c);
  return heads.length > 0 && heads.every((head) => head.gone || head.down);
}

/**
 * Hat das Wesen eigene Werte im Bestiarium? Ein Platzhalter ohne Werte bekommt von
 * `resolveCreature` nur die Vorgaben des Schemas (RK 10, Bonus 0) – die sind nicht bekannt, nur
 * gefüllt, und werden nie als RK gezeigt.
 */
export function statsKnown(data: CampaignData, fight: Fight, c: Combatant): boolean {
  if (c.ref.kind !== 'foes') return true;
  const creatureId = creatureIdOf(data, fight, c);
  return !!creatureId && hasStatBlock(data.creatures, creatureId);
}

/**
 * Ist der Initiativebonus bekannt? Gefährten ohne eingetragenen Wert und Wesen ohne Werte würfeln
 * mit 0 – das Logbuch sagt dann „ohne Bonus“.
 */
export function initBonusKnown(data: CampaignData, fight: Fight, c: Combatant): boolean {
  if (c.ref.kind === 'character') return characterOf(data, c)?.character.initiative != null;
  return statsKnown(data, fight, c);
}

/** Der Initiativebonus: Gefährte aus seinem Bogen, Wesen aus dem Werteblock, sonst 0. */
export function initBonusOf(data: CampaignData, fight: Fight, c: Combatant): number {
  if (c.ref.kind === 'character') return characterOf(data, c)?.character.initiative ?? 0;
  const resolved = c.ref.kind === 'foes' ? resolvedOf(data, fight, c) : null;
  return resolved ? statsOf(resolved.block).initiative : c.initBonus;
}

/** Liest „Aufladung 5–6“, „Recharge 5-6“, „Aufladen 6“ – die kleinste Zahl, die auflädt. */
export function rechargeMin(text: string): number | null {
  const match = /(?:aufladung|aufladen|aufgeladen|recharge)\s*(\d)(?:\s*[–—-]\s*\d)?/i.exec(text);
  if (!match) return null;
  const min = Number(match[1]);
  return min >= 2 && min <= 6 ? min : null;
}

/** Die Fähigkeiten eines Wesens, die sich aufladen – mit der kleinsten Zahl. */
export function rechargeFeatures(
  resolved: Resolved | null,
): { id: string; name: string; min: number }[] {
  if (!resolved) return [];
  return resolved.features.flatMap((feature) => {
    const min = rechargeMin(`${feature.uses} ${feature.name}`);
    return min ? [{ id: feature.id, name: feature.name, min }] : [];
  });
}

/** Eine Zeile für einen Gefährten. */
export function combatantOfCharacter(character: Character): Combatant {
  return {
    ...baseCombatant(),
    side: 'party',
    ref: { kind: 'character', id: character.id },
    name: character.name,
    initBonus: clampBonus(character.character.initiative ?? 0),
  };
}

/** Eine Zeile für ein Exemplar – oder für eine Truppe gleicher Wesen. */
export function combatantOfFoes(
  data: CampaignData,
  encounter: Encounter,
  foeIds: readonly string[],
): Combatant | null {
  const foes = foeIds
    .map((foeId) => encounter.foes.find((foe) => foe.id === foeId))
    .filter((foe): foe is NonNullable<typeof foe> => !!foe);
  const first = foes[0];
  if (!first) return null;
  const resolved = resolveCreature(data.creatures, first.creatureId);
  const legendary = resolved?.block.legendaryUses ?? 0;
  return {
    ...baseCombatant(),
    side: 'foe',
    ref: { kind: 'foes', foeIds: foes.map((foe) => foe.id) },
    name: foes.length > 1 ? `${resolved?.creature.name ?? first.name}-Truppe` : first.name,
    initBonus: clampBonus(resolved ? statsOf(resolved.block).initiative : 0),
    legendary: legendary > 0 ? { max: legendary, left: legendary } : null,
    recharge: Object.fromEntries(
      rechargeFeatures(resolved).map((feature) => [feature.id, { ready: true, roll: null }]),
    ),
  };
}

/** Eine freie Figur ohne Werteblock – auf Wunsch mit Trefferpunkten, die im Kampf geführt werden. */
export function freeCombatant(
  name: string,
  options: { side?: Combatant['side']; hp?: number | null; initBonus?: number } = {},
): Combatant {
  const hp = options.hp && options.hp > 0 ? Math.floor(options.hp) : null;
  return {
    ...baseCombatant(),
    side: options.side ?? 'ally',
    ref: { kind: 'free' },
    name: name.trim() || 'Figur',
    initBonus: clampBonus(options.initBonus ?? 0),
    own: hp ? { [SELF]: { hp, max: hp } } : {},
  };
}

function baseCombatant(): Omit<Combatant, 'ref' | 'side' | 'name'> {
  return {
    id: newId(),
    init: null,
    initBonus: 0,
    tie: 0,
    joinedRound: 0,
    delayed: false,
    out: false,
    own: {},
    temp: {},
    conditions: [],
    concentration: null,
    death: null,
    legendary: null,
    recharge: {},
    reaction: false,
    tokenId: null,
    note: '',
  };
}

export interface StartOptions {
  /** Weltzeit beim Beginn. */
  at: number;
  placeId?: string | null;
  storyId?: string | null;
  sessionId?: string | null;
  /** Wer von der Gruppe mitkämpft; fehlt = alle aktiven Gefährten. */
  partyIds?: readonly string[];
  /** Gleiche Wesen als Truppe zusammenfassen (Vorgabe ja, ab zwei). */
  troops?: boolean;
  /** Text der Hortaktion; fehlt = keine. */
  lair?: string | null;
}

/**
 * Stellt einen Kampf aus einer Begegnung auf: die aktiven Gefährten (wer ruht, fehlt), danach die
 * Exemplare, die noch stehen – gleiche Wesen ab zwei als Truppe. Runde 0: Die Initiative wird
 * noch festgelegt.
 */
export function startFight(
  data: CampaignData,
  encounterId: string,
  options: StartOptions,
): Fight | { problem: string } {
  const encounter = data.encounters[encounterId];
  if (!encounter) return { problem: 'Diese Begegnung gibt es nicht mehr.' };
  const party = options.partyIds
    ? options.partyIds
        .map((id) => data.entities[id])
        .filter((entity): entity is Character => entity?.kind === 'character')
    : activeParty(data);
  const standing = encounter.foes.filter((foe) => {
    if (foe.booked) return false;
    const resolved = resolveCreature(data.creatures, foe.creatureId);
    if (!resolved) return false;
    if (!hasStatBlock(data.creatures, foe.creatureId)) return true;
    const hp = foeHpOf(data.creatures, foe);
    return hp === null || hp > 0;
  });
  const groups = new Map<string, string[]>();
  for (const foe of standing) {
    const key = options.troops === false ? foe.id : foe.creatureId;
    groups.set(key, [...(groups.get(key) ?? []), foe.id]);
  }
  const foes = [...groups.values()]
    .map((ids) => combatantOfFoes(data, encounter, ids))
    .filter((c): c is Combatant => !!c);
  return createFight({
    encounterId,
    placeId: options.placeId ?? encounter.placeId ?? null,
    storyId: options.storyId ?? null,
    sessionId: options.sessionId ?? null,
    startedAt: options.at,
    combatants: [...party.map(combatantOfCharacter), ...foes],
    lair: options.lair?.trim() ? { text: options.lair.trim(), usedRound: null } : null,
  });
}

/** Kommt dazu: in Runde 0 gleich, sonst ab der nächsten Runde (wartet bis dahin). */
export function joinFight(fight: Fight, c: Combatant): FightChange {
  const joinedRound = fight.round === 0 ? 0 : fight.round + 1;
  const next = { ...fight, combatants: [...fight.combatants, { ...c, joinedRound }] };
  const text =
    fight.round === 0
      ? `${c.name} kommt dazu.`
      : `${c.name} kommt dazu – handelt ab Runde ${joinedRound}.`;
  return change(next, 'join', text);
}

/** Nimmt eine Zeile aus dem Kampf (nur aus der Reihe – Exemplare bleiben in der Begegnung). */
export function removeCombatant(fight: Fight, id: string): FightResult {
  const c = combatantById(fight, id);
  if (!c) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  const next = dropPending(
    { ...fight, combatants: fight.combatants.filter((entry) => entry.id !== id) },
    (p) => p.combatantId === id,
  );
  return change(next, 'edit', `${c.name} steht nicht mehr in der Reihe.`);
}

/** Ändert Name, Seite, Notiz, „aus dem Kampf“, Reaktion einer Zeile – von Hand, ohne Regeln. */
export function editCombatant(
  fight: Fight,
  id: string,
  patch: Partial<Pick<Combatant, 'name' | 'side' | 'note' | 'out' | 'reaction' | 'initBonus'>>,
): FightResult {
  const c = combatantById(fight, id);
  if (!c) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  const words =
    patch.out !== undefined
      ? patch.out
        ? `${c.name} ist aus dem Kampf.`
        : `${c.name} ist wieder im Kampf.`
      : patch.reaction !== undefined
        ? patch.reaction
          ? `${c.name} hat die Reaktion verbraucht.`
          : `${c.name} hat die Reaktion wieder.`
        : `${patch.name ?? c.name} geändert.`;
  const clean =
    patch.initBonus === undefined ? patch : { ...patch, initBonus: clampBonus(patch.initBonus) };
  return change(patchCombatant(fight, id, clean), 'edit', words);
}

// ── Truppen ────────────────────────────────────────────────────────────────

/**
 * Fasst Zeilen gleicher Wesen zu einer Truppe zusammen: ein Zug, Trefferpunkte je Kopf. Sie
 * übernimmt Initiative und Zug der ersten; Zustände behalten ihren Kopf.
 */
export function formTroop(data: CampaignData, fight: Fight, ids: readonly string[]): FightResult {
  const members = ids.map((id) => combatantById(fight, id)).filter((c): c is Combatant => !!c);
  if (members.length < 2) return { problem: 'Für eine Truppe braucht es mindestens zwei.' };
  if (members.some((c) => c.ref.kind !== 'foes'))
    return { problem: 'Nur Wesen der Begegnung bilden eine Truppe.' };
  const kinds = new Set(members.map((c) => creatureIdOf(data, fight, c)));
  if (kinds.size !== 1) return { problem: 'Eine Truppe besteht aus Wesen derselben Art.' };
  const [lead, ...rest] = members as [Combatant, ...Combatant[]];
  const headOf = (c: Combatant): string | null =>
    c.ref.kind === 'foes' && c.ref.foeIds.length === 1 ? c.ref.foeIds[0]! : null;
  const conditions = members.flatMap((c) =>
    c.conditions.map((condition) => ({ ...condition, who: condition.who ?? headOf(c) })),
  );
  const foeIds = members.flatMap((c) => (c.ref.kind === 'foes' ? c.ref.foeIds : []));
  const resolved = resolvedOf(data, fight, lead);
  // Eine Truppe hat eine Konzentration, eine Leiste legendärer Aktionen, einen Stand fürs Aufladen:
  // die der ersten, sonst die eines anderen. Was dabei wegfällt, sagt eine Meldung.
  const concentrating = members.filter((c) => c.concentration);
  const notes: FightNote[] = concentrating.slice(1).map((c) => ({
    kind: 'troop',
    text: `${c.name}: Konzentration${c.concentration!.label ? ` (${c.concentration!.label})` : ''} nicht übernommen – eine Truppe hat eine.`,
    combatantId: lead.id,
  }));
  const recharge: Combatant['recharge'] = {};
  for (const c of [...rest].reverse()) Object.assign(recharge, c.recharge);
  Object.assign(recharge, lead.recharge);
  const merged: Combatant = {
    ...lead,
    ref: { kind: 'foes', foeIds },
    name: `${resolved?.creature.name ?? lead.name}-Truppe`,
    conditions,
    own: Object.assign({}, ...members.map((c) => c.own)),
    temp: Object.assign({}, ...members.map((c) => c.temp)),
    concentration: concentrating[0]?.concentration ?? null,
    legendary: lead.legendary ?? members.find((c) => c.legendary)?.legendary ?? null,
    recharge,
  };
  const gone = new Set(rest.map((c) => c.id));
  const next: Fight = {
    ...fight,
    turn: fight.turn && gone.has(fight.turn) ? lead.id : fight.turn,
    pending: fight.pending.map((p) =>
      gone.has(p.combatantId) ? { ...p, combatantId: lead.id } : p,
    ),
    combatants: fight.combatants
      .filter((c) => !gone.has(c.id))
      .map((c) => (c.id === lead.id ? merged : c)),
  };
  return change(next, 'edit', `${merged.name}: ${foeIds.length} zusammengefasst.`, notes);
}

/** Nimmt Köpfe aus einer Truppe heraus – sie bekommen eine eigene Zeile mit derselben Initiative. */
export function splitTroop(fight: Fight, id: string, foeIds: readonly string[]): FightResult {
  const c = combatantById(fight, id);
  if (!c || c.ref.kind !== 'foes') return { problem: 'Das ist keine Truppe.' };
  const ref = c.ref;
  const moving = ref.foeIds.filter((foeId) => foeIds.includes(foeId));
  const staying = ref.foeIds.filter((foeId) => !foeIds.includes(foeId));
  if (!moving.length || !staying.length)
    return { problem: 'Mindestens einer bleibt, mindestens einer geht.' };
  const pick = <T>(record: Record<string, T>, keys: readonly string[]) =>
    Object.fromEntries(Object.entries(record).filter(([key]) => keys.includes(key)));
  const split: Combatant = {
    ...c,
    id: newId(),
    ref: { kind: 'foes', foeIds: moving },
    name: `${c.name} (geteilt)`,
    conditions: c.conditions.filter((condition) => condition.who && moving.includes(condition.who)),
    own: pick(c.own, moving),
    temp: pick(c.temp, moving),
    // Die Konzentration und die Todesrettungswürfe bleiben bei der Truppe – nie doppelt.
    concentration: null,
    death: null,
  };
  const kept: Combatant = {
    ...c,
    ref: { kind: 'foes', foeIds: staying },
    conditions: c.conditions.filter(
      (condition) => !condition.who || staying.includes(condition.who),
    ),
    own: pick(c.own, staying),
    temp: pick(c.temp, staying),
  };
  const at = fight.combatants.findIndex((entry) => entry.id === id);
  const combatants = [...fight.combatants];
  combatants.splice(at, 1, kept, split);
  return change({ ...fight, combatants }, 'edit', `${moving.length} aus ${c.name} herausgenommen.`);
}

// ── Initiative und Reihe ───────────────────────────────────────────────────

/**
 * Würfelt nur, wo noch nichts steht: W20 plus Bonus. Eine Truppe ist eine Zeile – ein Wurf.
 * Auch der Dungeon würfelt so (`rollInits`).
 */
export function rollMissing<T extends { init: number | null }>(
  items: readonly T[],
  die: Die,
  bonusOf: (item: T) => number,
): T[] {
  return items.map((item) =>
    item.init === null ? { ...item, init: die(20) + bonusOf(item) } : item,
  );
}

/** Initiative von Hand – jederzeit, null nimmt sie weg. */
export function setInit(fight: Fight, id: string, value: number | null): FightResult {
  const c = combatantById(fight, id);
  if (!c) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  const init =
    value === null || !Number.isFinite(value) ? null : clampInt(value, INIT_MIN, INIT_MAX);
  return change(
    patchCombatant(fight, id, { init, tie: 0 }),
    'init',
    init === null ? `${c.name}: Initiative offen.` : `${c.name}: Initiative ${init}.`,
  );
}

/** Würfelt die Initiative aller, die noch keine haben. */
export function rollInitiative(data: CampaignData, fight: Fight, die: Die): FightChange {
  const combatants = rollMissing(fight.combatants, die, (c) => initBonusOf(data, fight, c)).map(
    (c) => (c.init === null ? c : { ...c, init: clampInt(c.init, INIT_MIN, INIT_MAX) }),
  );
  const rolled = combatants.filter((_, i) => fight.combatants[i]!.init === null);
  const text = rolled.length
    ? `Initiative gewürfelt: ${rolled
        .map((c) => `${c.name} ${c.init}${initBonusKnown(data, fight, c) ? '' : ' (ohne Bonus)'}`)
        .join(', ')}.`
    : 'Alle haben schon Initiative.';
  return change({ ...fight, combatants }, 'init', text);
}

/** Eine Zeile der Reihe: ein Kämpfer oder die Hortaktion. */
export interface OrderRow {
  key: string;
  kind: 'combatant' | 'lair';
  init: number | null;
  combatant: Combatant | null;
  /** Kam mitten in der Runde – handelt ab `joinedRound`. */
  waiting: boolean;
  delayed: boolean;
}

const orderValue = (init: number | null) => init ?? -1000;

/**
 * Die Reihe: absteigend nach Initiative, bei Gleichstand nach Rang (Verzögern), Bonus, Name. Die
 * Hortaktion steht bei 20 und verliert jeden Gleichstand. Wer erst später handelt, steht am Ende.
 */
export function turnOrder(fight: Pick<Fight, 'combatants' | 'lair' | 'round'>): OrderRow[] {
  const rows: OrderRow[] = fight.combatants.map((c) => ({
    key: c.id,
    kind: 'combatant',
    init: c.init,
    combatant: c,
    waiting: c.joinedRound > Math.max(1, fight.round),
    delayed: c.delayed,
  }));
  if (fight.lair)
    rows.push({
      key: LAIR,
      kind: 'lair',
      init: LAIR_INIT,
      combatant: null,
      waiting: false,
      delayed: false,
    });
  const compare = (a: OrderRow, b: OrderRow): number => {
    const byInit = orderValue(b.init) - orderValue(a.init);
    if (byInit) return byInit;
    if (a.kind !== b.kind) return a.kind === 'lair' ? 1 : -1;
    const ca = a.combatant!;
    const cb = b.combatant!;
    return (
      cb.tie - ca.tie ||
      cb.initBonus - ca.initBonus ||
      ca.name.localeCompare(cb.name, 'de') ||
      ca.id.localeCompare(cb.id)
    );
  };
  const active = rows.filter((row) => !row.waiting).sort(compare);
  const waiting = rows.filter((row) => row.waiting).sort(compare);
  return [...active, ...waiting];
}

/** Zeilen, die in der laufenden Runde dran kommen (ohne Wartende). */
export const activeOrder = (fight: Pick<Fight, 'combatants' | 'lair' | 'round'>): OrderRow[] =>
  turnOrder(fight).filter((row) => !row.waiting);

// ── Zustände ───────────────────────────────────────────────────────────────

/** Die Zustände nach den Regeln von 2024 – nur Vorschläge, das Wort ist frei. */
export const CONDITION_SUGGESTIONS: readonly string[] = [
  'Betäubt',
  'Bewusstlos',
  'Blind',
  'Bezaubert',
  'Erschöpft',
  'Festgesetzt',
  'Gelähmt',
  'Gepackt',
  'Kampfunfähig',
  'Liegend',
  'Taub',
  'Unsichtbar',
  'Vergiftet',
  'Verängstigt',
  'Versteinert',
];

/** Höchstens so viele Züge Dauer (Grenze des Schemas). */
export const MAX_AFTER = 1000;

/**
 * „Bis zum Anfang/Ende des nächsten Zuges von X“: Fällt das Ende in den Zug, der gerade läuft,
 * zählt dieser nicht – es ist der nächste gemeint.
 */
export function endsAtNext(
  fight: Pick<Fight, 'turn'>,
  of: string,
  at: FightEnds['at'],
  turns = 1,
): FightEnds {
  const after = Math.max(1, Math.floor(turns)) + (at === 'end' && fight.turn === of ? 1 : 0);
  return { at, of, after: Math.min(MAX_AFTER, after) };
}

/**
 * Wie viele Züge von X noch gemeint sind, in Worten gezählt: Läuft X' Zug gerade und endet der
 * Zustand am Ende eines Zuges, zählt der laufende nicht mit (`endsAtNext` hat ihn dazugerechnet).
 */
export function endsCount(fight: Pick<Fight, 'turn'>, ends: FightEnds): number {
  return Math.max(1, ends.after - (ends.at === 'end' && fight.turn === ends.of ? 1 : 0));
}

/** „ bis zum Ende des nächsten Zuges von Brom“ – die Dauer in Worten (leer ohne Dauer). */
export function untilWords(
  fight: Pick<Fight, 'turn' | 'combatants'>,
  ends: FightEnds | null,
): string {
  if (!ends) return '';
  const of = combatantById(fight as Fight, ends.of)?.name ?? 'jemandem';
  const count = endsCount(fight, ends);
  return `bis zum ${ends.at === 'start' ? 'Anfang' : 'Ende'} ${count > 1 ? `des ${count}. Zuges` : 'des nächsten Zuges'} von ${of}`;
}

/** Setzt einen Zustand – mit Dauer oder bis von Hand entfernt. */
export function addCondition(
  fight: Fight,
  id: string,
  input: { label: string; who?: string | null; ends?: FightEnds | null },
): FightResult {
  const c = combatantById(fight, id);
  const label = input.label.trim();
  if (!c) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  if (!label) return { problem: 'Welcher Zustand?' };
  const condition: FightCondition = {
    id: newId(),
    label,
    who: input.who ?? null,
    ends: input.ends ? { ...input.ends, after: clampInt(input.ends.after, 1, MAX_AFTER) } : null,
    since: fight.round,
  };
  const until = condition.ends ? ` ${untilWords(fight, condition.ends)}` : '';
  return change(
    patchCombatant(fight, id, { conditions: [...c.conditions, condition] }),
    'condition',
    `${whoName(c, condition.who)}: ${label}${until}.`,
  );
}

/**
 * Derselbe Zustand an mehreren Zielen – ein Schritt im Logbuch, ein „Zurück“ nimmt alle.
 * Ziele, die es nicht mehr gibt, fallen weg.
 */
export function addConditions(
  fight: Fight,
  items: readonly { id: string; label: string; who?: string | null; ends?: FightEnds | null }[],
): FightResult {
  let next = fight;
  const texts: string[] = [];
  let problem: string | null = null;
  for (const item of items) {
    const done = addCondition(next, item.id, item);
    if ('problem' in done) {
      problem = done.problem;
      continue;
    }
    next = done.fight;
    texts.push(done.text.replace(/\.$/, ''));
  }
  if (!texts.length) return { problem: problem ?? 'Wen betrifft es?' };
  return change(next, 'condition', `${texts.join('; ')}.`);
}

/** Nimmt einen Zustand weg. */
export function removeCondition(fight: Fight, id: string, conditionId: string): FightResult {
  const c = combatantById(fight, id);
  const condition = c?.conditions.find((entry) => entry.id === conditionId);
  if (!c || !condition) return { problem: 'Diesen Zustand gibt es nicht mehr.' };
  return change(
    patchCombatant(fight, id, {
      conditions: c.conditions.filter((entry) => entry.id !== conditionId),
    }),
    'condition',
    `${whoName(c, condition.who)}: ${condition.label} endet.`,
  );
}

/** „Trotzdem behalten“: Ein Zustand, der eben von selbst endete, bleibt – bis von Hand entfernt. */
export function keepCondition(fight: Fight, id: string, condition: FightCondition): FightResult {
  const c = combatantById(fight, id);
  if (!c) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  const kept = dropPending(
    fight,
    (p) => p.kind === 'condition-ended' && p.condition?.id === condition.id,
  );
  return change(
    patchCombatant(kept, id, {
      conditions: [
        ...c.conditions.filter((entry) => entry.id !== condition.id),
        { ...condition, ends: null },
      ],
    }),
    'condition',
    `${whoName(c, condition.who)}: ${condition.label} bleibt.`,
  );
}

/**
 * Der Name eines Kopfes, überall gleich (Logbuch, Meldungen, Ziele, Zustände): bei einer Truppe
 * ihr Name und die Nummer des Kopfes („Duergar-Truppe 2“, wie in der Reihe), sonst der Name der
 * Zeile. Die Namen der Exemplare in der Begegnung zählen dafür nicht.
 */
export function headName(
  c: Pick<Combatant, 'name' | 'ref'>,
  key: string | null | undefined,
): string {
  if (!key || c.ref.kind !== 'foes' || c.ref.foeIds.length < 2) return c.name;
  const index = c.ref.foeIds.indexOf(key);
  return index >= 0 ? `${c.name} ${index + 1}` : c.name;
}

const whoName = headName;

// ── Trefferpunkte ──────────────────────────────────────────────────────────

/** Ein Ziel von Schaden, Heilung oder temporären TP. */
export interface HpTarget {
  combatantId: string;
  /** Welcher Kopf – fehlt = der einzige bzw. der erste, der noch steht. */
  head?: string | null;
  /** Je Ziel: halber oder doppelter Schaden. */
  factor?: DamageFactor;
  /** Eigene Zahl des Spielleiters für dieses Ziel. */
  override?: number | null;
}

/** Die Abwehr eines Ziels gegen eine Schadensart – aus dem Werteblock des Wesens. */
export function defenseAt(
  data: CampaignData,
  fight: Fight,
  c: Combatant,
  type: DamageType | null,
): Defense {
  const resolved = c.ref.kind === 'foes' ? resolvedOf(data, fight, c) : null;
  return resolved ? defenseOf(resolved.block, type) : NO_DEFENSE;
}

/**
 * Der Kopf eines Ziels: der genannte, sonst der erste, der noch steht. `hit` sind die Köpfe, die
 * derselbe Schritt schon traf – nennt er dieselbe Truppe mehrmals, trifft es jedes Mal einen anderen.
 */
function pickHead(
  heads: readonly Head[],
  key: string | null | undefined,
  hit: ReadonlySet<string> = new Set(),
): Head | null {
  if (key) return heads.find((head) => head.key === key) ?? null;
  const fresh = heads.filter((head) => !hit.has(head.key));
  return (
    fresh.find((head) => !head.gone && !head.down) ??
    heads.find((head) => !head.gone && !head.down) ??
    heads.find((head) => !head.gone) ??
    null
  );
}

/** Merkt je Zeile, welche Köpfe ein Schritt schon traf. */
function hitTracker() {
  const hit = new Map<string, Set<string>>();
  return {
    of: (id: string): Set<string> => hit.get(id) ?? new Set<string>(),
    add: (id: string, key: string) => {
      hit.set(id, new Set([...(hit.get(id) ?? []), key]));
    },
  };
}

/** Die laufenden Konzentrationen einer Zeile: eigene Angabe, bei Gefährten dazu ihre Zauber. */
export function concentrationsOf(
  data: CampaignData,
  c: Combatant,
): { label: string; timerId: string | null }[] {
  const list: { label: string; timerId: string | null }[] = [];
  if (c.concentration) list.push(c.concentration);
  const character = characterOf(data, c);
  if (character)
    for (const timer of runningTimers(data))
      if (
        timer.kind === 'spell' &&
        timer.concentration &&
        timer.casterId === character.id &&
        !list.some((entry) => entry.timerId === timer.id)
      )
        list.push({ label: timer.label, timerId: timer.id });
  return list;
}

/** Schreibt neue Trefferpunkte eines Kopfes dorthin, wo sie stehen. */
function writeHp(
  data: CampaignData,
  c: Combatant,
  head: Head,
  hp: number,
  world: FightWorld,
): Combatant {
  if (head.where === 'foe') world.foes[head.key] = hp;
  else if (head.where === 'character') {
    const character = characterOf(data, c);
    if (character) world.characters[character.id] = hp;
  } else if (head.where === 'own' && head.max !== null)
    return { ...c, own: { ...c.own, [head.key]: { hp, max: head.max } } };
  return c;
}

const typeWord = (type: DamageType | null) => (type ? ` ${DAMAGE_TYPES[type].label}` : '');

export interface DamageInput {
  amount: number;
  type: DamageType | null;
  crit?: boolean;
  targets: readonly HpTarget[];
  /** Wer trifft – nur für die Zeile im Logbuch. */
  by?: string;
}

/**
 * Schaden an einem oder mehreren Zielen. Je Ziel ½/×2 und die Abwehr aus dem Werteblock, dann
 * temporäre TP zuerst. Meldet, was folgt: Konzentration mit fertigem SG, wer auf 0 fällt,
 * Todesrettungswurf als Fehlschlag am Liegenden (kritisch zwei), massiver Schaden. Konzentration
 * endet bei 0 still (im Logbuch, zurücknehmbar).
 */
export function planDamage(data: CampaignData, fight: Fight, input: DamageInput): FightResult {
  if (!input.targets.length) return { problem: 'Wen trifft es?' };
  const world = EMPTY_WORLD();
  const notes: FightNote[] = [];
  const parts: string[] = [];
  const hit = hitTracker();
  let next = fight;
  for (const target of input.targets) {
    let c = combatantById(next, target.combatantId);
    if (!c) continue;
    const heads = headsOf(data, next, c, world);
    const head = pickHead(heads, target.head, hit.of(c.id));
    if (!head) continue;
    hit.add(c.id, head.key);
    const name = headName(c, head.key);
    const defense = defenseAt(data, next, c, input.type);
    if (defense.note)
      notes.push({ kind: 'defense', text: `${name}: ${defense.note}`, combatantId: c.id });
    const n = damageAfter(input.amount, {
      factor: target.factor ?? 1,
      defense,
      override: target.override ?? null,
    });
    const how = [
      target.factor === 0.5 ? 'halb' : target.factor === 2 ? 'doppelt' : '',
      target.override === undefined || target.override === null ? defenseWords(defense) : '',
      input.crit ? 'kritisch' : '',
    ].filter(Boolean);
    parts.push(`${name}: ${n}${typeWord(input.type)}${how.length ? ` (${how.join(', ')})` : ''}`);
    const concentrating = n > 0 ? concentrationsOf(data, c) : [];
    if (head.hp === null || head.max === null) {
      notes.push({
        kind: 'untracked',
        text: `${name}: Trefferpunkte werden nicht geführt – ${n} Schaden steht im Logbuch.`,
        combatantId: c.id,
        head: head.key,
        amount: n,
      });
      // Von Hand „liegt bei 0“: Schaden am Liegenden zählt auch ohne geführte TP.
      if (c.ref.kind === 'character' && c.death && n > 0 && (c.death.fail ?? 0) < 3) {
        const death = deathFromDamage(c.death, !!input.crit);
        next = patchCombatant(next, c.id, { death });
        c = combatantById(next, c.id)!;
        notes.push(deathNote(name, c.id, death, !!input.crit));
      }
      for (const conc of concentrating) {
        const asked = askConcentration(next, c, conc.label, n);
        next = asked.fight;
        notes.push(asked.note);
      }
      continue;
    }
    const state: HpState = { hp: head.hp, max: head.max, temp: c.temp[head.key] ?? 0 };
    const result = applyDamage(state, n);
    c = writeHp(data, c, head, result.next.hp, world);
    c = { ...c, temp: { ...c.temp, [head.key]: result.next.temp } };
    if (!result.next.temp) {
      const temp = { ...c.temp };
      delete temp[head.key];
      c = { ...c, temp };
    }
    const isCharacter = c.ref.kind === 'character';
    const wasDown = head.hp <= 0;
    const massive = (amount: number) => head.maxKnown && isMassive(amount, head.max!);
    if (isCharacter && wasDown && n > 0) {
      if (massive(n))
        notes.push({
          kind: 'massive',
          text: `${name}: massiver Schaden am Boden (${n} ≥ ${head.max}) – tot?`,
          combatantId: c.id,
        });
      else {
        const death = deathFromDamage(c.death ?? FRESH_DEATH, !!input.crit);
        c = { ...c, death };
        notes.push(deathNote(name, c.id, death, !!input.crit));
      }
    } else if (result.dropped) {
      if (isCharacter) {
        c = { ...c, death: FRESH_DEATH };
        notes.push(
          massive(result.overflow)
            ? {
                kind: 'massive',
                text: `${name}: massiver Schaden (${result.overflow} über 0, Höchstwert ${head.max}) – tot?`,
                combatantId: c.id,
              }
            : {
                kind: 'down',
                text: `${name} fällt auf 0 Trefferpunkte – bewusstlos, Todesrettungswürfe.`,
                combatantId: c.id,
              },
        );
      } else notes.push({ kind: 'down', text: `${name} ist besiegt.`, combatantId: c.id });
    }
    const done = c;
    next = {
      ...next,
      combatants: next.combatants.map((entry) => (entry.id === done.id ? done : entry)),
    };
    if (result.next.hp <= 0 && concentrating.length) {
      for (const conc of concentrating) if (conc.timerId) world.timers[conc.timerId] = true;
      next = dropPending(
        patchCombatant(next, done.id, { concentration: null }),
        (p) => p.kind === 'concentration' && p.combatantId === done.id,
      );
      notes.push({
        kind: 'concentration-lost',
        text: `${name}: Konzentration endet (${concentrating.map((conc) => conc.label).join(', ')}).`,
        combatantId: done.id,
      });
    } else
      for (const conc of concentrating) {
        const asked = askConcentration(next, done, conc.label, n);
        next = asked.fight;
        notes.push(asked.note);
      }
  }
  if (!parts.length) return { problem: 'Wen trifft es?' };
  const by = input.by?.trim();
  return change(
    next,
    'damage',
    `${by ? `${by} → ` : 'Schaden: '}${parts.join('; ')}.`,
    notes,
    world,
  );
}

/** Die Meldung zu Schaden am Liegenden: Fehlschläge beim Todesrettungswurf. */
function deathNote(name: string, id: string, death: DeathState, crit: boolean): FightNote {
  return death.fail >= 3
    ? { kind: 'dead', text: `${name}: Schaden am Boden – drei Fehlschläge, tot?`, combatantId: id }
    : {
        kind: 'death-save',
        text: `${name}: Schaden am Boden – ${crit ? 'zwei Fehlschläge' : 'ein Fehlschlag'} beim Todesrettungswurf (${death.fail} von 3).`,
        combatantId: id,
      };
}

/** Meldung und offener Hinweis: Rettungswurf auf Konzentration mit fertigem SG. */
function askConcentration(
  fight: Fight,
  c: Combatant,
  label: string,
  damage: number,
): { fight: Fight; note: FightNote } {
  const dc = concentrationDc(damage);
  const text = `${c.name}: Konzentration halten${label ? ` (${label})` : ''} – Rettungswurf auf Konstitution, SG ${dc}.`;
  const added = addPending(fight, { kind: 'concentration', combatantId: c.id, text, dc });
  return {
    fight: added.fight,
    note: { kind: 'concentration', text, combatantId: c.id, dc, pendingId: added.pending.id },
  };
}

/** Ist ein Gefährte tot (drei Fehlschläge)? Heilung holt ihn nicht von selbst zurück. */
const isDead = (c: Combatant): boolean => c.ref.kind === 'character' && (c.death?.fail ?? 0) >= 3;

/**
 * Liegt ein Gefährte bei 0 – und wie steht es um ihn? Mit geführten Trefferpunkten bei 0, ohne
 * (TP werden nicht geführt) von Hand „liegt bei 0“ (`c.death` gesetzt). `dying` = er würfelt
 * Todesrettungswürfe, `stable`, `dead` (drei Fehlschläge – nur gemeldet). null = er steht.
 */
export function downState(
  data: CampaignData,
  fight: Fight,
  c: Combatant,
): 'dying' | 'stable' | 'dead' | null {
  if (c.ref.kind !== 'character') return null;
  const head = headsOf(data, fight, c)[0];
  const hp = head ? head.hp : null;
  const down = hp === null ? c.death !== null : hp <= 0;
  if (!down) return null;
  if ((c.death?.fail ?? 0) >= 3) return 'dead';
  return c.death?.stable ? 'stable' : 'dying';
}

/** Lässt sich „liegt bei 0“ von Hand setzen? Nur für Gefährten, deren TP nicht geführt werden. */
export function canMarkDown(data: CampaignData, fight: Fight, c: Combatant): boolean {
  if (c.ref.kind !== 'character') return false;
  const head = headsOf(data, fight, c)[0];
  return !head || head.hp === null;
}

/**
 * Heilung: nie über das Höchstmaß (ohne bekannten Höchstwert ohne Grenze); wer bei 0 lag, ist
 * wieder wach. Ein toter Gefährte (drei Fehlschläge) wird nur mit `force` geheilt – sonst ein
 * Hinweis „Trotzdem heilen“.
 */
export function planHeal(
  data: CampaignData,
  fight: Fight,
  input: { amount: number; targets: readonly HpTarget[]; force?: boolean },
): FightResult {
  const world = EMPTY_WORLD();
  const notes: FightNote[] = [];
  const parts: string[] = [];
  const hit = hitTracker();
  let next = fight;
  for (const target of input.targets) {
    let c = combatantById(next, target.combatantId);
    if (!c) continue;
    const heads = headsOf(data, next, c, world);
    const already = hit.of(c.id);
    const head = target.head
      ? pickHead(heads, target.head)
      : (heads.find((h) => !h.gone && !already.has(h.key)) ?? heads.find((h) => !h.gone) ?? null);
    if (!head) continue;
    const name = headName(c, head.key);
    if (isDead(c) && !input.force) {
      notes.push({
        kind: 'dead',
        text: `${name} ist tot (drei Fehlschläge) – Heilung wirkt nicht. „Trotzdem heilen“ holt ${name} zurück.`,
        combatantId: c.id,
      });
      continue;
    }
    hit.add(c.id, head.key);
    const n = Math.max(0, Math.floor(target.override ?? input.amount));
    parts.push(`${name}: +${n}`);
    if (head.hp === null || head.max === null) {
      notes.push({
        kind: 'untracked',
        text: `${name}: Trefferpunkte werden nicht geführt – Heilung steht im Logbuch.`,
        combatantId: c.id,
      });
      // Lag er von Hand bei 0, ist er mit jeder Heilung wieder wach.
      if (c.death && n > 0) {
        next = patchCombatant(next, c.id, { death: null });
        notes.push({
          kind: 'revived',
          text: `${name} ist wieder bei Bewusstsein.`,
          combatantId: c.id,
        });
      }
      continue;
    }
    const healed = heal(
      { hp: head.hp, max: head.maxKnown ? head.max : Number.MAX_SAFE_INTEGER, temp: 0 },
      n,
    );
    c = writeHp(data, c, head, healed.hp, world);
    if (head.hp <= 0 && healed.hp > 0) {
      c = { ...c, death: null };
      notes.push({
        kind: 'revived',
        text: `${name} ist wieder bei Bewusstsein.`,
        combatantId: c.id,
      });
    }
    next = {
      ...next,
      combatants: next.combatants.map((entry) => (entry.id === c!.id ? c! : entry)),
    };
  }
  if (!parts.length) {
    if (notes.length) return change(fight, 'heal', 'Heilung: nichts geändert.', notes);
    return { problem: 'Wen heilt es?' };
  }
  return change(next, 'heal', `Heilung: ${parts.join('; ')}.`, notes, world);
}

/** Temporäre Trefferpunkte: kein Stapeln, der höhere Wert bleibt (sonst ein Hinweis). */
export function planTemp(
  data: CampaignData,
  fight: Fight,
  input: { amount: number; targets: readonly HpTarget[]; force?: boolean },
): FightResult {
  const notes: FightNote[] = [];
  const parts: string[] = [];
  const hit = hitTracker();
  let next = fight;
  for (const target of input.targets) {
    const c = combatantById(next, target.combatantId);
    if (!c) continue;
    const heads = headsOf(data, next, c);
    const head = pickHead(heads, target.head, hit.of(c.id));
    if (!head) continue;
    hit.add(c.id, head.key);
    const name = headName(c, head.key);
    const n = Math.max(0, Math.floor(input.amount));
    const result = setTemp(
      { hp: head.hp ?? 0, max: head.max ?? 1, temp: c.temp[head.key] ?? 0 },
      n,
    );
    if (result.kept && !input.force) {
      notes.push({
        kind: 'temp-kept',
        text: `${name} hat schon ${head.temp} temporäre Trefferpunkte – sie stapeln sich nicht, die höheren bleiben.`,
        combatantId: c.id,
      });
      continue;
    }
    const temp = { ...c.temp, [head.key]: n };
    if (!n) delete temp[head.key];
    parts.push(`${name}: ${n}`);
    next = patchCombatant(next, c.id, { temp });
  }
  if (!parts.length) {
    if (notes.length)
      return change(fight, 'temp', 'Temporäre Trefferpunkte: nichts geändert.', notes);
    return { problem: 'Wer bekommt sie?' };
  }
  return change(next, 'temp', `Temporäre Trefferpunkte: ${parts.join('; ')}.`, notes);
}

/** „TP hier führen“: Trefferpunkte, die nur im Kampf stehen – für wen sie sonst nirgends stehen. */
export function setOwnHp(
  fight: Fight,
  id: string,
  head: string,
  value: { hp: number; max: number } | null,
): FightResult {
  return setOwnHps(fight, [{ id, head, value }]);
}

/**
 * Trefferpunkte hier führen (oder nicht mehr) – für mehrere Köpfe in **einem** Schritt, damit
 * „Zurück“ alle zugleich zurücknimmt.
 */
export function setOwnHps(
  fight: Fight,
  items: readonly { id: string; head: string; value: { hp: number; max: number } | null }[],
): FightResult {
  let next = fight;
  const parts: string[] = [];
  for (const { id, head, value } of items) {
    const c = combatantById(next, id);
    if (!c) continue;
    const own = { ...c.own };
    if (value && value.max > 0)
      own[head] = {
        max: Math.floor(value.max),
        hp: Math.max(0, Math.min(Math.floor(value.max), Math.floor(value.hp))),
      };
    else delete own[head];
    next = patchCombatant(next, id, { own });
    const name = headName(c, head);
    parts.push(
      value && own[head]
        ? `${name}: Trefferpunkte ${own[head].hp} von ${own[head].max} hier geführt`
        : `${name}: Trefferpunkte nicht mehr geführt`,
    );
  }
  if (!parts.length) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  return change(next, 'edit', `${parts.join('; ')}.`);
}

// ── Todesrettungswürfe, Konzentration, legendäre Aktionen, Aufladen ────────

/** Trägt einen Todesrettungswurf ein. Eine 20 bringt den Gefährten mit 1 TP zurück. */
export function planDeathSave(
  data: CampaignData,
  fight: Fight,
  id: string,
  roll: number,
): FightResult {
  let c = combatantById(fight, id);
  if (!c) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  const result = deathSave(c.death ?? FRESH_DEATH, Math.max(1, Math.min(20, Math.round(roll))));
  const world = EMPTY_WORLD();
  const notes: FightNote[] = [];
  if (result.revived) {
    const head = headsOf(data, fight, c)[0];
    if (head && head.max !== null) c = writeHp(data, c, head, 1, world);
    c = { ...c, death: null };
    notes.push({
      kind: 'revived',
      text: `${c.name} ist wieder bei Bewusstsein (1 Trefferpunkt).`,
      combatantId: c.id,
    });
  } else {
    c = { ...c, death: result.next };
    if (result.dead)
      notes.push({ kind: 'dead', text: `${c.name}: drei Fehlschläge – tot?`, combatantId: c.id });
    else if (result.stabilized)
      notes.push({ kind: 'stable', text: `${c.name} ist stabil.`, combatantId: c.id });
  }
  const id2 = c.id;
  const next = {
    ...fight,
    combatants: fight.combatants.map((entry) => (entry.id === id2 ? c! : entry)),
  };
  return change(next, 'death', `${c.name}: ${result.text}`, notes, world);
}

/** Stabil von Hand (Heilkunde, Zauber) – oder Todesrettungswürfe von Hand setzen. */
export function setDeath(
  fight: Fight,
  id: string,
  death: { ok: number; fail: number; stable: boolean } | null,
): FightResult {
  const c = combatantById(fight, id);
  if (!c) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  // Stabil heißt: Erfolge und Fehlschläge stehen wieder bei 0 (`cleanDeath`).
  const clean = death ? cleanDeath(death) : null;
  return change(
    patchCombatant(fight, id, { death: clean }),
    'death',
    !clean
      ? c.death
        ? `${c.name}: keine Todesrettungswürfe mehr.`
        : `${c.name}: Todesrettungswürfe geändert.`
      : clean.stable
        ? `${c.name} ist stabil.`
        : !c.death
          ? `${c.name} liegt bei 0 – Todesrettungswürfe.`
          : `${c.name}: Todesrettungswürfe geändert.`,
  );
}

/** Setzt eine Konzentration (Wesen, freie Figur – oder ein Gefährte ohne Zauber-Wirkung). */
export function setConcentration(
  fight: Fight,
  id: string,
  value: { label: string; timerId?: string | null } | null,
): FightResult {
  const c = combatantById(fight, id);
  if (!c) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  const concentration = value
    ? { label: value.label.trim(), timerId: value.timerId ?? null }
    : null;
  const cleared = concentration
    ? fight
    : dropPending(fight, (p) => p.kind === 'concentration' && p.combatantId === id);
  return change(
    patchCombatant(cleared, id, { concentration }),
    'concentration',
    concentration
      ? `${c.name} konzentriert sich${concentration.label ? ` (${concentration.label})` : ''}.`
      : `${c.name}: Konzentration endet.`,
  );
}

/**
 * Ausgang des Rettungswurfs auf Konzentration: Gehalten steht nur im Logbuch, Verloren beendet
 * die Konzentration – auch den Zauber (Wirkung), wenn es einer ist.
 */
export function concentrationCheck(
  data: CampaignData,
  fight: Fight,
  id: string,
  kept: boolean,
): FightResult {
  const c = combatantById(fight, id);
  if (!c) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  const held = concentrationsOf(data, c);
  const labels = held
    .map((entry) => entry.label)
    .filter(Boolean)
    .join(', ');
  const open = fight.pending.filter((p) => p.kind === 'concentration' && p.combatantId === id);
  if (kept)
    return change(
      // Ein Rettungswurf je Treffer: „Gehalten“ erledigt den ältesten offenen.
      open[0] ? dropPending(fight, (p) => p.id === open[0]!.id) : fight,
      'concentration',
      `${c.name} hält die Konzentration${labels ? ` (${labels})` : ''}.`,
    );
  const world = EMPTY_WORLD();
  for (const entry of held) if (entry.timerId) world.timers[entry.timerId] = true;
  return change(
    patchCombatant(
      dropPending(fight, (p) => p.kind === 'concentration' && p.combatantId === id),
      id,
      { concentration: null },
    ),
    'concentration',
    `${c.name} verliert die Konzentration${labels ? ` (${labels})` : ''}.`,
    [],
    world,
  );
}

/** Legendäre Aktion: kostet 1 bis 3. Leer heißt leer – ein Hinweis, kein Verbot (von Hand füllbar). */
export function useLegendary(fight: Fight, id: string, cost = 1): FightResult {
  const c = combatantById(fight, id);
  if (!c?.legendary) return { problem: 'Keine legendären Aktionen.' };
  const left = Math.max(0, c.legendary.left - Math.max(1, Math.floor(cost)));
  return change(
    patchCombatant(fight, id, { legendary: { ...c.legendary, left } }),
    'legendary',
    `${c.name}: legendäre Aktion${cost > 1 ? ` (kostet ${cost})` : ''} – noch ${left} von ${c.legendary.max}.`,
  );
}

/** Legendäre Aktionen von Hand setzen (Höchstwert und übrige). */
export function setLegendary(
  fight: Fight,
  id: string,
  value: { max: number; left: number } | null,
): FightResult {
  const c = combatantById(fight, id);
  if (!c) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  const legendary =
    value && value.max > 0
      ? {
          max: Math.min(10, Math.floor(value.max)),
          left: Math.max(0, Math.min(10, Math.floor(value.left))),
        }
      : null;
  return change(
    patchCombatant(fight, id, { legendary }),
    'legendary',
    `${c.name}: legendäre Aktionen ${legendary ? `${legendary.left} von ${legendary.max}` : 'keine'}.`,
  );
}

/** Eine Fähigkeit mit Aufladen ist benutzt (nicht mehr bereit) – oder von Hand wieder bereit. */
export function setRecharge(
  data: CampaignData,
  fight: Fight,
  id: string,
  featureId: string,
  ready: boolean,
): FightResult {
  const c = combatantById(fight, id);
  if (!c) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  const feature = resolvedOf(data, fight, c)?.features.find((entry) => entry.id === featureId);
  const recharge = {
    ...c.recharge,
    [featureId]: { ready, roll: c.recharge[featureId]?.roll ?? null },
  };
  const name = feature?.name ?? 'Fähigkeit';
  return change(
    patchCombatant(fight, id, { recharge }),
    'recharge',
    ready ? `${c.name}: ${name} ist wieder bereit.` : `${c.name}: ${name} benutzt – lädt sich auf.`,
  );
}

/** Die Hortaktion setzen oder entfernen. */
export function setLair(fight: Fight, text: string | null): FightChange {
  const clean = text?.trim() ?? '';
  const lair = clean ? { text: clean, usedRound: fight.lair?.usedRound ?? null } : null;
  return change(
    { ...fight, lair, turn: !lair && fight.turn === LAIR ? null : fight.turn },
    'edit',
    lair ? 'Hortaktion bei Initiative 20.' : 'Keine Hortaktion mehr.',
  );
}

/** Eine eigene Zeile im Logbuch. */
export function noteLine(fight: Fight, text: string): FightResult {
  const clean = text.trim();
  if (!clean) return { problem: 'Was soll im Logbuch stehen?' };
  return change(fight, 'note', clean);
}

// ── Zeit ───────────────────────────────────────────────────────────────────

/** Sekunden seit Beginn: sechs je Runde, dazu der Bruchteil bis zum Zug, der gerade läuft. */
export function fightSeconds(fight: Pick<Fight, 'round' | 'turn' | 'combatants' | 'lair'>): number {
  if (fight.round <= 0) return 0;
  const order = activeOrder(fight);
  const at = Math.max(
    0,
    order.findIndex((row) => row.key === fight.turn),
  );
  return (
    (fight.round - 1) * ROUND_SECONDS +
    (order.length ? Math.floor((ROUND_SECONDS * at) / order.length) : 0)
  );
}

/** Ganze Minuten des Kampfes, die noch nicht in der Weltzeit stehen – die laufende Runde zählt ganz, aufgerundet. */
export function unsyncedFightMinutes(fight: Pick<Fight, 'round' | 'syncedSeconds'>): number {
  return Math.ceil(Math.max(0, fight.round * ROUND_SECONDS - fight.syncedSeconds) / 60);
}

/** Merkt, dass diese Minuten in der Weltzeit stehen. */
export const markFightSynced = (fight: Fight, minutes: number): Fight => ({
  ...fight,
  syncedSeconds: fight.syncedSeconds + Math.max(0, Math.floor(minutes)) * 60,
});

// ── Logbuch und Rückgängig ─────────────────────────────────────────────────

/** Was draußen gerade steht – für die Schlüssel, die ein Schritt berührt. */
export function worldNow(data: CampaignData, fight: Fight, keys: FightWorld): FightWorld {
  const now = EMPTY_WORLD();
  const encounter = encounterOf(data, fight);
  for (const foeId of Object.keys(keys.foes)) {
    const foe = encounter?.foes.find((entry) => entry.id === foeId);
    const resolved = foe ? resolveCreature(data.creatures, foe.creatureId) : null;
    if (!foe || !resolved) continue;
    const max = statsOf(resolved.block).hp;
    now.foes[foeId] = Math.min(max, foeHpOf(data.creatures, foe) ?? max);
  }
  for (const id of Object.keys(keys.characters)) {
    const entity = data.entities[id];
    if (entity?.kind === 'character') now.characters[id] = entity.character.hp;
  }
  for (const id of Object.keys(keys.timers)) {
    const timer = data.timers[id];
    if (timer) now.timers[id] = timer.done;
  }
  return now;
}

/** Hängt den Schritt mit dem an, was er überschrieb, und dünnt das Logbuch aus. */
export function withStep(data: CampaignData, before: Fight, done: FightChange): Fight {
  const step: FightStep = {
    id: newId(),
    round: done.fight.round,
    at: fightSeconds(done.fight),
    kind: done.kind,
    text: done.text,
    before: { fight: coreOf(before), world: worldNow(data, before, done.world) },
    after: done.world,
    undone: false,
  };
  return { ...done.fight, log: pruneSteps([...done.fight.log, step]) };
}

/** Nur die jüngsten Schritte behalten, was „Zurück“ braucht; das Logbuch hat höchstens 500 Zeilen. */
export function pruneSteps(log: readonly FightStep[]): FightStep[] {
  const kept = log.slice(-LOG_LIMIT);
  return kept.map((step, index) =>
    index < kept.length - UNDO_DEPTH && (step.before || step.after)
      ? { ...step, before: null, after: null }
      : step,
  );
}

const sameWorld = (a: FightWorld, b: FightWorld): boolean =>
  Object.entries(b.foes).every(([key, value]) => a.foes[key] === value) &&
  Object.entries(b.characters).every(([key, value]) => a.characters[key] === value) &&
  Object.entries(b.timers).every(([key, value]) => a.timers[key] === value);

/** Der Schritt, den „Zurück“ als Nächstes nimmt. */
export const lastStep = (fight: Fight): FightStep | null =>
  [...fight.log].reverse().find((step) => !step.undone) ?? null;

/**
 * „Zurück“: der jüngste Schritt, der noch gilt. Steht draußen nicht mehr, was er schrieb (etwa im
 * Bestiarium geändert), bleibt alles, wie es ist – nur ein Hinweis.
 */
export function undoPlan(
  data: CampaignData,
  fight: Fight,
): { fight: Fight; world: FightWorld; text: string } | { problem: string } {
  const step = lastStep(fight);
  if (!step) return { problem: 'Es gibt nichts zurückzunehmen.' };
  if (!step.before) return { problem: 'Dieser Schritt ist zu alt, um ihn zurückzunehmen.' };
  if (step.after && !sameWorld(worldNow(data, fight, step.after), step.after))
    return { problem: 'Inzwischen anderswo geändert – „Zurück“ lässt es stehen.' };
  return {
    fight: {
      ...fight,
      ...step.before.fight,
      log: fight.log.map((entry) => (entry.id === step.id ? { ...entry, undone: true } : entry)),
    },
    world: step.before.world,
    text: step.text,
  };
}

// ── Ansicht ────────────────────────────────────────────────────────────────

export interface FightRow {
  key: string;
  kind: 'combatant' | 'lair';
  name: string;
  side: Combatant['side'] | null;
  init: number | null;
  current: boolean;
  waiting: boolean;
  delayed: boolean;
  out: boolean;
  heads: Head[];
  /** Summe der Köpfe, die geführt werden; null = Trefferpunkte nicht geführt. */
  hp: { now: number; max: number; temp: number } | null;
  /** Rüstungsklasse; null = unbekannt. */
  ac: number | null;
  conditions: FightCondition[];
  concentration: string[];
  death: Combatant['death'];
  legendary: Combatant['legendary'];
  reaction: boolean;
  /** Text der Hortaktion. */
  lairText: string | null;
}

export interface FightView {
  round: number;
  rows: FightRow[];
  current: FightRow | null;
  next: FightRow | null;
  /** Wie viele auf der Seite der Gegner liegen oder aus dem Kampf sind. */
  fallen: number;
  /** Wie viele Gegner noch stehen. */
  standing: number;
  waiting: number;
  seconds: number;
}

/** Der Kampf zum Ansehen: die Reihe mit Trefferpunkten, Zuständen, wer dran ist und danach. */
export function fightView(data: CampaignData, fight: Fight): FightView {
  const order = turnOrder(fight);
  const rows = order.map((row): FightRow => {
    if (row.kind === 'lair')
      return {
        key: LAIR,
        kind: 'lair',
        name: 'Hortaktion',
        side: null,
        init: LAIR_INIT,
        current: fight.turn === LAIR,
        waiting: false,
        delayed: false,
        out: false,
        heads: [],
        hp: null,
        ac: null,
        conditions: [],
        concentration: [],
        death: null,
        legendary: null,
        reaction: false,
        lairText: fight.lair?.text ?? '',
      };
    const c = row.combatant!;
    const heads = headsOf(data, fight, c);
    const tracked = heads.filter((head) => !head.gone && head.hp !== null && head.max !== null);
    const character = characterOf(data, c);
    const resolved = c.ref.kind === 'foes' ? resolvedOf(data, fight, c) : null;
    return {
      key: c.id,
      kind: 'combatant',
      name: c.name,
      side: c.side,
      init: c.init,
      current: fight.turn === c.id,
      waiting: row.waiting,
      delayed: c.delayed,
      out: isOut(data, fight, c),
      heads,
      hp: tracked.length
        ? {
            now: tracked.reduce((sum, head) => sum + head.hp!, 0),
            max: tracked.reduce((sum, head) => sum + head.max!, 0),
            temp: tracked.reduce((sum, head) => sum + head.temp, 0),
          }
        : null,
      ac:
        character?.character.armorClass ??
        (resolved && statsKnown(data, fight, c) ? resolved.block.ac : null),
      conditions: c.conditions,
      concentration: concentrationsOf(data, c).map((entry) => entry.label),
      death: c.death,
      legendary: c.legendary,
      reaction: c.reaction,
      lairText: null,
    };
  });
  const active = rows.filter((row) => !row.waiting);
  const at = active.findIndex((row) => row.current);
  const eligible = (row: FightRow) => !row.out && !row.delayed;
  // Wer in dieser Runde noch nicht dran war – sonst der Erste der nächsten Runde.
  const acted = new Set(fight.acted);
  const later = active.find((row) => !row.current && eligible(row) && !acted.has(row.key));
  const foes = rows.filter((row) => row.side === 'foe');
  return {
    round: fight.round,
    rows,
    current: at >= 0 ? active[at]! : null,
    next: later ?? active.find(eligible) ?? null,
    fallen: foes.filter((row) => row.out).length,
    standing: foes.filter((row) => !row.out).length,
    waiting: rows.filter((row) => row.waiting).length,
    seconds: fightSeconds(fight),
  };
}

export interface TurnAttack {
  name: string;
  bonus: number;
  formula: string;
  average: number | null;
  type: string;
  /** Wie viele Köpfe einer Truppe angreifen („× 3“). */
  times: number;
}

export interface TurnBlock {
  resolved: Resolved | null;
  /** Ein Wesen ohne Werte („Werte fehlen noch“). */
  noStats: boolean;
  ac: number | null;
  attacks: TurnAttack[];
  /** Fähigkeiten mit Rettungswurf und fertigem SG. */
  saves: { name: string; dc: number }[];
  recharge: { featureId: string; name: string; min: number; ready: boolean; roll: number | null }[];
  legendary: Combatant['legendary'];
}

/** Was der Spielleiter zum Zug eines Wesens braucht: Angriffe (× Köpfe), Rettungswürfe, Aufladen. */
export function turnBlock(data: CampaignData, fight: Fight, c: Combatant): TurnBlock {
  const resolved = c.ref.kind === 'foes' ? resolvedOf(data, fight, c) : null;
  const creatureId = creatureIdOf(data, fight, c);
  const standing = headsOf(data, fight, c).filter((head) => !head.gone && !head.down).length;
  const character = characterOf(data, c);
  if (!resolved)
    return {
      resolved: null,
      noStats: c.ref.kind === 'foes',
      ac: character?.character.armorClass ?? null,
      attacks: [],
      saves: [],
      recharge: [],
      legendary: c.legendary,
    };
  const block = resolved.block;
  const noStats = !creatureId || !hasStatBlock(data.creatures, creatureId);
  return {
    resolved,
    noStats,
    // Ohne Werte ist die RK unbekannt – nie die Vorgabe 10 des Schemas zeigen.
    ac: noStats ? null : block.ac,
    attacks: resolved.features.flatMap((feature) => {
      if (!feature.attack) return [];
      const math = attackMath(block, feature.attack);
      return [
        {
          name: feature.name,
          bonus: math.bonus,
          formula: math.formula,
          average: math.average,
          type: feature.attack.damageType,
          times: Math.max(1, standing),
        },
      ];
    }),
    saves: resolved.features.flatMap((feature) => {
      const dc = saveDcOf(block, feature);
      return dc === null ? [] : [{ name: feature.name, dc }];
    }),
    recharge: rechargeFeatures(resolved).map((feature) => ({
      featureId: feature.id,
      name: feature.name,
      min: feature.min,
      ready: c.recharge[feature.id]?.ready ?? true,
      roll: c.recharge[feature.id]?.roll ?? null,
    })),
    legendary: c.legendary,
  };
}

/** Ein stehender Hinweis am Kampf – mit Schlüssel zum Wegklicken. */
export interface FightHint {
  key: string;
  text: string;
  combatantId: string | null;
  /** Ein offener Hinweis, der eine Entscheidung braucht (Konzentration, „Trotzdem behalten“). */
  pending?: FightPending;
}

/**
 * Was gerade ansteht: offene Rettungswürfe auf Konzentration (mit SG) und eben geendete Zustände
 * (`fight.pending` – sie überstehen einen Neustart), Todesrettungswurf, Hortaktion (noch frei),
 * Nachzügler, übrige legendäre Aktionen, Zustände, deren Dauer am Zug von jemandem hängt, der
 * nicht mehr handelt.
 */
export function fightHints(data: CampaignData, fight: Fight): FightHint[] {
  if (fight.round === 0) return [];
  const hints: FightHint[] = [];
  for (const pending of fight.pending) {
    const c = combatantById(fight, pending.combatantId);
    if (!c) continue;
    // Endete die Konzentration anderswo (Wirkung beendet), ist nichts mehr zu würfeln.
    if (pending.kind === 'concentration' && !concentrationsOf(data, c).length) continue;
    hints.push({ key: `pending:${pending.id}`, text: pending.text, combatantId: c.id, pending });
  }
  const current = combatantById(fight, fight.turn);
  if (current && current.ref.kind === 'character') {
    if (downState(data, fight, current) === 'dying')
      hints.push({
        key: `death:${current.id}:${fight.round}`,
        text: `${current.name}: Todesrettungswurf (W20, ab 10 ein Erfolg).`,
        combatantId: current.id,
      });
  }
  if (fight.turn === LAIR && fight.lair && fight.lair.usedRound !== fight.round)
    hints.push({
      key: `lair:${fight.round}`,
      text: `Hortaktion noch frei: ${fight.lair.text}`,
      combatantId: null,
    });
  for (const c of fight.combatants) {
    if (c.joinedRound > fight.round)
      hints.push({
        key: `join:${c.id}`,
        text: `${c.name} kommt in Runde ${c.joinedRound} dazu.`,
        combatantId: c.id,
      });
    if (c.legendary && c.legendary.left > 0 && fight.turn !== c.id && !isOut(data, fight, c))
      hints.push({
        key: `legendary:${c.id}:${fight.round}:${fight.turn}`,
        text: `${c.name}: noch ${c.legendary.left} legendäre Aktion${c.legendary.left === 1 ? '' : 'en'} – am Ende eines fremden Zuges.`,
        combatantId: c.id,
      });
    for (const condition of c.conditions) {
      if (!condition.ends) continue;
      const of = combatantById(fight, condition.ends.of);
      if (of && !isOut(data, fight, of)) continue;
      hints.push({
        key: `orphan:${condition.id}`,
        text: `${whoName(c, condition.who)}: ${condition.label} hängt am Zug von ${of?.name ?? 'jemandem, der nicht mehr in der Reihe steht'}${of ? ', der nicht mehr handelt' : ''} – endet nicht von selbst.`,
        combatantId: c.id,
      });
    }
  }
  return hints;
}

/** Was „Begegnung beenden“ vorschlägt: alle Gegner aus dem Kampf → gewonnen, sonst offen. */
export function suggestedOutcome(view: Pick<FightView, 'rows'>): 'won' | 'open' {
  const foes = view.rows.filter((row) => row.side === 'foe');
  return foes.length > 0 && foes.every((row) => row.out) ? 'won' : 'open';
}
