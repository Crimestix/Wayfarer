/**
 * Der Kopf der App – einer für alle Seiten, auch den Spieltisch (Rückmeldung des Spielleiters,
 * 30. 11. 2026). Eine Zeile (`--bar-height`):
 *
 * - links Zeit und Datum wie früher in der Weltleiste: groß die Uhrzeit, daneben das Datum und
 *   darunter klein Wochentag · zweite Zeitrechnung. Ein Klick öffnet das Menü „Zeit“ (vorstellen,
 *   Rast, zurücknehmen).
 * - in der Mitte ruhig, was am Tisch und beim Vorbereiten nützt – in dieser Reihenfolge, so viel
 *   passt: der Ort der Gruppe mit Wetter oder Licht, die Session, das Nächste, was ansteht, die
 *   Monde. Jedes Stück führt dorthin, wo man es ändert. Was dasteht, rechnet `barModel.ts`; was
 *   zurücktritt, wenn es eng wird, entscheidet die Breite der Mitte (`@container` in `shell.css`).
 * - rechts der Umschalter „Vorbereiten | Spielen“, die Suche und „Festhalten“ – Messing nur am
 *   Spieltisch.
 */
import { CalendarDays, Clock3, Dices, Feather, NotebookPen, Search } from 'lucide-react';
import { useLocation } from 'wouter';
import { useData } from '../data/hooks';
import { currentSession } from '../domain/derive';
import { formatClock, formatDate } from '../domain/time/calendar';
import { WeatherChip } from '../features/wetter';
import { Button, IconButton, MoonGlyph } from '../ui';
import { dateAside, nextPiece } from './barModel';
import { openQuickLog, openSearch } from './commands';
import { focusOn } from './focus';
import { PartyPlace } from './PartyPlace';
import { SessionMenu } from './SessionMenu';
import { TimeMenu } from './TimeMenu';
import { WORK_VIEW_LABEL, setWorkView, useWorkView } from './workView';

const WORK_VIEW_TITLE = {
  prep: 'Vorbereiten: Hexkarten und Dungeons öffnen sich zum Bearbeiten. Ändert nichts an der Kampagne.',
  play: 'Spielen: Hexkarten und Dungeons öffnen sich zum Spielen, wenn dort eine Gruppe steht. Ändert nichts an der Kampagne.',
} as const;

/** Vorbereiten oder Spielen – reine Ansicht (F06), beschriftet im Kopf. */
function WorkViewToggle() {
  const data = useData();
  const work = useWorkView(currentSession(data) !== null);
  return (
    <div className="wf-btn-group wf-appbar__work" role="group" aria-label="Arbeitsansicht">
      {(['prep', 'play'] as const).map((view) => (
        <Button
          key={view}
          aria-pressed={work === view}
          icon={view === 'prep' ? <NotebookPen /> : <Dices />}
          onClick={() => setWorkView(view)}
          title={WORK_VIEW_TITLE[view]}
        >
          {WORK_VIEW_LABEL[view]}
        </Button>
      ))}
    </div>
  );
}

/** Das Nächste, was ansteht: ein Termin ohne Alltag oder der nächste Schritt einer laufenden Uhr. */
function NextUp() {
  const data = useData();
  const [, navigate] = useLocation();
  const next = nextPiece(data);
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
  const [, navigate] = useLocation();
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
              <span className="wf-appbar__sub">{aside}</span>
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
          {moons && (
            <button
              type="button"
              className="wf-appbar__piece wf-appbar__moons"
              onClick={() => navigate('/kalender')}
              title="Die Monde – Klick: Kalender"
            >
              {moons}
            </button>
          )}
        </div>
      </div>
      <div className="wf-appbar__end">
        <WorkViewToggle />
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
