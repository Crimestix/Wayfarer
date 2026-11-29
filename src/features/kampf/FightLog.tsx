/**
 * Das Fach „Kampf“ rechts am Spieltisch: das Logbuch, das Neueste oben – „R3 Veres trifft
 * Duergar 4 – 12 Hieb“. Zurückgenommene Schritte stehen durchgestrichen. Oben eine Zeile für eine
 * eigene Notiz ins Logbuch.
 */
import { useState } from 'react';
import { useData, useDb } from '../../data/hooks';
import { Input, cx, useHoldDraft } from '../../ui';
import { writeFightNote } from './actions';
import { logLines } from './model';
import { report } from './report';
import './kampf.css';

export function FightLog({ fightId }: { fightId: string }) {
  const db = useDb();
  const data = useData();
  const fight = data.fights[fightId];
  const [note, setNote] = useState('');
  useHoldDraft(note.trim() !== '', 'kampf-notiz');
  if (!fight) return null;
  const lines = logLines(fight);
  return (
    <div className="wf-kampf-log">
      <Input
        value={note}
        placeholder="Notiz ins Logbuch …"
        aria-label="Notiz ins Logbuch"
        onChange={(event) => setNote(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !note.trim()) return;
          if (report(writeFightNote(db, fightId, note.trim()))) setNote('');
        }}
      />
      {lines.length === 0 && <p className="wf-kampf-none">Noch nichts geschehen.</p>}
      <ol className="wf-kampf-log__list">
        {lines.map((line) => (
          <li
            key={line.id}
            className={cx(
              'wf-kampf-log__line',
              line.undone && 'is-undone',
              line.kind === 'turn' && 'is-turn',
            )}
            title={line.undone ? 'Zurückgenommen' : undefined}
          >
            <small>{line.round}</small>
            {line.text}
          </li>
        ))}
      </ol>
    </div>
  );
}
