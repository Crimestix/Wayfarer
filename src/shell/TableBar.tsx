/**
 * Der Kopf am Spieltisch – eine Zeile (`--bar-slim`): Uhrzeit groß und Datum, „Zeit“, der Ort der
 * Gruppe mit Wetter oder Licht, die Gefährten als Marken, die Session, die Suche und „Festhalten“,
 * der eine Messingknopf (Bauplan `docs/SPIELTISCH-MACBOOK.md`, S1). Wochentag, zweite Zeitrechnung
 * und Monde stehen im Titel des Datums und oben im Menü „Zeit“.
 */
import { Feather, Search } from 'lucide-react';
import { useData } from '../data/hooks';
import { formatClock, formatDate, formatDayMonth } from '../domain/time/calendar';
import { PartyMarks } from '../features/tisch/PartyMarks';
import { WeatherChip } from '../features/wetter';
import { Button, IconButton, MoonGlyph } from '../ui';
import { dateAside } from './barModel';
import { openQuickLog, openSearch } from './commands';
import { PartyPlace } from './PartyPlace';
import { SessionMenu } from './SessionMenu';
import { TimeMenu } from './TimeMenu';

export function TableBar() {
  const data = useData();
  const cal = data.campaign.calendar;
  const now = data.state.now;
  const aside = dateAside(cal, now);
  return (
    <header className="wf-bar wf-tablebar">
      <div className="wf-tablebar__when" title={`${formatDate(cal, now)} · ${aside}`}>
        <span className="wf-tablebar__clock">{formatClock(now)}</span>
        <span className="wf-tablebar__date">{formatDate(cal, now)}</span>
        {/* Wird es eng, bleibt das Datum ohne Jahr stehen – nie nur im Titel. */}
        <span className="wf-tablebar__date wf-tablebar__date--short">
          {formatDayMonth(cal, now)}
        </span>
      </div>
      <TimeMenu
        compact
        head={
          <>
            <span>{aside}</span>
            {cal.moons.length > 0 && (
              <span className="wf-timemenu__moons">
                {cal.moons.map((moon) => (
                  <MoonGlyph key={moon.id} moon={moon} time={now} />
                ))}
              </span>
            )}
          </>
        }
      />
      <div className="wf-tablebar__where">
        <PartyPlace slim />
        <WeatherChip />
      </div>
      <PartyMarks />
      <div className="wf-tablebar__end">
        <SessionMenu compact />
        <IconButton label="Suchen (Strg+K)" onClick={openSearch}>
          <Search />
        </IconButton>
        <Button
          variant="primary"
          icon={<Feather />}
          onClick={() => openQuickLog()}
          title="Festhalten (Strg+E)"
        >
          Festhalten
        </Button>
      </div>
    </header>
  );
}
