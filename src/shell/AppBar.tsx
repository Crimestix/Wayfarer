/**
 * Der Kopf der App – einer für alle Seiten, auch den Spieltisch (Rückmeldung des Spielleiters,
 * 30. 11. 2026). Eine Zeile (`--bar-height`):
 *
 * - links Zeit und Datum wie früher in der Weltleiste: groß die Uhrzeit, daneben das Datum und
 *   darunter klein Wochentag · zweite Zeitrechnung. Ein Klick öffnet das Menü „Zeit“ (vorstellen,
 *   Rast, zurücknehmen).
 * - in der Mitte ruhig, was am Tisch und beim Vorbereiten nützt – in dieser Reihenfolge, so viel
 *   passt: der Ort der Gruppe mit Wetter oder Licht, die Session, das Nächste, was ansteht. Die
 *   Monde stehen klein unter dem Datum – dort fallen sie nie weg. Jedes Stück führt dorthin, wo
 *   man es ändert. Was dasteht, rechnet `barModel.ts`; was
 *   zurücktritt, wenn es eng wird, entscheidet die Breite der Mitte (`@container` in `shell.css`).
 * - rechts der große Umschalter „Vorbereiten | Leiten“ (`FaceToggle`, Gesicht der App), die
 *   Suche und „Festhalten“ – Messing nur am Spieltisch. Der frühere Umschalter „Vorbereiten |
 *   Spielen“ steht nur noch auf Hexkarten und Dungeons (lokal, 7. 12. 2026).
 */
import { CalendarDays, Clock3, Feather, Search } from 'lucide-react';
import { useLocation } from 'wouter';
import { useData } from '../data/hooks';
import { formatClock, formatDate } from '../domain/time/calendar';
import { WeatherChip } from '../features/wetter';
import { Button, IconButton, MoonGlyph } from '../ui';
import { dateAside, nextPiece } from './barModel';
import { openQuickLog, openSearch } from './commands';
import { focusOn } from './focus';
import { PartyPlace } from './PartyPlace';
import { SessionMenu } from './SessionMenu';
import { TimeMenu } from './TimeMenu';
import { FaceToggle } from './FaceToggle';
import { useTool } from './tools';

/** Das Nächste, was ansteht: ein Termin ohne Alltag oder der nächste Schritt einer laufenden Uhr. */
function NextUp() {
  const data = useData();
  const [, navigate] = useLocation();
  const next = nextPiece(data, undefined, useTool('geschichten'));
  if (!next) return null;
  const Icon = next.kind === 'clock' ? Clock3 : CalendarDays;
  return (
    <button
      type="button"
      className="wf-appbar__piece wf-appbar__next"
      onClick={() => {
        if (next.storyId) navigate(`/geschichte/${next.storyId}`);
        else {
          focusOn({ type: 'day', day: next.day });
          navigate('/kalender');
        }
      }}
      title={`Als Nächstes: ${next.title}\n${next.when} · ${next.detail}\nKlick: ${next.storyId ? 'zur Geschichte' : 'im Kalender zeigen'}`}
    >
      <Icon aria-hidden />
      <span className="wf-appbar__stack">
        <span className="wf-appbar__label">{next.title}</span>
        <span className="wf-appbar__aside">{next.when}</span>
      </span>
    </button>
  );
}

export function AppBar({
  atTable,
}: {
  /** Am Spieltisch ist „Festhalten“ aus Messing. */ atTable: boolean;
}) {
  const data = useData();
  const cal = data.campaign.calendar;
  const now = data.state.now;
  const aside = dateAside(cal, now);
  const moons = cal.moons.length > 0 && (
    <span className="wf-timemenu__moons">
      {cal.moons.map((moon) => (
        <MoonGlyph key={moon.id} moon={moon} time={now} />
      ))}
    </span>
  );
  return (
    <header className="wf-bar wf-appbar">
      <TimeMenu
        face={
          <>
            <span className="wf-appbar__clock">{formatClock(now)}</span>
            <span className="wf-appbar__day">
              <span className="wf-appbar__date">{formatDate(cal, now)}</span>
              <span className="wf-appbar__sub">
                {aside}
                {moons}
              </span>
            </span>
          </>
        }
        faceTitle={`${formatDate(cal, now)} · ${aside}\nKlick: Zeit vergehen lassen, Rast, zurücknehmen …`}
        head={
          <>
            <span>{aside}</span>
            {moons}
          </>
        }
      />
      <div className="wf-appbar__mid">
        <div className="wf-appbar__row">
          <div className="wf-appbar__where">
            <PartyPlace slim />
            <WeatherChip />
          </div>
          <SessionMenu />
          <NextUp />
        </div>
      </div>
      <div className="wf-appbar__end">
        <FaceToggle />
        <IconButton label="Suchen (Strg+K)" onClick={openSearch}>
          <Search />
        </IconButton>
        <Button
          variant={atTable ? 'primary' : 'default'}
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
