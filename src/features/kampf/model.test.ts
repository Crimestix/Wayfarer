/**
 * Was die Oberfläche des Kampfes zeigt (`kampf/model.ts`) – an einer erfundenen Welt: Brom (TP
 * geführt), Sef (ohne TP), zwei Sporenläufer als Truppe und der Einzelne Krummzahn.
 */
import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { fightView, type Die, type FightNote, type TurnAttack } from '../../domain/fight';
import { createCreature, createEncounter, createEntity, type Character } from '../../domain/schema';
import { addFoes } from '../bestiarium/encounterActions';
import { beginFight, nextFightTurn, setFightInit } from './actions';
import {
  addChoices,
  cycleFactor,
  durationOf,
  endsWords,
  fightKey,
  headChips,
  hpPercent,
  hpText,
  hpTone,
  isTarget,
  isTyping,
  logLines,
  noteToast,
  parseAmount,
  rollAttackOf,
  roundProgress,
  rowSub,
  setFactor,
  targetChips,
  toggleTarget,
  troopCandidate,
  undoTitle,
} from './model';

const dice = (...values: number[]): Die => {
  let at = 0;
  return () => values[at++ % values.length]!;
};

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
    createCreature({ name: 'Sporenläufer', block: { hp: 12, ac: 13, resistant: 'Gift' } }),
  );
  const tooth = db.put(
    'creatures',
    createCreature({ name: 'Krummzahn', kind: 'individual', block: { hp: 40 } }),
  );
  const encounter = db.put('encounters', createEncounter({ name: 'In der Pilzhöhle' }));
  addFoes(db, encounter.id, runner.id, 2);
  addFoes(db, encounter.id, tooth.id, 1);
  const fight = beginFight(db, encounter.id, { troops: false });
  if ('problem' in fight) throw new Error(fight.problem);
  const data = () => db.getSnapshot();
  const now = () => data().fights[fight.id]!;
  const row = (name: string) => now().combatants.find((c) => c.name === name)!;
  return { db, brom, sef, runner, tooth, encounter, fightId: fight.id, data, now, row };
}

describe('Lebensbalken und Zeilen', () => {
  it('über der Hälfte gut, bis ein Viertel angeschlagen, darunter Gefahr', () => {
    expect(hpTone(30, 30)).toBe('ok');
    expect(hpTone(15, 30)).toBe('mid');
    expect(hpTone(7, 30)).toBe('low');
    expect(hpTone(0, 30)).toBe('down');
    expect(hpPercent(15, 30)).toBe(50);
    expect(hpPercent(40, 30)).toBe(100);
    expect(hpPercent(5, 0)).toBe(0);
  });

  it('nennt TP, Truppen nach Köpfen und wer keine TP führt', async () => {
    const t = await setup();
    const view = fightView(t.data(), t.now());
    const byName = (name: string) => view.rows.find((row) => row.name === name)!;
    expect(hpText(byName('Brom'))).toBe('30/30');
    expect(hpText(byName('Sef'))).toBe('TP frei');
    expect(rowSub(byName('Sef'))).toBe('Trefferpunkte nicht geführt');
    expect(rowSub(byName('Brom'))).toBe('');
  });

  it('eine Truppe zeigt ihre Köpfe mit Nummer und TP', async () => {
    const t = await setup();
    const ids = t
      .now()
      .combatants.filter((c) => c.ref.kind === 'foes' && c.name.startsWith('Sporen'));
    const { groupTroop } = await import('./actions');
    groupTroop(
      t.db,
      t.fightId,
      ids.map((c) => c.id),
    );
    const view = fightView(t.data(), t.now());
    const troop = view.rows.find((row) => row.name === 'Sporenläufer-Truppe')!;
    expect(hpText(troop)).toBe('2 stehen');
    expect(rowSub(troop)).toBe('2 Köpfe · gemeinsamer Zug');
    expect(headChips(troop.heads).map((chip) => chip.label)).toEqual(['1 · 12', '2 · 12']);
  });
});

describe('Ziele', () => {
  it('ein Klick wählt, der zweite wählt ab; ganze Truppe und Kopf schließen sich aus', () => {
    let targets = toggleTarget([], 'a');
    expect(isTarget(targets, 'a')).toBe(true);
    targets = toggleTarget(targets, 'a', 'k1');
    expect(isTarget(targets, 'a')).toBe(false);
    expect(isTarget(targets, 'a', 'k1')).toBe(true);
    targets = toggleTarget(targets, 'a', 'k2');
    expect(targets).toHaveLength(2);
    targets = toggleTarget(targets, 'a');
    expect(targets).toEqual([{ combatantId: 'a', head: null, factor: 1 }]);
    expect(toggleTarget(targets, 'a')).toEqual([]);
  });

  it('½ → ×2 → voll', () => {
    expect(cycleFactor(1)).toBe(0.5);
    expect(cycleFactor(0.5)).toBe(2);
    expect(cycleFactor(2)).toBe(1);
    expect(setFactor([{ combatantId: 'a' }, { combatantId: 'b' }], 1, 2)[1]!.factor).toBe(2);
  });

  it('am Ziel steht die Abwehr gegen die gewählte Art', async () => {
    const t = await setup();
    const runner = t.now().combatants.find((c) => c.name.startsWith('Sporen'))!;
    const chips = targetChips(t.data(), t.now(), [{ combatantId: runner.id }], 'poison');
    expect(chips[0]).toMatchObject({ label: runner.name, defense: 'resistent (½)', factor: 1 });
    expect(targetChips(t.data(), t.now(), [{ combatantId: runner.id }], 'fire')[0]!.defense).toBe(
      '',
    );
  });

  it('gleiche Wesen lassen sich zur Truppe fassen, andere nicht', async () => {
    const t = await setup();
    const runners = t.now().combatants.filter((c) => c.name.startsWith('Sporen'));
    const targets = runners.map((c) => ({ combatantId: c.id }));
    expect(troopCandidate(t.data(), t.now(), targets)).toEqual(runners.map((c) => c.id));
    expect(
      troopCandidate(t.data(), t.now(), [...targets, { combatantId: t.row('Krummzahn').id }]),
    ).toBeNull();
    expect(troopCandidate(t.data(), t.now(), [{ combatantId: t.row('Brom').id }])).toBeNull();
  });

  it('liest getippte Zahlen', () => {
    expect(parseAmount('12')).toBe(12);
    expect(parseAmount(' 7 TP')).toBe(7);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('-3')).toBeNull();
  });
});

describe('Dauer eines Zustands', () => {
  it('bis zum Ende des nächsten Zuges zählt den laufenden nicht mit', async () => {
    const t = await setup();
    setFightInit(t.db, t.fightId, t.row('Brom').id, 15);
    nextFightTurn(t.db, t.fightId, dice(10));
    const brom = t.row('Brom').id;
    expect(t.now().turn).toBe(brom);
    expect(durationOf(t.now(), { kind: 'turn', at: 'end', of: brom, turns: 1 }, 'x')).toEqual({
      at: 'end',
      of: brom,
      after: 2,
    });
    expect(durationOf(t.now(), { kind: 'turn', at: 'start', of: brom, turns: 1 }, 'x')).toEqual({
      at: 'start',
      of: brom,
      after: 1,
    });
    // Nach Runden: am Zug dessen, der gerade dran ist.
    expect(durationOf(t.now(), { kind: 'rounds', rounds: 3 }, 'x')).toEqual({
      at: 'end',
      of: brom,
      after: 4,
    });
    expect(durationOf(t.now(), { kind: 'none' }, 'x')).toBeNull();
    expect(endsWords(t.now(), { at: 'end', of: brom, after: 1 })).toBe(
      'bis zum Ende des nächsten Zuges von Brom',
    );
    expect(endsWords(t.now(), null)).toBe('bis entfernt');
  });
});

describe('Würfeln am Zug', () => {
  const attack: TurnAttack = {
    name: 'Kriegspicke',
    bonus: 4,
    formula: '1W8+2',
    average: 6,
    type: 'Stich',
    times: 2,
  };

  it('würfelt je Kopf Treffer und Schaden; ein Patzer zählt nicht zur Summe', () => {
    // Kopf 1: 15 → 5 + 2; Kopf 2: Patzer (1), Schaden 3 + 2 zählt nicht.
    const roll = rollAttackOf(attack, 2, dice(15, 5, 1, 3));
    expect(roll.hits.map((hit) => hit.attack.total)).toEqual([19, 5]);
    expect(roll.hits.map((hit) => hit.damage?.total)).toEqual([7, 5]);
    expect(roll.damage).toBe(7);
    expect(roll.type).toBe('piercing');
  });

  it('ein kritischer Treffer würfelt doppelt', () => {
    const roll = rollAttackOf({ ...attack, times: 1 }, 1, dice(20, 4, 6));
    expect(roll.hits[0]!.attack.mark).toBe('crit');
    expect(roll.damage).toBe(12);
  });
});

describe('Kopf, Dazu und Logbuch', () => {
  it('die Runde füllt sich mit jedem Zug', async () => {
    const t = await setup();
    expect(roundProgress(t.now(), fightView(t.data(), t.now()))).toBe(0);
    for (const c of t.now().combatants) setFightInit(t.db, t.fightId, c.id, 10);
    nextFightTurn(t.db, t.fightId, dice(10));
    nextFightTurn(t.db, t.fightId, dice(10));
    const progress = roundProgress(t.now(), fightView(t.data(), t.now()));
    expect(progress).toBeGreaterThan(0);
    expect(progress).toBeLessThan(100);
  });

  it('Dazu bietet an, wer noch nicht in der Reihe steht', async () => {
    const t = await setup();
    const extra = t.db.put(
      'entities',
      createEntity({ kind: 'character', name: 'Ilka', character: { active: true } } as never),
    );
    const choices = addChoices(t.data(), t.now());
    expect(choices.characters.map((c) => c.id)).toContain(extra.id);
    expect(choices.characters.map((c) => c.id)).not.toContain(t.brom.id);
    expect(choices.foes).toEqual([]);
    addFoes(t.db, t.encounter.id, t.runner.id, 2);
    expect(addChoices(t.data(), t.now()).foes).toMatchObject([
      { creatureId: t.runner.id, name: 'Sporenläufer' },
    ]);
    expect(addChoices(t.data(), t.now()).foes[0]!.foeIds).toHaveLength(2);
  });

  it('das Logbuch steht mit dem Neuesten oben, mit Runde', async () => {
    const t = await setup();
    setFightInit(t.db, t.fightId, t.row('Brom').id, 15);
    nextFightTurn(t.db, t.fightId, dice(10));
    const lines = logLines(t.now());
    expect(lines[0]).toMatchObject({ round: 'R1', kind: 'turn' });
    expect(lines.at(-1)).toMatchObject({ round: '–', text: 'Brom: Initiative 15.' });
    expect(undoTitle(t.now())).toBe(lines[0]!.text);
  });
});

describe('Meldungen und Tasten', () => {
  it('meldet, was nicht schon als Hinweis am Kampf steht; Tod in Blutrot', () => {
    const note = (kind: FightNote['kind'], more: Partial<FightNote> = {}): FightNote => ({
      kind,
      text: kind,
      combatantId: null,
      ...more,
    });
    expect(noteToast([note('recharge'), note('concentration', { pendingId: 'p' })])).toBeNull();
    expect(noteToast([note('down')])).toEqual({ body: ['down'], danger: false });
    expect(noteToast([note('down'), note('massive')])?.danger).toBe(true);
  });

  it('N und Strg+Z nur außerhalb von Feldern, Escape hebt die Ziele auf', () => {
    const key = (k: string, more: Partial<KeyboardEvent> = {}) => ({
      key: k,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      ...more,
    });
    expect(fightKey(key('n'), false)).toBe('next');
    expect(fightKey(key('n'), true)).toBeNull();
    expect(fightKey(key('z', { ctrlKey: true }), false)).toBe('undo');
    expect(fightKey(key('z', { ctrlKey: true }), true)).toBeNull();
    expect(fightKey(key('z', { ctrlKey: true, shiftKey: true }), false)).toBeNull();
    expect(fightKey(key('Escape'), false)).toBe('clear');
    expect(fightKey(key('x'), false)).toBeNull();
    expect(isTyping(null)).toBe(false);
  });
});
