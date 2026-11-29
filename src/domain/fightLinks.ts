/**
 * Anschlüsse des Kampfes (`docs/KAMPF.md`, K3) – rein, ohne Datenbank:
 *
 * - „/kampf 3 Duergar und 1 Basilisk“ in der Mitschrift: `fightLine` liest Anzahl und Name.
 * - Dungeon: `fightFromDungeon` stellt den Kampf aus den Figuren auf dem Brett auf,
 *   `dungeonAfterFight` lässt das Brett dem Kampf folgen (wer dran ist, Runde, Initiative,
 *   Trefferpunkte) – nur in diese Richtung: Der Kampf führt.
 * - Ende: `lingeringConditions` sagt, welche Zustände der Gefährten ohne Ende noch stehen – sie
 *   werden beim Festhalten angeboten, nie still übertragen.
 */
import { SELF, combatantOfCharacter, freeCombatant } from './fight';
import {
  createFight,
  type CampaignData,
  type Combatant,
  type Dungeon,
  type DungeonPlay,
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

/**
 * Liest „3 Duergar und 1 Basilisk“, „gegen zwei Ghule, einen Wicht“, „4× Goblin“. Jede Gruppe
 * braucht eine Anzahl – fehlt sie irgendwo, ist es kein Aufruf zum Kampf, sondern ein Satz für die
 * Chronik (null). Gleiche Namen werden zusammengezählt.
 */
export function fightLine(text: string): FightLineGroup[] | null {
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

/**
 * Stellt einen Kampf aus dem Brett eines Dungeons auf: jede Figur, die noch steht – Gefährten mit
 * ihren Trefferpunkten (`character.hp`), freie Figuren und Gegner mit denen ihrer Figur (im Kampf
 * geführt). Gegner nur auf den Ebenen, auf denen Gefährten stehen. Eine schon gewürfelte
 * Initiative der Figur gilt, der Bonus eines Bewohners auch. Die Figur hängt über `tokenId` daran.
 */
export function fightFromDungeon(
  data: CampaignData,
  dungeon: Dungeon,
  options: { encounterId: string; at: number; sessionId?: string | null },
): Fight | { problem: string } {
  const play = dungeon.play;
  if (!play?.tokens.length) return { problem: 'Auf dem Brett steht noch keine Figur.' };
  const heroLevels = new Set(play.tokens.filter((t) => t.kind === 'hero').map((t) => t.levelId));
  const bonus = new Map(
    dungeon.levels.flatMap((level) => level.dwellers.map((d) => [d.id, d.initBonus] as const)),
  );
  const combatants: Combatant[] = [];
  for (const token of play.tokens) {
    if (token.hp === 0) continue;
    if (token.kind === 'foe' && heroLevels.size > 0 && !heroLevels.has(token.levelId)) continue;
    const hero = token.characterId ? data.entities[token.characterId] : undefined;
    let c: Combatant;
    if (token.kind === 'hero' && hero?.kind === 'character') c = combatantOfCharacter(hero);
    else {
      c = freeCombatant(token.name.trim() || (token.kind === 'foe' ? 'Gegner' : 'Figur'), {
        side: token.kind === 'foe' ? 'foe' : 'ally',
        hp: null,
        initBonus: token.dwellerId ? (bonus.get(token.dwellerId) ?? 0) : 0,
      });
      const max = token.hpMax ?? token.hp;
      if (max && max > 0)
        c = { ...c, own: { [SELF]: { hp: Math.min(token.hp ?? max, max), max } } };
    }
    combatants.push({ ...c, init: token.init, tokenId: token.id });
  }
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

/**
 * Das Brett folgt dem Kampf: Wer im Kampf dran ist, ist auf dem Brett am Zug (die gegangene
 * Strecke beginnt mit jedem neuen Zug bei null), Runde und Initiative wie im Kampf, die
 * Trefferpunkte der Figuren wie im Kampf bzw. am Gefährten. Ein beendeter Kampf beendet die
 * Runden auf dem Brett. Ändert sich nichts, kommt derselbe Stand zurück.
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
  }
  if (!changed && rounds === play.rounds) return play;
  return { ...play, tokens, rounds };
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
 * („Neil bleibt vergiftet – festhalten?“). Was die Chronik für ihn schon als offenen Zustand gleichen
 * Wortlauts führt (oder der Gefährte als Zustand trägt), fehlt. Wer gefallen oder aus dem Kampf ist, zählt mit; Zustände mit Dauer nicht.
 */
export function lingeringConditions(data: CampaignData, fight: Fight): LingeringCondition[] {
  const open = new Set(
    Object.values(data.chronicle)
      .filter((entry) => entry.kind === 'condition' && entry.condition && !entry.condition.ended)
      .filter(
        (entry) =>
          !Object.values(data.chronicle).some(
            (other) => other.condition?.ended && other.condition.endsId === entry.id,
          ),
      )
      .map((entry) => `${entry.condition!.entityId}:${entry.text.trim().toLocaleLowerCase('de')}`),
  );
  const out: LingeringCondition[] = [];
  const seen = new Set<string>();
  for (const c of fight.combatants) {
    if (c.ref.kind !== 'character') continue;
    const entity = data.entities[c.ref.id];
    if (entity?.kind !== 'character') continue;
    for (const condition of c.conditions) {
      if (condition.ends) continue;
      const label = condition.label.trim();
      if (!label) continue;
      const key = `${entity.id}:${label.toLocaleLowerCase('de')}`;
      const listed = entity.character.conditions.some(
        (word) => word.trim().toLocaleLowerCase('de') === label.toLocaleLowerCase('de'),
      );
      if (listed || open.has(key) || seen.has(key)) continue;
      seen.add(key);
      out.push({ key, characterId: entity.id, name: entity.name, label });
    }
  }
  return out;
}
