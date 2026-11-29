/**
 * Was im Dungeon geschieht, erreicht die Welt: Wer mitspielt (die geleitete Teilgruppe mit ihren
 * Trefferpunkten und Lichtern), wohin die Gruppe dabei geht (`moveParty` zum Ort des Dungeons),
 * Schaden an Gefährten (`character.hp`) und die Zeile in der Chronik beim Übernehmen. Ein
 * Probelauf rührt die Welt nie an.
 */
import type { CampaignDb } from '../../data/db';
import { moveParty } from '../../data/actions';
import { recordEntry, removeRecorded } from '../../data/record';
import { activeParty } from '../../domain/derive';
import {
  dungeonReport,
  inTrial,
  markSynced,
  unsyncedMinutes,
  type HeroInit,
} from '../../domain/dungeonPlay';
import { ledMembers } from '../../domain/party';
import type { CampaignData, Dungeon, DungeonLight, DungeonPlay, Timer } from '../../domain/schema';
import { burningLights } from '../../domain/underground';
import { marchRows } from '../gruppe/march';

/** Welches Licht am Tisch eine Wirkung der Art `light` ist – nach ihrem Namen. */
export function dungeonLightOf(timer: Pick<Timer, 'label'>): DungeonLight {
  const label = timer.label.toLowerCase();
  if (label.includes('laterne')) return 'lantern';
  if (label.includes('zauber') || label.includes('licht')) return 'spell';
  return 'torch';
}

/**
 * Wer mitspielt: die Mitglieder der geleiteten Teilgruppe (ohne Ruhende) in Marschordnung, mit
 * ihren Trefferpunkten und den Lichtern der Gruppe – sonst vier freie Figuren.
 */
export function heroesOf(data: CampaignData): HeroInit[] {
  const led = new Set(ledMembers(data));
  const party = activeParty(data).filter((mate) => led.has(mate.id));
  if (party.length === 0)
    return [1, 2, 3, 4].map((n) => ({ name: `Figur ${n}`, speed: 30, passive: 10 }));
  const ordered = marchRows(data)
    .flat()
    .filter((mate) => led.has(mate.id));
  const list = ordered.length === party.length ? ordered : party;
  // Lichter: erst wer eines trägt (`timer.refs`), die übrigen der Reihe nach an wer noch keines hat.
  const now = data.state.now;
  const lightOf = new Map<string, Timer>();
  const loose: Timer[] = [];
  for (const light of burningLights(data)) {
    const owner = light.refs.find((ref) => led.has(ref) && !lightOf.has(ref));
    if (owner) lightOf.set(owner, light);
    else if (!light.refs.some((ref) => data.entities[ref]?.kind === 'character')) loose.push(light);
  }
  for (const hero of list) {
    if (!loose.length) break;
    if (!lightOf.has(hero.id)) lightOf.set(hero.id, loose.shift()!);
  }
  return list.map((hero) => {
    const max = hero.character.hpMax;
    const hpMax = max && max > 0 ? max : null;
    const hp = hero.character.hp ?? hpMax;
    const light = lightOf.get(hero.id);
    return {
      name: hero.name,
      characterId: hero.id,
      speed: hero.character.speed || 30,
      darkvision: hero.character.darkvision ?? 0,
      passive: hero.character.passivePerception ?? 10,
      hp: hp === null ? null : Math.max(0, hp),
      hpMax,
      ...(light
        ? { light: dungeonLightOf(light), lightEnds: Math.max(0, (light.end - now) * 60) }
        : {}),
    };
  });
}

/**
 * Die Gruppe betritt den Dungeon: Gehört er zu einem Ort, an dem sie nicht steht, zieht sie dorthin
 * (`moveParty`, ohne Zeit). `undo` nimmt den Ortswechsel zurück; null = nichts zu tun.
 */
export function enterDungeon(
  db: CampaignDb,
  dungeon: Dungeon,
): { placeId: string; undo: () => void } | null {
  const data = db.getSnapshot();
  const placeId = dungeon.placeId ?? null;
  if (inTrial(dungeon) || !placeId || data.entities[placeId]?.kind !== 'place') return null;
  if (data.state.placeId === placeId) return null;
  const entry = moveParty(db, placeId);
  if (!entry) return null;
  return {
    placeId,
    undo: () => {
      removeRecorded(db, entry.id);
    },
  };
}

/** Trefferpunkte der Figuren von Gefährten, die sich geändert haben: Gefährte → neue TP. */
export function heroHpChanges(
  before: DungeonPlay | null,
  after: DungeonPlay | null,
): { characterId: string; hp: number }[] {
  if (!after) return [];
  const old = new Map((before?.tokens ?? []).map((t) => [t.id, t.hp] as const));
  return after.tokens
    .filter(
      (t) => t.kind === 'hero' && t.characterId && t.hp !== null && old.has(t.id) && old.get(t.id) !== t.hp,
    )
    .map((t) => ({ characterId: t.characterId!, hp: t.hp! }));
}

/** Schreibt Schaden an Figuren von Gefährten in ihre Trefferpunkte (`character.hp`). */
export function writeHeroHp(
  db: CampaignDb,
  dungeon: Dungeon,
  before: DungeonPlay | null,
  after: DungeonPlay | null,
): void {
  if (inTrial(dungeon)) return;
  const changes = heroHpChanges(before, after);
  if (!changes.length) return;
  db.batch(() => {
    for (const { characterId, hp } of changes) {
      const hero = db.getSnapshot().entities[characterId];
      if (hero?.kind !== 'character' || hero.character.hp === hp) continue;
      db.patch('entities', characterId, { character: { ...hero.character, hp } });
    }
  });
}

/**
 * Übernimmt die Minuten des Dungeons in die Weltzeit (`advance`) und schreibt eine geheime,
 * zusammengefasste Zeile in die Chronik. Ohne neue Minuten oder im Probelauf geschieht nichts.
 * Gibt die Zeile zurück.
 */
export function syncDungeon(
  db: CampaignDb,
  dungeonId: string,
  advance: (to: number) => void,
): string | null {
  const dungeon = db.getSnapshot().dungeons[dungeonId];
  const play = dungeon?.play;
  if (!dungeon || !play || inTrial(dungeon)) return null;
  const minutes = unsyncedMinutes(play);
  if (minutes < 1) return null;
  advance(db.getSnapshot().state.now + minutes);
  const report = dungeonReport(dungeon, minutes);
  let entryId: string | null = null;
  if (report) {
    const placeId = dungeon.placeId ?? null;
    const made = recordEntry(db, {
      kind: 'note',
      text: report.text,
      secret: true,
      auto: true,
      ...(placeId && db.getSnapshot().entities[placeId] ? { placeId, refs: [placeId] } : {}),
    });
    if ('entry' in made) entryId = made.entry.id;
  }
  const synced = markSynced(play, minutes);
  db.patch('dungeons', dungeonId, {
    play: report ? { ...synced, reported: report.reported } : synced,
  });
  return entryId;
}
