/**
 * „Kampagne in einen anderen Ordner umziehen …“ (Cloud-Ordner, Schritt C4): Zielordner wählen,
 * vollständige Kopie mit Bildern, prüfen, dann dort weiterarbeiten. Der bisherige Ordner bleibt
 * unverändert. Die Worte und die Prüfung stehen in `move.ts`.
 */
import { useState } from 'react';
import { FolderInput } from 'lucide-react';
import { CampaignDb } from '../../data/db';
import { useData, useDb } from '../../data/hooks';
import { leaveFolder } from '../../data/cloudFolder';
import { useLocalMediaCount } from '../../data/media';
import { FolderStore, campaignCopy, pickFolder, setConfig } from '../../data/platform';
import type { CampaignStore } from '../../data/store';
import { useTestMode } from '../../data/testMode';
import { settleOpenWork } from '../../shell/closing';
import { Button, Dialog, toast } from '../../ui';
import { pauseSyncFor, useSync } from '../abgleich';
import { errorText } from './files';
import {
  MOVE_TEST_MODE,
  moveCheck,
  moveFolderName,
  moveIntroLines,
  moveTargetProblem,
  movedCountText,
  movedLines,
} from './move';
import { ActionRow, Notice } from './parts';

/**
 * Die Kopie nur zum Prüfen lesen: ohne Überwachung (die App überwacht genau einen Ordner – sonst
 * sähe sie den bisherigen danach nicht mehr) und ohne je dort zu schreiben.
 */
function readOnlyFolder(root: string): CampaignStore {
  const folder = new FolderStore(root);
  const refuse = () => Promise.reject(new Error('Die Kopie wird nur gelesen.'));
  return {
    location: root,
    readAll: () => folder.readAll(),
    read: (path) => folder.read(path),
    write: refuse,
    remove: refuse,
  };
}

type Step =
  | { kind: 'ask' }
  | { kind: 'copying' }
  | { kind: 'failed'; text: string }
  | { kind: 'done'; folder: string; files: number; media: number };

export function MoveCampaign() {
  const db = useDb();
  const data = useData();
  const testMode = useTestMode() !== null;
  const linked = useSync().link !== null;
  const localImages = useLocalMediaCount();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>({ kind: 'ask' });
  const [switching, setSwitching] = useState(false);

  const show = () => {
    setStep({ kind: 'ask' });
    setOpen(true);
  };
  const close = () => {
    if (step.kind === 'copying' || switching) return;
    setOpen(false);
  };

  const move = async () => {
    const current = db.store.location;
    const target = await pickFolder('Wohin soll die Kampagne umziehen?');
    if (!target) return;
    const problem = moveTargetProblem(current, target);
    if (problem) {
      setStep({ kind: 'failed', text: problem });
      return;
    }
    setStep({ kind: 'copying' });
    try {
      // Erst gibt jede Stelle ab, was noch nicht geschrieben ist – dann steht alles auf der Platte.
      settleOpenWork();
      await db.flush();
      if (db.hasUnsavedChanges())
        throw new Error(
          'Die letzten Änderungen sind noch nicht gespeichert. Bitte gleich noch einmal versuchen.',
        );
      const before = db.getSnapshot();
      const problemsBefore = db.problems.length;
      const result: { done: Step | null } = { done: null };
      // Nie neben einem laufenden Abgleich kopieren; danach ruht er (es geht im neuen Ordner weiter).
      await pauseSyncFor(async () => {
        const report = await campaignCopy(current, target, moveFolderName(data.campaign.name));
        const copy = await CampaignDb.open(readOnlyFolder(report.folder));
        let issue: string | null;
        try {
          issue = moveCheck({
            before,
            after: copy.getSnapshot(),
            problemsBefore,
            problemsAfter: copy.problems.length,
            mediaBefore: localImages,
            mediaCopied: report.media,
          });
        } finally {
          copy.close();
        }
        if (issue) throw new Error(`${issue} Sie liegt in ${report.folder}.`);
        result.done = { kind: 'done', folder: report.folder, files: report.files, media: report.media };
      });
      if (result.done) setStep(result.done);
    } catch (e) {
      setStep({ kind: 'failed', text: errorText(e) });
    }
  };

  const goThere = async (folder: string) => {
    setSwitching(true);
    try {
      await setConfig({ campaignDir: folder });
      // Erst „nicht mehr offen“ im bisherigen Ordner – dann öffnet die App den neuen.
      await leaveFolder();
      window.location.reload();
    } catch (e) {
      setSwitching(false);
      toast({ title: 'Der neue Ordner ließ sich nicht öffnen', body: errorText(e), tone: 'danger' });
    }
  };

  const footer =
    step.kind === 'done' ? (
      <Button
        variant="primary"
        onClick={() => void goThere(step.folder)}
        disabled={switching}
        data-autofocus
      >
        Dort weiterarbeiten
      </Button>
    ) : (
      <>
        <Button onClick={close} disabled={step.kind === 'copying'}>
          Abbrechen
        </Button>
        <Button
          variant="primary"
          icon={<FolderInput />}
          onClick={() => void move()}
          disabled={testMode || step.kind === 'copying'}
          data-autofocus
        >
          {step.kind === 'copying' ? 'Wird kopiert …' : 'Zielordner wählen …'}
        </Button>
      </>
    );

  return (
    <>
      <ActionRow
        icon={<FolderInput />}
        title="Kampagne in einen anderen Ordner umziehen"
        action={<Button onClick={show}>Umziehen …</Button>}
      >
        Etwa in Google Drive, damit beide Rechner denselben Ordner haben. Kopiert alles samt Bildern
        und arbeitet danach dort weiter; der bisherige Ordner bleibt unverändert.
      </ActionRow>
      <Dialog
        open={open}
        onClose={close}
        title={step.kind === 'done' ? 'Umgezogen' : `„${data.campaign.name}“ umziehen`}
        width={620}
        footer={footer}
      >
        {step.kind === 'done' ? (
          <div className="wf-col">
            <p className="wf-soft">
              {movedCountText(step.files, step.media)} – geprüft und vollständig in{' '}
              <span className="wf-gold wf-einstellungen-path">{step.folder}</span>
            </p>
            {movedLines(step.folder, { linked }).map((line) => (
              <p key={line} className="wf-soft">
                {line}
              </p>
            ))}
            <p className="wf-mute">
              Der bisherige Ordner bleibt liegen, wie er ist. Arbeite ab jetzt nur noch im neuen.
            </p>
          </div>
        ) : (
          <div className="wf-col">
            {testMode && (
              <Notice tone="warn" title="Erst den Testmodus beenden">
                {MOVE_TEST_MODE}
              </Notice>
            )}
            {moveIntroLines({ linked }).map((line) => (
              <p key={line} className="wf-soft">
                {line}
              </p>
            ))}
            {step.kind === 'failed' && (
              <Notice tone="danger" title="Nicht umgezogen">
                {step.text}
              </Notice>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}
