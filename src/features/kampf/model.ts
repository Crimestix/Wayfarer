/**
 * Was die Oberfläche des Kampfes zeigt, in Worten und Zahlen – reine Rechnung über `fightView`,
 * `turnBlock` und `fightHints` (`domain/fight.ts`). Die Komponenten unter `features/kampf` rechnen
 * nicht selbst: Ziele wählen, Lebensbalken, Zeilen der Reihe, Dauer eines Zustands, Würfe der
 * Angriffe, Tasten und die Meldung nach einem Schritt stehen hier.
 */
import { activeParty } from '../../domain/derive';
import { parseDice } from '../../domain/creature';
import {
  DAMAGE_TYPES,
  damageTypeOf,
  defenseWords,
  type DamageFactor,
  type DamageType,
} from '../../domain/damage';
import {
  combatantById,
  creatureIdOf,
  defenseAt,
  endsAtNext,
  headName,
  headsOf,
  SELF,
  turnOrder,
  type Die,
  type FightNote,
  type FightRow,
  type FightView,
  type Head,
  type HpTarget,
  type TurnAttack,
  untilWords,
} from '../../domain/fight';
import type {
  CampaignData,
  Character,
  Combatant,
  Fight,
  FightCondition,
  FightEnds,
  FightStep,
} from '../../domain/schema';
import { fairDie, rollAttack, rollDamage, type Roll } from '../bestiarium/model';

// ── Lebensbalken ───────────────────────────────────────────────────────────

export type HpTone = 'ok' | 'mid' | 'low' | 'down';

/** Über der Hälfte gut, bis ein Viertel angeschlagen, darunter Gefahr (Blutrot), bei 0 liegend. */
export function hpTone(now: number, max: number): HpTone {
  if (now <= 0) return 'down';
  const share = max > 0 ? now / max : 1;
  if (share > 0.5) return 'ok';
  if (share > 0.25) return 'mid';
  return 'low';
}

/** Breite des Balkens in Prozent (0–100). */
export const hpPercent = (now: number, max: number): number =>
  max > 0 ? Math.max(0, Math.min(100, Math.round((now / max) * 100))) : 0;

/** Die Zahl rechts an einer Zeile: „41/52“, „41/52 +5“, bei einer Truppe „6 stehen“. */
export function hpText(row: FightRow): string {
  if (row.kind === 'lair') return '';
  const live = row.heads.filter((head) => !head.gone);
  if (live.length > 1) {
    const standing = live.filter((head) => !head.down).length;
    return standing === 0 ? 'alle liegen' : `${standing} ${standing === 1 ? 'steht' : 'stehen'}`;
  }
  if (!row.hp) return 'TP frei';
  return `${row.hp.now}/${row.hp.max}${row.hp.temp ? ` +${row.hp.temp}` : ''}`;
}

/**
 * Die kleine Zeile unter dem Namen: Truppe, wartet, verzögert, aus dem Kampf. Ohne geführte
 * Trefferpunkte steht nichts darunter – rechts steht „TP frei“ (`hpText`), die Zeile bleibt einzeilig.
 */
export function rowSub(row: FightRow): string {
  if (row.kind === 'lair')
    return row.lairText ? `${row.lairText} – einmal je Runde` : 'einmal je Runde';
  const parts: string[] = [];
  const live = row.heads.filter((head) => !head.gone);
  // Kurz, damit die Zeile einzeilig bleibt – der gemeinsame Zug steht im Titel der Zeile.
  if (live.length > 1) parts.push(`${live.length} Köpfe`);
  if (row.waiting) parts.push('kommt in der nächsten Runde dazu');
  if (row.delayed) parts.push('verzögert');
  if (row.out && row.kind === 'combatant') parts.push('aus dem Kampf');
  return parts.join(' · ');
}

// ── Zustände ───────────────────────────────────────────────────────────────

/**
 * „bis zum Ende des nächsten Zuges von Neil“ – läuft Neils Zug gerade, zählt er nicht mit
 * (`untilWords`).
 */
export function endsWords(
  fight: Pick<Fight, 'combatants' | 'turn'>,
  ends: FightEnds | null,
): string {
  return ends ? untilWords(fight, ends) : 'bis entfernt';
}

/** Das Schild eines Zustands an einer Zeile – bei einer Truppe mit der Nummer des Kopfes. */
export function conditionTag(
  fight: Fight,
  combatantId: string,
  condition: FightCondition,
): { label: string; title: string } {
  const c = combatantById(fight, combatantId);
  const index =
    condition.who && c?.ref.kind === 'foes' && c.ref.foeIds.length > 1
      ? c.ref.foeIds.indexOf(condition.who)
      : -1;
  const label = index >= 0 ? `${index + 1}: ${condition.label}` : condition.label;
  return { label, title: `${label} – ${endsWords(fight, condition.ends)}` };
}

/** Die Wahl der Dauer im Fenster „Zustand“. */
export type DurationChoice =
  | { kind: 'none' }
  | { kind: 'turn'; at: FightEnds['at']; of: string; turns: number }
  | { kind: 'rounds'; rounds: number };

/**
 * Die Dauer, wie sie gespeichert wird. „Nach N Runden“ hängt am Ende des Zuges dessen, der gerade
 * dran ist (eine Runde später ist er wieder an derselben Stelle) – ohne Zug am Ziel selbst.
 */
export function durationOf(
  fight: Pick<Fight, 'turn'>,
  choice: DurationChoice,
  targetId: string,
): FightEnds | null {
  if (choice.kind === 'none') return null;
  if (choice.kind === 'turn') return endsAtNext(fight, choice.of, choice.at, choice.turns);
  const of = fight.turn && fight.turn !== 'lair' ? fight.turn : targetId;
  return endsAtNext(fight, of, 'end', Math.max(1, Math.floor(choice.rounds)));
}

// ── Ziele ──────────────────────────────────────────────────────────────────

const sameTarget = (a: HpTarget, b: { combatantId: string; head?: string | null }) =>
  a.combatantId === b.combatantId && (a.head ?? null) === (b.head ?? null);

/**
 * Ein Klick auf eine Zeile oder einen Kopf: dazu, oder – war er schon gewählt – wieder weg. Wer
 * eine ganze Truppe wählt, löst die einzelnen Köpfe derselben Truppe und umgekehrt.
 */
export function toggleTarget(
  targets: readonly HpTarget[],
  combatantId: string,
  head: string | null = null,
): HpTarget[] {
  if (targets.some((t) => sameTarget(t, { combatantId, head })))
    return targets.filter((t) => !sameTarget(t, { combatantId, head }));
  const others = targets.filter(
    (t) => t.combatantId !== combatantId || (head !== null && (t.head ?? null) !== null),
  );
  return [...others, { combatantId, head, factor: 1 }];
}

/** ½ → ×2 → voll: ein Klick am Ziel. */
export const cycleFactor = (factor: DamageFactor | undefined): DamageFactor =>
  factor === 0.5 ? 2 : factor === 2 ? 1 : 0.5;

export function setFactor(
  targets: readonly HpTarget[],
  index: number,
  factor: DamageFactor,
): HpTarget[] {
  return targets.map((t, i) => (i === index ? { ...t, factor } : t));
}

/** Ist diese Zeile (oder dieser Kopf) gewählt? */
export const isTarget = (
  targets: readonly HpTarget[],
  combatantId: string,
  head: string | null = null,
): boolean => targets.some((t) => sameTarget(t, { combatantId, head }));

/** Was in der Schaden-Leiste je Ziel steht: Name, ½/×2, Abwehr gegen die gewählte Art. */
export interface TargetChip {
  index: number;
  label: string;
  factor: DamageFactor;
  /** „resistent“, „immun“ … gegen die gewählte Art; leer = keine. */
  defense: string;
  /** Ein Hinweis, den Wayfarer nicht rechnet („nichtmagisch“). */
  note: string | null;
}

export function targetChips(
  data: CampaignData,
  fight: Fight,
  targets: readonly HpTarget[],
  type: DamageType | null,
): TargetChip[] {
  return targets.flatMap((target, index) => {
    const c = combatantById(fight, target.combatantId);
    if (!c) return [];
    const heads = headsOf(data, fight, c);
    const head = target.head ? heads.find((entry) => entry.key === target.head) : null;
    const label = headName(c, head?.key);
    const defense = type ? defenseAt(data, fight, c, type) : null;
    return [
      {
        index,
        label,
        factor: target.factor ?? 1,
        defense: defense ? defenseWords(defense) : '',
        note: defense?.note ?? null,
      },
    ];
  });
}

/** Lassen sich die gewählten Zeilen zu einer Truppe fassen? Dann ihre Kennungen. */
export function troopCandidate(
  data: CampaignData,
  fight: Fight,
  targets: readonly HpTarget[],
): string[] | null {
  const ids = [...new Set(targets.map((t) => t.combatantId))];
  if (ids.length < 2) return null;
  const rows = ids.map((id) => combatantById(fight, id));
  if (rows.some((c) => !c || c.ref.kind !== 'foes')) return null;
  const kinds = new Set(rows.map((c) => creatureIdOf(data, fight, c!)));
  return kinds.size === 1 && !kinds.has(null) ? ids : null;
}

/** Eine getippte Zahl: ganze Zahl ab 0, sonst null. */
export function parseAmount(text: string): number | null {
  const clean = text.trim().replace(/[^\d-]/g, '');
  if (!clean) return null;
  const value = Number(clean);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

/** Die Schadensarten zur Wahl – in der Reihenfolge der Regeln, deutsch. */
export const DAMAGE_CHOICES = (Object.keys(DAMAGE_TYPES) as DamageType[])
  .map((key) => ({ key, label: DAMAGE_TYPES[key].label }))
  .sort((a, b) => a.label.localeCompare(b.label, 'de'));

// ── Köpfe einer Truppe ─────────────────────────────────────────────────────

export interface HeadChip {
  key: string;
  /** Nummer in der Truppe. */
  number: number;
  label: string;
  hp: number | null;
  tone: HpTone | 'free';
  hurt: boolean;
}

/** Die Köpfe einer Truppe als kleine Schilder: Nummer und TP. */
export function headChips(heads: readonly Head[]): HeadChip[] {
  // Die Nummer ist die Stelle in der Truppe – dieselbe wie in Logbuch und Meldungen (`headName`).
  return heads
    .map((head, i) => ({ head, i }))
    .filter(({ head }) => !head.gone)
    .map(({ head, i }) => ({
      key: head.key,
      number: i + 1,
      label: head.hp === null ? `${i + 1}` : head.down ? `${i + 1}` : `${i + 1} · ${head.hp}`,
      hp: head.hp,
      tone: head.hp === null || head.max === null ? 'free' : hpTone(head.hp, head.max),
      hurt: head.hp !== null && head.max !== null && head.hp < head.max && head.hp > 0,
    }));
}

// ── Kopf des Kampfes ───────────────────────────────────────────────────────

/** Wie weit die Runde ist: Anteil der Zeilen, deren Zug vorbei ist (0–100). */
export function roundProgress(fight: Pick<Fight, 'acted' | 'round'>, view: FightView): number {
  if (fight.round === 0) return 0;
  const active = view.rows.filter((row) => !row.waiting && !row.out);
  if (!active.length) return 0;
  const acted = new Set(fight.acted);
  return Math.round((active.filter((row) => acted.has(row.key)).length / active.length) * 100);
}

/** „dran: Duergar-Truppe · danach Naelmira“ – in Teilen für die Anzeige. */
export function turnWords(view: FightView): { now: string | null; next: string | null } {
  return { now: view.current?.name ?? null, next: view.next?.name ?? null };
}

// ── Würfeln am Zug ─────────────────────────────────────────────────────────

export interface AttackRoll {
  /** Je angreifendem Kopf ein Treffer- und ein Schadenswurf. */
  hits: { attack: Roll; damage: Roll | null }[];
  /** Summe des Schadens aller Würfe (für die Leiste) – kritische mit doppelten Würfeln. */
  damage: number;
  type: DamageType | null;
  /** Ein einzelner Wurf, kritisch – dann steht „Kritisch“ in der Leiste mit. */
  crit: boolean;
}

/** Was ein Wurf in die Leiste gibt: Zahl, Art (null = „ohne Art“), kritisch. */
export interface DockFill {
  amount: number;
  type: DamageType | null;
  crit: boolean;
}

/**
 * Je Treffer, was in die Leiste kann – bei einer Truppe jeder Kopf einzeln, denn für die Regeln
 * ist jeder Treffer ein eigener Schaden (Konzentration je Treffer, am Liegenden je Treffer ein
 * Fehlschlag). Ein Patzer gibt nichts.
 */
export function hitFills(roll: AttackRoll): (DockFill | null)[] {
  return roll.hits.map((hit) =>
    hit.attack.mark === 'fumble' || !hit.damage || hit.damage.total <= 0
      ? null
      : { amount: hit.damage.total, type: roll.type, crit: hit.attack.mark === 'crit' },
  );
}

/** Die Summe in die Leiste – nur, wenn mehr als ein Treffer Schaden macht. */
export function sumFill(roll: AttackRoll): DockFill | null {
  const fills = hitFills(roll).filter((fill): fill is DockFill => fill !== null);
  if (!fills.length) return null;
  if (fills.length === 1) return fills[0]!;
  return { amount: roll.damage, type: roll.type, crit: false };
}

/** Wie viele Treffer Schaden machen – ab zwei warnt die Summe (ein Schaden statt mehrerer). */
export const damagingHits = (roll: AttackRoll): number =>
  hitFills(roll).filter((fill) => fill !== null).length;

/**
 * Würfelt einen Angriff – bei einer Truppe für jeden Kopf, der steht. Nur angezeigt; was trifft,
 * entscheidet der Spielleiter, der Schaden kommt auf Klick in die Leiste.
 */
export function rollAttackOf(attack: TurnAttack, times = 1, die: Die = fairDie): AttackRoll {
  const dice = parseDice(attack.formula);
  const type = damageTypeOf(attack.type);
  const hits = Array.from({ length: Math.max(1, times) }, () => {
    const hit = rollAttack(attack.name, attack.bonus, die);
    const damage = dice
      ? rollDamage(attack.name, dice, attack.type, hit.mark === 'crit', die)
      : null;
    return { attack: hit, damage };
  });
  return {
    hits,
    damage: hits.reduce(
      (sum, hit) => sum + (hit.attack.mark === 'fumble' ? 0 : (hit.damage?.total ?? 0)),
      0,
    ),
    type,
    crit: hits.length === 1 && hits[0]!.attack.mark === 'crit',
  };
}

// ── Dazu ───────────────────────────────────────────────────────────────────

export interface AddChoices {
  /** Gefährten, die noch nicht im Kampf stehen (aktive zuerst). */
  characters: Character[];
  /** Exemplare der Begegnung ohne Zeile – je Wesen gesammelt. */
  foes: { creatureId: string; name: string; foeIds: string[] }[];
}

/** Wer dazukommen kann: Gefährten ohne Zeile, Exemplare der Begegnung ohne Zeile. */
export function addChoices(data: CampaignData, fight: Fight): AddChoices {
  const inFight = new Set(
    fight.combatants.flatMap((c) =>
      c.ref.kind === 'character' ? [c.ref.id] : c.ref.kind === 'foes' ? c.ref.foeIds : [],
    ),
  );
  const active = new Set(activeParty(data).map((entity) => entity.id));
  const characters = Object.values(data.entities)
    .filter((entity): entity is Character => entity.kind === 'character' && !inFight.has(entity.id))
    .sort(
      (a, b) =>
        Number(active.has(b.id)) - Number(active.has(a.id)) || a.name.localeCompare(b.name, 'de'),
    );
  const groups = new Map<string, { creatureId: string; name: string; foeIds: string[] }>();
  for (const foe of data.encounters[fight.encounterId]?.foes ?? []) {
    if (inFight.has(foe.id) || foe.booked) continue;
    const group = groups.get(foe.creatureId) ?? {
      creatureId: foe.creatureId,
      name: data.creatures[foe.creatureId]?.name ?? foe.name,
      foeIds: [],
    };
    group.foeIds.push(foe.id);
    groups.set(foe.creatureId, group);
  }
  return { characters, foes: [...groups.values()] };
}

// ── Logbuch ────────────────────────────────────────────────────────────────

export interface LogLine {
  id: string;
  /** „R3“, vor Beginn „–“. */
  round: string;
  text: string;
  undone: boolean;
  kind: FightStep['kind'];
}

/** Das Logbuch, das Neueste oben; Züge ohne Gewicht („ist dran“) bleiben drin, leiser. */
export function logLines(fight: Pick<Fight, 'log'>, limit = 200): LogLine[] {
  return [...fight.log]
    .reverse()
    .slice(0, limit)
    .map((step) => ({
      id: step.id,
      round: step.round > 0 ? `R${step.round}` : '–',
      text: step.text,
      undone: step.undone,
      kind: step.kind,
    }));
}

/** Der Schritt, den „Zurück“ nehmen würde – für den Titel des Knopfes. */
export function undoTitle(fight: Pick<Fight, 'log'>): string | null {
  const step = [...fight.log].reverse().find((entry) => !entry.undone && entry.before);
  return step ? step.text : null;
}

// ── Meldungen ──────────────────────────────────────────────────────────────

/**
 * Was nach einem Schritt als kurze Meldung steht: alles, was nicht ohnehin als offener Hinweis am
 * Kampf steht (Konzentration, geendete Zustände) oder am Zug angezeigt wird (Aufladen, Hortaktion).
 * Tot und massiver Schaden in Blutrot – entschieden wird nichts.
 */
export function noteToast(notes: readonly FightNote[]): { body: string[]; danger: boolean } | null {
  const shown = notes.filter(
    (note) => !note.pendingId && note.kind !== 'recharge' && note.kind !== 'lair',
  );
  if (!shown.length) return null;
  // Ohne geführte Trefferpunkte: eine Zeile für alle, mit dem Weg, sie hier zu führen.
  const untracked = shown.filter((note) => note.kind === 'untracked');
  const names = untracked.map((note) => note.text.split(':')[0]!.trim());
  const body = shown.filter((note) => note.kind !== 'untracked').map((note) => note.text);
  if (names.length)
    body.unshift(
      `${names.join(', ')}: Trefferpunkte werden nicht geführt – es steht nur im Logbuch. „TP hier führen“ führt sie ab jetzt im Kampf.`,
    );
  return {
    body,
    danger: shown.some((note) => note.kind === 'dead' || note.kind === 'massive'),
  };
}

/** Ein Kopf ohne geführte TP nach einem Schaden – für „TP hier führen“ an der Meldung. */
export interface UntrackedHead {
  combatantId: string;
  head: string;
  name: string;
  /** Der Schaden eben (0, wenn er inzwischen zurückgenommen ist). */
  amount: number;
}

export function untrackedHeads(fight: Fight, notes: readonly FightNote[]): UntrackedHead[] {
  return notes.flatMap((note) => {
    if (note.kind !== 'untracked' || !note.combatantId || !note.head) return [];
    const c = combatantById(fight, note.combatantId);
    if (!c) return [];
    return [
      {
        combatantId: c.id,
        head: note.head,
        name: headName(c, note.head),
        amount: note.amount ?? 0,
      },
    ];
  });
}

/** Die Zeilen in der Reihenfolge der Initiative – wie die Reihe links (etwa „Wessen Zug“). */
export const rowsByInitiative = (fight: Fight): Combatant[] =>
  turnOrder(fight).flatMap((row) => (row.combatant ? [row.combatant] : []));

/** Der jüngste Schritt im Logbuch, der noch gilt – an ihm hängt das Angebot einer Meldung. */
export const lastStepId = (fight: Fight | undefined): string | null =>
  fight?.log.findLast((step) => !step.undone)?.id ?? null;

/**
 * „TP hier führen“ kommt nach einer Meldung, die 12 s stehen bleibt: Ist der Schaden inzwischen
 * zurückgenommen („Zurück“), wird nichts mehr abgezogen – nur der Höchstwert geführt.
 */
export function headsStill(
  heads: readonly UntrackedHead[],
  fight: Fight | undefined,
  stepId: string | null,
): UntrackedHead[] {
  const stands = !!stepId && !!fight?.log.some((step) => step.id === stepId && !step.undone);
  return stands ? [...heads] : heads.map((head) => ({ ...head, amount: 0 }));
}

/** Was nach „TP hier führen“ steht: Höchstwert, davon der Schaden eben ab (nie unter 0). */
export function heldAfter(max: number, amount: number): { hp: number; max: number } {
  const top = Math.max(1, Math.floor(max));
  return { max: top, hp: Math.max(0, top - Math.max(0, Math.floor(amount))) };
}

// ── Tasten ─────────────────────────────────────────────────────────────────

export type FightKey = 'next' | 'undo' | 'clear' | null;

/**
 * Tasten nur zusätzlich: „N“ außerhalb von Feldern = Nächster Zug, Strg+Z = Zurück (in einem
 * Feld nimmt es das Getippte zurück), Escape hebt die Ziele auf.
 */
export function fightKey(
  event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean },
  typing: boolean,
): FightKey {
  if (event.key === 'Escape') return typing ? null : 'clear';
  if (typing || event.altKey) return null;
  const mod = event.ctrlKey || event.metaKey;
  if (mod && !event.shiftKey && event.key.toLowerCase() === 'z') return 'undo';
  if (!mod && (event.key === 'n' || event.key === 'N')) return 'next';
  return null;
}

/** Steht der Fokus in einem Feld, in dem getippt wird? */
export function isTyping(target: EventTarget | null): boolean {
  if (!target || typeof (target as HTMLElement).tagName !== 'string') return false;
  const el = target as HTMLElement;
  const tag = el.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
}

/** Der Kopf eines Einzelnen (für Konzentration und Todesrettungswürfe). */
export const selfHead = (row: FightRow): Head | null =>
  row.heads.find((head) => head.key === SELF) ?? row.heads[0] ?? null;

// ── Am Zug ─────────────────────────────────────────────────────────────────

/** Was der Kopf am Zug zeigt: „4 von 6 stehen“, die Zahl der Trefferpunkte und ihre Beschriftung. */
export interface ActorFacts {
  standing: string;
  /** „31“, bei einer Truppe der Höchstwert je Kopf („9“ oder „7–9“). */
  hp: string | null;
  hpLabel: string;
  troop: boolean;
}

export function actorFacts(row: FightRow): ActorFacts {
  const live = row.heads.filter((head) => !head.gone);
  const troop = live.length > 1;
  if (troop) {
    const maxes = live.map((head) => head.max).filter((max): max is number => max !== null);
    const low = maxes.length ? Math.min(...maxes) : null;
    const high = maxes.length ? Math.max(...maxes) : null;
    return {
      standing: `${live.filter((head) => !head.down).length} von ${live.length} stehen`,
      hp: low === null ? null : low === high ? String(low) : `${low}–${high}`,
      hpLabel: 'TP je Kopf',
      troop,
    };
  }
  return {
    standing: '',
    hp: row.hp ? String(row.hp.now) : null,
    hpLabel: row.hp ? `von ${row.hp.max}` : 'TP',
    troop,
  };
}

/**
 * Eine getippte Initiative: leer = noch offen (null), „14“, „-1“, „12,5“ → Zahl; ein Wort ohne
 * Zahl ändert nichts (`'keep'` – nie still die Initiative wegnehmen).
 */
export function parseInit(text: string): number | null | 'keep' {
  const clean = text.trim();
  if (!clean) return null;
  const n = Number(clean.replace(',', '.'));
  return Number.isFinite(n) ? n : 'keep';
}

/** Ein getippter Todesrettungswurf: 1–20, sonst null. */
export function deathRoll(text: string): number | null {
  const n = parseAmount(text);
  return n !== null && n >= 1 && n <= 20 ? n : null;
}

/**
 * Nach Heilen oder temporären TP, die Wayfarer nicht gesetzt hat (tot, die vorhandenen sind
 * höher): die Ziele, für die „Trotzdem …“ gilt. Leer = nichts anzubieten.
 */
export function forceTargets(
  notes: readonly FightNote[],
  targets: readonly HpTarget[],
  kind: 'heal' | 'temp',
): HpTarget[] {
  const blocked = new Set(
    notes
      .filter((note) => note.kind === (kind === 'heal' ? 'dead' : 'temp-kept'))
      .map((note) => note.combatantId)
      .filter((id): id is string => !!id),
  );
  return targets.filter((target) => blocked.has(target.combatantId));
}
