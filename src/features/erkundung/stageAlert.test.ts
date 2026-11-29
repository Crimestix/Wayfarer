/** Der Hinweis auf der Hexkarte der Bühne, wenn das Blatt zugeklappt ist. */
import { describe, expect, it } from 'vitest';
import { stageAlert } from './stageAlert';

const calm = { halt: null, lost: false, navDc: null, marchDc: null };

describe('stageAlert', () => {
  it('ohne Anlass steht nichts auf der Karte', () => {
    expect(stageAlert(calm)).toBeNull();
  });
  it('ein Halt der Reise geht allem vor', () => {
    expect(
      stageAlert({ ...calm, halt: { kind: 'encounter' }, lost: true, navDc: 15, marchDc: 12 }),
    ).toEqual({ text: 'Halt: Begegnung', tone: 'halt' });
  });
  it('verirrt vor Gewaltmarsch vor Orientierung', () => {
    expect(stageAlert({ ...calm, lost: true, navDc: 15, marchDc: 11 })?.text).toBe('Verirrt');
    expect(stageAlert({ ...calm, navDc: 15, marchDc: 11 })?.text).toBe('Gewaltmarsch · SG 11');
    expect(stageAlert({ ...calm, navDc: 15 })).toEqual({
      text: 'Orientierung · SG 15',
      tone: 'note',
    });
  });
});
