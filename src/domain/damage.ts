/**
 * Schaden, Heilung und Todesrettungswürfe nach den Regeln von 2024 (SRD 5.2.1, nur die Mechanik).
 * Reine Rechnung ohne Spielstand: Was ein Treffer an Trefferpunkten kostet, was Abwehr daraus
 * macht, welcher SG die Konzentration hält. Wayfarer rechnet nur vor – jede Zahl lässt sich am
 * Tisch überschreiben, und was Geschichte ist (ein Tod), bestätigt der Spielleiter.
 */

// ── Schadensarten ──────────────────────────────────────────────────────────

export const DAMAGE_TYPE_KEYS = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
] as const;
export type DamageType = (typeof DAMAGE_TYPE_KEYS)[number];

/** Die dreizehn Schadensarten: deutsches Wort und Wörter, an denen Wayfarer sie erkennt. */
export const DAMAGE_TYPES: Record<DamageType, { label: string; words: readonly string[] }> = {
  acid: { label: 'Säure', words: ['säure', 'säureschaden', 'acid'] },
  bludgeoning: { label: 'Wucht', words: ['wucht', 'wuchtschaden', 'bludgeoning'] },
  cold: { label: 'Kälte', words: ['kälte', 'kälteschaden', 'cold'] },
  fire: { label: 'Feuer', words: ['feuer', 'feuerschaden', 'fire'] },
  force: { label: 'Energie', words: ['energie', 'energieschaden', 'kraft', 'force'] },
  lightning: { label: 'Blitz', words: ['blitz', 'blitzschaden', 'elektrizität', 'lightning'] },
  necrotic: {
    label: 'Nekrotisch',
    words: ['nekrotisch', 'nekrotischer', 'nekrotischen', 'necrotic'],
  },
  piercing: { label: 'Stich', words: ['stich', 'stichschaden', 'piercing'] },
  poison: { label: 'Gift', words: ['gift', 'giftschaden', 'poison'] },
  psychic: { label: 'Psychisch', words: ['psychisch', 'psychischer', 'psychischen', 'psychic'] },
  radiant: {
    label: 'Gleißend',
    words: ['gleißend', 'gleißender', 'gleißenden', 'licht', 'radiant'],
  },
  slashing: { label: 'Hieb', words: ['hieb', 'hiebschaden', 'slashing'] },
  thunder: {
    label: 'Schall',
    words: ['schall', 'schallschaden', 'donner', 'donnerschaden', 'thunder'],
  },
};

const fold = (word: string): string =>
  word
    .trim()
    .toLocaleLowerCase('de')
    .replace(/[.,;:()]/g, '');

/** Die Schadensart zu einem Wort („Hieb“, „slashing“, „Feuerschaden“) – null, wenn keine passt. */
export function damageTypeOf(word: string): DamageType | null {
  const clean = fold(word);
  if (!clean) return null;
  for (const key of DAMAGE_TYPE_KEYS) if (DAMAGE_TYPES[key].words.includes(clean)) return key;
  // „Hiebschaden“ und Ähnliches, das nicht in der Liste steht: am Anfang des Wortes.
  for (const key of DAMAGE_TYPE_KEYS)
    if (DAMAGE_TYPES[key].words.some((w) => w.length >= 4 && clean.startsWith(w))) return key;
  return null;
}

// ── Abwehr ─────────────────────────────────────────────────────────────────

export interface Defense {
  immune: boolean;
  resistant: boolean;
  vulnerable: boolean;
  /**
   * Ein Hinweis, wenn der Werteblock die Art nur mit einer Bedingung nennt („von nichtmagischen
   * Angriffen“) – dann rechnet Wayfarer nicht, der Spielleiter entscheidet.
   */
  note: string | null;
}

export const NO_DEFENSE: Defense = {
  immune: false,
  resistant: false,
  vulnerable: false,
  note: null,
};

/** Wendungen, mit denen eine Abwehr nur unter einer Bedingung gilt. */
const CONDITIONAL =
  /nicht\s*magisch|nichtmagisch|magisch|nonmagical|magical|silber|silvered|adamant|außer|except|sofern|wenn |if /i;

/** Welche Arten ein Feld des Werteblocks nennt – getrennt nach unbedingt und mit Bedingung. */
function typesIn(text: string): { plain: Set<DamageType>; qualified: Set<DamageType> } {
  const plain = new Set<DamageType>();
  const qualified = new Set<DamageType>();
  for (const clause of text.split(/;/)) {
    const target = CONDITIONAL.test(clause) ? qualified : plain;
    for (const word of clause.split(/[\s,/]+|\bund\b|\band\b|\boder\b|\bor\b/)) {
      const type = damageTypeOf(word);
      if (type) target.add(type);
    }
  }
  return { plain, qualified };
}

/**
 * Was der Werteblock gegen eine Schadensart sagt: immun, resistent, verwundbar. Felder sind Text
 * („Feuer, Gift“, „Wucht, Stich und Hieb von nichtmagischen Angriffen“) – was nicht sicher zu lesen
 * ist, wird nie gerechnet, sondern steht als Hinweis da.
 */
export function defenseOf(
  block: { immune?: string; resistant?: string; vulnerable?: string },
  type: DamageType | null,
): Defense {
  if (!type) return NO_DEFENSE;
  const immune = typesIn(block.immune ?? '');
  const resistant = typesIn(block.resistant ?? '');
  const vulnerable = typesIn(block.vulnerable ?? '');
  const label = DAMAGE_TYPES[type].label;
  const qualified = [
    immune.qualified.has(type) && 'Immunität',
    resistant.qualified.has(type) && 'Resistenz',
    vulnerable.qualified.has(type) && 'Verwundbarkeit',
  ].filter((part): part is string => typeof part === 'string');
  return {
    immune: immune.plain.has(type),
    resistant: resistant.plain.has(type),
    vulnerable: vulnerable.plain.has(type),
    note: qualified.length
      ? `${qualified.join(' / ')} gegen ${label} gilt nur unter einer Bedingung – bitte selbst prüfen.`
      : null,
  };
}

/** „resistent (½)“ – wie eine Abwehr am Ziel steht. Leer ohne Abwehr. */
export function defenseWords(defense: Defense): string {
  if (defense.immune) return 'immun';
  if (defense.resistant && defense.vulnerable) return 'resistent und verwundbar';
  if (defense.resistant) return 'resistent (½)';
  if (defense.vulnerable) return 'verwundbar (×2)';
  return '';
}

/** Je Ziel: voller, halber (Rettungswurf geschafft) oder doppelter Schaden. */
export type DamageFactor = 0.5 | 1 | 2;

/**
 * Der Schaden an einem Ziel in der Reihenfolge der Regeln: erst je Ziel ½ oder ×2, dann
 * Resistenz (halbiert), dann Verwundbarkeit (verdoppelt); Immunität nimmt alles. Abgerundet.
 * `override` – der Spielleiter hat eine eigene Zahl – gilt immer.
 */
export function damageAfter(
  amount: number,
  options: { factor?: DamageFactor; defense?: Defense; override?: number | null } = {},
): number {
  if (options.override !== undefined && options.override !== null)
    return Math.max(0, Math.floor(options.override));
  const defense = options.defense ?? NO_DEFENSE;
  if (defense.immune) return 0;
  let n = Math.max(0, Math.floor(amount * (options.factor ?? 1)));
  if (defense.resistant) n = Math.floor(n / 2);
  if (defense.vulnerable) n *= 2;
  return n;
}

// ── Trefferpunkte ──────────────────────────────────────────────────────────

/** Die Trefferpunkte eines Kopfes, wie die Rechnung sie braucht. */
export interface HpState {
  hp: number;
  max: number;
  temp: number;
}

export interface DamageResult {
  next: HpState;
  /** Fiel durch diesen Schaden auf 0. */
  dropped: boolean;
  /** Was nach dem Fall auf 0 übrig war – für massiven Schaden. */
  overflow: number;
  /** Was die temporären Trefferpunkte abfingen. */
  absorbed: number;
}

/** Schaden: erst die temporären Trefferpunkte, dann die Trefferpunkte, nie unter 0. */
export function applyDamage(state: HpState, amount: number): DamageResult {
  const n = Math.max(0, Math.floor(amount));
  const absorbed = Math.min(state.temp, n);
  const rest = n - absorbed;
  const hp = Math.max(0, state.hp - rest);
  return {
    next: { ...state, temp: state.temp - absorbed, hp },
    dropped: state.hp > 0 && hp === 0,
    overflow: Math.max(0, rest - state.hp),
    absorbed,
  };
}

/** Heilung: nie über das Höchstmaß, temporäre Trefferpunkte bleiben, wie sie sind. */
export function heal(state: HpState, amount: number): HpState {
  return { ...state, hp: Math.min(state.max, state.hp + Math.max(0, Math.floor(amount))) };
}

/**
 * Temporäre Trefferpunkte stapeln sich nicht: Der höhere Wert bleibt. `kept` sagt, wenn die neuen
 * niedriger waren – dann ein Hinweis, der Spielleiter kann sie trotzdem setzen.
 */
export function setTemp(state: HpState, amount: number): { next: HpState; kept: boolean } {
  const n = Math.max(0, Math.floor(amount));
  return n >= state.temp
    ? { next: { ...state, temp: n }, kept: false }
    : { next: state, kept: true };
}

/** Der SG des Rettungswurfs, um die Konzentration zu halten: halber Schaden, mindestens 10, höchstens 30. */
export const concentrationDc = (damage: number): number =>
  Math.min(30, Math.max(10, Math.floor(Math.max(0, damage) / 2)));

/**
 * Massiver Schaden: Wer auf 0 fällt und Schaden übrig hat, der mindestens sein Höchstmaß
 * erreicht, stirbt sofort – ebenso, wer bei 0 liegt und so viel Schaden auf einmal nimmt.
 * Nur eine Meldung; den Tod bestätigt der Spielleiter.
 */
export const isMassive = (rest: number, max: number): boolean => max > 0 && rest >= max;

// ── Todesrettungswürfe ─────────────────────────────────────────────────────

export interface DeathState {
  ok: number;
  fail: number;
  stable: boolean;
}

export const FRESH_DEATH: DeathState = { ok: 0, fail: 0, stable: false };

/** Stabil: Erfolge und Fehlschläge stehen wieder bei 0. */
export const STABLE_DEATH: DeathState = { ok: 0, fail: 0, stable: true };

/** Zählstände sauber halten: Wer stabil ist, hat keine Erfolge und Fehlschläge mehr. */
export const cleanDeath = (state: DeathState): DeathState =>
  state.stable
    ? STABLE_DEATH
    : {
        ok: Math.max(0, Math.min(3, Math.floor(state.ok))),
        fail: Math.max(0, Math.min(3, Math.floor(state.fail))),
        stable: false,
      };

export interface DeathSaveResult {
  next: DeathState;
  /** 20: wieder bei 1 Trefferpunkt und wach. */
  revived: boolean;
  /** Drei Erfolge. */
  stabilized: boolean;
  /** Drei Fehlschläge – nur eine Meldung, das Schicksal schreibt der Spielleiter. */
  dead: boolean;
  text: string;
}

/** Ein Todesrettungswurf: 1 = zwei Fehlschläge, 20 = 1 TP und wach, ab 10 ein Erfolg. */
export function deathSave(state: DeathState, roll: number): DeathSaveResult {
  if (roll >= 20)
    return {
      next: FRESH_DEATH,
      revived: true,
      stabilized: false,
      dead: false,
      text: `Todesrettungswurf ${roll}: wieder bei 1 Trefferpunkt und bei Bewusstsein.`,
    };
  // Wer stabil war, beginnt von vorn (die Zählstände wurden beim Stabilwerden zurückgesetzt).
  const from = state.stable ? FRESH_DEATH : state;
  const fail = Math.min(3, from.fail + (roll <= 1 ? 2 : roll < 10 ? 1 : 0));
  const ok = Math.min(3, from.ok + (roll >= 10 ? 1 : 0));
  const dead = fail >= 3;
  const stabilized = ok >= 3 && !dead;
  // Stabil: Erfolge und Fehlschläge setzen sich zurück (SRD 5.2.1).
  const next = stabilized ? STABLE_DEATH : { ok, fail, stable: false };
  const tally = `${ok} Erfolg${ok === 1 ? '' : 'e'}, ${fail} Fehlschl${fail === 1 ? 'ag' : 'äge'}`;
  return {
    next,
    revived: false,
    stabilized,
    dead,
    text: dead
      ? `Todesrettungswurf ${roll}: drei Fehlschläge – tot?`
      : stabilized
        ? `Todesrettungswurf ${roll}: drei Erfolge – stabil.`
        : `Todesrettungswurf ${roll}: ${roll >= 10 ? 'Erfolg' : roll <= 1 ? 'zwei Fehlschläge' : 'Fehlschlag'} (${tally}).`,
  };
}

/**
 * Schaden an jemandem, der bei 0 liegt: ein Fehlschlag, bei einem kritischen Treffer zwei. Nicht
 * mehr stabil – wer stabil war, beginnt bei 0 Erfolgen und 0 Fehlschlägen plus diesem.
 */
export function deathFromDamage(state: DeathState, crit: boolean): DeathState {
  const from = state.stable ? FRESH_DEATH : state;
  return { ok: from.ok, fail: Math.min(3, from.fail + (crit ? 2 : 1)), stable: false };
}
