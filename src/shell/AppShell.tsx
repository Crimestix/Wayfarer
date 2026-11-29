/** Gerüst der App: Navigation, Weltleiste und die Arbeitsfläche mit den Bereichen. */
import { WORK_VIEW_LABEL, setWorkView, useWorkView } from './workView';
import { areaKeyLabel, handleAreaKey, isMacAgent, shortcutOwner } from './shortcuts';
import { Fragment, useEffect, type ComponentType } from 'react';
import { Link, Route, Switch, useLocation } from 'wouter';
import {
  Dices,
  Feather,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
} from 'lucide-react';
import { useData, useDb, useSaveStatus } from '../data/hooks';
import { useTestMode } from '../data/testMode';
import { MachineSign } from './MachineSign';
import { CopySign } from './CopySign';
import { TestModeSign } from './TestModeSign';
import { currentSession } from '../domain/derive';
import { formatClock, formatDate } from '../domain/time/calendar';
import { dateAside } from './barModel';
import { PartyPlace } from './PartyPlace';
import { isTablePage, setRailMode, useRailMode } from './railView';
import { SessionMenu } from './SessionMenu';
import { TableBar } from './TableBar';
import { TimeMenu } from './TimeMenu';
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
import { Button, ConfirmHost, IconButton, MoonGlyph, Toaster } from '../ui';
import { openQuickLog, openSearch, shortcutMayOpen } from './commands';
import { ErrorBoundary } from './ErrorBoundary';
import { ShellDialogs } from './dialogs';
import emblem from '../ui/assets/emblem.webp';
import './shell.css';

const isActive = (location: string, path: string) =>
  path === '/' ? location === '/' : location === path || location.startsWith(path + '/');
/** Ein Bereich ist gewählt, wenn eine seiner Ansichten offen ist. */
const inArea = (location: string, area: Area) =>
  areaPaths(area).some((path) => isActive(location, path));
/** Ein Reiter ist offen, wenn seine Adresse offen ist (der Spieltisch nur auf seiner eigenen Seite). */
const tabIsOpen = (location: string, path: string) =>
  path === '/' ? isTablePage(location) : isActive(location, path);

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

/** Vorbereiten oder Spielen – reine Ansicht (F06); in der Weltleiste oder unten in der schmalen Leiste. */
function WorkViewToggle({ icons = false }: { /** Nur die Zeichen. */ icons?: boolean }) {
  const data = useData();
  const work = useWorkView(currentSession(data) !== null);
  return (
    <div
      className={icons ? 'wf-btn-group wf-rail__work' : 'wf-btn-group'}
      role="group"
      aria-label="Arbeitsansicht"
    >
      {(['prep', 'play'] as const).map((view) => (
        <Button
          key={view}
          size={icons ? 'sm' : 'md'}
          className={icons ? 'wf-btn--icon' : undefined}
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
          {!icons && <span className="wf-bar__viewlabel">{WORK_VIEW_LABEL[view]}</span>}
        </Button>
      ))}
    </div>
  );
}

const SAVE_LABEL: Record<string, string> = {
  saved: 'Gespeichert',
  saving: 'Speichert …',
};

function NavRail({ narrow, atTable }: { narrow: boolean; atTable: boolean }) {
  const data = useData();
  const [location] = useLocation();
  const { status, error } = useSaveStatus();
  const db = useDb();
  const saveLabel = SAVE_LABEL[status] ?? 'Speichern fehlgeschlagen';
  const saveWhere = error || db.store.location;
  return (
    <nav className="wf-rail" aria-label="Bereiche">
      <div className="wf-brand" title={narrow ? `Wayfarer · ${data.campaign.name}` : undefined}>
        <img className="wf-brand__emblem" src={emblem} alt="" draggable={false} />
        {!narrow && (
          <div style={{ minWidth: 0 }}>
            <div className="wf-brand__name">Wayfarer</div>
            <div className="wf-brand__campaign wf-clamp-1">{data.campaign.name}</div>
          </div>
        )}
      </div>
      <div className="wf-nav">
        {AREAS.map((area, i) => {
          const here = inArea(location, area);
          const key = areaKeyLabel(i + 1, ON_MAC);
          return (
            <Fragment key={area.path}>
              <Link
                data-after-cores={!area.core && AREAS[i - 1]?.core ? true : undefined}
                href={area.path}
                className="wf-nav__item"
                aria-current={here ? 'page' : undefined}
                aria-label={narrow ? area.label : undefined}
                title={narrow ? `${area.label} – ${area.hint} (${key})` : area.hint}
              >
                <area.icon />
                {!narrow && (
                  <>
                    <span className="wf-nav__text">
                      <span className="wf-nav__label">{area.label}</span>
                      <span className="wf-nav__hint">{area.hint}</span>
                    </span>
                    <span className="wf-nav__key">{key}</span>
                  </>
                )}
              </Link>
              {/* Schmal stehen die Reiter des gewählten Bereichs als Zeichen darunter. */}
              {narrow &&
                here &&
                area.tabs?.map((tab) => (
                  <Link
                    key={tab.path}
                    href={tab.path}
                    className="wf-nav__item wf-nav__sub"
                    aria-current={tabIsOpen(location, tab.path) ? 'page' : undefined}
                    aria-label={tab.label}
                    title={`${tab.label} – ${tab.hint}`}
                  >
                    <tab.icon />
                  </Link>
                ))}
            </Fragment>
          );
        })}
      </div>
      <div className="wf-rail__foot">
        <Link
          href="/einstellungen"
          className="wf-nav__item"
          aria-current={isActive(location, '/einstellungen') ? 'page' : undefined}
          aria-label={narrow ? 'Einstellungen' : undefined}
          title={narrow ? 'Einstellungen' : undefined}
        >
          <Settings />
          {!narrow && (
            <span className="wf-nav__text">
              <span className="wf-nav__label">Einstellungen</span>
            </span>
          )}
        </Link>
        <div
          className="wf-save"
          data-status={status}
          title={narrow ? `${saveLabel}\n${saveWhere}` : saveWhere}
          aria-label={narrow ? saveLabel : undefined}
        >
          <i />
          {!narrow && saveLabel}
        </div>
        <SyncSign compact={narrow} />
        <MachineSign compact={narrow} />
        <CopySign compact={narrow} />
        <TestModeSign compact={narrow} />
        {/* Am Spieltisch ist immer gespielt – der Kopf dort zeigt Zeit, Ort und Session stets. */}
        {narrow && !atTable && <WorkViewToggle icons />}
        {!atTable && (
          <IconButton
            className="wf-rail__width"
            size="sm"
            variant="ghost"
            aria-pressed={narrow}
            label="Schmale Leiste – mehr Platz für die Seite"
            onClick={() => setRailMode(narrow ? 'wide' : 'narrow')}
          >
            {narrow ? <PanelLeftOpen /> : <PanelLeftClose />}
          </IconButton>
        )}
      </div>
    </nav>
  );
}

function WorldBar({ narrow }: { narrow: boolean }) {
  const data = useData();
  const [location] = useLocation();
  /** Im Bereich Spieltisch ist „Festhalten“ die eine wichtige Handlung; anderswo hat jede Seite ihre eigene. */
  const atTable =
    !AREAS.some((area) => area.path !== '/' && inArea(location, area)) &&
    !isActive(location, '/einstellungen');
  const cal = data.campaign.calendar;
  const now = data.state.now;
  const session = currentSession(data);
  /** Vorbereiten oder Spielen – reine Ansicht (F06). */
  const work = useWorkView(session !== null);
  const playing = work === 'play';

  return (
    <header className="wf-bar">
      <div className="wf-bar__cell" data-compact={playing ? undefined : ''}>
        <div>
          <div className="wf-bar__date">{formatDate(cal, now)}</div>
          <div className="wf-bar__sub">{dateAside(cal, now)}</div>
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
          <TimeMenu />
        </div>
      )}

      <div className="wf-bar__cell wf-bar__cell--grow">{playing && <PartyPlace />}</div>

      {playing && (
        <div className="wf-bar__cell wf-bar__cell--weather">
          <WeatherChip />
        </div>
      )}

      <div className="wf-bar__cell wf-bar__cell--end">
        {/* In der schmalen Leiste steht der Umschalter unten in ihr. */}
        {!narrow && <WorkViewToggle />}
        {playing && <SessionMenu />}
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
  // Am Spieltisch: schmale Leiste und ein Kopf in einer Zeile – der Platz gehört dem Spiel.
  const atTable = isTablePage(location);
  const narrow = useRailMode(atTable) === 'narrow';
  return (
    <div
      className="wf-app"
      data-testmode={testing ? '' : undefined}
      data-rail={narrow ? 'narrow' : undefined}
      data-bar={atTable ? 'slim' : undefined}
    >
      <NavRail narrow={narrow} atTable={atTable} />
      {atTable ? <TableBar /> : <WorldBar narrow={narrow} />}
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
