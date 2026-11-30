/**
 * Was die Oberfläche des Kampfes zeigt (`kampf/model.ts`) – an einer erfundenen Welt: Brom (TP
 * geführt), Sef (ohne TP), zwei Sporenläufer als Truppe und der Einzelne Krummzahn.
 */
import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import {
  fightView,
  type Die,
  type FightNote,
  type Head,
  type TurnAttack,
} from '../../domain/fight';
import { createCreature, createEncounter, createEntity, type Character } from '../../domain/schema';
import { addFoes } from '../bestiarium/encounterActions';
import {
  applyDamageTo,
  beginFight,
  holdHpsHere,
  nextFightTurn,
  setFightInit,
  undoFightStep,
} from './actions';
import {
  actorFacts,
  addChoices,
  cycleFactor,
  damagingHits,
  deathRoll,
  forceTargets,
  hitFills,
  parseInit,
  sumFill,
  durationOf,
  endsWords,
  fightKey,
  headChips,
  headsStill,
  lastStepId,
  rowsByInitiative,
  untrackedHeads,
  hpPercent,
  hpText,
  hpTone,
  isTarget,
  isTyping,
  logLines,
  heldAfter,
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
    expect(rowSub(byName('Sef'))).toBe('');
    expect(hpText(byName('Sef'))).toBe('TP frei');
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
    expect(rowSub(troop)).toBe('2 Köpfe');
    expect(headChips(troop.heads).map((chip) => chip.label)).toEqual(['1 · 12', '2 · 12']);
  });

  it('die Nummer eines Kopfes bleibt seine Stelle, auch wenn einer davor fehlt', () => {
    const head = (key: string, more: Partial<Head> = {}): Head => ({
      key,
      label: key,
      hp: 10,
      max: 10,
      maxKnown: true,
      temp: 0,
      where: 'foe',
      down: false,
      gone: false,
      ...more,
    });
    const chips = headChips([
      head('a', { gone: true, hp: null, max: null }),
      head('b', { hp: 0, down: true }),
      head('c', { hp: 4 }),
    ]);
    expect(chips.map((chip) => [chip.number, chip.label])).toEqual([
      [2, '2'],
      [3, '3 · 4'],
    ]);
  });
});

describe('Reihenfolge im Fenster „Zustand“', () => {
  it('„Wessen Zug“ folgt der Initiative wie die Reihe links', async () => {
    const t = await setup();
    const inits: Record<string, number> = { Brom: 5, Sef: 18, Krummzahn: 11 };
    for (const c of t.now().combatants) setFightInit(t.db, t.fightId, c.id, inits[c.name] ?? 2);
    const names = rowsByInitiative(t.now()).map((c) => c.name);
    expect(names.slice(0, 3)).toEqual(['Sef', 'Krummzahn', 'Brom']);
  });
});

describe('TP hier führen nach Schaden', () => {
  async function shadows() {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const shade = db.put('creatures', createCreature({ name: 'Schemen' }));
    const encounter = db.put('encounters', createEncounter({ name: 'Im Stollen' }));
    addFoes(db, encounter.id, shade.id, 2);
    const fight = beginFight(db, encounter.id);
    if ('problem' in fight) throw new Error(fight.problem);
    const now = () => db.getSnapshot().fights[fight.id]!;
    const troop = now().combatants.find((c) => c.ref.kind === 'foes')!;
    return { db, fightId: fight.id, now, troop };
  }

  it('nennt jeden Kopf ohne TP mit Nummer und Schaden; Führen ist ein Schritt', async () => {
    const t = await shadows();
    const foeIds = t.troop.ref.kind === 'foes' ? t.troop.ref.foeIds : [];
    const result = applyDamageTo(t.db, t.fightId, {
      amount: 4,
      type: null,
      targets: foeIds.map((head) => ({ combatantId: t.troop.id, head })),
    });
    if (!('notes' in result)) throw new Error('kein Schaden');
    expect(t.now().log.at(-1)!.text).toBe('Schaden: Schemen-Truppe 1: 4; Schemen-Truppe 2: 4.');
    const heads = untrackedHeads(t.now(), result.notes);
    expect(heads.map((h) => [h.name, h.amount])).toEqual([
      ['Schemen-Truppe 1', 4],
      ['Schemen-Truppe 2', 4],
    ]);
    const step = lastStepId(t.now());
    expect(headsStill(heads, t.now(), step).map((h) => h.amount)).toEqual([4, 4]);
    holdHpsHere(
      t.db,
      t.fightId,
      heads.map((h) => ({ id: h.combatantId, head: h.head, value: { hp: 6, max: 10 } })),
    );
    expect(Object.values(t.now().combatants.find((c) => c.id === t.troop.id)!.own)).toHaveLength(2);
    // Ein „Zurück“ nimmt beide Köpfe zurück.
    undoFightStep(t.db, t.fightId);
    expect(t.now().combatants.find((c) => c.id === t.troop.id)!.own).toEqual({});
  });

  it('ist der Schaden zurückgenommen, zieht das späte Angebot nichts mehr ab', async () => {
    const t = await shadows();
    const foeIds = t.troop.ref.kind === 'foes' ? t.troop.ref.foeIds : [];
    const result = applyDamageTo(t.db, t.fightId, {
      amount: 5,
      type: null,
      targets: [{ combatantId: t.troop.id, head: foeIds[0]! }],
    });
    if (!('notes' in result)) throw new Error('kein Schaden');
    const heads = untrackedHeads(t.now(), result.notes);
    const step = lastStepId(t.now());
    undoFightStep(t.db, t.fightId);
    expect(headsStill(heads, t.now(), step).map((h) => h.amount)).toEqual([0]);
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
    // Gespeichert „2“, gemeint ist der nächste Zug – so steht es auch da.
    expect(endsWords(t.now(), { at: 'end', of: brom, after: 2 })).toBe(
      'bis zum Ende des nächsten Zuges von Brom',
    );
    expect(endsWords(t.now(), { at: 'end', of: brom, after: 4 })).toBe(
      'bis zum Ende des 3. Zuges von Brom',
    );
    expect(endsWords(t.now(), { at: 'start', of: brom, after: 2 })).toBe(
      'bis zum Anfang des 2. Zuges von Brom',
    );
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

  it('ein kritischer Treffer würfelt doppelt – und bringt „Kritisch“ in die Leiste', () => {
    const roll = rollAttackOf({ ...attack, times: 1 }, 1, dice(20, 4, 6));
    expect(roll.hits[0]!.attack.mark).toBe('crit');
    expect(roll.damage).toBe(12);
    expect(sumFill(roll)).toEqual({ amount: 12, type: 'piercing', crit: true });
  });

  it('eine Truppe: jeder Treffer einzeln, die Summe nur mit Hinweis', () => {
    // Kopf 1: 15 → 7; Kopf 2: 12 → 5 + 2; Kopf 3: Patzer.
    const roll = rollAttackOf({ ...attack, times: 3 }, 3, dice(15, 5, 12, 5, 1, 3));
    expect(hitFills(roll)).toEqual([
      { amount: 7, type: 'piercing', crit: false },
      { amount: 7, type: 'piercing', crit: false },
      null,
    ]);
    expect(damagingHits(roll)).toBe(2);
    expect(sumFill(roll)).toEqual({ amount: 14, type: 'piercing', crit: false });
  });

  it('ohne erkannte Art geht „ohne Art“ in die Leiste, nie die vorige', () => {
    const roll = rollAttackOf({ ...attack, type: 'Sonderbar', times: 1 }, 1, dice(15, 5));
    expect(sumFill(roll)?.type).toBeNull();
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
    // Ohne geführte TP: eine Zeile für alle, mit dem Weg, sie hier zu führen.
    const untracked = noteToast([
      { kind: 'untracked', text: 'Basilisk: Trefferpunkte werden nicht geführt – 7 Schaden …' },
      {
        kind: 'untracked',
        text: 'Duergar-Truppe 2: Trefferpunkte werden nicht geführt – 7 Schaden …',
      },
    ] as FightNote[]);
    expect(untracked?.body).toHaveLength(1);
    expect(untracked?.body[0]).toMatch(/^Basilisk, Duergar-Truppe 2: .*TP hier führen/);
    expect(heldAfter(12, 7)).toEqual({ max: 12, hp: 5 });
    expect(heldAfter(5, 9)).toEqual({ max: 5, hp: 0 });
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

describe('Am Zug und Eingaben', () => {
  it('Kopf am Zug: TP je Kopf, auch verschieden; „N von M stehen“', async () => {
    const t = await setup();
    const view = fightView(t.data(), t.now());
    const brom = view.rows.find((row) => row.name === 'Brom')!;
    expect(actorFacts(brom)).toMatchObject({ hp: '30', hpLabel: 'von 30', troop: false });
    const troop = {
      ...brom,
      heads: [
        { ...brom.heads[0]!, key: 'a', max: 7, hp: 7, down: false },
        { ...brom.heads[0]!, key: 'b', max: 9, hp: 0, down: true },
      ],
    };
    expect(actorFacts(troop)).toEqual({
      standing: '1 von 2 stehen',
      hp: '7–9',
      hpLabel: 'TP je Kopf',
      troop: true,
    });
  });

  it('Initiative und Todesrettungswurf aus dem Getippten', () => {
    expect(parseInit('')).toBeNull();
    expect(parseInit(' 14 ')).toBe(14);
    expect(parseInit('-1')).toBe(-1);
    expect(parseInit('12,5')).toBe(12.5);
    expect(parseInit('hoch')).toBe('keep');
    expect(deathRoll('0')).toBeNull();
    expect(deathRoll('21')).toBeNull();
    expect(deathRoll('12')).toBe(12);
    expect(deathRoll('')).toBeNull();
  });

  it('„Trotzdem …“ nur für die Ziele, die Wayfarer ausgelassen hat', () => {
    const notes: FightNote[] = [
      { kind: 'dead', text: 'tot', combatantId: 'a' },
      { kind: 'temp-kept', text: 'höher', combatantId: 'b' },
    ];
    const targets = [{ combatantId: 'a' }, { combatantId: 'b' }, { combatantId: 'c' }];
    expect(forceTargets(notes, targets, 'heal')).toEqual([{ combatantId: 'a' }]);
    expect(forceTargets(notes, targets, 'temp')).toEqual([{ combatantId: 'b' }]);
    expect(forceTargets([], targets, 'heal')).toEqual([]);
  });
});
