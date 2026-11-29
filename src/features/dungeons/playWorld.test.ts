/**
 * Was im Dungeon geschieht, erreicht die Welt: die geleitete Teilgruppe steht als Figuren da (mit
 * Trefferpunkten und Lichtern), das Aufstellen versetzt die Gruppe an den Ort des Dungeons,
 * Schaden trifft den Gefährten, „Übernehmen“ schreibt eine geheime Zeile – nie zweimal. Erfundene
 * Gruft, erfundene Gefährten.
 */
import { describe, expect, it } from 'vitest';
import { advanceTime, moveParty, sendOff } from '../../data/actions';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { addLevel, addRoom, rectCells } from '../../domain/dungeon';
import {
  patchToken,
  startPlay,
  unsyncedDungeons,
  unsyncedMinutes,
} from '../../domain/dungeonPlay';
import { ledMembers } from '../../domain/party';
import {
  createDungeon,
  createEntity,
  createTimer,
  type Character,
  type DungeonLevel,
} from '../../domain/schema';
import { enterDungeon, heroesOf, syncDungeon, writeHeroHp } from './playWorld';

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const town = db.put('entities', createEntity({ kind: 'place', name: 'Aschfurt' }));
  const crypt = db.put('entities', createEntity({ kind: 'place', name: 'Gruft der Weiden' }));
  const mate = (name: string, hp: number) =>
    db.put(
      'entities',
      createEntity({ kind: 'character', name, character: { hpMax: 20, hp } as Character['character'] }),
    ) as Character;
  const arn = mate('Arn', 20);
  const bela = mate('Bela', 12);
  const cato = mate('Cato', 18);
  const dara = mate('Dara', 9);
  moveParty(db, town.id);
  const base = addLevel({ levels: [] as DungeonLevel[] }, 'above', 'Oben');
  const level = addRoom(base.level, rectCells({ x: 0, y: 0 }, { x: 4, y: 2 }), 'Vorhalle').level;
  const dungeon = db.put(
    'dungeons',
    createDungeon({ name: 'Gruft', levels: [level], placeId: crypt.id }),
  );
  const data = () => db.getSnapshot();
  const stored = () => data().dungeons[dungeon.id]!;
  /** Stellt auf wie der erste Klick am Tisch. */
  const begin = () => {
    const play = startPlay(stored(), heroesOf(data()), level.id, { x: 1, y: 1 })!;
    db.patch('dungeons', dungeon.id, { play });
    return enterDungeon(db, stored());
  };
  return { db, data, stored, begin, town, crypt, arn, bela, cato, dara, level };
}

describe('Was im Dungeon geschieht, erreicht die Welt', () => {
  it('bei geteilter Gruppe stehen genau die Mitglieder der geleiteten Teilgruppe da', async () => {
    const { db, data, begin, town, dara } = await setup();
    sendOff(db, [dara.id], town.id, 0);
    begin();
    const heroes = data().dungeons[Object.keys(data().dungeons)[0]!]!.play!.tokens.filter(
      (t) => t.kind === 'hero',
    );
    expect(heroes).toHaveLength(ledMembers(data()).length);
    const names = heroes.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['Arn', 'Bela', 'Cato']));
    expect(names).not.toContain('Dara');
    // Mit ihren Trefferpunkten.
    expect(heroes.find((t) => t.name === 'Bela')).toMatchObject({ hp: 12, hpMax: 20 });
  });

  it('das Aufstellen setzt den Ort der Gruppe, mit Rückgängig', async () => {
    const { data, begin, town, crypt } = await setup();
    const entered = begin()!;
    expect(data().state.placeId).toBe(crypt.id);
    entered.undo();
    expect(data().state.placeId).toBe(town.id);
  });

  it('übernimmt brennende Lichter der Gruppe', async () => {
    const { db, data, begin, bela } = await setup();
    const now = data().state.now;
    db.put(
      'timers',
      createTimer({ label: 'Laterne', kind: 'light', start: now, end: now + 90, refs: [bela.id] }),
    );
    begin();
    const play = Object.values(data().dungeons)[0]!.play!;
    expect(play.tokens.find((t) => t.name === 'Bela')).toMatchObject({
      light: 'lantern',
      lightEnds: 90 * 60,
    });
  });

  it('Schaden an der Figur eines Gefährten ändert character.hp', async () => {
    const { db, data, stored, begin, cato } = await setup();
    begin();
    const before = stored().play;
    const token = before!.tokens.find((t) => t.characterId === cato.id)!;
    const after = patchToken(stored(), token.id, { hp: 7 });
    db.patch('dungeons', stored().id, { play: after });
    writeHeroHp(db, stored(), before, after);
    expect((data().entities[cato.id] as Character).character.hp).toBe(7);
  });

  it('„Übernehmen“ schreibt eine geheime Zeile – ein zweites ohne neue Minuten keine zweite', async () => {
    const { db, data, stored, begin, crypt } = await setup();
    begin();
    db.patch('dungeons', stored().id, { play: { ...stored().play!, seconds: 25 * 60 } });
    expect(unsyncedDungeons(data()).map((row) => row.minutes)).toEqual([25]);
    const from = data().state.now;
    const advance = (to: number) => void advanceTime(db, to);
    const id = syncDungeon(db, stored().id, advance)!;
    const line = data().chronicle[id]!;
    expect(line).toMatchObject({ kind: 'note', secret: true, placeId: crypt.id });
    expect(line.text).toContain('25 Minuten');
    expect(line.text).toContain('Vorhalle');
    expect(data().state.now).toBe(from + 25);
    expect(unsyncedMinutes(stored().play!)).toBe(0);
    expect(unsyncedDungeons(data())).toEqual([]);
    const count = Object.keys(data().chronicle).length;
    expect(syncDungeon(db, stored().id, advance)).toBeNull();
    expect(Object.keys(data().chronicle)).toHaveLength(count);
    // Neue Minuten: Die nächste Zeile nennt den schon berichteten Raum nicht noch einmal.
    db.patch('dungeons', stored().id, { play: { ...stored().play!, seconds: 35 * 60 } });
    const nextId = syncDungeon(db, stored().id, advance);
    const next = data().chronicle[nextId!]!;
    expect(next.text).toContain('10 Minuten');
    expect(next.text).not.toContain('Vorhalle');
  });
});
