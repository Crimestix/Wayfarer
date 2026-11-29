/**
 * Was nach einem Schritt im Kampf zu sehen ist: ein Problem als Meldung, sonst die Meldungen des
 * Schritts (`noteToast`) – alle an derselben Stelle, damit sie sich am Tisch nicht stapeln.
 */
import { toast } from '../../ui';
import type { FightOutcomeOf } from './actions';
import { noteToast } from './model';

const SLOT = 'kampf';

export function report(result: FightOutcomeOf | { problem: string } | { text: string }): boolean {
  if ('problem' in result) {
    toast({ slot: SLOT, title: 'Nicht möglich', body: result.problem, tone: 'danger' });
    return false;
  }
  if ('notes' in result) {
    const shown = noteToast(result.notes);
    if (shown)
      toast({
        slot: SLOT,
        title: shown.danger ? 'Achtung' : 'Im Kampf',
        body: shown.body.join(' '),
        tone: shown.danger ? 'danger' : 'default',
        duration: shown.danger ? 12000 : 7000,
      });
  }
  return true;
}

export const say = (title: string, body?: string) => toast({ slot: SLOT, title, body });
