/** Gerüst der App: Navigation, Kopf und die Arbeitsfläche mit den Bereichen. */
import { areaKeyLabel, handleAreaKey, isMacAgent, shortcutOwner } from './shortcuts';
import { Fragment, useEffect, useMemo, type ComponentType } from 'react';
import { Link, Route, Switch, useLocation } from 'wouter';
import { PanelLeftClose, PanelLeftOpen, Settings } from 'lucide-react';
import { useData, useDb, useSaveStatus } from '../data/hooks';
import { useTestMode } from '../data/testMode';
import { MachineSign } from './MachineSign';
import { CopySign } from './CopySign';
import { CloudHomeSign } from './CloudHomeSign';
import { TestModeSign } from './TestModeSign';
import { isTablePage, setRailMode, useRailMode } from './railView';
import { AppBar } from './AppBar';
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
import { ConfirmHost, Toaster } from '../ui';
import { openQuickLog, openSearch, shortcutMayOpen } from './commands';
import { ErrorBoundary } from './ErrorBoundary';
import { toolPage } from './ToolOff';
import { useTools, visibleAreas } from './tools';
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
const GruppeBeute = groupPage(toolPage('beute', BeutePage));
const GruppeFortschritt = groupPage(toolPage('fortschritt', FortschrittPage));
const GruppeBastion = groupPage(toolPage('bastion', BastionPage));
const GruppeSpielerbuch = groupPage(toolPage('spielerbuch', SpielerbuchPage));
const GeschichtenBrett = storyPage(toolPage('geschichten', FaedenPage));
const GeschichtenBlatt = storyPage(toolPage('geschichten', StoryPage));
const LeitenTisch = leadPage(TischPage);
const LeitenAbend = leadPage(toolPage('abend', AbendPage));
const LeitenHandouts = leadPage(toolPage('abend', HandoutsPage));
const LeitenOffen = leadPage(toolPage('offen', OffenPage));
const LeitenChronik = leadPage(ChronikPage);
const BestiariumWesen = beastPage(toolPage('bestiarium', BestiariumPage));
const BestiariumBearbeiten = beastPage(toolPage('bestiarium', CreatureEditorPage));
const BestiariumBegegnungen = beastPage(toolPage('bestiarium', EncountersPage));
const BestiariumBestaende = beastPage(toolPage('bestiarium', StocksPage));
const ZeitKalender = timePage(KalenderPage);
const ZeitGeschehen = timePage(toolPage('weltgeschehen', GeschehenPage));
const ZeitNachtragen = timePage(toolPage('nachtragen', NachtragenPage));
const ZeitZeitleiste = timePage(toolPage('zeitleiste', ZeitleistePage));
const ZeitDamals = timePage(toolPage('zeitleiste', WorldAtPage));
const WeltSeite = worldPage(WeltPage);
const WeltWiki = worldPage(WikiRoute);
const KartenAtlas = worldPage(toolPage('atlas', AtlasPage));
const KartenKarten = worldPage(toolPage('atlas', KartenPage));
const KartenHex = worldPage(toolPage('hexkarten', ErkundungPage));
const GeschichtenNetze = storyPage(toolPage('wegenetze', WegenetzPage));

const DungeonsGated = toolPage('dungeons', DungeonsPage);

const SAVE_LABEL: Record<string, string> = {
  saved: 'Gespeichert',
  saving: 'Speichert …',
};

function NavRail({ narrow }: { narrow: boolean }) {
  const data = useData();
  const [location] = useLocation();
  const { status, error } = useSaveStatus();
  const db = useDb();
  const saveLabel = SAVE_LABEL[status] ?? 'Speichern fehlgeschlagen';
  const saveWhere = error || db.store.location;
  // Nur, was eingeschaltet ist (`tools.ts`): ein Bereich ohne sichtbaren Reiter fällt weg.
  const tools = useTools();
  const areas = useMemo(() => visibleAreas(AREAS, tools), [tools]);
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
        {areas.map((area, i) => {
          const here = inArea(location, area);
          const key = areaKeyLabel(i + 1, ON_MAC);
          return (
            <Fragment key={area.path}>
              <Link
                data-after-cores={!area.core && areas[i - 1]?.core ? true : undefined}
                href={area.path}
                className="wf-nav__item"
                aria-current={here ? 'page' : undefined}
                aria-label={narrow ? area.label : undefined}
                title={narrow ? `${area.label} – ${area.hint} (${key})` : area.hint}
              >
                <area.icon />
                {!narrow && (
                  <>
                    {/* Wozu der Bereich da ist, steht im Titel – die Leiste bleibt eine ruhige Liste. */}
                    <span className="wf-nav__text">
                      <span className="wf-nav__label">{area.label}</span>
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
        {/* Gut sichtbar, auf allen Seiten: die Leiste breit mit allen Namen – oder wieder schmal.
            Ein Umschalter mit fester Beschriftung „Leiste breit“: gedrückt = breit.
            Gemerkt als Einstellung dieses Rechners (`railView.ts`). */}
        <button
          type="button"
          className="wf-nav__item wf-rail__width"
          aria-pressed={!narrow}
          aria-label="Leiste breit"
          title={
            narrow
              ? 'Leiste breit – alle Bereiche mit Namen und Hinweis'
              : 'Leiste breit ist an – Klick: wieder schmal, mehr Platz für die Seite'
          }
          onClick={() => setRailMode(narrow ? 'wide' : 'narrow')}
        >
          {narrow ? <PanelLeftOpen /> : <PanelLeftClose />}
          {!narrow && (
            <span className="wf-nav__text">
              <span className="wf-nav__label">Leiste breit</span>
            </span>
          )}
        </button>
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
        <CloudHomeSign compact={narrow} />
        <TestModeSign compact={narrow} />
      </div>
    </nav>
  );
}

const ON_MAC = typeof navigator !== 'undefined' && isMacAgent(navigator.userAgent);
function useShortcuts() {
  const [, navigate] = useLocation();
  const tools = useTools();
  useEffect(() => {
    // Alt+Ziffer zählt nur, was in der Leiste steht.
    const areaPaths = visibleAreas(AREAS, tools).map((area) => area.path);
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
        handleAreaKey(e, ON_MAC, areaPaths, navigate);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, tools]);
}

export function AppShell() {
  useShortcuts();
  const testing = useTestMode();
  const [location, navigate] = useLocation();
  // Blätter führen dorthin zurück, woher man kam.
  noteLocation(location);
  // Weiterarbeiten nach dem Neustart: die offene Adresse merken (nur in der installierten App).
  useEffect(() => noteResumeLocation(location), [location]);
  // Ein Kopf für alle Seiten; die Leiste ist schmal, bis man sie breit stellt (`railView.ts`).
  const atTable = isTablePage(location);
  const narrow = useRailMode() === 'narrow';
  return (
    <div
      className="wf-app"
      data-testmode={testing ? '' : undefined}
      data-rail={narrow ? 'narrow' : undefined}
    >
      <NavRail narrow={narrow} />
      <AppBar atTable={atTable} />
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
            <Route path="/dungeons/:id?" component={DungeonsGated} />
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
