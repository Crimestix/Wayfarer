/**
 * Zug und Runde im Kampf (`domain/fight.ts`): der nächste Zug mit allem, was an seinem Ende und
 * Anfang geschieht – Zustände mit Dauer laufen ab, legendäre Aktionen füllen sich, die Reaktion
 * ist wieder frei, Aufladen wird gewürfelt (nur als Meldung, von Hand umstellbar), wer bei 0 liegt,
 * bekommt den Hinweis auf den Todesrettungswurf. Dazu Verzögern.
 */
import {
  headName,
  activeOrder,
  addPending,
  combatantById,
  headsOf,
  isOut,
  LAIR,
  LAIR_INIT,
  rechargeFeatures,
  resolvedOf,
  turnOrder,
  type Die,
  type FightChange,
  type FightNote,
  type FightResult,
  type OrderRow,
} from './fight';
import type { CampaignData, Combatant, Fight, FightEnds } from './schema';

const replace = (fight: Fight, c: Combatant): Fight => ({
  ...fight,
  combatants: fight.combatants.map((entry) => (entry.id === c.id ? c : entry)),
});

/**
 * Zustände, die am Anfang bzw. Ende eines Zuges von `of` fällig sind, zählen einen herunter;
 * bei 0 enden sie – mit Meldung und offenem Hinweis („Trotzdem behalten“, `fight.pending`).
 */
export function tickConditions(
  fight: Fight,
  at: FightEnds['at'],
  of: string,
): { fight: Fight; notes: FightNote[] } {
  const notes: FightNote[] = [];
  const whose = combatantById(fight, of)?.name ?? 'jemand';
  const combatants = fight.combatants.map((c) => {
    let changed = false;
    const conditions = c.conditions.flatMap((condition) => {
      if (!condition.ends || condition.ends.at !== at || condition.ends.of !== of)
        return [condition];
      changed = true;
      const after = condition.ends.after - 1;
      if (after > 0) return [{ ...condition, ends: { ...condition.ends, after } }];
      notes.push({
        kind: 'condition-ended',
        text: `${headName(c, condition.who)}: ${condition.label} endet am ${at === 'start' ? 'Anfang' : 'Ende'} des Zuges von ${whose}.`,
        combatantId: c.id,
        condition,
      });
      return [];
    });
    return changed ? { ...c, conditions } : c;
  });
  let next: Fight = { ...fight, combatants };
  for (const note of notes) {
    const added = addPending(next, {
      kind: 'condition-ended',
      combatantId: note.combatantId!,
      text: note.text,
      condition: note.condition ?? null,
    });
    next = added.fight;
    note.pendingId = added.pending.id;
  }
  return { fight: next, notes };
}

/** Die Zustände, die am Anfang bzw. Ende eines Zuges von `of` enden würden. */
export function endingConditions(fight: Fight, at: FightEnds['at'], of: string) {
  return fight.combatants.flatMap((c) =>
    c.conditions
      .filter(
        (condition) =>
          condition.ends?.at === at && condition.ends.of === of && condition.ends.after <= 1,
      )
      .map((condition) => ({ combatantId: c.id, condition })),
  );
}

/** Was am Anfang eines Zuges geschieht. */
function startOfTurn(
  data: CampaignData,
  fight: Fight,
  id: string,
  die: Die,
): { fight: Fight; notes: FightNote[] } {
  const ticked = tickConditions(fight, 'start', id);
  const notes = [...ticked.notes];
  let next = ticked.fight;
  const c = combatantById(next, id);
  if (!c) return { fight: next, notes };
  let fresh: Combatant = {
    ...c,
    reaction: false,
    legendary: c.legendary ? { ...c.legendary, left: c.legendary.max } : null,
  };
  const recharge = { ...fresh.recharge };
  for (const feature of rechargeFeatures(resolvedOf(data, next, c))) {
    const state = recharge[feature.id];
    if (!state || state.ready) continue;
    const roll = die(6);
    const ready = roll >= feature.min;
    recharge[feature.id] = { ready, roll };
    notes.push({
      kind: 'recharge',
      text: `${c.name}: ${feature.name} – Aufladen gewürfelt: ${roll} – ${ready ? 'bereit' : 'noch nicht bereit'}.`,
      combatantId: c.id,
      featureId: feature.id,
    });
  }
  fresh = { ...fresh, recharge };
  if (c.ref.kind === 'character') {
    const head = headsOf(data, next, c)[0];
    if (head?.hp === 0 && !c.death?.stable && (c.death?.fail ?? 0) < 3)
      notes.push({
        kind: 'death-save',
        text: `${c.name} liegt bei 0 Trefferpunkten: Todesrettungswurf (W20, ab 10 ein Erfolg).`,
        combatantId: c.id,
      });
  }
  next = replace(next, fresh);
  return { fight: { ...next, begun: [...next.begun, id] }, notes };
}

const eligible = (data: CampaignData, fight: Fight, row: OrderRow): boolean =>
  row.kind === 'lair' ? !!fight.lair : !row.delayed && !isOut(data, fight, row.combatant!);

/**
 * Die Zeile, die als Nächstes dran ist: die erste der Reihe, deren Zug in dieser Runde noch nicht
 * vorbei ist – null, wenn die Runde zu Ende ist. Gezählt wird, wer schon dran war (`fight.acted`),
 * nie die Stelle in der Reihe: Wird mitten im Zug eine Zeile entfernt oder eine Initiative
 * geändert, handelt niemand doppelt und niemand verliert seinen Zug.
 */
function nextRow(data: CampaignData, fight: Fight): OrderRow | null {
  const acted = new Set(fight.acted);
  return (
    activeOrder(fight).find((row) => !acted.has(row.key) && eligible(data, fight, row)) ?? null
  );
}

/**
 * Der nächste Zug. In dieser Reihenfolge: Ende des Zuges, der lief (Zustände laufen ab; die
 * Hortaktion gilt als genommen; wer verzögert, beendet seinen Zug noch nicht); die nächste Zeile
 * (Verzögernde und wer aus dem Kampf ist, werden übersprungen; nach der letzten eine neue Runde –
 * Nachzügler sind dann dabei, wer verzögert hat und nicht mehr handelte, hat die Runde
 * ausgelassen, und sein Zug endet jetzt); Anfang des neuen Zuges – nur einmal je Runde: Wer
 * verzögert hat und nun handelt, beginnt ihn nicht noch einmal. Eben geendete Zustände vom Zug
 * davor sind dann entschieden (`pending`).
 */
export function nextTurn(data: CampaignData, fight: Fight, die: Die): FightChange {
  const notes: FightNote[] = [];
  let next: Fight = {
    ...fight,
    pending: fight.pending.filter((p) => p.kind !== 'condition-ended'),
  };
  const running = next.round > 0;
  if (!running) next = { ...next, round: 1, acted: [], begun: [] };
  else if (next.turn) {
    const turn = next.turn;
    if (turn === LAIR) {
      next = next.lair ? { ...next, lair: { ...next.lair, usedRound: next.round } } : next;
      next = { ...next, acted: [...next.acted, LAIR] };
    } else if (!combatantById(next, turn)?.delayed) {
      const ended = tickConditions(next, 'end', turn);
      next = { ...ended.fight, acted: [...ended.fight.acted, turn] };
      notes.push(...ended.notes);
    }
  }
  let row = nextRow(data, next);
  if (!row && running && (next.acted.length > 0 || next.combatants.some((c) => c.delayed))) {
    const missed = next.combatants.filter((c) => c.delayed);
    for (const c of missed) {
      notes.push({
        kind: 'delayed-missed',
        text: `${c.name} hat verzögert und in Runde ${next.round} nicht mehr gehandelt.`,
        combatantId: c.id,
      });
      const ended = tickConditions(next, 'end', c.id);
      next = ended.fight;
      notes.push(...ended.notes);
    }
    next = {
      ...next,
      round: next.round + 1,
      acted: [],
      begun: [],
      combatants: next.combatants.map((c) => (c.delayed ? { ...c, delayed: false } : c)),
    };
    for (const c of next.combatants)
      if (c.joinedRound === next.round)
        notes.push({ kind: 'join', text: `${c.name} ist ab jetzt dabei.`, combatantId: c.id });
    row = nextRow(data, next);
  }
  if (!row)
    return {
      fight: { ...next, turn: null },
      world: { foes: {}, characters: {}, timers: {} },
      kind: 'turn',
      text: `Runde ${next.round}: niemand ist dran.`,
      notes,
    };
  next = { ...next, turn: row.key };
  if (row.kind === 'lair') {
    notes.push({
      kind: 'lair',
      text: `Hortaktion (Initiative ${LAIR_INIT}): ${next.lair?.text ?? ''}`,
      combatantId: null,
    });
  } else if (!next.begun.includes(row.key)) {
    const started = startOfTurn(data, next, row.key, die);
    next = started.fight;
    notes.push(...started.notes);
  }
  const name = row.kind === 'lair' ? 'Hortaktion' : row.combatant!.name;
  return {
    fight: next,
    world: { foes: {}, characters: {}, timers: {} },
    kind: 'turn',
    text: `Runde ${next.round}: ${name} ist dran.`,
    notes,
  };
}

/**
 * Verzögern: wer dran ist, wartet auf seinen Moment – der Zug geht weiter. Sein Zugbeginn ist
 * schon gewesen (er läuft nicht noch einmal), sein Zugende kommt, wenn er gehandelt hat – oder am
 * Ende der Runde, wenn er nicht mehr handelt.
 */
export function delay(data: CampaignData, fight: Fight, id: string, die: Die): FightResult {
  const c = combatantById(fight, id);
  if (!c) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  if (fight.turn !== id) return { problem: 'Verzögern kann nur, wer gerade dran ist.' };
  const marked = replace(fight, { ...c, delayed: true });
  const moved = nextTurn(data, marked, die);
  return { ...moved, text: `${c.name} verzögert. ${moved.text}` };
}

/**
 * Wer verzögert hat, handelt jetzt: Er rückt direkt hinter die Zeile, die gerade dran ist, und
 * behält diesen Platz in den folgenden Runden.
 */
export function resumeHere(fight: Fight, id: string): FightResult {
  const c = combatantById(fight, id);
  if (!c) return { problem: 'Diese Zeile gibt es nicht mehr.' };
  const order = activeOrder(fight);
  const current = order.find((row) => row.key === fight.turn);
  if (!current) return { problem: 'Gerade ist niemand dran.' };
  const init = current.kind === 'lair' ? LAIR_INIT - 1 : (current.init ?? 0);
  const group = order.filter(
    (row) =>
      row.kind === 'combatant' &&
      row.key !== id &&
      (row.combatant!.init ?? 0) === init &&
      row.combatant!.init !== null,
  );
  const ids = group.map((row) => row.key);
  const at = current.kind === 'lair' ? 0 : ids.indexOf(current.key) + 1;
  ids.splice(at, 0, id);
  const ties = new Map(ids.map((key, index) => [key, ids.length - index]));
  const next: Fight = {
    ...fight,
    combatants: fight.combatants.map((entry) =>
      entry.id === id
        ? { ...entry, init, delayed: false, tie: ties.get(id)! }
        : ties.has(entry.id)
          ? { ...entry, tie: ties.get(entry.id)! }
          : entry,
    ),
  };
  return {
    fight: next,
    world: { foes: {}, characters: {}, timers: {} },
    kind: 'turn',
    text: `${c.name} handelt jetzt (Initiative ${init}).`,
    notes: [],
  };
}

/** Die Reihe, wie sie gerade steht – für Tests und Anzeigen. */
export const orderNames = (fight: Fight): string[] =>
  turnOrder(fight).map((row) => (row.kind === 'lair' ? 'Hortaktion' : row.combatant!.name));
