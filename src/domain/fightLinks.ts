/**
 * Anschlüsse des Kampfes (`docs/KAMPF.md`, K3) – rein, ohne Datenbank:
 *
 * - „/kampf 3 Duergar und 1 Basilisk“ in der Mitschrift: `fightLine` liest Anzahl und Name.
 * - Dungeon: `fightFromDungeon` stellt den Kampf aus den Figuren auf dem Brett auf,
 *   `dungeonAfterFight` lässt das Brett dem Kampf folgen (wer dran ist, Runde, Initiative,
 *   Trefferpunkte) – nur in diese Richtung: Der Kampf führt.
 *   Solange der Kampf läuft, nimmt „Zurück“ auf dem Brett nur Stellung und Sicht zurück
 *   (`boardBackInFight`), und Trefferpunkte oder Initiative, die dort von Hand geändert werden,
 *   gehen über den Kampf (`boardEditInFight`).
 * - Ende: `lingeringConditions` sagt, welche Zustände der Gefährten ohne Ende noch stehen – sie
 *   werden beim Festhalten angeboten, nie still übertragen.
 */
import { FRESH_DEATH } from './damage';
import { backTo } from './dungeonPlay';
import { SELF, combatantOfCharacter, freeCombatant, joinFight, type FightChange } from './fight';
import { activeConditions } from './history';
import {
  createFight,
  type CampaignData,
  type Combatant,
  type Dungeon,
  type DungeonPlay,
  type DungeonToken,
  type Fight,
} from './schema';

// ── Mitschrift ─────────────────────────────────────────────────────────────

/** Eine Gruppe aus der Zeile: so viele von diesem Wesen. */
export interface FightLineGroup {
  count: number;
  name: string;
}

const NUMBER_WORDS: Record<string, number> = {
  ein: 1,
  eine: 1,
  einen: 1,
  einem: 1,
  einer: 1,
  zwei: 2,
  drei: 3,
  vier: 4,
  fünf: 5,
  fuenf: 5,
  sechs: 6,
  sieben: 7,
  acht: 8,
  neun: 9,
  zehn: 10,
  elf: 11,
  zwölf: 12,
  zwoelf: 12,
};

/** Höchstens so viele Exemplare je Gruppe (wie `addFoes`). */
export const FIGHT_LINE_MAX = 30;

/** So viele Wörter darf der Name eines Wesens haben, das es im Bestiarium noch nicht gibt. */
export const FIGHT_LINE_NEW_WORDS = 2;

/**
 * Taugt das Wort als Name eines neuen Wesens? Ein Wort („Ghule“, „ork“) oder zwei, deren letztes
 * groß geschrieben ist („Riesige Spinne“) – „Wolf greift an“, „Schlägerei in der Taverne“, „Wölfe
 * besiegt“ sind Sätze. Nie geraten: im Zweifel bleibt die Zeile ein Satz für die Chronik.
 */
const looksLikeName = (name: string): boolean => {
  const words = name.split(' ').filter(Boolean);
  if (words.length > FIGHT_LINE_NEW_WORDS) return false;
  return words.length === 1 || /^\p{Lu}/u.test(words[words.length - 1]!);
};

/**
 * Liest „3 Duergar und 1 Basilisk“, „gegen zwei Ghule, einen Wicht“, „4× Goblin“. Jede Gruppe
 * braucht eine Anzahl – fehlt sie irgendwo, ist es kein Aufruf zum Kampf, sondern ein Satz für die
 * Chronik (null). Gleiche Namen werden zusammengezählt. Ein Name, den `known` nicht kennt (ein
 * Wesen des Bestiariums), muss wie ein Name aussehen (`looksLikeName`) – sonst ist es ein Satz
 * („Ein Wolf greift an“, „2 Banditen überfallen uns am Pass“).
 */
export function fightLine(
  text: string,
  known: (name: string) => boolean = () => false,
): FightLineGroup[] | null {
  const body = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(gegen|mit)\s+/i, '')
    .replace(/[.!]+$/, '')
    .trim();
  if (!body) return null;
  const parts = body
    .split(/\s*(?:,|;|\+|&|\bund\b|\bsowie\b)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  const groups: FightLineGroup[] = [];
  for (const part of parts) {
    const match = /^(\d{1,3}|[a-zäöüß]+)\s*[x×]?\s+(.+)$/i.exec(part);
    if (!match) return null;
    const word = match[1]!.toLocaleLowerCase('de');
    const count = /^\d+$/.test(word) ? Number(word) : NUMBER_WORDS[word];
    if (!count || count < 1) return null;
    const name = match[2]!.replace(/^[x×]\s*/, '').trim();
    if (!name || name.length > 80 || /^\d/.test(name)) return null;
    if (!known(name) && !looksLikeName(name)) return null;
    const same = groups.find(
      (group) => group.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'),
    );
    if (same) same.count = Math.min(FIGHT_LINE_MAX, same.count + count);
    else groups.push({ count: Math.min(FIGHT_LINE_MAX, count), name });
  }
  return groups;
}

/** Der Name der Begegnung aus der Zeile: „3 Duergar und 1 Basilisk“. */
export function fightLineTitle(groups: readonly FightLineGroup[]): string {
  const parts = groups.map((group) => `${group.count} ${group.name}`);
  return parts.length > 1
    ? `${parts.slice(0, -1).join(', ')} und ${parts[parts.length - 1]}`
    : (parts[0] ?? 'Kampf');
}

// ── Dungeon ────────────────────────────────────────────────────────────────

/** Der Bewohner hinter einer Figur. */
const dwellerOf = (dungeon: Dungeon, token: DungeonToken) =>
  token.dwellerId
    ? dungeon.levels.flatMap((level) => level.dwellers).find((d) => d.id === token.dwellerId)
    : undefined;

/** Ist der Gegner im Kampf – hat er die Gruppe bemerkt, oder hat sie ihn gesehen und er schläft nicht? */
function foeEngaged(dungeon: Dungeon, play: DungeonPlay, token: DungeonToken): boolean {
  if (token.alert) return true;
  if (!play.spotted.includes(token.id)) return false;
  return !dwellerOf(dungeon, token)?.asleep || !!token.heard;
}

/** Steht die Figur noch – oder ist sie ein Gefährte (am Boden gehört er liegend in den Kampf)? */
const fightable = (data: CampaignData, token: DungeonToken): boolean =>
  token.hp !== 0 ||
  (token.kind === 'hero' &&
    !!token.characterId &&
    data.entities[token.characterId]?.kind === 'character');

/** Die Zeile im Kampf für eine Figur des Bretts (mit `tokenId`). */
function tokenCombatant(data: CampaignData, dungeon: Dungeon, token: DungeonToken): Combatant {
  const hero = token.characterId ? data.entities[token.characterId] : undefined;
  let c: Combatant;
  if (token.kind === 'hero' && hero?.kind === 'character') {
    c = combatantOfCharacter(hero);
    // Liegt die Figur bei 0, ohne dass seine Trefferpunkte geführt werden: „liegt bei 0“.
    if (token.hp === 0 && typeof hero.character.hp !== 'number') c = { ...c, death: FRESH_DEATH };
  } else {
    c = freeCombatant(token.name.trim() || (token.kind === 'foe' ? 'Gegner' : 'Figur'), {
      side: token.kind === 'foe' ? 'foe' : 'ally',
      hp: null,
      initBonus: dwellerOf(dungeon, token)?.initBonus ?? 0,
    });
    const max = token.hpMax ?? token.hp;
    if (max && max > 0) c = { ...c, own: { [SELF]: { hp: Math.min(token.hp ?? max, max), max } } };
  }
  return { ...c, init: token.init, tokenId: token.id };
}

/**
 * Stellt einen Kampf aus dem Brett eines Dungeons auf: Gefährten mit ihren Trefferpunkten
 * (`character.hp` – auch wer schon bei 0 liegt, er würfelt Todesrettungswürfe), freie Figuren, die
 * noch stehen, und Gegner mit denen ihrer Figur (im Kampf geführt). Gegner nur auf den Ebenen, auf
 * denen Gefährten stehen, und nur, wer im Kampf ist (`foeEngaged`: hat die Gruppe bemerkt oder
 * wurde gesehen und schläft nicht) – ist das keiner, alle, die dort stehen. Die übrigen bietet
 * `boardFoesLeft` an. Eine schon gewürfelte Initiative der Figur gilt, der Bonus eines Bewohners
 * auch. Die Figur hängt über `tokenId` daran.
 */
export function fightFromDungeon(
  data: CampaignData,
  dungeon: Dungeon,
  options: { encounterId: string; at: number; sessionId?: string | null },
): Fight | { problem: string } {
  const play = dungeon.play;
  if (!play?.tokens.length) return { problem: 'Auf dem Brett steht noch keine Figur.' };
  const heroLevels = new Set(play.tokens.filter((t) => t.kind === 'hero').map((t) => t.levelId));
  const foes = play.tokens.filter(
    (t) => t.kind === 'foe' && t.hp !== 0 && (heroLevels.size === 0 || heroLevels.has(t.levelId)),
  );
  const engaged = foes.filter((t) => foeEngaged(dungeon, play, t));
  const taken = new Set((engaged.length ? engaged : foes).map((t) => t.id));
  const combatants = play.tokens
    .filter((token) => (token.kind === 'foe' ? taken.has(token.id) : fightable(data, token)))
    .map((token) => tokenCombatant(data, dungeon, token));
  if (!combatants.length) return { problem: 'Auf dem Brett steht niemand mehr.' };
  return createFight({
    encounterId: options.encounterId,
    placeId: dungeon.placeId ?? data.state.placeId,
    sessionId: options.sessionId ?? null,
    startedAt: options.at,
    combatants,
    board: { kind: 'dungeon', id: dungeon.id },
  });
}

/** Gegner auf dem Brett, die noch stehen und nicht in der Reihe des Kampfes sind (alle Ebenen). */
export function boardFoesLeft(dungeon: Dungeon, fight: Fight): DungeonToken[] {
  const inFight = new Set(fight.combatants.map((c) => c.tokenId).filter(Boolean));
  return (dungeon.play?.tokens ?? []).filter(
    (t) => t.kind === 'foe' && t.hp !== 0 && !inFight.has(t.id),
  );
}

/**
 * Holt Figuren des Bretts in den Kampf – ein Schritt, mit `tokenId`, sodass sie dem Kampf folgen.
 * Wer mitten in der Runde dazukommt, handelt ab der nächsten (`joinFight`).
 */
export function joinFromBoard(
  data: CampaignData,
  dungeon: Dungeon,
  fight: Fight,
  tokenIds: readonly string[],
): FightChange | { problem: string } {
  const inFight = new Set(fight.combatants.map((c) => c.tokenId).filter(Boolean));
  const tokens = (dungeon.play?.tokens ?? []).filter(
    (t) => tokenIds.includes(t.id) && !inFight.has(t.id),
  );
  if (!tokens.length) return { problem: 'Diese Figuren stehen schon in der Reihe.' };
  let result: FightChange | null = null;
  const texts: string[] = [];
  for (const token of tokens) {
    result = joinFight(result?.fight ?? fight, tokenCombatant(data, dungeon, token));
    texts.push(result.text);
  }
  return { ...result!, text: texts.join(' ') };
}

/**
 * Das Brett folgt dem Kampf: Wer im Kampf dran ist, ist auf dem Brett am Zug (die gegangene
 * Strecke beginnt mit jedem neuen Zug bei null), Runde und Initiative wie im Kampf, die
 * Trefferpunkte der Figuren wie im Kampf bzw. am Gefährten. Hat der Kampf noch nicht begonnen
 * (Runde 0), steht das Brett schon in Runden, niemand am Zug – so zieht dort nichts von selbst,
 * bis „Kampf beginnen“. Ein beendeter Kampf beendet die Runden auf dem Brett. Ändert sich nichts,
 * kommt derselbe Stand zurück.
 */
export function dungeonAfterFight(
  data: Pick<CampaignData, 'entities'>,
  play: DungeonPlay,
  fight: Fight,
): DungeonPlay {
  if (fight.status === 'ended') return play.rounds ? { ...play, rounds: null } : play;
  const byToken = new Map(
    fight.combatants.filter((c) => c.tokenId).map((c) => [c.tokenId!, c] as const),
  );
  let changed = false;
  const tokens = play.tokens.map((token) => {
    const c = byToken.get(token.id);
    if (!c) return token;
    let hp = token.hp;
    if (c.ref.kind === 'character') {
      const entity = data.entities[c.ref.id];
      const own = entity?.kind === 'character' ? entity.character.hp : null;
      if (typeof own === 'number') hp = own;
    } else {
      const own = c.own[SELF];
      if (own) hp = own.hp;
    }
    if (hp === token.hp && c.init === token.init) return token;
    changed = true;
    return { ...token, hp, init: c.init };
  });
  let rounds = play.rounds;
  if (fight.round > 0) {
    const turnToken = fight.combatants.find((c) => c.id === fight.turn)?.tokenId ?? null;
    const moved = play.rounds && play.rounds.turn === turnToken ? play.rounds.moved : 0;
    if (
      !play.rounds ||
      play.rounds.turn !== turnToken ||
      play.rounds.round !== fight.round ||
      play.rounds.moved !== moved
    )
      rounds = { turn: turnToken, moved, round: fight.round };
  } else if (!play.rounds) rounds = { turn: null, moved: 0, round: 1 };
  if (!changed && rounds === play.rounds) return play;
  return { ...play, tokens, rounds };
}

/**
 * „Zurück“ auf dem Brett, während ein Kampf dort läuft: Stellung, Sicht, Türen und Zeit kommen
 * zurück (`backTo`), Trefferpunkte, Initiative, Runde und Zug bleiben die des Kampfes – sonst
 * schriebe das Brett alte Trefferpunkte an den Gefährten zurück, und das Logbuch nennte einen
 * Schaden, den es nicht mehr gibt. Im Kampf nimmt „Zug zurück“ zurück.
 */
export function boardBackInFight(
  data: Pick<CampaignData, 'entities'>,
  past: DungeonPlay | null,
  now: DungeonPlay | null,
  fight: Fight | null,
): DungeonPlay | null {
  const back = backTo(past, now);
  if (!back || !fight || fight.status !== 'running') return back;
  return dungeonAfterFight(data, back, fight);
}

/** Was eine Änderung an einer Figur auf dem Brett im laufenden Kampf bedeutet. */
export interface BoardEdit {
  /** Trefferpunkte, die der Kampf hier führt (Gegner und freie Figuren); null = nicht mehr. */
  hp?: { combatantId: string; value: { hp: number; max: number } | null };
  /** Initiative der Zeile im Kampf. */
  init?: { combatantId: string; value: number | null };
  /** Was das Brett selbst schreibt. */
  rest: Partial<Omit<DungeonToken, 'id'>>;
}

/**
 * Trefferpunkte und Initiative einer Figur, die im Kampf steht, führt der Kampf: Eine Änderung auf
 * dem Brett geht dorthin (Trefferpunkte eines Gefährten stehen am Gefährten und gehen weiter über
 * das Brett). Alles Übrige schreibt das Brett. Ohne Kampf oder ohne Zeile: alles das Brett.
 */
export function boardEditInFight(
  fight: Fight | null,
  token: DungeonToken,
  change: Partial<Omit<DungeonToken, 'id'>>,
): BoardEdit {
  const c = fight?.combatants.find((entry) => entry.tokenId === token.id);
  if (!c) return { rest: change };
  const rest = { ...change };
  const edit: BoardEdit = { rest };
  if ('init' in change) {
    edit.init = { combatantId: c.id, value: change.init ?? null };
    delete rest.init;
  }
  if (c.ref.kind !== 'character' && ('hp' in change || 'hpMax' in change)) {
    const own = c.own[SELF];
    const hp = 'hp' in change ? (change.hp ?? null) : (own?.hp ?? token.hp);
    const max = 'hpMax' in change ? (change.hpMax ?? null) : (own?.max ?? token.hpMax);
    const top = max ?? hp;
    edit.hp = {
      combatantId: c.id,
      value: hp === null || !top ? null : { hp: Math.min(hp, top), max: top },
    };
    delete rest.hp;
    delete rest.hpMax;
  }
  return edit;
}

/** Der laufende Kampf auf dem Brett dieses Dungeons. */
export function fightOnBoard(
  data: Pick<CampaignData, 'fights'>,
  kind: 'dungeon' | 'hex',
  boardId: string,
): Fight | null {
  return (
    Object.values(data.fights).find(
      (fight) =>
        fight.status === 'running' && fight.board?.kind === kind && fight.board.id === boardId,
    ) ?? null
  );
}

// ── Ende ───────────────────────────────────────────────────────────────────

/** Ein Zustand eines Gefährten, der mit dem Kampf nicht von selbst endet. */
export interface LingeringCondition {
  key: string;
  characterId: string;
  name: string;
  label: string;
}

/**
 * Zustände der Gefährten ohne Ende („bis von Hand entfernt“) – beim Ende des Kampfes angeboten
 * („Neil bleibt vergiftet – festhalten?“). Was die Chronik für ihn jetzt als offenen Zustand gleichen
 * Wortlauts führt (`activeConditions`) oder der Gefährte als Zustand trägt, fehlt. Wer gefallen
 * oder aus dem Kampf ist, zählt mit; Zustände mit Dauer nicht.
 */
export function lingeringConditions(data: CampaignData, fight: Fight): LingeringCondition[] {
  const out: LingeringCondition[] = [];
  const seen = new Set<string>();
  const word = (text: string) => text.trim().toLocaleLowerCase('de');
  for (const c of fight.combatants) {
    if (c.ref.kind !== 'character') continue;
    const entity = data.entities[c.ref.id];
    if (entity?.kind !== 'character') continue;
    const open = new Set(activeConditions(data, entity.id).map(({ entry }) => word(entry.text)));
    for (const condition of c.conditions) {
      if (condition.ends) continue;
      const label = condition.label.trim();
      if (!label) continue;
      const key = `${entity.id}:${word(label)}`;
      const listed = entity.character.conditions.some((w) => word(w) === word(label));
      if (listed || open.has(word(label)) || seen.has(key)) continue;
      seen.add(key);
      out.push({ key, characterId: entity.id, name: entity.name, label });
    }
  }
  return out;
}
