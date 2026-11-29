import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { SELF } from '../../domain/fight';
import { dungeonAfterFight, lingeringConditions } from '../../domain/fightLinks';
import {
  DungeonLevelSchema,
  DungeonPlaySchema,
  createCreature,
  createDungeon,
  createEncounter,
  createEntity,
  type Character,
} from '../../domain/schema';
import { addFoes } from '../bestiarium/encounterActions';
import {
  applyDamageTo,
  beginDungeonFight,
  beginFight,
  endFight,
  fightFromLine,
  nextFightTurn,
  recordLingering,
  setFightCondition,
  setFightInit,
  undoFightStep,
} from './actions';

/** Erfunden: Brom (TP geführt) als einziger aktiver Gefährte. */
async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  for (const entity of Object.values(db.getSnapshot().entities))
    if (entity.kind === 'character')
      db.patch('entities', entity.id, { character: { ...entity.character, active: false } });
  const brom = db.put(
    'entities',
    createEntity({
      kind: 'character',
      name: 'Brom',
      character: { active: true, hp: 30, hpMax: 30, initiative: 2 },
    } as never),
  ) as Character;
  return { db, brom, data: () => db.getSnapshot() };
}

describe('„/kampf …“: Begegnung und Kampf aus einer Zeile', () => {
  it('nimmt ein Wesen gleichen Namens, legt Unbekanntes als Platzhalter an – Rückgängig räumt auf', async () => {
    const t = await setup();
    const runner = t.db.put(
      'creatures',
      createCreature({ name: 'Sporenläufer', block: { hp: 12 } }),
    );
    const done = fightFromLine(t.db, '2 Sporenläufer und 1 Grubenwicht');
    if (!done || 'problem' in done) throw new Error('kein Kampf');
    expect(done.created).toEqual(['Grubenwicht']);
    const encounter = t.data().encounters[done.fight.encounterId]!;
    expect(encounter.name).toBe('2 Sporenläufer und 1 Grubenwicht');
    expect(encounter.foes.filter((foe) => foe.creatureId === runner.id)).toHaveLength(2);
    expect(t.data().fights[done.fight.id]!.combatants.map((c) => c.name)).toEqual(
      expect.arrayContaining(['Brom', 'Sporenläufer-Truppe', 'Grubenwicht 1']),
    );
    done.undo();
    expect(t.data().fights[done.fight.id]).toBeUndefined();
    expect(t.data().encounters[encounter.id]).toBeUndefined();
    expect(Object.values(t.data().creatures).map((c) => c.name)).toEqual(['Sporenläufer']);
  });

  it('ohne Anzahl geschieht nichts', async () => {
    const t = await setup();
    expect(fightFromLine(t.db, 'gegen die Wachen')).toBeNull();
    expect(Object.keys(t.data().encounters)).toHaveLength(0);
  });
});

describe('Kampf auf dem Brett eines Dungeons', () => {
  async function dungeonSetup() {
    const t = await setup();
    const play = DungeonPlaySchema.parse({
      tokens: [
        { id: 'tb', name: 'Brom', kind: 'hero', characterId: t.brom.id, levelId: 'e1', x: 1, y: 1 },
        {
          id: 'tg',
          name: 'Grottenschrat',
          kind: 'foe',
          levelId: 'e1',
          x: 4,
          y: 1,
          hp: 9,
          hpMax: 11,
        },
        { id: 'tx', name: 'Besiegter', kind: 'foe', levelId: 'e1', x: 5, y: 1, hp: 0, hpMax: 7 },
        { id: 'tf', name: 'Anderswo', kind: 'foe', levelId: 'e2', x: 0, y: 0, hp: 5 },
      ],
    });
    const dungeon = t.db.put(
      'dungeons',
      createDungeon({
        name: 'Alte Zisterne',
        levels: [
          DungeonLevelSchema.parse({ id: 'e1', name: 'Oben', order: 1 }),
          DungeonLevelSchema.parse({ id: 'e2', name: 'Unten', order: 0 }),
        ],
        play,
      }),
    );
    return { ...t, dungeon };
  }

  it('stellt die Figuren auf, die stehen und auf der Ebene der Gruppe sind', async () => {
    const t = await dungeonSetup();
    const done = beginDungeonFight(t.db, t.dungeon.id);
    if ('problem' in done) throw new Error(done.problem);
    const fight = t.data().fights[done.fight.id]!;
    expect(fight.board).toEqual({ kind: 'dungeon', id: t.dungeon.id });
    expect(fight.combatants.map((c) => [c.name, c.tokenId])).toEqual([
      ['Brom', 'tb'],
      ['Grottenschrat', 'tg'],
    ]);
    expect(fight.combatants[1]!.own[SELF]).toEqual({ hp: 9, max: 11 });
    expect(t.data().encounters[fight.encounterId]!.name).toBe('Kampf in Alte Zisterne');
    done.undo();
    expect(t.data().fights[fight.id]).toBeUndefined();
    expect(t.data().encounters[fight.encounterId]).toBeUndefined();
  });

  it('das Brett folgt dem Kampf: Zug, Runde, Initiative, Trefferpunkte – und endet mit ihm', async () => {
    const t = await dungeonSetup();
    const done = beginDungeonFight(t.db, t.dungeon.id);
    if ('problem' in done) throw new Error(done.problem);
    const id = done.fight.id;
    const row = (name: string) => t.data().fights[id]!.combatants.find((c) => c.name === name)!;
    const board = () => t.data().dungeons[t.dungeon.id]!.play!;
    setFightInit(t.db, id, row('Brom').id, 15);
    setFightInit(t.db, id, row('Grottenschrat').id, 8);
    nextFightTurn(t.db, id);
    expect(board().rounds).toEqual({ turn: 'tb', moved: 0, round: 1 });
    expect(board().tokens.find((tok) => tok.id === 'tg')!.init).toBe(8);
    applyDamageTo(t.db, id, {
      amount: 4,
      type: null,
      targets: [{ combatantId: row('Grottenschrat').id }],
    });
    expect(board().tokens.find((tok) => tok.id === 'tg')!.hp).toBe(5);
    nextFightTurn(t.db, id);
    expect(board().rounds?.turn).toBe('tg');
    undoFightStep(t.db, id);
    expect(board().rounds?.turn).toBe('tb');
    endFight(t.db, id);
    expect(board().rounds).toBeNull();
  });

  it('ändert nichts, wenn alles schon stimmt', async () => {
    const t = await dungeonSetup();
    const done = beginDungeonFight(t.db, t.dungeon.id);
    if ('problem' in done) throw new Error(done.problem);
    const play = t.data().dungeons[t.dungeon.id]!.play!;
    expect(dungeonAfterFight(t.data(), play, t.data().fights[done.fight.id]!)).toBe(play);
  });
});

describe('Ende: Zustände, die bleiben', () => {
  it('bietet Zustände ohne Ende an und hält die gewählten fest', async () => {
    const t = await setup();
    const encounter = t.db.put('encounters', createEncounter({ name: 'Im Moor' }));
    const bog = t.db.put('creatures', createCreature({ name: 'Moorwurm', block: { hp: 20 } }));
    addFoes(t.db, encounter.id, bog.id, 1);
    const fight = beginFight(t.db, encounter.id);
    if ('problem' in fight) throw new Error(fight.problem);
    const brom = t.data().fights[fight.id]!.combatants.find((c) => c.name === 'Brom')!;
    setFightCondition(t.db, fight.id, brom.id, { label: 'Vergiftet', ends: null });
    setFightCondition(t.db, fight.id, brom.id, {
      label: 'Geblendet',
      ends: { at: 'end', of: brom.id, after: 1 },
    });
    const offered = lingeringConditions(t.data(), t.data().fights[fight.id]!);
    expect(offered.map((c) => `${c.name}: ${c.label}`)).toEqual(['Brom: Vergiftet']);
    const kept = recordLingering(t.db, fight.id, offered);
    expect(kept.count).toBe(1);
    const entry = Object.values(t.data().chronicle).find((e) => e.kind === 'condition')!;
    expect(entry.text).toBe('Vergiftet');
    expect(entry.condition?.entityId).toBe(t.brom.id);
    // Steht er schon in der Chronik, wird er nicht noch einmal angeboten.
    expect(lingeringConditions(t.data(), t.data().fights[fight.id]!)).toEqual([]);
    kept.undo();
    expect(Object.values(t.data().chronicle).some((e) => e.kind === 'condition')).toBe(false);
  });
});
