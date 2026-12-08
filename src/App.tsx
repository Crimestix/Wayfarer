import { useEffect, useState } from 'react';
import { Router } from 'wouter';
import { useHashLocation } from 'wouter/use-hash-location';
import { adoptOldStays } from './data/actions';
import { CampaignDb, CampaignMissingError } from './data/db';
import { DbContext } from './data/hooks';
import { loadLocalMedia } from './data/media';
import {
  activeMachineMarker,
  closingWithMark,
  leaveFolder,
  machineIdentity,
  markMachine,
  marksOfFolder,
} from './data/cloudFolder';
import { syncRests } from './features/abgleich/model';
import { DATA_VERSION } from './domain/schema';
import { openCampaign, whyNotOpened, type HeldOpen } from './data/openCampaign';
import {
  getConfig,
  isDesktopApp,
  onAppClosing,
  onAppClosingAfterSave,
  setConfig,
  syncState,
} from './data/platform';
import { offerResume, routeMemory, setRouteMemory } from './shell/resume';
import { loadRailMode, railMemory, railModeOfConfig } from './shell/railView';
import { faceMemory, faceOfConfig, loadFace, useFace } from './shell/face';
import { loadTheme, themeMemory, themeOfConfig } from './shell/theme';
import {
  NO_TOOLS,
  loadTools,
  toolsChosenInConfig,
  toolsMemory,
  toolsOfConfig,
} from './shell/tools';
import { PrepShell } from './features/vorbereiten/PrepShell';
import { elarisCampaign } from './data/seed';
import { BrowserStore } from './data/store';
import { detectTestMode, useTestMode } from './data/testMode';
import { AppShell } from './shell/AppShell';
import { Welcome, type WelcomeEnv } from './shell/Welcome';
import { saveBeforeClosing, settleOpenWork } from './shell/closing';
import { startSync, stopSync } from './features/abgleich';
import type { Probe } from './features/abgleich/probe';
import { flushEdits } from './features/wiki/editing';
import { draftRegister, saveOpenDrafts } from './ui/drafts';

type Phase =
  | { kind: 'loading' }
  | {
      kind: 'welcome';
      error?: string;
      interruptedDir?: string;
      held?: HeldOpen;
      env?: WelcomeEnv;
    }
  | { kind: 'ready'; db: CampaignDb };

/** Probe des Abgleichs in der Vorschau (`?abgleich`, nur während der Entwicklung). */
let probe: Probe | null = null;

/** Öffnet die Kampagne: in der installierten App aus dem Ordner, im Browser den Elaris-Grundstand. */
/**
 * Startet genau einmal, auch wenn React den Effekt im Entwicklungsmodus doppelt ausführt –
 * sonst entstünde der Grundstand zweimal.
 */
let booting: Promise<Phase> | null = null;
const bootOnce = () => (booting ??= boot());

async function boot(): Promise<Phase> {
  if (isDesktopApp()) {
    const { campaignDir, lastRoute, railWide, face, tools, theme } = await getConfig();
    // Dunkel oder hell – eine Ansicht dieses Rechners, zuerst, damit nichts aufblitzt.
    loadTheme(themeOfConfig(theme), themeMemory({ get: getConfig, set: setConfig }));
    // Die Breite der Leiste links ist eine Ansicht dieses Rechners (Konfiguration, nie Spielstand).
    loadRailMode(railModeOfConfig(railWide), railMemory({ get: getConfig, set: setConfig }));
    // Ebenso das Gesicht der App: Vorbereiten oder Leiten – beim Öffnen das zuletzt gewählte.
    loadFace(faceOfConfig(face), faceMemory({ get: getConfig, set: setConfig }));
    // Welche Werkzeuge an sind – ebenso je Rechner; ohne Eintrag ist alles aus (`shell/tools.ts`).
    loadTools(
      toolsOfConfig(tools),
      toolsChosenInConfig(tools),
      toolsMemory({ get: getConfig, set: setConfig }),
    );
    if (!campaignDir) return { kind: 'welcome' };
    try {
      const db = await openCampaign(campaignDir);
      // Wo zuletzt gearbeitet wurde – der Spieltisch bietet es als „Weiterarbeiten: …“ an.
      offerResume(lastRoute);
      return { kind: 'ready', db };
    } catch (error) {
      // Ein unterbrochener Abgleich: nie still einen halben Stand öffnen – „Fortsetzen“ anbieten.
      // Ein anderer Rechner: neuere Version (erst aktualisieren) oder noch offen (Frage).
      const why = whyNotOpened(campaignDir, error);
      if (why.kind === 'interrupted') return { kind: 'welcome', interruptedDir: campaignDir };
      if (why.kind === 'held') return { kind: 'welcome', held: why.held };
      return { kind: 'welcome', error: why.text };
    }
  }
  // Im Browser gelten die Werkzeuge nur im Arbeitsspeicher – beim Laden ist alles aus.
  loadTools(NO_TOOLS, false);
  const params = new URLSearchParams(location.search);
  if (import.meta.env.DEV && params.has('abgleich')) {
    const { startProbe } = await import('./features/abgleich/probe');
    probe = await startProbe(params.has('welcome'), params.get('abgleich') === 'eingerichtet');
    if (probe.welcome) return { kind: 'welcome', env: probe.welcome };
    return { kind: 'ready', db: await probe.reopen() };
  }
  if (params.has('welcome')) return { kind: 'welcome' };
  const store = new BrowserStore();
  if (params.has('reset')) store.clear();
  try {
    return { kind: 'ready', db: await CampaignDb.open(store) };
  } catch (error) {
    if (!(error instanceof CampaignMissingError)) throw error;
    return { kind: 'ready', db: await CampaignDb.create(store, elarisCampaign()) };
  }
}

export function App() {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  // Vorbereiten (schlank) oder Leiten (das ganze Wayfarer) – dieselbe Kampagne, zwei Hüllen.
  const face = useFace();

  useEffect(() => {
    let cancelled = false;
    bootOnce().then(
      (next) => !cancelled && setPhase(next),
      (error) =>
        !cancelled && setPhase({ kind: 'welcome', error: String(error?.message ?? error) }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // Testmodus: Liegt sein Zeichen im Ordner, läuft er weiter – und der Abgleich ruht. Erst wenn
  // für diese Kampagne nachgesehen ist, beginnt unten irgendetwas (sonst liefe der Abgleich an).
  const testing = useTestMode() !== null;
  const [checked, setChecked] = useState<CampaignDb | null>(null);
  useEffect(() => {
    if (phase.kind !== 'ready') return;
    let cancelled = false;
    const { db } = phase;
    void detectTestMode(db.store).then(() => !cancelled && setChecked(db));
    return () => {
      cancelled = true;
    };
  }, [phase]);

  useEffect(() => {
    if (phase.kind !== 'ready' || checked !== phase.db) return;
    const { db } = phase;
    // Aufenthalte von Gefährten aus früheren Ständen werden Teilgruppen (fest je Stand, vor dem Abgleich).
    adoptOldStays(db);
    // Welche Bilder schon auf diesem Rechner liegen (nur in der installierten App).
    void loadLocalMedia(db.store.location);
    // Die offene Adresse merkt sich die App auf diesem Rechner, nie im Spielstand.
    if (isDesktopApp() && !probe)
      setRouteMemory(routeMemory(db.store.location, { get: getConfig, set: setConfig }));
    // Das Zeichen dieses Rechners im Ordner (offen seit, Herzschlag, zuletzt gespeichert) – nie
    // Teil des Spielstands (`domain/cloudFolder.ts`).
    const unmark =
      isDesktopApp() && !probe
        ? markMachine(
            db,
            machineIdentity({ get: getConfig, set: setConfig }),
            undefined,
            // Beim Abgleich über eine Datei liegen die Zeichen neben ihr im Cloud-Ordner.
            marksOfFolder(
              db.store,
              syncState(db.store.location, DATA_VERSION).then((st) => st.link),
            ),
          )
        : async () => undefined;
    // Erst geben offene Editoren ab, was noch nicht geschrieben ist – dann wird gespeichert.
    // Sonst ginge beim Schließen oder Neuladen kurz nach dem Tippen der letzte Satz verloren (K08).
    const flush = () => {
      flushEdits();
      saveOpenDrafts();
      void db.flush();
    };
    // Neuladen und Schließen verlassen zuerst das Feld mit der Schreibmarke: Was erst beim
    // Verlassen schreibt, schreibt dann sofort. Beim bloßen Fensterwechsel bleibt sie stehen.
    const unload = () => {
      settleOpenWork();
      void db.flush();
    };
    window.addEventListener('beforeunload', unload);
    window.addEventListener('blur', flush);
    // Installierte App: Das Fenster schließt erst, wenn alles geschrieben ist.
    // „Nicht mehr offen“ erst, wenn gespeichert ist – sonst fragt Wayfarer nach und arbeitet
    // womöglich weiter.
    const offClosing = onAppClosing(closingWithMark(() => saveBeforeClosing(db), unmark));
    // Abgleich (nur installierte App, nur mit Verbindung für diesen Ordner; sonst tut er nichts).
    // Im Testmodus ruht er: Nichts davon darf den anderen Rechner erreichen. Liegt der Ordner in
    // einer Cloud (Google Drive …), hält der Dienst die Rechner gleich – dann ruht er ebenso.
    const sync = syncRests(db.store.location, { testing, probe: !!probe })
      ? null
      : startSync(db, {
          beforeScan: flushEdits,
          drafts: draftRegister,
          // Nach „Der Stand aus der Ablage gilt“: neu laden; `openCampaign` bringt es zu Ende.
          reload: probe
            ? () => {
                const current = probe!;
                setPhase({ kind: 'loading' });
                void current.reopen().then((next) => setPhase({ kind: 'ready', db: next }));
              }
            : // Erst „nicht mehr offen“, sonst hielte das Zeichen den anderen Rechner auf.
              () => void leaveFolder().finally(() => window.location.reload()),
        });
    const offSyncClose = sync ? onAppClosingAfterSave(() => sync.beforeClose()) : () => undefined;
    const away = () => sync?.pushSoon();
    const back = () => {
      sync?.wake();
      // Verdeckte Fenster drosseln ihre Zeitgeber: Zurück im Fenster schlägt das Zeichen gleich.
      activeMachineMarker()?.beat();
    };
    const visibility = () => (document.hidden ? away() : back());
    window.addEventListener('blur', away);
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', visibility);
    // Rechner aufgewacht: Ein 30-s-Takt, der über zwei Minuten ausblieb, heißt „Deckel war zu“.
    let tick = Date.now();
    const clock = window.setInterval(() => {
      const now = Date.now();
      if (now - tick > 120_000) back();
      tick = now;
    }, 30_000);
    return () => {
      offClosing();
      offSyncClose();
      window.removeEventListener('blur', away);
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', visibility);
      window.clearInterval(clock);
      setRouteMemory(null);
      void unmark();
      stopSync();
      window.removeEventListener('beforeunload', unload);
      window.removeEventListener('blur', flush);
      // Nicht schließen: Die Kampagne bleibt geöffnet, solange die App läuft. React führt diesen
      // Effekt im Entwicklungsmodus doppelt aus; ein close() hier würde die Dateiüberwachung beenden.
      flush();
    };
  }, [phase, checked, testing]);

  if (phase.kind === 'loading') return null;
  if (phase.kind === 'welcome')
    return (
      <Welcome
        initialError={phase.error}
        interruptedDir={phase.interruptedDir}
        held={phase.held}
        env={phase.env}
        onOpen={(db) => setPhase({ kind: 'ready', db })}
      />
    );
  const ProbePanel = probe?.Panel;
  return (
    <DbContext.Provider value={phase.db}>
      <Router hook={useHashLocation}>
        {face === 'prep' ? <PrepShell /> : <AppShell />}
        {ProbePanel && <ProbePanel />}
      </Router>
    </DbContext.Provider>
  );
}
