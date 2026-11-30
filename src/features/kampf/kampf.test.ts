import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { encounterView } from '../../domain/creature';
import { downState, fightHints, headsOf, runningFight, type Die } from '../../domain/fight';
import {
  createCreature,
  createEncounter,
  createEntity,
  createTimer,
  type Character,
} from '../../domain/schema';
import { addFoes, recordFight, removeEncounter, setFoeHp } from '../bestiarium/encounterActions';
import {
  addCombatant,
  applyDamageTo,
  beginFight,
  concentrationResult,
  endFight,
  finishFight,
  giveTempHp,
  healTo,
  holdHpHere,
  nextFightTurn,
  recordDeathSave,
  rollFightInits,
  setDeathSaves,
  setFightCondition,
  setFightConditions,
  setFightInit,
  takeFightTime,
  undoFightStep,
} from './actions';

const dice = (...values: number[]): Die => {
  let at = 0;
  return () => values[at++ % values.length]!;
};

/** Erfunden: Brom (TP geführt), Sef (ohne TP), zwei Sporenläufer und der Einzelne Krummzahn. */
async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  for (const entity of Object.values(db.getSnapshot().entities))
    if (entity.kind === 'character')
      db.patch('entities', entity.id, { character: { ...entity.character, active: false } });
  const mate = (name: string, more: Partial<Character['character']>) =>
    db.put(
      'entities',
      createEntity({ kind: 'character', name, character: { active: true, ...more } } as never),
    ) as Character;
  const brom = mate('Brom', { hp: 30, hpMax: 30, initiative: 2 });
  const sef = mate('Sef', {});
  const runner = db.put(
    'creatures',
    createCreature({ name: 'Sporenläufer', block: { hp: 12, ac: 13 } }),
  );
  const tooth = db.put(
    'creatures',
    createCreature({ name: 'Krummzahn', kind: 'individual', block: { hp: 40 } }),
  );
  const encounter = db.put('encounters', createEncounter({ name: 'In der Pilzhöhle' }));
  addFoes(db, encounter.id, runner.id, 2);
  addFoes(db, encounter.id, tooth.id, 1);
  const fight = beginFight(db, encounter.id);
  if ('problem' in fight) throw new Error(fight.problem);
  const data = () => db.getSnapshot();
  const row = (name: string) => data().fights[fight.id]!.combatants.find((c) => c.name === name)!;
  return { db, brom, sef, runner, tooth, encounter, fightId: fight.id, data, row };
}

describe('Kampf – Befehle', () => {
  it('beginnt einmal je Begegnung; der laufende ist der laufende', async () => {
    const t = await setup();
    const again = beginFight(t.db, t.encounter.id);
    expect('problem' in again ? null : again.id).toBe(t.fightId);
    expect(runningFight(t.data())?.id).toBe(t.fightId);
    expect(
      t
        .data()
        .fights[t.fightId]!.combatants.map((c) => c.name)
        .sort(),
    ).toEqual(['Brom', 'Krummzahn', 'Sef', 'Sporenläufer-Truppe']);
  });

  it('Schaden schreibt die TP dorthin, wo sie stehen – Exemplar, Einzelner, Gefährte', async () => {
    const t = await setup();
    const troop = t.row('Sporenläufer-Truppe');
    const first = troop.ref.kind === 'foes' ? troop.ref.foeIds[0]! : '';
    const result = applyDamageTo(t.db, t.fightId, {
      amount: 5,
      type: 'piercing',
      targets: [
        { combatantId: troop.id, head: first },
        { combatantId: t.row('Krummzahn').id },
        { combatantId: t.row('Brom').id },
      ],
    });
    expect('problem' in result).toBe(false);
    expect(t.data().encounters[t.encounter.id]!.foes.find((f) => f.id === first)!.hp).toBe(7);
    expect(t.data().creatures[t.tooth.id]!.hpNow).toBe(35);
    expect((t.data().entities[t.brom.id] as Character).character.hp).toBe(25);
    expect(t.data().fights[t.fightId]!.log.at(-1)!.text).toContain('Sporenläufer-Truppe 1: 5 Stich');
    // Die Begegnung sieht dieselben Trefferpunkte – nichts doppelt.
    expect(encounterView(t.data(), t.data().encounters[t.encounter.id]!).foes[0]!.hp).toBe(7);
  });

  it('Zurück nimmt Schaden samt Trefferpunkten zurück; nach Änderung anderswo nicht', async () => {
    const t = await setup();
    applyDamageTo(t.db, t.fightId, {
      amount: 8,
      type: null,
      targets: [{ combatantId: t.row('Krummzahn').id }, { combatantId: t.row('Brom').id }],
    });
    expect(undoFightStep(t.db, t.fightId)).toMatchObject({
      text: expect.stringContaining('Krummzahn: 8'),
    });
    expect(t.data().creatures[t.tooth.id]!.hpNow).toBeNull();
    expect((t.data().entities[t.brom.id] as Character).character.hp).toBe(30);
    expect(t.data().fights[t.fightId]!.log.at(-1)!.undone).toBe(true);
    // Neu getroffen, dann im Bestiarium geändert: „Zurück“ lässt es stehen.
    applyDamageTo(t.db, t.fightId, {
      amount: 4,
      type: null,
      targets: [{ combatantId: t.row('Sporenläufer-Truppe').id }],
    });
    const foe = t.data().encounters[t.encounter.id]!.foes[0]!;
    setFoeHp(t.db, t.encounter.id, foe.id, 2);
    expect(undoFightStep(t.db, t.fightId)).toHaveProperty('problem');
    expect(t.data().encounters[t.encounter.id]!.foes[0]!.hp).toBe(2);
  });

  it('Runden, Initiative, Zustände – und die Zeit nur auf Klick', async () => {
    const t = await setup();
    setFightInit(t.db, t.fightId, t.row('Sef').id, 17);
    rollFightInits(t.db, t.fightId, dice(10));
    expect(t.data().fights[t.fightId]!.combatants.every((c) => c.init !== null)).toBe(true);
    nextFightTurn(t.db, t.fightId, dice(1));
    const fight = t.data().fights[t.fightId]!;
    expect(fight.round).toBe(1);
    expect(fight.combatants.find((c) => c.id === fight.turn)!.name).toBe('Sef');
    setFightCondition(t.db, t.fightId, t.row('Brom').id, { label: 'Liegend' });
    expect(t.row('Brom').conditions[0]!.label).toBe('Liegend');
    const now = t.data().state.now;
    expect(takeFightTime(t.db, t.fightId)).toBe(1);
    expect(t.data().state.now).toBe(now);
    expect(takeFightTime(t.db, t.fightId)).toBe(0);
  });

  it('TP hier führen, wer keine hat; Heilung bis zum Höchstwert', async () => {
    const t = await setup();
    const sef = t.row('Sef').id;
    holdHpHere(t.db, t.fightId, sef, 'self', { hp: 18, max: 18 });
    applyDamageTo(t.db, t.fightId, { amount: 10, type: null, targets: [{ combatantId: sef }] });
    expect(t.row('Sef').own.self).toEqual({ hp: 8, max: 18 });
    healTo(t.db, t.fightId, { amount: 50, targets: [{ combatantId: sef }] });
    expect(t.row('Sef').own.self).toEqual({ hp: 18, max: 18 });
    expect(headsOf(t.data(), t.data().fights[t.fightId]!, t.row('Sef'))[0]!.where).toBe('own');
    // Am Gefährten selbst steht nichts.
    expect((t.data().entities[t.sef.id] as Character).character.hp).toBeNull();
  });

  it('Konzentration verloren beendet den Zauber; zurück lässt ihn wieder laufen', async () => {
    const t = await setup();
    const now = t.data().state.now;
    const timer = t.db.put(
      'timers',
      createTimer({
        label: 'Netz',
        kind: 'spell',
        concentration: true,
        casterId: t.brom.id,
        start: now,
        end: now + 600,
      }),
    );
    const hit = applyDamageTo(t.db, t.fightId, {
      amount: 6,
      type: null,
      targets: [{ combatantId: t.row('Brom').id }],
    });
    expect('notes' in hit && hit.notes.find((n) => n.kind === 'concentration')?.dc).toBe(10);
    concentrationResult(t.db, t.fightId, t.row('Brom').id, false);
    expect(t.data().timers[timer.id]!.done).toBe(true);
    undoFightStep(t.db, t.fightId);
    expect(t.data().timers[timer.id]!.done).toBe(false);
  });

  it('dazukommen mitten im Kampf; beenden und festhalten mit dem Logbuch', async () => {
    const t = await setup();
    nextFightTurn(t.db, t.fightId, dice(1));
    const joined = addCombatant(t.db, t.fightId, { kind: 'free', name: 'Fährmann', hp: 9 });
    expect('text' in joined && joined.text).toContain('ab Runde 2');
    endFight(t.db, t.fightId);
    expect(runningFight(t.data())).toBeNull();
    const recorded = recordFight(t.db, t.encounter.id, {
      outcome: 'won',
      book: false,
      fightId: t.fightId,
    });
    if ('problem' in recorded) throw new Error(recorded.problem);
    expect(t.data().chronicle[recorded.entryId]!.fight).toMatchObject({
      outcome: 'won',
      fightId: t.fightId,
    });
  });

  it('wer die Begegnung löscht, beendet ihren Kampf mit', async () => {
    const t = await setup();
    removeEncounter(t.db, t.encounter.id);
    expect(t.data().fights[t.fightId]!.status).toBe('ended');
    expect(runningFight(t.data())).toBeNull();
  });

  it('Kampf beenden: Zeit auf Wunsch, Rückgängig lässt ihn weiterlaufen', async () => {
    const t = await setup();
    nextFightTurn(t.db, t.fightId, dice(1));
    const advanced: number[] = [];
    const done = finishFight(t.db, t.fightId, {
      takeTime: true,
      advance: (minutes) => advanced.push(minutes),
    });
    expect(done.taken).toBe(1);
    expect(advanced).toEqual([1]);
    expect(t.data().fights[t.fightId]!.status).toBe('ended');
    done.undo();
    expect(t.data().fights[t.fightId]!.status).toBe('running');
    // Die Minuten bleiben als übernommen gemerkt.
    expect(takeFightTime(t.db, t.fightId)).toBe(0);
    const without = finishFight(t.db, t.fightId, { takeTime: false, advance: () => {} });
    expect(without.taken).toBe(0);
  });

  it('ohne TP: „liegt bei 0“ von Hand, Schaden am Boden zählt, Heilung weckt', async () => {
    const t = await setup();
    const sef = t.row('Sef').id;
    const fight = () => t.data().fights[t.fightId]!;
    expect(downState(t.data(), fight(), t.row('Sef'))).toBeNull();
    setDeathSaves(t.db, t.fightId, sef, { ok: 0, fail: 0, stable: false });
    expect(downState(t.data(), fight(), t.row('Sef'))).toBe('dying');
    applyDamageTo(t.db, t.fightId, {
      amount: 3,
      type: null,
      crit: true,
      targets: [{ combatantId: sef }],
    });
    expect(t.row('Sef').death).toEqual({ ok: 0, fail: 2, stable: false });
    healTo(t.db, t.fightId, { amount: 4, targets: [{ combatantId: sef }] });
    expect(t.row('Sef').death).toBeNull();
    expect(downState(t.data(), fight(), t.row('Sef'))).toBeNull();
  });

  it('am Zug des Liegenden steht der Todesrettungswurf an; stabil setzt die Zählung zurück', async () => {
    const t = await setup();
    const sef = t.row('Sef').id;
    setFightInit(t.db, t.fightId, sef, 25);
    nextFightTurn(t.db, t.fightId, dice(10));
    setDeathSaves(t.db, t.fightId, sef, { ok: 0, fail: 0, stable: false });
    const hints = fightHints(t.data(), t.data().fights[t.fightId]!);
    expect(hints.some((h) => h.key.startsWith('death:'))).toBe(true);
    recordDeathSave(t.db, t.fightId, sef, 12);
    recordDeathSave(t.db, t.fightId, sef, 4);
    recordDeathSave(t.db, t.fightId, sef, 15);
    recordDeathSave(t.db, t.fightId, sef, 11);
    expect(t.row('Sef').death).toEqual({ ok: 0, fail: 0, stable: true });
    // Schaden danach: wieder von vorn, ein misslungener Wurf macht nicht stabil.
    applyDamageTo(t.db, t.fightId, { amount: 2, type: null, targets: [{ combatantId: sef }] });
    recordDeathSave(t.db, t.fightId, sef, 5);
    expect(t.row('Sef').death).toEqual({ ok: 0, fail: 2, stable: false });
    // „Stabil“ von Hand behält keine Zählstände.
    setDeathSaves(t.db, t.fightId, sef, { ok: 2, fail: 2, stable: true });
    expect(t.row('Sef').death).toEqual({ ok: 0, fail: 0, stable: true });
  });

  it('ein Toter wird nur mit „Trotzdem“ geheilt, niedrigere temporäre TP auch', async () => {
    const t = await setup();
    const brom = t.row('Brom').id;
    applyDamageTo(t.db, t.fightId, { amount: 30, type: null, targets: [{ combatantId: brom }] });
    setDeathSaves(t.db, t.fightId, brom, { ok: 0, fail: 3, stable: false });
    const blocked = healTo(t.db, t.fightId, { amount: 5, targets: [{ combatantId: brom }] });
    expect('notes' in blocked && blocked.notes.some((n) => n.kind === 'dead')).toBe(true);
    expect((t.data().entities[t.brom.id] as Character).character.hp).toBe(0);
    healTo(t.db, t.fightId, { amount: 5, targets: [{ combatantId: brom }], force: true });
    expect((t.data().entities[t.brom.id] as Character).character.hp).toBe(5);
    giveTempHp(t.db, t.fightId, { amount: 8, targets: [{ combatantId: brom }] });
    const kept = giveTempHp(t.db, t.fightId, { amount: 3, targets: [{ combatantId: brom }] });
    expect('notes' in kept && kept.notes.some((n) => n.kind === 'temp-kept')).toBe(true);
    expect(t.row('Brom').temp.self).toBe(8);
    giveTempHp(t.db, t.fightId, { amount: 3, targets: [{ combatantId: brom }], force: true });
    expect(t.row('Brom').temp.self).toBe(3);
  });

  it('ein Zustand an mehreren Zielen ist ein Schritt', async () => {
    const t = await setup();
    const result = setFightConditions(t.db, t.fightId, [
      { id: t.row('Brom').id, label: 'Vergiftet' },
      { id: t.row('Sef').id, label: 'Vergiftet' },
    ]);
    expect('text' in result && result.text).toBe('Brom: Vergiftet; Sef: Vergiftet.');
    undoFightStep(t.db, t.fightId);
    expect(t.row('Brom').conditions).toEqual([]);
    expect(t.row('Sef').conditions).toEqual([]);
  });
});
