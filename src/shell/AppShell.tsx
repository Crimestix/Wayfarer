/** Gerüst der App: Navigation, Weltleiste und die Arbeitsfläche mit den Bereichen. */
import { WORK_VIEW_LABEL, setWorkView, useWorkView } from './workView';
import { areaKeyLabel, handleAreaKey, isMacAgent, shortcutOwner } from './shortcuts';
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Link, Route, Switch, useLocation } from 'wouter';
import {
  ChevronDown,
  Dices,
  Feather,
  Footprints,
  Hourglass,
  MapPin,
  NotebookPen,
  Search,
  Settings,
  Undo2,
} from 'lucide-react';
import { endSession, startSession, undoTimeAdvance } from '../data/actions';
import { useData, useDb, useSaveStatus } from '../data/hooks';
import { useTestMode } from '../data/testMode';
import { MachineSign } from './MachineSign';
import { CopySign } from './CopySign';
import { TestModeSign } from './TestModeSign';
import { partyBetween } from '../domain/journey';
import { currentSession, placeAncestors } from '../domain/derive';
import {
  formatClock,
  formatDate,
  formatYear,
  fromTime,
  nextTimeOfDay,
  weekdayName,
} from '../domain/time/calendar';
import ChronikPage from '../features/chronik';
import EinstellungenPage from '../features/einstellungen';
import AtlasPage from '../features/atlas';
import BestiariumPage from '../features/bestiarium';
import CreatureEditorPage from '../features/bestiarium/CreatureEditor';
import EncountersPage from '../features/bestiarium/Encounters';
import StocksPage from '../features/bestiarium/Stocks';
import AbendPage from '../features/abend';
import HandoutsPage from '../features/handouts';
import OffenPage from '../features/offen';
import FaedenPage from '../features/faeden';
import StoryPage from '../features/faeden/StoryPage';
import { noteLocation } from './trail';
import { noteResumeLocation } from './resume';
import GeschehenPage from '../features/geschehen';
import KartenPage from '../features/karten';
import DungeonsPage from '../features/dungeons';
import ErkundungPage from '../features/erkundung';
import WegenetzPage from '../features/wegenetz';
import { WeatherChip } from '../features/wetter';
import BeutePage from '../features/beute';
import FortschrittPage from '../features/fortschritt';
import BastionPage from '../features/bastion';
import SpielerbuchPage from '../features/spielerbuch';
import GruppePage from '../features/gruppe';
import KalenderPage from '../features/kalender';
import NachtragenPage from '../features/nachtragen';
import ZeitleistePage from '../features/zeitleiste';
import WorldAtPage from '../features/zeitleiste/WorldAtPage';
import { LkNameSync } from '../features/import/NameSync';
import { ConflictDialog } from '../features/abgleich/ConflictDialog';
import { ClosingPanel, IncomingLine, SyncSign } from '../features/abgleich/SyncSign';
import { TwinSync } from '../features/wiki/TwinSync';
import {
  AREAS,
  BEAST_TABS,
  GROUP_TABS,
  LEAD_TABS,
  STORY_TABS,
  TIME_TABS,
  WORLD_TABS,
  areaPaths,
  type Area,
} from '../features/registry';
import { AreaTabs } from './AreaTabs';
import TischPage from '../features/tisch';
import WeltPage, { WikiRoute } from '../features/welt';
import { SideSheet } from '../features/welt/SideSheet';
import { NewDialogHost } from '../features/welt/NewDialog';
import { ArticlePeekHost } from '../features/tisch/WikiPeek';
import {
  Button,
  ConfirmHost,
  IconButton,
  MenuItem,
  MoonGlyph,
  Popover,
  Toaster,
  openSheet,
  sheetOpensAt,
} from '../ui';
import {
  openMoveParty,
  openQuickLog,
  openRest,
  openSearch,
  openTimeDialog,
  shortcutMayOpen,
} from './commands';
import { ErrorBoundary } from './ErrorBoundary';
import { ShellDialogs, advanceAndReport } from './dialogs';
import emblem from '../ui/assets/emblem.webp';
import './shell.css';

const isActive = (location: string, path: string) =>
  path === '/' ? location === '/' : location === path || location.startsWith(path + '/');
/** Ein Bereich ist gewählt, wenn eine seiner Ansichten offen ist. */
const inArea = (location: string, area: Area) =>
  areaPaths(area).some((path) => isActive(location, path));

const timePage = (Page: ComponentType) => () => (
  <AreaTabs tabs={TIME_TABS}>
    <Page />
  </AreaTabs>
);
const worldPage = (Page: ComponentType) => () => (
  <AreaTabs tabs={WORLD_TABS}>
    <Page />
  </AreaTabs>
);
const leadPage = (Page: ComponentType) => () => (
  <AreaTabs tabs={LEAD_TABS}>
    <Page />
  </AreaTabs>
);
const beastPage = (Page: ComponentType) => () => (
  <AreaTabs tabs={BEAST_TABS}>
    <Page />
  </AreaTabs>
);
const storyPage = (Page: ComponentType) => () => (
  <AreaTabs tabs={STORY_TABS}>
    <Page />
  </AreaTabs>
);
const groupPage = (Page: ComponentType) => () => (
  <AreaTabs tabs={GROUP_TABS}>
    <Page />
  </AreaTabs>
);
const GruppeGefaehrten = groupPage(GruppePage);
const GruppeBeute = groupPage(BeutePage);
const GruppeFortschritt = groupPage(FortschrittPage);
const GruppeBastion = groupPage(BastionPage);
const GruppeSpielerbuch = groupPage(SpielerbuchPage);
const GeschichtenBrett = storyPage(FaedenPage);
const GeschichtenBlatt = storyPage(StoryPage);
const LeitenTisch = leadPage(TischPage);
const LeitenAbend = leadPage(AbendPage);
const LeitenHandouts = leadPage(HandoutsPage);
const LeitenOffen = leadPage(OffenPage);
const LeitenChronik = leadPage(ChronikPage);
const BestiariumWesen = beastPage(BestiariumPage);
const BestiariumBearbeiten = beastPage(CreatureEditorPage);
const BestiariumBegegnungen = beastPage(EncountersPage);
const BestiariumBestaende = beastPage(StocksPage);
const ZeitKalender = timePage(KalenderPage);
const ZeitGeschehen = timePage(GeschehenPage);
const ZeitNachtragen = timePage(NachtragenPage);
const ZeitZeitleiste = timePage(ZeitleistePage);
const ZeitDamals = timePage(WorldAtPage);
const WeltSeite = worldPage(WeltPage);
const WeltWiki = worldPage(WikiRoute);
const KartenAtlas = worldPage(AtlasPage);
const KartenKarten = worldPage(KartenPage);
const KartenHex = worldPage(ErkundungPage);
const GeschichtenNetze = storyPage(WegenetzPage);

function NavRail() {
  const data = useData();
  const [location] = useLocation();
  const { status, error } = useSaveStatus();
  const db = useDb();
  return (
    <nav className="wf-rail" aria-label="Bereiche">
      <div className="wf-brand">
        <img className="wf-brand__emblem" src={emblem} alt="" draggable={false} />
        <div style={{ minWidth: 0 }}>
          <div className="wf-brand__name">Wayfarer</div>
          <div className="wf-brand__campaign wf-clamp-1">{data.campaign.name}</div>
        </div>
      </div>
      <div className="wf-nav">
        {AREAS.map((area, i) => (
          <Link
            data-after-cores={!area.core && AREAS[i - 1]?.core ? true : undefined}
            key={area.path}
            href={area.path}
            className="wf-nav__item"
            aria-current={inArea(location, area) ? 'page' : undefined}
            title={area.hint}
          >
            <area.icon />
            <span className="wf-nav__text">
              <span className="wf-nav__label">{area.label}</span>
              <span className="wf-nav__hint">{area.hint}</span>
            </span>
            <span className="wf-nav__key">{areaKeyLabel(i + 1, ON_MAC)}</span>
          </Link>
        ))}
      </div>
      <div className="wf-rail__foot">
        <Link
          href="/einstellungen"
          className="wf-nav__item"
          aria-current={isActive(location, '/einstellungen') ? 'page' : undefined}
        >
          <Settings />
          <span className="wf-nav__text">
            <span className="wf-nav__label">Einstellungen</span>
          </span>
        </Link>
        <div className="wf-save" data-status={status} title={error || db.store.location}>
          <i />
          {status === 'saved'
            ? 'Gespeichert'
            : status === 'saving'
              ? 'Speichert …'
              : 'Speichern fehlgeschlagen'}
        </div>
        <SyncSign />
        <MachineSign />
        <CopySign />
        <TestModeSign />
      </div>
    </nav>
  );
}

function WorldBar() {
  const db = useDb();
  const data = useData();
  const [location, navigate] = useLocation();
  /** Am Spieltisch ist „Festhalten“ die eine wichtige Handlung; anderswo hat jede Seite ihre eigene. */
  const atTable =
    !AREAS.some((area) => area.path !== '/' && inArea(location, area)) &&
    !isActive(location, '/einstellungen');
  const cal = data.campaign.calendar;
  const now = data.state.now;
  const date = fromTime(cal, now);
  const secondEra = cal.eras[1];
  const place = data.state.placeId ? data.entities[data.state.placeId] : undefined;
  const parent = place ? placeAncestors(data, place.id)[0] : undefined;
  const session = currentSession(data);
  /** Zwischen zwei Orten (Reise oder Hexkarte): „Unterwegs“ statt des Ortes, von dem sie kam. */
  const between = partyBetween(data);
  const moreAnchor = useRef<HTMLButtonElement>(null);
  const sessionAnchor = useRef<HTMLButtonElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [sessionOpen, setSessionOpen] = useState(false);
  const pass = (minutes: number) => advanceAndReport(db, now + minutes);
  /** Vorbereiten oder Spielen – reine Ansicht (F06). */
  const work = useWorkView(session !== null);
  const playing = work === 'play';
  const more = (run: () => void) => () => {
    setMoreOpen(false);
    run();
  };

  return (
    <header className="wf-bar">
      <div className="wf-bar__cell" data-compact={playing ? undefined : ''}>
        <div>
          <div className="wf-bar__date">{formatDate(cal, now)}</div>
          <div className="wf-bar__sub">
            {weekdayName(cal, now)}
            {secondEra && ` · ${formatYear(cal, date.year, secondEra)}`}
          </div>
        </div>
        <div className="wf-bar__clock">{formatClock(now)}</div>
        {playing && cal.moons.length > 0 && (
          <div className="wf-bar__moons wf-bar__minor">
            {cal.moons.map((moon) => (
              <MoonGlyph key={moon.id} moon={moon} time={now} />
            ))}
          </div>
        )}
      </div>

      {playing && (
        <div className="wf-bar__cell">
          <div className="wf-btn-group">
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
            <Button
              ref={moreAnchor}
              onClick={() => setMoreOpen((o) => !o)}
              icon={<Hourglass />}
              aria-haspopup="menu"
              aria-label="Zeit vergehen lassen"
              title="Rast, bis zum Morgen, andere Dauer …"
            >
              <span className="wf-bar__mid">Zeit</span> <ChevronDown />
            </Button>
            <IconButton
              label="Letzten Zeitsprung zurücknehmen"
              disabled={data.state.previousNow === null}
              onClick={() => undoTimeAdvance(db)}
            >
              <Undo2 />
            </IconButton>
          </div>
          <Popover
            open={moreOpen}
            onClose={() => setMoreOpen(false)}
            anchor={moreAnchor}
            width={250}
          >
            <MenuItem onClick={more(() => pass(10))}>10 Minuten</MenuItem>
            <MenuItem onClick={more(() => openRest('short'))}>Kurze Rast · 1 Stunde …</MenuItem>
            <MenuItem onClick={more(() => openRest('camp'))}>
              Lager über Nacht · 8 Stunden …
            </MenuItem>
            <MenuItem onClick={more(() => openRest('long'))}>Lange Rast · 8 Stunden …</MenuItem>
            <div className="wf-menu-sep" />
            <MenuItem onClick={more(() => advanceAndReport(db, nextTimeOfDay(now, 6)))}>
              Bis zum Morgen · 06:00
            </MenuItem>
            <MenuItem onClick={more(() => advanceAndReport(db, nextTimeOfDay(now, 12)))}>
              Bis zum Mittag · 12:00
            </MenuItem>
            <MenuItem onClick={more(() => advanceAndReport(db, nextTimeOfDay(now, 18)))}>
              Bis zum Abend · 18:00
            </MenuItem>
            <MenuItem onClick={more(() => pass(1440))}>Einen ganzen Tag</MenuItem>
            <div className="wf-menu-sep" />
            <MenuItem onClick={more(openTimeDialog)}>Andere Dauer oder Datum stellen …</MenuItem>
          </Popover>
        </div>
      )}

      {playing ? (
        <div className="wf-bar__cell wf-bar__cell--grow">
          <div className="wf-bar__place-wrap">
            <button
              type="button"
              className="wf-bar__place"
              onClick={() => {
                // Der Ort zum Nachschlagen (Vision 5.3); ohne Ort oder in der Welt: wechseln.
                if (place && !between && sheetOpensAt(location)) openSheet(place.id);
                else if (place && !between) navigate(`/welt/${place.id}`);
                else openMoveParty();
              }}
              title={place && !between ? 'Den Ort nachschlagen' : 'Ort der Gruppe wechseln'}
            >
              <MapPin />
              <span style={{ minWidth: 0 }}>
                <span className="wf-bar__place-name wf-clamp-1" style={{ display: 'block' }}>
                  {between ? 'Unterwegs' : (place?.name ?? 'Aufenthaltsort offen')}
                </span>
                <span className="wf-bar__sub wf-clamp-1" style={{ display: 'block' }}>
                  {between
                    ? between.toId
                      ? `von ${place?.name ?? '…'} nach ${data.entities[between.toId]?.name ?? '…'}`
                      : `von ${place?.name ?? '…'}`
                    : parent
                      ? parent.name
                      : place
                        ? 'Aufenthaltsort der Gruppe'
                        : 'Ort der Gruppe festlegen'}
                </span>
              </span>
            </button>
            {place && !between && (
              <IconButton
                className="wf-bar__place-move"
                label="Ort wechseln"
                onClick={() => openMoveParty()}
              >
                <Footprints />
              </IconButton>
            )}
          </div>
        </div>
      ) : (
        <div className="wf-bar__cell wf-bar__cell--grow" />
      )}

      {playing && (
        <div className="wf-bar__cell wf-bar__cell--weather">
          <WeatherChip />
        </div>
      )}

      <div className="wf-bar__cell wf-bar__cell--end">
        <div className="wf-btn-group" role="group" aria-label="Arbeitsansicht">
          {(['prep', 'play'] as const).map((view) => (
            <Button
              key={view}
              aria-pressed={work === view}
              aria-label={WORK_VIEW_LABEL[view]}
              icon={view === 'prep' ? <NotebookPen /> : <Dices />}
              onClick={() => setWorkView(view)}
              title={
                view === 'prep'
                  ? 'Vorbereiten: Schreiben, Brett und Karten vorn – Zeit, Ort und Session treten zurück. Ändert nichts an der Kampagne.'
                  : 'Spielen: Zeit, Ort, Wetter und Session direkt in der Leiste. Ändert nichts an der Kampagne.'
              }
            >
              {/* Bis zur Breite eines MacBook Air spricht der Umschalter durch sein Zeichen. */}
              <span className="wf-bar__viewlabel">{WORK_VIEW_LABEL[view]}</span>
            </Button>
          ))}
        </div>
        {playing && (
          <>
            <Button
              ref={sessionAnchor}
              variant="ghost"
              onClick={() => setSessionOpen((o) => !o)}
              icon={session ? <i className="wf-session-dot" /> : undefined}
              title={session ? `Session ${session.number} läuft` : 'Keine Session läuft'}
            >
              {session ? (
                <>
                  <span className="wf-bar__mid">Session</span>
                  {session.number}
                </>
              ) : (
                'Keine Session'
              )}
              <ChevronDown />
            </Button>
            <Popover
              open={sessionOpen}
              onClose={() => setSessionOpen(false)}
              anchor={sessionAnchor}
              align="right"
              width={260}
            >
              {session ? (
                <MenuItem
                  onClick={() => {
                    endSession(db);
                    setSessionOpen(false);
                  }}
                >
                  Session {session.number} beenden
                </MenuItem>
              ) : null}
              <MenuItem
                onClick={() => {
                  startSession(db);
                  setSessionOpen(false);
                }}
              >
                Neue Session beginnen
              </MenuItem>
            </Popover>
          </>
        )}
        <Button icon={<Search />} onClick={openSearch} title="Suchen (Strg+K)" aria-label="Suchen">
          <span className="wf-bar__wide">Suchen</span>
        </Button>
        <Button
          variant={atTable && playing ? 'primary' : 'default'}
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

const ON_MAC = typeof navigator !== 'undefined' && isMacAgent(navigator.userAgent);
const AREA_PATHS = AREAS.map((area) => area.path);

function useShortcuts() {
  const [, navigate] = useLocation();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        // Ein offenes Fenster mit Eingaben bleibt offen (`shortcutMayOpen`).
        if (shortcutMayOpen()) openSearch();
      } else if (mod && !e.altKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        if (!shortcutMayOpen()) return;
        // Genau eine Aktion: die Arbeitsfläche, die das Kürzel beansprucht, sonst Festhalten (F17).
        (shortcutOwner('e') ?? openQuickLog)();
      } else {
        // Seitenwechsel: Alt+Ziffer, am Mac Ctrl+Ziffer – nie aus einem Textfeld heraus (5.1).
        handleAreaKey(e, ON_MAC, AREA_PATHS, navigate);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);
}

export function AppShell() {
  useShortcuts();
  const testing = useTestMode();
  const [location, navigate] = useLocation();
  // Blätter führen dorthin zurück, woher man kam.
  noteLocation(location);
  // Weiterarbeiten nach dem Neustart: die offene Adresse merken (nur in der installierten App).
  useEffect(() => noteResumeLocation(location), [location]);
  return (
    <div className="wf-app" data-testmode={testing ? '' : undefined}>
      <NavRail />
      <WorldBar />
      <main className="wf-main">
        <IncomingLine />
        <ErrorBoundary resetKey={location} homeKey="/" onLeave={() => navigate('/')}>
          <Switch>
            <Route path="/" component={LeitenTisch} />
            <Route path="/welt/:id?" component={WeltSeite} />
            <Route path="/wiki/:id?" component={WeltWiki} />
            <Route path="/chronik" component={LeitenChronik} />
            <Route path="/nachtragen/:id?" component={ZeitNachtragen} />
            <Route path="/zeitleiste" component={ZeitZeitleiste} />
            <Route path="/damals/:at?" component={ZeitDamals} />
            <Route path="/geschehen" component={ZeitGeschehen} />
            <Route path="/kalender" component={ZeitKalender} />
            <Route path="/gruppe/:id?" component={GruppeGefaehrten} />
            <Route path="/beute" component={GruppeBeute} />
            <Route path="/fortschritt" component={GruppeFortschritt} />
            <Route path="/bastion" component={GruppeBastion} />
            <Route path="/spielerbuch" component={GruppeSpielerbuch} />
            <Route path="/erkundung/:id?" component={KartenHex} />
            <Route path="/dungeons/:id?" component={DungeonsPage} />
            <Route path="/atlas/:id?" component={KartenAtlas} />
            <Route path="/karten/:id?" component={KartenKarten} />
            <Route path="/wegenetze/:id?" component={GeschichtenNetze} />
            <Route path="/faeden" component={GeschichtenBrett} />
            <Route path="/geschichte/:id" component={GeschichtenBlatt} />
            <Route path="/abend" component={LeitenAbend} />
            <Route path="/handouts" component={LeitenHandouts} />
            <Route path="/offen" component={LeitenOffen} />
            <Route path="/bestiarium/neu/:art?/:erbt?" component={BestiariumBearbeiten} />
            <Route path="/bestiarium/:id/bearbeiten" component={BestiariumBearbeiten} />
            <Route path="/bestiarium/:id?" component={BestiariumWesen} />
            <Route path="/begegnungen/:id?" component={BestiariumBegegnungen} />
            <Route path="/bestaende/:id?" component={BestiariumBestaende} />
            <Route path="/einstellungen" component={EinstellungenPage} />
            <Route component={LeitenTisch} />
          </Switch>
        </ErrorBoundary>
      </main>
      <SideSheet />
      <NewDialogHost />
      <ArticlePeekHost />
      <ShellDialogs />
      <LkNameSync />
      <TwinSync />
      <ConflictDialog />
      <ClosingPanel />
      <ConfirmHost />
      <Toaster />
    </div>
  );
}
