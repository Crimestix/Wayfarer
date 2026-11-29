/**
 * Zeit vergehen lassen: +10 Min., +1 Std., Rast, bis zum Morgen, andere Dauer, Zeitsprung
 * zurück. Weltleiste und Kopf am Spieltisch nutzen denselben Baustein – in der Weltleiste mit den
 * schnellen Knöpfen daneben, am Spieltisch als ein Knopf „Zeit“, in dessen Menü alles steht.
 */
import { useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Hourglass, Undo2 } from 'lucide-react';
import { undoTimeAdvance } from '../data/actions';
import { useData, useDb } from '../data/hooks';
import { nextTimeOfDay } from '../domain/time/calendar';
import { Button, IconButton, MenuItem, Popover } from '../ui';
import { openRest, openTimeDialog } from './commands';
import { advanceAndReport } from './dialogs';

export function TimeMenu({
  compact = false,
  head,
}: {
  /** Nur der eine Knopf „Zeit“ (als Zeichen); +10 Min., +1 Std. und „zurück“ stehen dann im Menü. */
  compact?: boolean;
  /** Oben im Menü, etwa Wochentag und Monde. */
  head?: ReactNode;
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
      <div className="wf-btn-group">
        {!compact && (
          <>
            <Button
              className="wf-bar__minor"
              onClick={() => pass(10)}
              title="10 Minuten vergehen lassen"
            >
              +10 Min.
            </Button>
            <Button onClick={() => pass(60)} title="1 Stunde vergehen lassen">
              +1 Std.
            </Button>
          </>
        )}
        <Button
          ref={anchor}
          onClick={() => setOpen((o) => !o)}
          icon={<Hourglass />}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="Zeit vergehen lassen"
          title={
            compact
              ? 'Zeit: +1 Stunde, Rast, bis zum Morgen, andere Dauer, Zeitsprung zurück …'
              : 'Rast, bis zum Morgen, andere Dauer …'
          }
        >
          {/* Am Spieltisch nur das Zeichen – der Name steht im Titel, der Platz gehört den Gefährten. */}
          {!compact && <span className="wf-bar__mid">Zeit</span>} <ChevronDown />
        </Button>
        {!compact && (
          <IconButton
            label="Letzten Zeitsprung zurücknehmen"
            disabled={!canUndo}
            onClick={() => undoTimeAdvance(db)}
          >
            <Undo2 />
          </IconButton>
        )}
      </div>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} width={260}>
        {head && <div className="wf-timemenu__head">{head}</div>}
        {compact && <MenuItem onClick={item(() => pass(60))}>1 Stunde</MenuItem>}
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
        {compact && (
          <MenuItem
            icon={<Undo2 aria-hidden />}
            disabled={!canUndo}
            onClick={item(() => undoTimeAdvance(db))}
          >
            Letzten Zeitsprung zurücknehmen
          </MenuItem>
        )}
      </Popover>
    </>
  );
}
