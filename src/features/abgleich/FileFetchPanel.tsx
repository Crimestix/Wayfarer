/**
 * Startbildschirm: „Kampagne aus Cloud-Ordner holen“ (Plan `docs/ABGLEICH-EINE-DATEI.md`, A2) –
 * am zweiten Rechner. Datei im Cloud-Ordner wählen (der erkannte Google-Drive-Ordner ist
 * vorgeschlagen), dann einen neuen, leeren Ordner auf diesem Rechner. Geholt wird über das
 * vorhandene `fetchIntoEmptyFolder` mit einer Verbindung `kind: 'datei'`; abgelegt erst beim
 * Öffnen über `openCampaign` – es gibt keinen eigenen Schreibweg.
 */
import { useEffect, useMemo, useState } from 'react';
import { Download, FolderOpen } from 'lucide-react';
import { machineIdentity } from '../../data/cloudFolder';
import type { CampaignDb } from '../../data/db';
import {
  cloudGuess,
  getConfig,
  isDesktopApp,
  setConfig,
  toSyncFailure,
  type SyncProgress,
} from '../../data/platform';
import {
  FILE_FETCH_LEAD,
  FILE_NONE_THERE,
  FILE_NO_GUESS,
  joinPath,
  newerVersionText,
  packageChoices,
  packageLine,
  readPackageHead,
  suggestedCloudDir,
  type PackageEntry,
} from '../../domain/cloudFile';
import { DATA_VERSION } from '../../domain/schema';
import { Button, Field, Input, Select } from '../../ui';
import { fetchIntoEmptyFolder } from './engine';
import { ProgressLine } from './KeyParts';
import type { SyncEnv } from './index';
import { DEVICE_MAX, cleanDeviceName, defaultDeviceName, fetchErrorText } from './model';
import './abgleich.css';

export function FileFetchPanel({
  env,
  target: given = null,
  pickFolder,
  checkTarget,
  open,
  onOpened,
  onBack,
}: {
  env: SyncEnv;
  /** Der Ordner auf diesem Rechner steht schon fest (leerer Ordner gewählt). */
  target?: string | null;
  pickFolder: (title: string) => Promise<string | null>;
  /** Taugt der Ordner zum Holen (leer, nicht in einer Cloud)? Sonst ein Satz. */
  checkTarget: (dir: string) => Promise<string | null>;
  /** Öffnet den Ordner (über `openCampaign`). */
  open: (dir: string) => Promise<CampaignDb>;
  onOpened: (dir: string, db: CampaignDb) => void;
  onBack: () => void;
}) {
  const { port } = env;
  const [cloudDir, setCloudDir] = useState<string | null>(null);
  const [guessed, setGuessed] = useState(true);
  const [entries, setEntries] = useState<PackageEntry[] | null>(null);
  const [choice, setChoice] = useState('');
  const [device, setDevice] = useState(() => defaultDeviceName(navigator.userAgent));
  const [machine, setMachine] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState('');
  const [progress, setProgress] = useState<SyncProgress | null>(null);

  useEffect(() => {
    let gone = false;
    if (!isDesktopApp()) return;
    void machineIdentity({ get: getConfig, set: setConfig }).then(
      (who) => {
        if (gone) return;
        setMachine(who.id);
        setDevice(who.name);
      },
      () => undefined,
    );
    void cloudGuess().then(
      (guesses) => {
        if (gone) return;
        const best = suggestedCloudDir(guesses);
        setGuessed(best !== null);
        if (best) setCloudDir((d) => d ?? best);
      },
      () => !gone && setGuessed(false),
    );
    return () => {
      gone = true;
    };
  }, []);

  useEffect(() => {
    if (!cloudDir) return;
    let gone = false;
    setEntries(null);
    port.cloudList(cloudDir).then(
      (raw) => !gone && setEntries(raw.map((e) => ({ ...e, head: readPackageHead(e.head) }))),
      () => !gone && setEntries([]),
    );
    return () => {
      gone = true;
    };
  }, [cloudDir, port]);

  useEffect(() => env.onProgress(setProgress), [env]);

  const choices = useMemo(() => (entries ? packageChoices(entries) : []), [entries]);
  useEffect(() => {
    setChoice((c) => (choices.some((x) => x.name === c) ? c : (choices[0]?.name ?? '')));
  }, [choices]);

  const chosen = choices.find((c) => c.name === choice) ?? null;
  const name = cleanDeviceName(device);
  const newer = !!chosen && chosen.head.dataVersion > DATA_VERSION;
  const now = new Date();

  const chooseCloud = async () => {
    const picked = await pickFolder('Cloud-Ordner wählen (etwa „Meine Ablage/Wayfarer-Cloud“)');
    if (picked) setCloudDir(picked);
  };

  const fetchHere = async () => {
    if (!chosen || !cloudDir || !name) return;
    setLine('');
    const target = given ?? (await pickFolder('Neuen, leeren Ordner auf diesem Rechner wählen'));
    if (!target) return;
    setBusy(true);
    try {
      const problem = await checkTarget(target);
      if (problem) {
        setLine(problem);
        return;
      }
      await fetchIntoEmptyFolder(port, target, {
        owner: '',
        repo: '',
        branch: '',
        device: name,
        root: target,
        kind: 'datei',
        file: joinPath(cloudDir, chosen.name),
        fileId: chosen.head.fileId,
        machine: machine ?? undefined,
      });
      setProgress({ phase: 'ablegen', done: 0, total: 0 });
      onOpened(target, await open(target));
    } catch (e) {
      setLine(fetchErrorText(toSyncFailure(e)));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <div className="wf-abgleich-fetch">
      <p className="wf-soft">{FILE_FETCH_LEAD}</p>
      <Field label="Cloud-Ordner" hint={guessed || cloudDir ? undefined : FILE_NO_GUESS}>
        <div className="wf-row-wrap">
          <span className="wf-gold wf-einstellungen-path">{cloudDir ?? '–'}</span>
          <Button
            size="sm"
            icon={<FolderOpen />}
            disabled={busy}
            onClick={() => void chooseCloud()}
          >
            {cloudDir ? 'Anderen Ordner wählen …' : 'Ordner wählen …'}
          </Button>
        </div>
      </Field>
      {cloudDir && entries && !choices.length && <p className="wf-soft">{FILE_NONE_THERE}</p>}
      {choices.length > 0 && (
        <Field label="Kampagne">
          <Select value={choice} disabled={busy} onChange={(e) => setChoice(e.target.value)}>
            {choices.map((c) => (
              <option key={c.name} value={c.name}>
                {packageLine(c, now)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {newer && chosen && <p className="wf-soft">{newerVersionText(chosen.head)}</p>}
      <Field
        label="So heißt dieser Rechner im Abgleich"
        hint={name ? undefined : 'Der Rechner braucht einen Namen.'}
      >
        <Input
          value={device}
          maxLength={DEVICE_MAX}
          onChange={(e) => setDevice(e.target.value)}
          className="wf-abgleich-device"
        />
      </Field>
      <div className="wf-row-wrap">
        <Button
          variant="primary"
          icon={<Download />}
          disabled={busy || !chosen || newer || !name}
          onClick={() => void fetchHere()}
        >
          {busy
            ? 'Wird geholt …'
            : given
              ? 'In diesen Ordner holen'
              : 'In einen neuen Ordner holen …'}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onBack}>
          Abbrechen
        </Button>
      </div>
      {busy && progress && (
        <ProgressLine
          progress={progress}
          fallback={progress.phase === 'ablegen' ? 'Lege ab …' : 'Packe aus …'}
        />
      )}
      {line && (
        <p className="wf-abgleich-line wf-abgleich-error" role="alert">
          {line}
        </p>
      )}
    </div>
  );
}
