/**
 * Abgleich über einen Cloud-Ordner einrichten (Plan `docs/ABGLEICH-EINE-DATEI.md`, A2): Ordner
 * wählen (vorgeschlagen der erkannte Google-Drive-Ordner), Name des Rechners, neue Datei oder eine,
 * die der andere Rechner schon angelegt hat – dann derselbe erste Abgleich wie mit GitHub
 * (`compareFirst`, `firstSync`, `FirstSyncDialog`). Die Verbindung entsteht erst mit ihm.
 */
import { useEffect, useMemo, useState } from 'react';
import { FolderOpen, Upload } from 'lucide-react';
import { machineIdentity, moveMarkToFile } from '../../data/cloudFolder';
import { useData, useDb } from '../../data/hooks';
import {
  cloudFolder,
  cloudGuess,
  getConfig,
  isDesktopApp,
  isFileLink,
  pickFolder,
  setConfig,
  toSyncFailure,
  type SyncLink,
} from '../../data/platform';
import {
  FILE_NO_GUESS,
  FILE_SETUP_DONE,
  FILE_SETUP_LEAD,
  GITHUB_REPLACED,
  joinPath,
  newFileId,
  packageChoices,
  packageLine,
  packageName,
  readPackageHead,
  suggestedCloudDir,
  type PackageEntry,
} from '../../domain/cloudFile';
import { Button, Field, Input, Select, toast } from '../../ui';
import { FirstSyncDialog, type FirstChoice } from './FirstSyncDialog';
import { ProgressLine } from './KeyParts';
import { activeSync, useSync } from './index';
import { DEVICE_MAX, cleanDeviceName, defaultDeviceName, keyErrorText, thereWords } from './model';
import type { FirstSyncInfo } from './state';
import './abgleich.css';

type Compare = FirstSyncInfo & { older: boolean };
const NEW = '';

export function FileSetup({ onClose, initialDir }: { onClose: () => void; initialDir?: string }) {
  const sync = activeSync();
  const view = useSync();
  const data = useData();
  const db = useDb();
  const [dir, setDir] = useState<string | null>(initialDir ?? null);
  const [guessed, setGuessed] = useState(true);
  const [entries, setEntries] = useState<PackageEntry[] | null>(null);
  const [choice, setChoice] = useState(NEW);
  const [device, setDevice] = useState(() => defaultDeviceName(navigator.userAgent));
  const [machine, setMachine] = useState<string | null>(null);
  const [compare, setCompare] = useState<{ link: SyncLink; info: Compare } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [question, setQuestion] = useState(false);
  const [fileId] = useState(() => newFileId(crypto.getRandomValues(new Uint8Array(16))));

  // Kennung und Name dieses Rechners (Konfiguration), der vorgeschlagene Ordner.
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
    if (!initialDir)
      void cloudGuess().then(
        (guesses) => {
          if (gone) return;
          const best = suggestedCloudDir(guesses);
          setGuessed(best !== null);
          if (best) setDir((d) => d ?? best);
        },
        () => !gone && setGuessed(false),
      );
    return () => {
      gone = true;
    };
  }, [initialDir]);

  // Was im Ordner schon liegt (ein noch nicht angelegter Ordner ist leer).
  useEffect(() => {
    if (!dir || !sync) return;
    let gone = false;
    setEntries(null);
    setCompare(null);
    sync.port.cloudList(dir).then(
      (raw) => !gone && setEntries(raw.map((e) => ({ ...e, head: readPackageHead(e.head) }))),
      () => !gone && setEntries([]),
    );
    return () => {
      gone = true;
    };
  }, [dir, sync]);

  const choices = useMemo(
    () => (entries ? packageChoices(entries, data.campaign.name) : []),
    [entries, data.campaign.name],
  );
  // Liegt die eigene Kampagne schon dort (vom anderen Rechner), ist sie vorgewählt.
  useEffect(() => {
    const own = choices.find(
      (c) => c.head.campaign.toLowerCase() === data.campaign.name.toLowerCase(),
    );
    setChoice(own ? own.name : NEW);
  }, [choices, data.campaign.name]);

  if (!sync) return null;
  const name = cleanDeviceName(device);
  const chosen = choices.find((c) => c.name === choice) ?? null;
  const newName =
    entries && dir
      ? packageName(
          data.campaign.name,
          entries.map((e) => ({ name: e.name, fileId: e.head?.fileId ?? null })),
          fileId,
        )
      : null;
  const githubBefore = !!view.link && !isFileLink(view.link);

  const linkFor = (): SyncLink | null => {
    if (!dir || !name) return null;
    const file = joinPath(dir, chosen ? chosen.name : (newName ?? ''));
    return {
      owner: '',
      repo: '',
      branch: '',
      device: name,
      root: sync.root,
      kind: 'datei',
      file,
      fileId: chosen ? chosen.head.fileId : fileId,
      machine: machine ?? undefined,
    };
  };

  const look = async () => {
    const link = linkFor();
    if (!link || !dir) return;
    setBusy(true);
    setError('');
    try {
      await cloudFolder(dir);
      setCompare({ link, info: await sync.engine.compareFirst(link) });
    } catch (e) {
      setError(keyErrorText(toSyncFailure(e)));
    } finally {
      setBusy(false);
    }
  };

  const run = async (how: 'upload' | FirstChoice) => {
    if (!compare) return;
    setBusy(true);
    setError('');
    try {
      await sync.engine.firstSync(how, compare.link);
      // Das Zeichen dieses Rechners zieht neben die Datei; das alte im Kampagnenordner geht weg.
      if (compare.link.file) await moveMarkToFile(compare.link.file, db.store);
      setQuestion(false);
      if (how !== 'remoteWins') {
        toast({ ...FILE_SETUP_DONE, duration: 15000 });
        onClose();
      }
    } catch (e) {
      setError(keyErrorText(toSyncFailure(e)));
    } finally {
      setBusy(false);
    }
  };

  const chooseDir = async () => {
    const picked = await pickFolder('Cloud-Ordner wählen (etwa „Meine Ablage/Wayfarer-Cloud“)');
    if (picked) setDir(picked);
  };

  const info = compare?.info ?? null;
  const differs =
    !!info &&
    !info.remoteEmpty &&
    info.different.length + info.onlyLocal.length + info.onlyRemote.length > 0;
  const now = new Date();

  return (
    <div className="wf-abgleich-setup">
      <p className="wf-soft">{FILE_SETUP_LEAD}</p>
      {githubBefore && <p className="wf-mute">{GITHUB_REPLACED}</p>}
      <Field label="Cloud-Ordner" hint={guessed || dir ? undefined : FILE_NO_GUESS}>
        <div className="wf-row-wrap">
          <span className="wf-gold wf-einstellungen-path">{dir ?? '–'}</span>
          <Button size="sm" icon={<FolderOpen />} disabled={busy} onClick={() => void chooseDir()}>
            {dir ? 'Anderen Ordner wählen …' : 'Ordner wählen …'}
          </Button>
        </div>
      </Field>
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
      {dir && entries && (
        <Field label="Datei im Cloud-Ordner">
          <Select
            value={choice}
            disabled={busy}
            onChange={(e) => {
              setChoice(e.target.value);
              setCompare(null);
            }}
          >
            <option value={NEW}>Neu anlegen: {newName}</option>
            {choices.map((c) => (
              <option key={c.name} value={c.name}>
                {packageLine(c, now)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {!compare && (
        <div className="wf-row-wrap">
          <Button
            variant="primary"
            disabled={busy || !dir || !entries || !name}
            onClick={() => void look()}
          >
            {busy ? 'Wayfarer sieht nach …' : 'Weiter'}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Abbrechen
          </Button>
        </div>
      )}
      {info && info.remoteEmpty && (
        <div className="wf-row-wrap">
          <Button
            variant="primary"
            icon={<Upload />}
            disabled={busy}
            onClick={() => void run('upload')}
          >
            {busy ? 'Wird geschrieben …' : 'Kampagne in den Cloud-Ordner legen'}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Abbrechen
          </Button>
        </div>
      )}
      {info && !info.remoteEmpty && !differs && (
        <>
          <p className="wf-soft">{thereWords(true).same}</p>
          <div>
            <Button variant="primary" disabled={busy} onClick={() => void run('localWins')}>
              Fertig
            </Button>
          </div>
        </>
      )}
      {differs && (
        <>
          <p className="wf-soft">
            In der Datei liegt schon ein anderer Spielstand. Wayfarer mischt nie von selbst – sag,
            welcher gilt.
          </p>
          <div className="wf-row-wrap">
            <Button variant="primary" onClick={() => setQuestion(true)}>
              Ansehen und entscheiden
            </Button>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              Abbrechen
            </Button>
          </div>
        </>
      )}
      {busy && compare && <ProgressLine progress={view.progress} />}
      {error && (
        <p className="wf-abgleich-line wf-abgleich-error" role="alert">
          {error}
        </p>
      )}
      <FirstSyncDialog
        open={question}
        info={info}
        older={!!info?.older}
        viaFile
        otherSide={{
          device: chosen?.head.machine.name ?? null,
          pushedAt: chosen?.head.savedAt ?? null,
        }}
        busy={busy}
        progress={view.progress}
        error={question ? error : ''}
        onChoose={(how) => void run(how)}
        onClose={() => setQuestion(false)}
      />
    </div>
  );
}
