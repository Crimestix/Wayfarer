import { describe, expect, it } from 'vitest';
import { fightLine, fightLineTitle } from '../fightLinks';

describe('„/kampf …“ in der Mitschrift', () => {
  it('liest Anzahl und Name, auch mehrere Gruppen', () => {
    expect(fightLine('3 Duergar und 1 Basilisk')).toEqual([
      { count: 3, name: 'Duergar' },
      { count: 1, name: 'Basilisk' },
    ]);
    expect(fightLine('gegen zwei Ghule, einen Wicht')).toEqual([
      { count: 2, name: 'Ghule' },
      { count: 1, name: 'Wicht' },
    ]);
    expect(fightLine('4× Goblin')).toEqual([{ count: 4, name: 'Goblin' }]);
    expect(fightLine('4x Goblin')).toEqual([{ count: 4, name: 'Goblin' }]);
  });

  it('zählt gleiche Namen zusammen und begrenzt die Anzahl', () => {
    expect(fightLine('2 Ork und 3 ork')).toEqual([{ count: 5, name: 'Ork' }]);
    expect(fightLine('99 Ratten')).toEqual([{ count: 30, name: 'Ratten' }]);
  });

  it('ohne Anzahl ist es kein Kampf, sondern ein Satz für die Chronik', () => {
    expect(fightLine('')).toBeNull();
    expect(fightLine('gegen die Orks am Tor')).toBeNull();
    expect(fightLine('Basilisk')).toBeNull();
    expect(fightLine('3 Duergar und der Basilisk')).toBeNull();
    expect(fightLine('0 Duergar')).toBeNull();
  });

  it('nennt die Begegnung nach der Zeile', () => {
    expect(fightLineTitle(fightLine('3 Duergar, 2 Ghule und 1 Basilisk')!)).toBe(
      '3 Duergar, 2 Ghule und 1 Basilisk',
    );
    expect(fightLineTitle([{ count: 1, name: 'Wicht' }])).toBe('1 Wicht');
  });
});
