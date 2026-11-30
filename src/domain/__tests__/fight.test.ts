import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { addFoes } from '../../features/bestiarium/encounterActions';
import { DAMAGE_TYPES } from '../damage';
import {
  headName,
  activeOrder,
  addCondition,
  characterOf,
  combatantById,
  combatantOfCharacter,
  concentrationCheck,
  dismissPending,
  editCombatant,
  keepCondition,
  removeCombatant,
  setConcentration,
  setDeath,
  endsAtNext,
  fightHints,
  fightSeconds,
  fightView,
  formTroop,
  freeCombatant,
  headsOf,
  joinFight,
  LAIR,
  markFightSynced,
  planDamage,
  planDeathSave,
  planHeal,
  planTemp,
  rechargeMin,
  rollInitiative,
  rollMissing,
  setInit,
  setLair,
  splitTroop,
  startFight,
  suggestedOutcome,
  turnBlock,
  turnOrder,
  undoPlan,
  unsyncedFightMinutes,
  withStep,
  type Die,
  type FightChange,
  type FightResult,
} from '../fight';
import { delay, nextTurn, orderNames, resumeHere } from '../fightTurn';
import {
  createCreature,
  createEncounter,
  createEntity,
  createTimer,
  FightSchema,
  type Character,
  type Fight,
} from '../schema';

/** Würfel, die der Reihe nach diese Zahlen zeigen. */
const dice = (...values: number[]): Die => {
  let at = 0;
  return () => values[at++ % values.length]!;
};

const ok = (result: FightResult): FightChange => {
  if ('problem' in result) throw new Error(result.problem);
  return result;
};

/** Erfundene Welt: Veres (TP geführt), Mira (ohne TP), Duergar, Grubenkönig, Grubenkrabbler. */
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
  const veres = mate('Veres', { hp: 20, hpMax: 20, initiative: 3, armorClass: 15 });
  const mira = mate('Mira', { initiative: 1 });
  const duergar = db.put(
    'creatures',
    createCreature({
      name: 'Duergar',
      block: {
        ac: 16,
        hp: 26,
        resistant: 'Gift',
        vulnerable: 'Gleißend',
        abilities: { str: 14, dex: 10, con: 14, int: 11, wis: 10, cha: 9 },
        cr: '1',
      },
      features: [
        {
          id: 'pick',
          section: 'action',
          name: 'Kriegspicke',
          text: '',
          attack: {
            ranged: false,
            ability: 'str',
            bonus: null,
            reach: '5 Fuß',
            dice: '1W8',
            addMod: true,
            damageType: 'Stich',
          },
          saveAbility: null,
          saveDc: null,
          uses: '',
        },
        {
          id: 'breath',
          section: 'action',
          name: 'Säureatem',
          text: '',
          attack: null,
          saveAbility: 'con',
          saveDc: null,
          uses: 'Aufladung 5–6',
        },
      ],
    }),
  );
  const king = db.put(
    'creatures',
    createCreature({ name: 'Grubenkönig', block: { ac: 18, hp: 90, legendaryUses: 3, cr: '8' } }),
  );
  const crawler = db.put('creatures', createCreature({ name: 'Grubenkrabbler' }));
  const encounter = db.put('encounters', createEncounter({ name: 'Am Schacht' }));
  addFoes(db, encounter.id, duergar.id, 3);
  addFoes(db, encounter.id, king.id, 1);
  return { db, veres, mira, duergar, king, crawler, encounter };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

function begin(ctx: Ctx, options: { troops?: boolean } = {}): Fight {
  const fight = startFight(ctx.db.getSnapshot(), ctx.encounter.id, { at: 0, ...options });
  if ('problem' in fight) throw new Error(fight.problem);
  return fight;
}

const named = (fight: Fight, name: string) => fight.combatants.find((c) => c.name === name)!;

/** Spielt eine Änderung wie die Befehle: Schritt anhängen, Trefferpunkte schreiben. */
function apply(db: CampaignDb, fight: Fight, done: FightChange): Fight {
  const next = withStep(db.getSnapshot(), fight, done);
  db.batch(() => {
    for (const [foeId, hp] of Object.entries(done.world.foes)) {
      const encounter = Object.values(db.getSnapshot().encounters).find((e) =>
        e.foes.some((f) => f.id === foeId),
      )!;
      const max = 26;
      db.patch('encounters', encounter.id, {
        foes: encounter.foes.map((f) => (f.id === foeId ? { ...f, hp: hp >= max ? null : hp } : f)),
      });
    }
    for (const [id, hp] of Object.entries(done.world.characters)) {
      const c = db.getSnapshot().entities[id] as Character;
      db.patch('entities', id, { character: { ...c.character, hp } });
    }
    for (const [id, done2] of Object.entries(done.world.timers))
      db.patch('timers', id, { done: done2 });
    db.put('fights', next);
  });
  return db.getSnapshot().fights[next.id]!;
}

describe('Aufstellen', () => {
  it('Gefährten und Wesen; gleiche Wesen ab zwei als Truppe', async () => {
    const ctx = await setup();
    const fight = begin(ctx);
    expect(fight.round).toBe(0);
    expect(fight.combatants.map((c) => c.name).sort()).toEqual([
      'Duergar-Truppe',
      'Grubenkönig 1',
      'Mira',
      'Veres',
    ]);
    const troop = named(fight, 'Duergar-Truppe');
    expect(troop.ref.kind === 'foes' && troop.ref.foeIds.length).toBe(3);
    expect(named(fight, 'Grubenkönig 1').legendary).toEqual({ max: 3, left: 3 });
    expect(troop.recharge).toEqual({ breath: { ready: true, roll: null } });
    expect(begin(ctx, { troops: false }).combatants).toHaveLength(6);
  });

  it('Köpfe: TP an der Begegnung, am Gefährten – Mira ohne TP', async () => {
    const ctx = await setup();
    const fight = begin(ctx);
    const data = ctx.db.getSnapshot();
    expect(
      headsOf(data, fight, named(fight, 'Duergar-Truppe')).map((h) => [h.label, h.hp, h.where]),
    ).toEqual([
      ['Duergar 1', 26, 'foe'],
      ['Duergar 2', 26, 'foe'],
      ['Duergar 3', 26, 'foe'],
    ]);
    expect(headsOf(data, fight, named(fight, 'Veres'))[0]).toMatchObject({
      hp: 20,
      max: 20,
      where: 'character',
    });
    expect(headsOf(data, fight, named(fight, 'Mira'))[0]).toMatchObject({
      hp: null,
      where: 'none',
    });
  });

  it('Truppe teilen und wieder zusammenfassen – nur gleiche Wesen', async () => {
    const ctx = await setup();
    let fight = begin(ctx);
    const data = ctx.db.getSnapshot();
    const troop = named(fight, 'Duergar-Truppe');
    const ids = troop.ref.kind === 'foes' ? troop.ref.foeIds : [];
    fight = ok(splitTroop(fight, troop.id, [ids[2]!])).fight;
    expect(fight.combatants).toHaveLength(5);
    const split = fight.combatants.find((c) => c.name.endsWith('(geteilt)'))!;
    expect(formTroop(data, fight, [split.id, named(fight, 'Grubenkönig 1').id])).toEqual({
      problem: 'Eine Truppe besteht aus Wesen derselben Art.',
    });
    fight = ok(formTroop(data, fight, [troop.id, split.id])).fight;
    const merged = named(fight, 'Duergar-Truppe');
    expect(merged.ref.kind === 'foes' && merged.ref.foeIds).toEqual(ids);
  });
});

describe('Initiative und Reihe', () => {
  it('würfelt nur, wo nichts steht; getippt gilt', async () => {
    const ctx = await setup();
    let fight = begin(ctx);
    const data = ctx.db.getSnapshot();
    fight = ok(setInit(fight, named(fight, 'Mira').id, 18)).fight;
    fight = rollInitiative(data, fight, dice(10, 5, 15)).fight;
    expect(named(fight, 'Mira').init).toBe(18);
    expect(fight.combatants.every((c) => c.init !== null)).toBe(true);
    expect(rollMissing([{ init: 4 }, { init: null }], dice(7), () => 2)).toEqual([
      { init: 4 },
      { init: 9 },
    ]);
  });

  it('Gleichstand nach Bonus, Hortaktion bei 20 verliert jeden Gleichstand', async () => {
    const ctx = await setup();
    let fight = begin(ctx);
    for (const [name, init] of [
      ['Veres', 20],
      ['Mira', 20],
      ['Duergar-Truppe', 12],
      ['Grubenkönig 1', 21],
    ] as const)
      fight = ok(setInit(fight, named(fight, name).id, init)).fight;
    fight = setLair(fight, 'Steine fallen von der Decke.').fight;
    expect(orderNames(fight)).toEqual([
      'Grubenkönig 1',
      'Veres',
      'Mira',
      'Hortaktion',
      'Duergar-Truppe',
    ]);
  });
});

/** Ein Kampf in Runde 0 mit fester Reihe: König 21, Veres 15, Duergar 12, Mira 8. */
async function ordered() {
  const ctx = await setup();
  let fight = begin(ctx);
  for (const [name, init] of [
    ['Veres', 15],
    ['Mira', 8],
    ['Duergar-Truppe', 12],
    ['Grubenkönig 1', 21],
  ] as const)
    fight = ok(setInit(fight, named(fight, name).id, init)).fight;
  return { ...ctx, fight, data: () => ctx.db.getSnapshot() };
}

describe('Zug und Runde', () => {
  it('beginnt mit Runde 1 und geht der Reihe nach; danach Runde 2', async () => {
    const t = await ordered();
    let fight = t.fight;
    const turns: string[] = [];
    for (let i = 0; i < 5; i++) {
      fight = nextTurn(t.data(), fight, dice(1)).fight;
      turns.push(`${fight.round}:${combatantById(fight, fight.turn)?.name}`);
    }
    expect(turns).toEqual([
      '1:Grubenkönig 1',
      '1:Veres',
      '1:Duergar-Truppe',
      '1:Mira',
      '2:Grubenkönig 1',
    ]);
  });

  it('wer mitten in der Runde dazukommt, wartet bis zur nächsten', async () => {
    const t = await ordered();
    let fight = nextTurn(t.data(), t.fight, dice(1)).fight;
    const joined = joinFight(fight, { ...freeCombatant('Wache', { hp: 11 }), init: 30 });
    fight = joined.fight;
    expect(joined.text).toContain('ab Runde 2');
    expect(turnOrder(fight).at(-1)).toMatchObject({ waiting: true });
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      const done = nextTurn(t.data(), fight, dice(1));
      fight = done.fight;
      seen.push(combatantById(fight, fight.turn)!.name);
      if (done.notes.some((n) => n.kind === 'join')) seen.push('dabei');
    }
    expect(seen).toEqual(['Veres', 'Duergar-Truppe', 'Mira', 'Wache', 'dabei']);
  });

  it('Verzögern: übersprungen, handelt hinter dem Aktuellen und behält den Platz', async () => {
    const t = await ordered();
    let fight = nextTurn(t.data(), t.fight, dice(1)).fight; // König
    fight = nextTurn(t.data(), fight, dice(1)).fight; // Veres
    const veres = named(fight, 'Veres').id;
    fight = ok(delay(t.data(), fight, veres, dice(1))).fight;
    expect(combatantById(fight, fight.turn)!.name).toBe('Duergar-Truppe');
    fight = ok(resumeHere(fight, veres)).fight;
    expect(named(fight, 'Veres').init).toBe(12);
    fight = nextTurn(t.data(), fight, dice(1)).fight;
    expect(combatantById(fight, fight.turn)!.name).toBe('Veres');
    expect(orderNames(fight)).toEqual(['Grubenkönig 1', 'Duergar-Truppe', 'Veres', 'Mira']);
  });

  it('Verzögert und nie gehandelt: die Runde ist ausgelassen, danach wieder dabei', async () => {
    const t = await ordered();
    let fight = nextTurn(t.data(), t.fight, dice(1)).fight;
    fight = nextTurn(t.data(), fight, dice(1)).fight; // Veres
    fight = ok(delay(t.data(), fight, named(fight, 'Veres').id, dice(1))).fight;
    fight = nextTurn(t.data(), fight, dice(1)).fight; // Mira
    const done = nextTurn(t.data(), fight, dice(1));
    expect(done.notes.map((n) => n.kind)).toContain('delayed-missed');
    expect(done.fight.round).toBe(2);
    expect(named(done.fight, 'Veres').delayed).toBe(false);
  });

  it('Hortaktion bei 20 ist eine eigene Zeile mit Meldung', async () => {
    const t = await ordered();
    let fight = setLair(t.fight, 'Der Boden bebt.').fight;
    fight = nextTurn(t.data(), fight, dice(1)).fight; // König 21
    const lair = nextTurn(t.data(), fight, dice(1));
    expect(lair.fight.turn).toBe(LAIR);
    expect(lair.notes[0]!.text).toContain('Der Boden bebt.');
    expect(fightHints(t.data(), lair.fight).some((h) => h.key.startsWith('lair'))).toBe(true);
    const after = nextTurn(t.data(), lair.fight, dice(1)).fight;
    expect(after.lair?.usedRound).toBe(1);
    expect(combatantById(after, after.turn)!.name).toBe('Veres');
  });

  it('Zustände enden am Anfang oder Ende des Zuges von X, auch nach N Zügen', async () => {
    const t = await ordered();
    let fight = nextTurn(t.data(), t.fight, dice(1)).fight; // König
    const veres = named(fight, 'Veres').id;
    const mira = named(fight, 'Mira').id;
    // „bis zum Ende des nächsten Zuges des Königs“ – während seines Zuges gesetzt: der jetzige zählt nicht.
    fight = ok(
      addCondition(fight, veres, {
        label: 'Verängstigt',
        ends: endsAtNext(fight, named(fight, 'Grubenkönig 1').id, 'end'),
      }),
    ).fight;
    fight = ok(
      addCondition(fight, mira, { label: 'Vergiftet', ends: { at: 'start', of: mira, after: 2 } }),
    ).fight;
    let ended: string[] = [];
    for (let i = 0; i < 8 && ended.length < 2; i++) {
      const done = nextTurn(t.data(), fight, dice(1));
      fight = done.fight;
      for (const note of done.notes)
        if (note.kind === 'condition-ended') ended.push(`${fight.round}:${note.condition!.label}`);
    }
    // Vergiftet: Anfang von Miras Zug in Runde 1 (eins), Runde 2 (zwei) → endet in Runde 2.
    // Verängstigt: Ende des Königszuges in Runde 2.
    expect(ended).toEqual(['2:Verängstigt', '2:Vergiftet']);
    ended = [];
  });

  it('legendäre Aktionen füllen sich zu Zugbeginn, Aufladen wird gewürfelt', async () => {
    const t = await ordered();
    let fight = t.fight;
    const king = named(fight, 'Grubenkönig 1').id;
    fight = {
      ...fight,
      combatants: fight.combatants.map((c) =>
        c.id === king ? { ...c, legendary: { max: 3, left: 0 } } : c,
      ),
    };
    const troop = named(fight, 'Duergar-Truppe').id;
    fight = {
      ...fight,
      combatants: fight.combatants.map((c) =>
        c.id === troop ? { ...c, recharge: { breath: { ready: false, roll: null } } } : c,
      ),
    };
    fight = nextTurn(t.data(), fight, dice(4)).fight; // König
    expect(named(fight, 'Grubenkönig 1').legendary).toEqual({ max: 3, left: 3 });
    fight = nextTurn(t.data(), fight, dice(4)).fight; // Veres
    const low = nextTurn(t.data(), fight, dice(4)); // Duergar: 4 – nicht bereit
    expect(low.notes.find((n) => n.kind === 'recharge')!.text).toContain('4 – noch nicht bereit');
    expect(named(low.fight, 'Duergar-Truppe').recharge.breath).toEqual({ ready: false, roll: 4 });
    const high = nextTurn(t.data(), { ...fight }, dice(5));
    expect(named(high.fight, 'Duergar-Truppe').recharge.breath).toEqual({ ready: true, roll: 5 });
    expect(rechargeMin('Recharge 6')).toBe(6);
    expect(rechargeMin('Aufladen 5-6')).toBe(5);
    expect(rechargeMin('3/Tag')).toBeNull();
  });

  it('Zeit: sechs Sekunden je Runde, übernommen wird nur auf Klick', async () => {
    const t = await ordered();
    let fight = t.fight;
    expect(fightSeconds(fight)).toBe(0);
    for (let i = 0; i < 10; i++) fight = nextTurn(t.data(), fight, dice(1)).fight; // Runde 3, Veres
    expect(fight.round).toBe(3);
    expect(fightSeconds(fight)).toBe(12 + Math.floor((6 * 1) / 4));
    expect(unsyncedFightMinutes(fight)).toBe(1);
    fight = markFightSynced(fight, 1);
    expect(unsyncedFightMinutes(fight)).toBe(0);
  });
});

describe('Schaden, Heilung, Todesrettungswürfe', () => {
  it('Truppe je Kopf; Resistenz und Verwundbarkeit aus dem Werteblock, ½ je Ziel', async () => {
    const t = await ordered();
    const troop = named(t.fight, 'Duergar-Truppe');
    const [a, b, c] = troop.ref.kind === 'foes' ? troop.ref.foeIds : [];
    const done = ok(
      planDamage(t.data(), t.fight, {
        amount: 20,
        type: 'poison',
        targets: [
          { combatantId: troop.id, head: a },
          { combatantId: troop.id, head: b, factor: 0.5 },
        ],
      }),
    );
    expect(done.world.foes).toEqual({ [a!]: 16, [b!]: 21 });
    expect(done.text).toContain('Duergar-Truppe 1: 10 Gift (resistent (½))');
    const radiant = ok(
      planDamage(t.data(), t.fight, {
        amount: 7,
        type: 'radiant',
        targets: [{ combatantId: troop.id, head: c }],
      }),
    );
    expect(radiant.world.foes[c!]).toBe(12);
  });

  it('temporäre TP zuerst; Konzentration mit fertigem SG; bei 0 endet sie', async () => {
    const t = await ordered();
    const veres = named(t.fight, 'Veres');
    const timer = t.db.put(
      'timers',
      createTimer({
        label: 'Segnen',
        start: t.data().state.now,
        end: t.data().state.now + 600,
        kind: 'spell',
        concentration: true,
        casterId: t.veres.id,
      }),
    );
    let fight = ok(
      planTemp(t.data(), t.fight, { amount: 5, targets: [{ combatantId: veres.id }] }),
    ).fight;
    const hit = ok(
      planDamage(t.data(), fight, {
        amount: 9,
        type: 'slashing',
        targets: [{ combatantId: veres.id }],
      }),
    );
    expect(hit.world.characters[t.veres.id]).toBe(16);
    const conc = hit.notes.find((n) => n.kind === 'concentration')!;
    expect(conc.dc).toBe(10);
    expect(conc.text).toContain('Segnen');
    fight = hit.fight;
    const down = ok(
      planDamage(t.data(), fight, { amount: 30, type: null, targets: [{ combatantId: veres.id }] }),
    );
    expect(down.world.timers[timer.id]).toBe(true);
    expect(down.notes.map((n) => n.kind)).toContain('concentration-lost');
  });

  it('auf 0: bewusstlos; Schaden am Liegenden ein Fehlschlag, kritisch zwei; massiver Schaden', async () => {
    const t = await ordered();
    const veres = named(t.fight, 'Veres').id;
    let fight = apply(
      t.db,
      t.fight,
      ok(
        planDamage(t.data(), t.fight, {
          amount: 25,
          type: null,
          targets: [{ combatantId: veres }],
        }),
      ),
    );
    expect(combatantById(fight, veres)!.death).toEqual({ ok: 0, fail: 0, stable: false });
    const once = ok(
      planDamage(t.data(), fight, { amount: 3, type: null, targets: [{ combatantId: veres }] }),
    );
    expect(combatantById(once.fight, veres)!.death!.fail).toBe(1);
    const crit = ok(
      planDamage(t.data(), fight, {
        amount: 3,
        type: null,
        crit: true,
        targets: [{ combatantId: veres }],
      }),
    );
    expect(combatantById(crit.fight, veres)!.death!.fail).toBe(2);
    const massive = ok(
      planDamage(t.data(), fight, { amount: 20, type: null, targets: [{ combatantId: veres }] }),
    );
    expect(massive.notes.map((n) => n.kind)).toContain('massive');
    const fresh = await ordered();
    const big = ok(
      planDamage(fresh.data(), fresh.fight, {
        amount: 40,
        type: null,
        targets: [{ combatantId: named(fresh.fight, 'Veres').id }],
      }),
    );
    expect(big.notes.find((n) => n.kind === 'massive')!.text).toContain('tot?');
    // Eine 20 bringt ihn zurück; Heilen ebenso.
    const twenty = ok(planDeathSave(t.data(), fight, veres, 20));
    expect(twenty.world.characters[t.veres.id]).toBe(1);
    fight = apply(
      t.db,
      fight,
      ok(planHeal(t.data(), fight, { amount: 7, targets: [{ combatantId: veres }] })),
    );
    expect(combatantById(fight, veres)!.death).toBeNull();
    expect((t.data().entities[t.veres.id] as Character).character.hp).toBe(7);
  });

  it('ohne TP-Wert: Schaden steht nur im Logbuch', async () => {
    const t = await ordered();
    const done = ok(
      planDamage(t.data(), t.fight, {
        amount: 6,
        type: 'fire',
        targets: [{ combatantId: named(t.fight, 'Mira').id }],
      }),
    );
    expect(done.world).toEqual({ foes: {}, characters: {}, timers: {} });
    expect(done.notes[0]!.kind).toBe('untracked');
    expect(done.text).toContain('Mira: 6 Feuer');
  });

  it('Gegner besiegt → Truppe aus dem Kampf, Vorschlag „gewonnen“', async () => {
    const t = await ordered();
    let fight = t.fight;
    for (const c of fight.combatants.filter((entry) => entry.side === 'foe'))
      for (const head of headsOf(t.data(), fight, c))
        fight = apply(
          t.db,
          fight,
          ok(
            planDamage(t.data(), fight, {
              amount: 200,
              type: null,
              targets: [{ combatantId: c.id, head: head.key }],
            }),
          ),
        );
    const view = fightView(t.data(), fight);
    expect(view.standing).toBe(0);
    expect(view.fallen).toBe(2);
    expect(suggestedOutcome(view)).toBe('won');
    expect(activeOrder(fight)).toHaveLength(4);
  });
});

describe('Ansicht und Rückgängig', () => {
  it('Werteblock zum Zug: Angriffe × Köpfe, SG, Aufladen', async () => {
    const t = await ordered();
    const block = turnBlock(t.data(), t.fight, named(t.fight, 'Duergar-Truppe'));
    expect(block.attacks[0]).toMatchObject({
      name: 'Kriegspicke',
      bonus: 4,
      formula: '1W8 + 2',
      times: 3,
    });
    expect(block.saves).toEqual([{ name: 'Säureatem', dc: 12 }]);
    expect(block.recharge[0]).toMatchObject({ name: 'Säureatem', min: 5, ready: true });
    expect(block.ac).toBe(16);
  });

  it('Zurück nimmt den Schritt zurück – nur, solange draußen noch steht, was er schrieb', async () => {
    const t = await ordered();
    const troop = named(t.fight, 'Duergar-Truppe');
    const head = troop.ref.kind === 'foes' ? troop.ref.foeIds[0]! : '';
    let fight = apply(
      t.db,
      t.fight,
      ok(
        planDamage(t.data(), t.fight, {
          amount: 10,
          type: null,
          targets: [{ combatantId: troop.id, head }],
        }),
      ),
    );
    expect(fight.log).toHaveLength(1);
    const plan = undoPlan(t.data(), fight);
    if ('problem' in plan) throw new Error(plan.problem);
    expect(plan.world.foes[head]).toBe(26);
    expect(plan.fight.log[0]!.undone).toBe(true);
    // Draußen geändert: „Zurück“ lässt es stehen.
    const encounter = t.data().encounters[t.encounter.id]!;
    t.db.patch('encounters', encounter.id, {
      foes: encounter.foes.map((f) => (f.id === head ? { ...f, hp: 3 } : f)),
    });
    expect(undoPlan(t.data(), fight)).toEqual({
      problem: 'Inzwischen anderswo geändert – „Zurück“ lässt es stehen.',
    });
    // Ein Zug lässt sich immer zurücknehmen.
    fight = apply(t.db, fight, nextTurn(t.data(), fight, dice(1)));
    const back = undoPlan(t.data(), fight);
    expect('problem' in back ? back.problem : back.fight.round).toBe(0);
  });

  it('Ansicht: wer dran ist, danach, Rüstungsklasse, TP der Truppe', async () => {
    const t = await ordered();
    const fight = nextTurn(t.data(), t.fight, dice(1)).fight;
    const view = fightView(t.data(), fight);
    expect(view.current!.name).toBe('Grubenkönig 1');
    expect(view.next!.name).toBe('Veres');
    const troop = view.rows.find((row) => row.name === 'Duergar-Truppe')!;
    expect(troop.hp).toEqual({ now: 78, max: 78, temp: 0 });
    expect(view.rows.find((row) => row.name === 'Veres')!.ac).toBe(15);
    expect(view.rows.find((row) => row.name === 'Mira')!.hp).toBeNull();
  });
});

describe('Wesen ohne Werte', () => {
  it('zeigen keine erfundene RK und würfeln die Initiative sichtbar ohne Bonus', async () => {
    const ctx = await setup();
    addFoes(ctx.db, ctx.encounter.id, ctx.crawler.id, 1);
    const fight = begin(ctx);
    const crawler = fight.combatants.find((c) => c.name.startsWith('Grubenkrabbler'))!;
    const data = ctx.db.getSnapshot();
    expect(turnBlock(data, fight, crawler)).toMatchObject({ noStats: true, ac: null });
    const rows = fightView(data, fight).rows;
    expect(rows.find((row) => row.key === crawler.id)!.ac).toBeNull();
    // Wer Werte hat, behält seine RK.
    expect(rows.find((row) => row.name.startsWith('Duergar'))!.ac).toBe(16);
    const rolled = rollInitiative(data, fight, dice(7));
    expect(rolled.fight.combatants.find((c) => c.id === crawler.id)!.init).toBe(7);
    expect(rolled.text).toContain(`${crawler.name} 7 (ohne Bonus)`);
    expect(rolled.text).not.toContain('Veres 10 (ohne Bonus)');
  });
});

describe('Nachbesserung: Reihe, Verzögern, offene Hinweise', () => {
  const turnsOf = (t: Awaited<ReturnType<typeof ordered>>, fight: Fight, n: number) => {
    const seen: string[] = [];
    let at = fight;
    for (let i = 0; i < n; i++) {
      at = nextTurn(t.data(), at, dice(1)).fight;
      seen.push(`${at.round}:${combatantById(at, at.turn)?.name ?? at.turn}`);
    }
    return { seen, fight: at };
  };

  it('Zeile entfernen während ihres Zuges: die Runde läuft weiter, niemand handelt doppelt', async () => {
    const t = await ordered();
    let fight = nextTurn(t.data(), t.fight, dice(1)).fight; // König
    fight = ok(removeCombatant(fight, named(fight, 'Grubenkönig 1').id)).fight;
    expect(turnsOf(t, fight, 4).seen).toEqual(['1:Veres', '1:Duergar-Truppe', '1:Mira', '2:Veres']);
    // Die Hortaktion während ihres Zuges entfernt.
    let lair = setLair(t.fight, 'Der Boden bebt.').fight;
    lair = nextTurn(t.data(), lair, dice(1)).fight; // König
    lair = nextTurn(t.data(), lair, dice(1)).fight; // Hortaktion
    expect(lair.turn).toBe(LAIR);
    lair = setLair(lair, null).fight;
    expect(turnsOf(t, lair, 2).seen).toEqual(['1:Veres', '1:Duergar-Truppe']);
  });

  it('Initiative ändern während eines Zuges: niemand verliert seinen Zug, keiner handelt doppelt', async () => {
    const t = await ordered();
    let fight = nextTurn(t.data(), t.fight, dice(1)).fight; // König 21
    fight = ok(setInit(fight, named(fight, 'Grubenkönig 1').id, 5)).fight; // Tippfehler
    expect(turnsOf(t, fight, 4).seen).toEqual(['1:Veres', '1:Duergar-Truppe', '1:Mira', '2:Veres']);
    // Erhöht: Wer schon dran war, kommt nicht noch einmal; wer noch nicht dran war, kommt gleich.
    fight = nextTurn(t.data(), nextTurn(t.data(), t.fight, dice(1)).fight, dice(1)).fight; // Veres
    fight = ok(setInit(fight, named(fight, 'Grubenkönig 1').id, 40)).fight;
    fight = ok(setInit(fight, named(fight, 'Mira').id, 30)).fight;
    expect(turnsOf(t, fight, 3).seen).toEqual(['1:Mira', '1:Duergar-Truppe', '2:Grubenkönig 1']);
  });

  it('Verzögern: der Zugbeginn läuft nur einmal (Zähler, Aufladen, Reaktion)', async () => {
    const t = await ordered();
    const troop = named(t.fight, 'Duergar-Truppe').id;
    let fight: Fight = {
      ...t.fight,
      combatants: t.fight.combatants.map((c) =>
        c.id === troop ? { ...c, recharge: { breath: { ready: false, roll: null } } } : c,
      ),
    };
    fight = ok(
      addCondition(fight, troop, {
        label: 'Vergiftet',
        ends: { at: 'start', of: troop, after: 3 },
      }),
    ).fight;
    fight = nextTurn(t.data(), fight, dice(4)).fight; // König
    fight = nextTurn(t.data(), fight, dice(4)).fight; // Veres
    const started = nextTurn(t.data(), fight, dice(4)); // Duergar: Zugbeginn
    expect(started.notes.filter((n) => n.kind === 'recharge')).toHaveLength(1);
    fight = started.fight;
    expect(named(fight, 'Duergar-Truppe').conditions[0]!.ends!.after).toBe(2);
    fight = ok(editCombatant(fight, troop, { reaction: true })).fight;
    fight = ok(delay(t.data(), fight, troop, dice(6))).fight; // Mira
    expect(combatantById(fight, fight.turn)!.name).toBe('Mira');
    fight = ok(resumeHere(fight, troop)).fight;
    const again = nextTurn(t.data(), fight, dice(6));
    expect(combatantById(again.fight, again.fight.turn)!.name).toBe('Duergar-Truppe');
    expect(again.notes.filter((n) => n.kind === 'recharge')).toHaveLength(0);
    const d = named(again.fight, 'Duergar-Truppe');
    expect(d.conditions[0]!.ends!.after).toBe(2);
    expect(d.recharge.breath).toEqual({ ready: false, roll: 4 });
    expect(d.reaction).toBe(true);
    // Danach Runde 2 – dort beginnt sein Zug wieder ganz normal.
    const r2 = turnsOf(t, again.fight, 4);
    expect(r2.seen).toEqual(['2:Grubenkönig 1', '2:Veres', '2:Mira', '2:Duergar-Truppe']);
    expect(named(r2.fight, 'Duergar-Truppe').conditions[0]!.ends!.after).toBe(1);
  });

  it('Verzögert und nie gehandelt: sein Zugende kommt am Ende der Runde', async () => {
    const t = await ordered();
    let fight = nextTurn(t.data(), t.fight, dice(1)).fight; // König
    fight = nextTurn(t.data(), fight, dice(1)).fight; // Veres
    const veres = named(fight, 'Veres').id;
    fight = ok(
      addCondition(fight, veres, { label: 'Gesegnet', ends: { at: 'end', of: veres, after: 1 } }),
    ).fight;
    fight = ok(delay(t.data(), fight, veres, dice(1))).fight; // Duergar
    expect(named(fight, 'Veres').conditions).toHaveLength(1);
    fight = nextTurn(t.data(), fight, dice(1)).fight; // Mira
    const done = nextTurn(t.data(), fight, dice(1)); // Runde 2
    expect(done.notes.map((n) => n.kind)).toEqual(
      expect.arrayContaining(['delayed-missed', 'condition-ended']),
    );
    expect(named(done.fight, 'Veres').conditions).toHaveLength(0);
  });

  it('offene Hinweise bleiben stehen: Konzentration mit SG, geendeter Zustand', async () => {
    const t = await ordered();
    const veres = named(t.fight, 'Veres').id;
    let fight = nextTurn(t.data(), t.fight, dice(1)).fight;
    fight = ok(setConcentration(fight, veres, { label: 'Segnen' })).fight;
    const hit = ok(
      planDamage(t.data(), fight, { amount: 12, type: null, targets: [{ combatantId: veres }] }),
    );
    expect(hit.notes.find((n) => n.kind === 'concentration')!.pendingId).toBeTruthy();
    fight = hit.fight;
    expect(fight.pending).toMatchObject([{ kind: 'concentration', dc: 10 }]);
    // Ein Zugwechsel (oder Neustart – es steht im Kampf) lässt ihn stehen.
    fight = nextTurn(t.data(), fight, dice(1)).fight;
    const hints = fightHints(t.data(), fight).filter((h) => h.pending);
    expect(hints).toHaveLength(1);
    expect(hints[0]!.text).toContain('SG 10');
    fight = ok(concentrationCheck(t.data(), fight, veres, true)).fight;
    expect(fight.pending).toHaveLength(0);
    // Ein Zustand endet: „Trotzdem behalten“ steht als offener Hinweis, bis entschieden.
    const mira = named(fight, 'Mira').id;
    fight = ok(
      addCondition(fight, mira, { label: 'Geblendet', ends: { at: 'end', of: veres, after: 1 } }),
    ).fight;
    const ended = nextTurn(t.data(), fight, dice(1));
    const open = ended.fight.pending.find((p) => p.kind === 'condition-ended')!;
    expect(open.condition!.label).toBe('Geblendet');
    const kept = ok(keepCondition(ended.fight, mira, open.condition!)).fight;
    expect(kept.pending).toHaveLength(0);
    expect(named(kept, 'Mira').conditions).toMatchObject([{ label: 'Geblendet', ends: null }]);
    expect(ok(dismissPending(ended.fight, open.id)).fight.pending).toHaveLength(0);
    // Zurück bringt einen offenen Hinweis mit zurück.
    let logged = withStep(t.data(), fight, ok(setConcentration(fight, veres, { label: 'Schild' })));
    logged = withStep(
      t.data(),
      logged,
      ok(
        planDamage(t.data(), logged, { amount: 4, type: null, targets: [{ combatantId: veres }] }),
      ),
    );
    logged = withStep(t.data(), logged, ok(concentrationCheck(t.data(), logged, veres, true)));
    const back = undoPlan(t.data(), logged);
    if ('problem' in back) throw new Error(back.problem);
    expect(back.fight.pending).toHaveLength(1);
  });

  it('mehrere Ziele auf derselben Truppe ohne Kopf: jeder Kopf einmal, Schaden stapelt sich', async () => {
    const t = await ordered();
    const troop = named(t.fight, 'Duergar-Truppe');
    const ids = troop.ref.kind === 'foes' ? troop.ref.foeIds : [];
    const area = ok(
      planDamage(t.data(), t.fight, {
        amount: 10,
        type: null,
        targets: [{ combatantId: troop.id }, { combatantId: troop.id }, { combatantId: troop.id }],
      }),
    );
    expect(area.world.foes).toEqual({ [ids[0]!]: 16, [ids[1]!]: 16, [ids[2]!]: 16 });
    const twice = ok(
      planDamage(t.data(), t.fight, {
        amount: 10,
        type: null,
        targets: [
          { combatantId: troop.id, head: ids[0] },
          { combatantId: troop.id, head: ids[0] },
        ],
      }),
    );
    expect(twice.world.foes[ids[0]!]).toBe(6);
    const veres = named(t.fight, 'Veres').id;
    const hero = ok(
      planDamage(t.data(), t.fight, {
        amount: 5,
        type: null,
        targets: [{ combatantId: veres }, { combatantId: veres }],
      }),
    );
    expect(hero.world.characters[t.veres.id]).toBe(10);
  });

  it('Heilung eines Toten: nur ein Hinweis, „Trotzdem heilen“ holt zurück', async () => {
    const t = await ordered();
    const veres = named(t.fight, 'Veres').id;
    let fight = apply(
      t.db,
      t.fight,
      ok(
        planDamage(t.data(), t.fight, {
          amount: 20,
          type: null,
          targets: [{ combatantId: veres }],
        }),
      ),
    );
    fight = ok(setDeath(fight, veres, { ok: 0, fail: 3, stable: false })).fight;
    const refused = ok(planHeal(t.data(), fight, { amount: 8, targets: [{ combatantId: veres }] }));
    expect(refused.world.characters).toEqual({});
    expect(refused.notes[0]).toMatchObject({ kind: 'dead' });
    expect(combatantById(refused.fight, veres)!.death!.fail).toBe(3);
    const forced = ok(
      planHeal(t.data(), fight, { amount: 8, targets: [{ combatantId: veres }], force: true }),
    );
    expect(forced.world.characters[t.veres.id]).toBe(8);
    expect(combatantById(forced.fight, veres)!.death).toBeNull();
  });

  it('Zustand am Zug von jemandem, der fiel oder fehlt: ein Hinweis', async () => {
    const t = await ordered();
    const king = named(t.fight, 'Grubenkönig 1').id;
    let fight = nextTurn(t.data(), t.fight, dice(1)).fight;
    fight = ok(
      addCondition(fight, named(fight, 'Veres').id, {
        label: 'Verängstigt',
        ends: endsAtNext(fight, king, 'end'),
      }),
    ).fight;
    expect(fightHints(t.data(), fight).some((h) => h.key.startsWith('orphan:'))).toBe(false);
    fight = ok(editCombatant(fight, king, { out: true })).fight;
    expect(fightHints(t.data(), fight).find((h) => h.key.startsWith('orphan:'))!.text).toContain(
      'Grubenkönig 1, der nicht mehr handelt',
    );
    fight = ok(removeCombatant(fight, king)).fight;
    expect(fightHints(t.data(), fight).some((h) => h.key.startsWith('orphan:'))).toBe(true);
  });

  it('Gefährte mit TP, aber ohne Höchstwert: TP werden geführt; Grenzen des Schemas halten', async () => {
    const t = await ordered();
    t.db.patch('entities', t.mira.id, {
      character: { ...(t.data().entities[t.mira.id] as Character).character, hp: 12 },
    });
    const mira = named(t.fight, 'Mira');
    expect(headsOf(t.data(), t.fight, mira)[0]).toMatchObject({ hp: 12, where: 'character' });
    const hit = ok(
      planDamage(t.data(), t.fight, { amount: 5, type: null, targets: [{ combatantId: mira.id }] }),
    );
    expect(hit.world.characters[t.mira.id]).toBe(7);
    const healed = ok(
      planHeal(t.data(), t.fight, { amount: 9, targets: [{ combatantId: mira.id }] }),
    );
    expect(healed.world.characters[t.mira.id]).toBe(21);
    // Ausreißer am Bogen: Bonus und gewürfelte Initiative bleiben in den Grenzen.
    const wild = combatantOfCharacter({
      ...t.veres,
      character: { ...t.veres.character, initiative: 45 },
    });
    expect(wild.initBonus).toBe(40);
    const fight: Fight = { ...t.fight, combatants: [{ ...wild, init: null }] };
    const rolled = rollInitiative(t.data(), fight, dice(20));
    expect(rolled.fight.combatants[0]!.init).toBeLessThanOrEqual(99);
    expect(FightSchema.safeParse(rolled.fight).success).toBe(true);
    expect(endsAtNext(t.fight, 'x', 'start', 5000).after).toBe(1000);
  });

  it('Zwei in einem Körper: die Zeile folgt dem, der die Kontrolle hat', async () => {
    const t = await ordered();
    const kael = t.db.put(
      'entities',
      createEntity({
        kind: 'character',
        name: 'Kael',
        character: { active: true, hp: 9, hpMax: 14, bodyWith: t.veres.id, resting: true },
      } as never),
    ) as Character;
    t.db.patch('entities', t.veres.id, {
      character: { ...(t.data().entities[t.veres.id] as Character).character, bodyWith: kael.id },
    });
    const row = named(t.fight, 'Veres');
    expect(characterOf(t.data(), row)!.name).toBe('Veres');
    // Mitten im Kampf gewechselt: Veres ruht, Kael hat die Kontrolle.
    t.db.patch('entities', t.veres.id, {
      character: { ...(t.data().entities[t.veres.id] as Character).character, resting: true },
    });
    t.db.patch('entities', kael.id, {
      character: { ...(t.data().entities[kael.id] as Character).character, resting: false },
    });
    expect(characterOf(t.data(), row)!.name).toBe('Kael');
    const hit = ok(
      planDamage(t.data(), t.fight, { amount: 4, type: null, targets: [{ combatantId: row.id }] }),
    );
    expect(hit.world.characters).toEqual({ [kael.id]: 5 });
  });

  it('Zurück über einen Zugwechsel: erst der Zug, dann der Schaden', async () => {
    const t = await ordered();
    const troop = named(t.fight, 'Duergar-Truppe');
    const head = troop.ref.kind === 'foes' ? troop.ref.foeIds[0]! : '';
    let fight = apply(t.db, t.fight, nextTurn(t.data(), t.fight, dice(1))); // König
    fight = apply(
      t.db,
      fight,
      ok(
        planDamage(t.data(), fight, {
          amount: 8,
          type: null,
          targets: [{ combatantId: troop.id, head }],
        }),
      ),
    );
    fight = apply(t.db, fight, nextTurn(t.data(), fight, dice(1))); // Veres
    const first = undoPlan(t.data(), fight);
    if ('problem' in first) throw new Error(first.problem);
    expect(combatantById(first.fight, first.fight.turn)!.name).toBe('Grubenkönig 1');
    expect(first.fight.acted).toEqual([]);
    const second = undoPlan(t.data(), first.fight);
    if ('problem' in second) throw new Error(second.problem);
    expect(second.world.foes[head]).toBe(26);
    // Danach geht es wieder richtig weiter.
    expect(nextTurn(t.data(), first.fight, dice(1)).fight.turn).toBe(named(fight, 'Veres').id);
  });

  it('Truppen: Konzentration nie doppelt; Schall heißt Schall', async () => {
    const t = await ordered();
    const troop = named(t.fight, 'Duergar-Truppe');
    const ids = troop.ref.kind === 'foes' ? troop.ref.foeIds : [];
    let fight = ok(setConcentration(t.fight, troop.id, { label: 'Vergrößern' })).fight;
    fight = ok(splitTroop(fight, troop.id, [ids[2]!])).fight;
    const split = fight.combatants.find((c) => c.name.endsWith('(geteilt)'))!;
    expect(split.concentration).toBeNull();
    fight = ok(setConcentration(fight, split.id, { label: 'Unsichtbarkeit' })).fight;
    const merged = ok(formTroop(t.data(), fight, [troop.id, split.id]));
    expect(named(merged.fight, 'Duergar-Truppe').concentration!.label).toBe('Vergrößern');
    expect(merged.notes[0]).toMatchObject({ kind: 'troop' });
    expect(DAMAGE_TYPES.thunder.label).toBe('Schall');
  });
});

describe('headName', () => {
  it('nennt einen Kopf überall gleich: Truppe und Nummer, sonst den Namen der Zeile', () => {
    const troop = { name: 'Duergar-Truppe', ref: { kind: 'foes' as const, foeIds: ['a', 'b'] } };
    expect(headName(troop, 'b')).toBe('Duergar-Truppe 2');
    expect(headName(troop, null)).toBe('Duergar-Truppe');
    expect(headName(troop, 'x')).toBe('Duergar-Truppe');
    const one = { name: 'Krummzahn', ref: { kind: 'foes' as const, foeIds: ['a'] } };
    expect(headName(one, 'a')).toBe('Krummzahn');
  });
});
