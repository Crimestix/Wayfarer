import { describe, expect, it } from 'vitest';
import {
  applyDamage,
  concentrationDc,
  damageAfter,
  damageTypeOf,
  cleanDeath,
  deathFromDamage,
  deathSave,
  defenseOf,
  defenseWords,
  FRESH_DEATH,
  heal,
  isMassive,
  setTemp,
} from '../damage';

describe('Schadensarten', () => {
  it('erkennt deutsche und englische Wörter', () => {
    expect(damageTypeOf('Hieb')).toBe('slashing');
    expect(damageTypeOf('slashing')).toBe('slashing');
    expect(damageTypeOf('Feuerschaden')).toBe('fire');
    expect(damageTypeOf('nekrotischen')).toBe('necrotic');
    expect(damageTypeOf('Gleißend')).toBe('radiant');
    expect(damageTypeOf('Wasser')).toBeNull();
    expect(damageTypeOf('')).toBeNull();
  });
});

describe('Abwehr aus dem Werteblock', () => {
  const block = { immune: 'Gift', resistant: 'Feuer, Kälte und Blitz', vulnerable: 'Gleißend' };
  it('liest Listen mit Komma und „und“', () => {
    expect(defenseOf(block, 'poison').immune).toBe(true);
    expect(defenseOf(block, 'cold').resistant).toBe(true);
    expect(defenseOf(block, 'lightning').resistant).toBe(true);
    expect(defenseOf(block, 'radiant').vulnerable).toBe(true);
    expect(defenseOf(block, 'slashing')).toMatchObject({
      immune: false,
      resistant: false,
      vulnerable: false,
      note: null,
    });
    expect(defenseOf(block, null).resistant).toBe(false);
  });

  it('rechnet nie mit einer Bedingung – nur ein Hinweis', () => {
    const old = { resistant: 'Feuer; Wucht, Stich und Hieb von nichtmagischen Angriffen' };
    expect(defenseOf(old, 'fire').resistant).toBe(true);
    const slash = defenseOf(old, 'slashing');
    expect(slash.resistant).toBe(false);
    expect(slash.note).toContain('Bedingung');
  });

  it('beschreibt die Abwehr in Worten', () => {
    expect(defenseWords(defenseOf(block, 'poison'))).toBe('immun');
    expect(defenseWords(defenseOf(block, 'fire'))).toBe('resistent (½)');
    expect(defenseWords(defenseOf(block, 'radiant'))).toBe('verwundbar (×2)');
  });
});

describe('Schaden nach den Regeln', () => {
  const resistant = { immune: false, resistant: true, vulnerable: false, note: null };
  const vulnerable = { immune: false, resistant: false, vulnerable: true, note: null };
  it('erst ½ je Ziel, dann Resistenz, abgerundet', () => {
    expect(damageAfter(25, { factor: 0.5 })).toBe(12);
    expect(damageAfter(25, { factor: 0.5, defense: resistant })).toBe(6);
    expect(damageAfter(7, { defense: resistant })).toBe(3);
  });
  it('Verwundbarkeit verdoppelt, ×2 je Ziel auch', () => {
    expect(damageAfter(7, { defense: vulnerable })).toBe(14);
    expect(damageAfter(7, { factor: 2 })).toBe(14);
    expect(damageAfter(9, { defense: { ...resistant, vulnerable: true } })).toBe(8);
  });
  it('Immunität nimmt alles, die eigene Zahl gilt immer', () => {
    expect(damageAfter(30, { defense: { ...resistant, immune: true } })).toBe(0);
    expect(damageAfter(30, { defense: { ...resistant, immune: true }, override: 5 })).toBe(5);
  });

  it('temporäre Trefferpunkte zuerst, nie unter 0', () => {
    const r = applyDamage({ hp: 10, max: 20, temp: 5 }, 8);
    expect(r.next).toEqual({ hp: 7, max: 20, temp: 0 });
    expect(r.absorbed).toBe(5);
    const down = applyDamage({ hp: 4, max: 20, temp: 0 }, 30);
    expect(down.next.hp).toBe(0);
    expect(down.dropped).toBe(true);
    expect(down.overflow).toBe(26);
    expect(isMassive(down.overflow, 20)).toBe(true);
    expect(isMassive(19, 20)).toBe(false);
  });

  it('Heilung nie über das Höchstmaß; temporäre TP stapeln sich nicht', () => {
    expect(heal({ hp: 5, max: 12, temp: 0 }, 30).hp).toBe(12);
    expect(setTemp({ hp: 5, max: 12, temp: 8 }, 5)).toMatchObject({ kept: true });
    expect(setTemp({ hp: 5, max: 12, temp: 3 }, 5).next.temp).toBe(5);
  });

  it('Konzentration: halber Schaden, mindestens 10, höchstens 30', () => {
    expect(concentrationDc(7)).toBe(10);
    expect(concentrationDc(24)).toBe(12);
    expect(concentrationDc(25)).toBe(12);
    expect(concentrationDc(100)).toBe(30);
  });
});

describe('Todesrettungswürfe', () => {
  it('1 = zwei Fehlschläge, 20 = wach mit 1 TP, ab 10 Erfolg', () => {
    expect(deathSave(FRESH_DEATH, 1).next.fail).toBe(2);
    expect(deathSave(FRESH_DEATH, 9).next.fail).toBe(1);
    expect(deathSave(FRESH_DEATH, 10).next.ok).toBe(1);
    const twenty = deathSave({ ok: 0, fail: 2, stable: false }, 20);
    expect(twenty.revived).toBe(true);
    expect(twenty.next).toEqual(FRESH_DEATH);
  });
  it('drei Erfolge stabil, drei Fehlschläge tot (nur gemeldet)', () => {
    const stable = deathSave({ ok: 2, fail: 1, stable: false }, 14);
    expect(stable.stabilized).toBe(true);
    expect(stable.next).toEqual({ ok: 0, fail: 0, stable: true });
    const dead = deathSave({ ok: 1, fail: 2, stable: false }, 4);
    expect(dead.dead).toBe(true);
    expect(dead.text).toContain('tot?');
  });
  it('stabil setzt zurück: Schaden danach und ein misslungener Wurf machen nicht wieder stabil', () => {
    const stable = deathSave({ ok: 2, fail: 2, stable: false }, 12).next;
    expect(stable).toEqual({ ok: 0, fail: 0, stable: true });
    const hurt = deathFromDamage(stable, false);
    expect(hurt).toEqual({ ok: 0, fail: 1, stable: false });
    const miss = deathSave(hurt, 5);
    expect(miss.next).toEqual({ ok: 0, fail: 2, stable: false });
    expect(miss.stabilized).toBe(false);
    expect(cleanDeath({ ok: 3, fail: 1, stable: true })).toEqual({ ok: 0, fail: 0, stable: true });
  });
  it('Schaden am Liegenden: ein Fehlschlag, kritisch zwei', () => {
    expect(deathFromDamage({ ok: 2, fail: 0, stable: false }, false)).toEqual({
      ok: 2,
      fail: 1,
      stable: false,
    });
    // Wer stabil war, beginnt von vorn.
    expect(deathFromDamage({ ok: 0, fail: 0, stable: true }, false)).toEqual({
      ok: 0,
      fail: 1,
      stable: false,
    });
    expect(deathFromDamage(FRESH_DEATH, true).fail).toBe(2);
  });
});
