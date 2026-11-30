/**
 * Die Session im Kopf: „Session 13 · seit 19:00“ bzw. „Session beginnen“ (`sessionPiece`) – ein
 * Klick öffnet das Menü, das beginnt und beendet.
 */
import { useRef, useState } from 'react';
import { endSession, startSession } from '../data/actions';
import { useData, useDb } from '../data/hooks';
import { currentSession } from '../domain/derive';
import { MenuItem, Popover } from '../ui';
import { sessionPiece } from './barModel';

export function SessionMenu() {
  const db = useDb();
  const data = useData();
  const session = currentSession(data);
  const piece = sessionPiece(data);
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="wf-appbar__piece wf-appbar__session"
        data-off={piece.running ? undefined : ''}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={
          piece.running
            ? `${piece.label} läuft${piece.since ? ` ${piece.since}` : ''} – Klick: beenden oder neu beginnen`
            : 'Keine Session läuft – Klick: Session beginnen'
        }
      >
        <i className={piece.running ? 'wf-session-dot' : 'wf-session-dot wf-session-dot--off'} />
        <span className="wf-appbar__stack">
          <span className="wf-appbar__label">{piece.label}</span>
          {piece.since && <span className="wf-appbar__aside">{piece.since}</span>}
        </span>
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} align="right" width={260}>
        {session ? (
          <MenuItem
            onClick={() => {
              endSession(db);
              setOpen(false);
            }}
          >
            Session {session.number} beenden
          </MenuItem>
        ) : null}
        <MenuItem
          onClick={() => {
            startSession(db);
            setOpen(false);
          }}
        >
          Neue Session beginnen
        </MenuItem>
      </Popover>
    </>
  );
}
