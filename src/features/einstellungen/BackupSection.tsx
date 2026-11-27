/** Abschnitt „Sicherung“: gesamte Kampagne als eine Datei sichern und wieder einspielen. */
import { useMemo, useState } from 'react';
import { Copy, Download, Upload } from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import { FolderStore, campaignCopy, isDesktopApp, pickFolder } from '../../data/platform';
import { useLocalMediaCount } from '../../data/media';
import { realSnapshot, useTestMode } from '../../data/testMode';
import { Button, toast } from '../../ui';
import {
  backupFileName,
  backupGapText,
  copyFolderName,
  formatRealTime,
  readBackup,
  serializeBackup,
  summarize,
  type RestoreResult,
} from './backup';
import { errorText, readJsonFile, saveBackupFile } from './files';
import { ActionRow, Notice, useFilePicker } from './parts';
import { PartsLine, ReplaceDialog } from './ReplaceDialog';
import { replaceAllForSync } from '../abgleich';

const MAX_LISTED = 6;
const TEST_MODE_COPY_NOTE =
  'Der Testmodus läuft in der Kopie weiter: Schaltest du ihn dort aus, gilt der echte Stand.';

export function BackupSection() {
  const db = useDb();
  const data = useData();
  const desktop = isDesktopApp();
  const summary = useMemo(() => summarize(data), [data]);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ result: RestoreResult; fileName: string } | null>(null);
  // Bleibt beim Schließen stehen, damit der Dialog nicht leer ausblendet.
  const [shown, setShown] = useState<{ result: RestoreResult; fileName: string } | null>(null);

  const testMode = useTestMode() !== null;
  const localImages = useLocalMediaCount();
  const folder = db.store instanceof FolderStore ? db.store.root : null;

  /** Vollständige Kopie: der ganze Kampagnenordner mit Bildern, in einen neuen Ordner (F19). */
  const copyAll = async () => {
    if (!folder) return;
    const target = await pickFolder('Wohin soll die vollständige Kopie?');
    if (!target) return;
    setBusy(true);
    try {
      await db.flush();
      const report = await campaignCopy(
        folder,
        target,
        copyFolderName(data.campaign.name, new Date()),
      );
      toast({
        title: 'Vollständige Kopie angelegt',
        body:
          `${report.files} Dateien, davon ${report.media} Bilder – in ${report.folder}` +
          (testMode ? ` ${TEST_MODE_COPY_NOTE}` : ''),
        duration: 12000,
      });
    } catch (e) {
      toast({ title: 'Die Kopie wurde nicht angelegt', body: errorText(e), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const where = await saveBackupFile(
        backupFileName(data.campaign.name),
        // Im Testmodus der beiseitegelegte echte Stand, nie die Testwelt.
        serializeBackup(await realSnapshot(db)),
        db.store.location,
      );
      if (where)
        toast({
          title: testMode ? 'Echter Stand gesichert' : 'Sicherung gespeichert',
          body: where,
        });
    } catch (e) {
      toast({ title: 'Die Sicherung wurde nicht gespeichert', body: errorText(e), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const picker = useFilePicker(async (file) => {
    try {
      const next = { result: readBackup(await readJsonFile(file)), fileName: file.name };
      setShown(next);
      setPending(next);
    } catch (e) {
      toast({
        title: 'Diese Datei lässt sich nicht einspielen',
        body: errorText(e),
        tone: 'danger',
        duration: 12000,
      });
    }
  });

  const apply = async () => {
    if (!pending) return;
    // Der gemeinsame Stand des Abgleichs gilt danach nicht mehr: Der nächste Abgleich fragt,
    // welcher Stand gilt, statt den eingespielten still zu verteilen.
    // Erst wird geprüft – scheitert das Einspielen, bleibt auch der gemeinsame Stand.
    try {
      await replaceAllForSync(db, pending.result.data);
    } catch (e) {
      toast({ title: 'Nicht eingespielt', body: errorText(e), tone: 'danger' });
      return;
    }
    setPending(null);
    toast({
      title: 'Sicherung eingespielt',
      body: `„${pending.result.data.campaign.name}“ aus ${pending.fileName}`,
    });
  };

  const result = shown?.result;
  const savedAt = result ? formatRealTime(result.exportedAt) : '';

  return (
    <div className="wf-einstellungen-stack">
      <div className="wf-einstellungen-contents">
        <span className="wf-caps">In dieser Kampagne</span>
        <span>
          {summary.parts.length ? (
            <PartsLine parts={summary.parts} />
          ) : (
            'Noch keine Einträge – lege in der Welt etwas an oder hole weiter unten den alten Spielstand herüber.'
          )}
        </span>
      </div>
      <div className="wf-einstellungen-actions">
        <ActionRow
          icon={<Download />}
          title={desktop ? 'Sicherung speichern' : 'Sicherung herunterladen'}
          action={
            <Button variant="primary" icon={<Download />} onClick={save} disabled={busy}>
              {desktop ? 'Sicherung speichern …' : 'Sicherung herunterladen'}
            </Button>
          }
        >
          Schreibt die gesamte Kampagne in eine einzige Datei – Welt, Wiki, Chronik, Kalender,
          Gefährten. Aus dem Netz geholte Bilder (Ordner „media“) gehören nicht dazu; sie lassen
          sich neu holen, solange ihre Quelle erreichbar ist. Von Hand gewählte Bilder stecken in
          der Datei.
          {desktop && ' Du wählst den Ordner; am besten einen außerhalb des Kampagnenordners.'}
          {testMode && ' Der Testmodus läuft: Gesichert wird der echte Stand, nicht die Testwelt.'}
          {backupGapText(localImages) && ` ${backupGapText(localImages)}`}
        </ActionRow>
        {folder && (
          <ActionRow
            icon={<Copy />}
            title="Vollständige Kopie mit Bildern"
            action={
              <Button icon={<Copy />} onClick={copyAll} disabled={busy}>
                Kopie anlegen …
              </Button>
            }
          >
            Kopiert den ganzen Kampagnenordner samt Bildern in einen neuen Ordner – der vollständige
            Rückfall. Zurück geht es, indem du die Kopie beim Start als Kampagne öffnest. Der
            Abgleich zieht nicht mit: Eine geöffnete Kopie gleicht erst ab, wenn du es einrichtest.
            {testMode && ` ${TEST_MODE_COPY_NOTE}`}
          </ActionRow>
        )}
        <ActionRow
          icon={<Upload />}
          title="Sicherung einspielen"
          action={
            <Button icon={<Upload />} onClick={picker.open}>
              Datei wählen …
            </Button>
          }
        >
          Ersetzt den jetzigen Stand durch den einer Sicherungsdatei. Vorher siehst du, was darin
          steckt, und wirst gefragt.
        </ActionRow>
      </div>
      {picker.input}

      <ReplaceDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        title="Sicherung einspielen"
        incomingLabel={savedAt ? `Sicherung vom ${savedAt}` : 'Sicherung'}
        incoming={result ? summarize(result.data) : null}
        confirmLabel="Stand ersetzen"
        onConfirm={apply}
      >
        {result && result.skipped.length > 0 && (
          <Notice
            tone="warn"
            title={`${result.skipped.length === 1 ? 'Ein Teil' : `${result.skipped.length} Teile`} der Sicherung ${result.skipped.length === 1 ? 'ist' : 'sind'} unlesbar und ${result.skipped.length === 1 ? 'wird' : 'werden'} ausgelassen`}
          >
            <ul className="wf-einstellungen-list">
              {result.skipped.slice(0, MAX_LISTED).map((s, i) => (
                <li key={i}>
                  {s.label} – {s.reason}
                </li>
              ))}
              {result.skipped.length > MAX_LISTED && (
                <li>… und {result.skipped.length - MAX_LISTED} weitere.</li>
              )}
            </ul>
          </Notice>
        )}
        {result && result.repaired > 0 && (
          <p className="wf-mute wf-italic">
            {result.repaired === 1
              ? 'Ein Verweis zeigte auf etwas, das in der Sicherung fehlt, und wird entfernt.'
              : `${result.repaired} Verweise zeigten auf etwas, das in der Sicherung fehlt, und werden entfernt.`}
          </p>
        )}
      </ReplaceDialog>
    </div>
  );
}
