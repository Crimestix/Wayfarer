/**
 * Zeit vergehen lassen: 1 Stunde, 10 Minuten, Rast, bis zum Morgen, andere Dauer, Zeitsprung
 * zurück. Im Kopf der App ist die Uhr selbst der Knopf (`face`), in dessen Menü alles steht.
 */
import { useRef, useState, type ReactNode } from 'react';
import { Undo2 } from 'lucide-react';
import { undoTimeAdvance } from '../data/actions';
import { useData, useDb } from '../data/hooks';
import { nextTimeOfDay } from '../domain/time/calendar';
import { MenuItem, Popover } from '../ui';
import { openRest, openTimeDialog } from './commands';
import { advanceAndReport } from './dialogs';

export function TimeMenu({
  head,
  face,
  faceTitle,
}: {
  /** Oben im Menü, etwa Wochentag und Monde. */
  head?: ReactNode;
  /** Was der Knopf zeigt (im Kopf: Uhrzeit und Datum). */
  face: ReactNode;
  /** Der Titel des Knopfes. */
  faceTitle?: string;
}) {
  const db = useDb();
  const data = useData();
  const now = data.state.now;
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const pass = (minutes: number) => advanceAndReport(db, now + minutes);
  const item = (run: () => void) => () => {
    setOpen(false);
    run();
  };
  const canUndo = data.state.previousNow !== null;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="wf-appbar__when"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={faceTitle}
      >
        {face}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} width={260}>
        {head && <div className="wf-timemenu__head">{head}</div>}
        <MenuItem onClick={item(() => pass(60))}>1 Stunde</MenuItem>
        <MenuItem onClick={item(() => pass(10))}>10 Minuten</MenuItem>
        <MenuItem onClick={item(() => openRest('short'))}>Kurze Rast · 1 Stunde …</MenuItem>
        <MenuItem onClick={item(() => openRest('camp'))}>Lager über Nacht · 8 Stunden …</MenuItem>
        <MenuItem onClick={item(() => openRest('long'))}>Lange Rast · 8 Stunden …</MenuItem>
        <div className="wf-menu-sep" />
        <MenuItem onClick={item(() => advanceAndReport(db, nextTimeOfDay(now, 6)))}>
          Bis zum Morgen · 06:00
        </MenuItem>
        <MenuItem onClick={item(() => advanceAndReport(db, nextTimeOfDay(now, 12)))}>
          Bis zum Mittag · 12:00
        </MenuItem>
        <MenuItem onClick={item(() => advanceAndReport(db, nextTimeOfDay(now, 18)))}>
          Bis zum Abend · 18:00
        </MenuItem>
        <MenuItem onClick={item(() => pass(1440))}>Einen ganzen Tag</MenuItem>
        <div className="wf-menu-sep" />
        <MenuItem onClick={item(openTimeDialog)}>Andere Dauer oder Datum stellen …</MenuItem>
        <MenuItem
          icon={<Undo2 aria-hidden />}
          disabled={!canUndo}
          onClick={item(() => undoTimeAdvance(db))}
        >
          Letzten Zeitsprung zurücknehmen
        </MenuItem>
      </Popover>
    </>
  );
}
