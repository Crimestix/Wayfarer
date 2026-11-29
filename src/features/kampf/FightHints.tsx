/**
 * Die Hinweise des Kampfes über dem Zug (`fightHints`): Rettungswurf auf Konzentration mit fertigem
 * SG („Gehalten“ / „Verloren“), eben geendete Zustände („Trotzdem behalten“), Todesrettungswurf,
 * Hortaktion, übrige legendäre Aktionen. Jeder lässt sich wegklicken – entschieden wird am Tisch.
 */
import { useState } from 'react';
import { X } from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import { fightHints, type FightHint } from '../../domain/fight';
import type { Fight } from '../../domain/schema';
import { Button, IconButton, cx } from '../../ui';
import { fairDie } from '../bestiarium/model';
import {
  concentrationResult,
  dismissFightHint,
  keepFightCondition,
  recordDeathSave,
  spendLegendary,
} from './actions';
import { report } from './report';

/** Die Überschrift eines Hinweises in kleinen Versalien. */
function hintLabel(hint: FightHint): string {
  if (hint.pending?.kind === 'concentration') return 'Konzentration';
  if (hint.pending?.kind === 'condition-ended') return 'Zustand endet';
  if (hint.key.startsWith('death:')) return 'Todesrettungswurf';
  if (hint.key.startsWith('lair:')) return 'Hortaktion';
  if (hint.key.startsWith('legendary:')) return 'Legendär';
  if (hint.key.startsWith('join:')) return 'Kommt dazu';
  return 'Hinweis';
}

export function FightHints({ fight }: { fight: Fight }) {
  const db = useDb();
  const data = useData();
  // Weggeklickte Hinweise ohne Entscheidung: nur Ansicht (ihr Schlüssel trägt Runde und Zug).
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const hints = fightHints(data, fight).filter((hint) => !hidden.has(hint.key));
  if (!hints.length) return null;
  const hide = (hint: FightHint) => {
    if (hint.pending) report(dismissFightHint(db, fight.id, hint.pending.id));
    else setHidden((set) => new Set([...set, hint.key]));
  };
  return (
    <div className="wf-kampf-alerts">
      {hints.map((hint) => {
        const pending = hint.pending;
        const hot = pending?.kind === 'concentration' || hint.key.startsWith('death:');
        return (
          <div key={hint.key} className={cx('wf-kampf-alert', hot && 'wf-kampf-alert--hot')}>
            <b>{hintLabel(hint)}</b>
            <span className="wf-kampf-alert__text">{hint.text}</span>
            {pending?.kind === 'concentration' && (
              <>
                {pending.dc !== null && (
                  <span className="wf-kampf-alert__dc">KON SG {pending.dc}</span>
                )}
                <Button
                  size="sm"
                  onClick={() =>
                    report(concentrationResult(db, fight.id, pending.combatantId, true))
                  }
                >
                  Gehalten
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
                    report(concentrationResult(db, fight.id, pending.combatantId, false))
                  }
                >
                  Verloren
                </Button>
              </>
            )}
            {pending?.kind === 'condition-ended' && pending.condition && (
              <Button
                size="sm"
                title="Der Zustand bleibt – bis du ihn von Hand entfernst"
                onClick={() =>
                  report(keepFightCondition(db, fight.id, pending.combatantId, pending.condition!))
                }
              >
                Trotzdem behalten
              </Button>
            )}
            {hint.key.startsWith('death:') && hint.combatantId && (
              <Button
                size="sm"
                title="Würfelt einen W20: ab 10 ein Erfolg, 1 zählt doppelt, 20 steht mit 1 TP auf"
                onClick={() =>
                  report(recordDeathSave(db, fight.id, hint.combatantId!, fairDie(20)))
                }
              >
                Würfeln
              </Button>
            )}
            {hint.key.startsWith('legendary:') && hint.combatantId && (
              <Button
                size="sm"
                onClick={() => report(spendLegendary(db, fight.id, hint.combatantId!))}
              >
                Eine nutzen
              </Button>
            )}
            <IconButton
              size="sm"
              variant="ghost"
              label="Hinweis ausblenden"
              onClick={() => hide(hint)}
            >
              <X aria-hidden />
            </IconButton>
          </div>
        );
      })}
    </div>
  );
}
