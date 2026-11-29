/** Der Abend im Kopf: läuft eine Session, ihr Zeichen und ihre Nummer – das Menü beginnt und beendet. */
import { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { endSession, startSession } from '../data/actions';
import { useData, useDb } from '../data/hooks';
import { currentSession } from '../domain/derive';
import { Button, MenuItem, Popover } from '../ui';

export function SessionMenu({
  compact = false,
}: {
  /** Nur Zeichen und Nummer; ohne Session ein leerer Ring (Worte im Titel). */ compact?: boolean;
}) {
  const db = useDb();
  const data = useData();
  const session = currentSession(data);
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        ref={anchor}
        variant="ghost"
        onClick={() => setOpen((o) => !o)}
        icon={
          session ? (
            <i className="wf-session-dot" />
          ) : compact ? (
            <i className="wf-session-dot wf-session-dot--off" />
          ) : undefined
        }
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={compact ? (session ? `Session ${session.number}` : 'Keine Session') : undefined}
        title={
          session
            ? `Session ${session.number} läuft`
            : compact
              ? 'Keine Session läuft – Klick: Session beginnen'
              : 'Keine Session läuft'
        }
      >
        {session ? (
          <>
            {!compact && <span className="wf-bar__mid">Session</span>}
            {session.number}
          </>
        ) : compact ? null : (
          'Keine Session'
        )}
        <ChevronDown />
      </Button>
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
