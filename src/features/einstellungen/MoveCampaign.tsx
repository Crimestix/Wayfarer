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
import {
  FolderStore,
  campaignCopy,
  campaignCopyDiscard,
  pickFolder,
  setConfig,
} from '../../data/platform';
import type { CampaignStore } from '../../data/store';
import { useTestMode } from '../../data/testMode';
import { settleOpenWork } from '../../shell/closing';
import { Button, Dialog, toast } from '../../ui';
import { activeSync, pauseSyncFor, useSync } from '../abgleich';
import { errorText } from './files';
import {
  MOVE_DONE_CHOICE,
  MOVE_TEST_MODE,
  discardFailedText,
  moveCheck,
  moveFailedText,
  moveFolderName,
  moveIntroLines,
  moveSyncGap,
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
  | { kind: 'copying'; syncing: boolean }
  /** Der Abgleich über GitHub ist nicht fertig – trotzdem umziehen geht. */
  | { kind: 'syncGap'; text: string; target: string }
  | { kind: 'failed'; text: string }
  /** `paused`: Der Abgleich über GitHub ruht seit der Kopie (bis zum Neuladen). */
  | { kind: 'done'; folder: string; files: number; media: number; paused: boolean };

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
    // Nach der Kopie geht es nur über „Dort weiterarbeiten“ oder „Kopie verwerfen“ weiter – eine
    // Kopie, die liegen bliebe, wäre mit dem nächsten Wort veraltet.
    if (step.kind === 'copying' || step.kind === 'done' || switching) return;
    setOpen(false);
  };

  const choose = async () => {
    const target = await pickFolder('Wohin soll die Kampagne umziehen?');
    if (!target) return;
    const problem = moveTargetProblem(db.store.location, target);
    if (problem) {
      setStep({ kind: 'failed', text: problem });
      return;
    }
    await move(target, false);
  };

  const move = async (target: string, despiteSync: boolean) => {
    const current = db.store.location;
    try {
      // Erst gibt jede Stelle ab, was noch nicht geschrieben ist – dann steht alles auf der Platte.
      settleOpenWork();
      await db.flush();
      // Vorher noch einmal holen, was der andere Rechner schon zu GitHub hochgeladen hat.
      const sync = linked && !despiteSync ? activeSync() : null;
      if (sync) {
        setStep({ kind: 'copying', syncing: true });
        let gap: string | null;
        try {
          gap = moveSyncGap(await sync.engine.lookAgain());
        } catch {
          gap = moveSyncGap({ phase: 'offline', due: true, incoming: null, conflicts: [] });
        }
        if (gap) {
          setStep({ kind: 'syncGap', text: gap, target });
          return;
        }
        settleOpenWork();
        await db.flush();
      }
      setStep({ kind: 'copying', syncing: false });
      if (db.hasUnsavedChanges())
        throw new Error(
          'Die letzten Änderungen sind noch nicht gespeichert. Bitte gleich noch einmal versuchen.',
        );
      const before = db.getSnapshot();
      const problemsBefore = db.problems.length;
      const paused = activeSync() !== null;
      const result: { done: Step | null } = { done: null };
      // Nie neben einem laufenden Abgleich kopieren; danach ruht er (es geht im neuen Ordner weiter).
      await pauseSyncFor(async () => {
        const report = await campaignCopy(current, target, moveFolderName(data.campaign.name));
        let issue: string | null;
        try {
          const copy = await CampaignDb.open(readOnlyFolder(report.folder));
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
        } catch (e) {
          issue = errorText(e);
        }
        if (issue) {
          // Eine Kopie, die nicht taugt, kommt weg – sonst käme sie über die Cloud zum anderen Rechner.
          const discarded = await campaignCopyDiscard(report.folder).then(
            () => true,
            () => false,
          );
          throw new Error(moveFailedText(issue, { folder: report.folder, discarded }));
        }
        result.done = {
          kind: 'done',
          folder: report.folder,
          files: report.files,
          media: report.media,
          paused,
        };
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
    } catch (e) {
      setSwitching(false);
      toast({
        title: 'Der neue Ordner ließ sich nicht öffnen',
        body: errorText(e),
        tone: 'danger',
      });
      return;
    }
    // Ab hier ist der neue Ordner gemerkt – das Neuladen öffnet ihn, auch wenn das Zeichen des
    // bisherigen Ordners nicht mehr „nicht mehr offen“ sagen konnte.
    await leaveFolder().catch(() => undefined);
    window.location.reload();
  };

  const discard = async (folder: string, paused: boolean) => {
    setSwitching(true);
    try {
      await campaignCopyDiscard(folder);
    } catch {
      setSwitching(false);
      setStep({ kind: 'failed', text: discardFailedText(folder, { paused }) });
      return;
    }
    if (!paused) {
      setSwitching(false);
      setOpen(false);
      toast({ title: 'Kopie verworfen', body: 'Du arbeitest weiter im bisherigen Ordner.' });
      return;
    }
    // Der Abgleich über GitHub ruhte seit der Kopie: neu laden, dann läuft er hier wieder.
    await leaveFolder().catch(() => undefined);
    window.location.reload();
  };

  const footer =
    step.kind === 'done' ? (
      <>
        <Button onClick={() => void discard(step.folder, step.paused)} disabled={switching}>
          Kopie verwerfen
        </Button>
        <Button
          variant="primary"
          onClick={() => void goThere(step.folder)}
          disabled={switching}
          data-autofocus
        >
          Dort weiterarbeiten
        </Button>
      </>
    ) : step.kind === 'syncGap' ? (
      <>
        <Button onClick={() => setStep({ kind: 'ask' })}>Zurück</Button>
        <Button variant="primary" onClick={() => void move(step.target, true)} data-autofocus>
          Trotzdem umziehen
        </Button>
      </>
    ) : (
      <>
        <Button onClick={close} disabled={step.kind === 'copying'}>
          Abbrechen
        </Button>
        <Button
          variant="primary"
          icon={<FolderInput />}
          onClick={() => void choose()}
          disabled={testMode || step.kind === 'copying'}
          data-autofocus
        >
          {step.kind === 'copying'
            ? step.syncing
              ? 'Gleicht ab …'
              : 'Wird kopiert …'
            : 'Zielordner wählen …'}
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
        Etwa aus Google Drive zurück auf die Festplatte. Kopiert alles samt Bildern und arbeitet
        danach dort weiter; der bisherige Ordner bleibt unverändert.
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
            {movedLines(step.folder, { linked, from: db.store.location }).map((line) => (
              <p key={line} className="wf-soft">
                {line}
              </p>
            ))}
            <p className="wf-mute">
              Der bisherige Ordner bleibt liegen, wie er ist. {MOVE_DONE_CHOICE}
            </p>
          </div>
        ) : (
          <div className="wf-col">
            {testMode && (
              <Notice tone="warn" title="Erst den Testmodus beenden">
                {MOVE_TEST_MODE}
              </Notice>
            )}
            {moveIntroLines({ linked, from: db.store.location }).map((line) => (
              <p key={line} className="wf-soft">
                {line}
              </p>
            ))}
            {step.kind === 'syncGap' && (
              <Notice tone="warn" title="Erst abgleichen?">
                {step.text}
              </Notice>
            )}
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
