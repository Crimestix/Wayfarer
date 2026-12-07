/** Chronik: das Gedächtnis der Kampagne – als Verlauf aller Einträge und nach Sessions. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { History } from 'lucide-react';
import { useData } from '../../data/hooks';
import type { ChronicleEntry } from '../../domain/schema';
import { useFocus } from '../../shell/focus';
import { Button, Tabs } from '../../ui';
import { PrepSheetDialog } from '../abend/PrepPaper';
import { attitudeSettings } from '../../domain/attitudeSetting';
import { AttitudeCleanupDialog } from './AttitudeCleanup';
import { EntryDialog, type EntryDialogRequest } from './EntryDialog';
import { Sessions } from './Sessions';
import { Verlauf } from './Verlauf';
import { onChroniclePreset, remembered, type ChronikView } from './link';
import { sanitizeFilter, sessionBackfillTime } from './model';
import './chronik.css';
import { useTool } from '../../shell/tools';

type View = ChronikView;

export default function ChronikPage() {
  const data = useData();
  const [view, setView] = useState<View>(remembered.view);
  const [storedFilter, setFilter] = useState(remembered.filter);
  const { sessions, entities } = data;
  const filter = useMemo(
    () => sanitizeFilter(data, storedFilter),
    [storedFilter, sessions, entities],
  );
  const [newestFirst, setNewestFirst] = useState(remembered.newestFirst);
  const [sessionId, setSessionId] = useState(remembered.sessionId);
  const [dialog, setDialog] = useState<(EntryDialogRequest & { key: number }) | null>(null);
  /** Der Abend, dessen Blatt zum Nachlesen offen ist. */
  const [sheetOf, setSheetOf] = useState<string | null>(null);
  // Das Blatt eines Abends gehört zu „Abend vorbereiten“ (`shell/tools.ts`).
  const prepOn = useTool('abend');
  const [cleanup, setCleanup] = useState(false);
  const settings = useMemo(() => attitudeSettings(data).length, [data]);
  // Die Suche hat eine Zeile auf dem Blatt eines früheren Abends gefunden – oder eine Stelle im
  // Text eines Eintrags oder einer Session.
  useFocus(['sheet', 'entry', 'session'], (focus) => {
    if (focus.type === 'entry') {
      const entry = data.chronicle[focus.id];
      setView('verlauf');
      if (entry) setDialog({ mode: 'edit', entry, key: Date.now() });
      return;
    }
    const id = focus.type === 'sheet' ? focus.sessionId : focus.id;
    setSessionId(id);
    setView('sessions');
    if (focus.type === 'sheet') setSheetOf(id);
  });

  useEffect(() => {
    Object.assign(remembered, { view, filter, newestFirst, sessionId });
  }, [view, filter, newestFirst, sessionId]);
  // Ein anderer Bereich hat eine Vorwahl gesetzt, während die Chronik offen ist.
  useEffect(
    () =>
      onChroniclePreset(() => {
        setView(remembered.view);
        setFilter(remembered.filter);
        setSessionId(remembered.sessionId);
      }),
    [],
  );

  const edit = useCallback(
    (entry: ChronicleEntry) => setDialog({ mode: 'edit', entry, key: Date.now() }),
    [],
  );
  const openSession = useCallback((id: string) => {
    setSessionId(id);
    setView('sessions');
  }, []);
  const backfill = (forSession?: string) =>
    setDialog(
      forSession
        ? {
            mode: 'new',
            sessionId: forSession,
            at: sessionBackfillTime(data, forSession),
            key: Date.now(),
          }
        : { mode: 'new', key: Date.now() },
    );

  return (
    <div className="wf-page wf-chronik">
      <header className="wf-page__head wf-chronik-head">
        <h1 className="wf-page__title">Chronik</h1>
        <Tabs<View>
          tabs={[
            { id: 'verlauf', label: 'Verlauf', count: Object.keys(data.chronicle).length },
            { id: 'sessions', label: 'Sessions', count: Object.keys(data.sessions).length },
          ]}
          value={view}
          onChange={setView}
        />
        <span className="wf-grow" />
        {settings > 0 && (
          <Button
            variant="ghost"
            onClick={() => setCleanup(true)}
            title="Einträge, die eine Haltung nur zum ersten Mal festgelegt haben, aus der Chronik nehmen – die Haltung bleibt"
          >
            Festgelegte Haltungen ({settings})
          </Button>
        )}
        <Button
          icon={<History />}
          onClick={() => backfill()}
          title="Etwas Vergangenes mit frei wählbarem Zeitpunkt in die Chronik schreiben"
        >
          Eintrag nachtragen
        </Button>
      </header>
      <div className="wf-chronik-body">
        {view === 'verlauf' ? (
          <Verlauf
            filter={filter}
            onFilter={setFilter}
            newestFirst={newestFirst}
            onNewestFirst={setNewestFirst}
            onEdit={edit}
            onBackfill={() => backfill()}
            onOpenSession={openSession}
          />
        ) : (
          <Sessions
            selectedId={sessionId}
            onSelect={setSessionId}
            onEdit={edit}
            onBackfill={backfill}
            onSheet={setSheetOf}
          />
        )}
      </div>
      {dialog && <EntryDialog key={dialog.key} request={dialog} onClose={() => setDialog(null)} />}
      {cleanup && <AttitudeCleanupDialog onClose={() => setCleanup(false)} />}
      {sheetOf && prepOn && (
        <PrepSheetDialog sessionId={sheetOf} onClose={() => setSheetOf(null)} />
      )}
    </div>
  );
}
