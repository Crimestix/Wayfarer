/** Abschnitt „Kampagne“: Name, Kampagnenordner, Ordner wechseln bzw. Hinweis auf die Browser-Vorschau. */
import { useEffect, useMemo, useState } from 'react';
import { FlaskConical, FolderOpen, RotateCcw } from 'lucide-react';
import { CampaignDb, CampaignMissingError } from '../../data/db';
import { useData, useDb } from '../../data/hooks';
import {
  leaveFolder,
  lookAtFolder,
  machineIdentity,
  marksOfFolder,
  renameMachine,
  useFolderNews,
} from '../../data/cloudFolder';
import {
  FolderStore,
  getConfig,
  isDesktopApp,
  pickFolder,
  setConfig,
  syncState,
} from '../../data/platform';
import { DATA_VERSION } from '../../domain/schema';
import {
  MACHINE_NAME_MAX,
  lastSaveText,
  machineSign,
  switchVerdict,
} from '../../domain/cloudFolder';
import { elarisCampaign } from '../../data/seed';
import { formatDate } from '../../domain/time/calendar';
import { Button, Dialog, Field, Input, toast } from '../../ui';
import { errorText } from './files';
import { CAMPAIGN_NAME_MAX, cleanCampaignName, isInsideFolder } from './model';
import { MoveCampaign } from './MoveCampaign';
import { ActionRow, Notice } from './parts';
import { replaceAllForSync } from '../abgleich';

function NameField() {
  const db = useDb();
  const stored = useData().campaign.name;
  const [name, setName] = useState(stored);
  // Nach dem Einspielen eines anderen Stands gilt dessen Name.
  useEffect(() => setName(stored), [stored]);
  const cleaned = cleanCampaignName(name);
  const dirty = name !== stored;
  const save = () => {
    if (!cleaned || cleaned === stored) {
      setName(stored);
      return;
    }
    db.setCampaign({ name: cleaned });
    setName(cleaned);
    toast({ title: 'Name der Kampagne geändert', body: cleaned });
  };
  return (
    <form
      className="wf-einstellungen-name"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field
        label="Name der Kampagne"
        className="wf-grow"
        hint={
          dirty && !cleaned
            ? 'Die Kampagne braucht einen Namen.'
            : 'Steht oben links unter „Wayfarer“ und im Dateinamen der Sicherungen.'
        }
      >
        <Input
          value={name}
          maxLength={CAMPAIGN_NAME_MAX}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && dirty) {
              e.preventDefault();
              setName(stored);
            }
          }}
          aria-label="Name der Kampagne"
        />
      </Field>
      {dirty && (
        <div className="wf-einstellungen-name__actions">
          <Button variant="primary" type="submit" disabled={!cleaned}>
            Speichern
          </Button>
          <Button variant="ghost" onClick={() => setName(stored)}>
            Verwerfen
          </Button>
        </div>
      )}
    </form>
  );
}

/** Installierte App: einen anderen Kampagnenordner öffnen – oder die Kampagne dorthin mitnehmen. */
function FolderSwitch() {
  const db = useDb();
  const data = useData();
  const [busy, setBusy] = useState(false);
  /** Gewählter Ordner, in dem noch keine Kampagne liegt. */
  const [emptyFolder, setEmptyFolder] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast({ title: 'Der Ordner ließ sich nicht öffnen', body: errorText(e), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const switchTo = async (folder: string) => {
    await db.flush();
    if (db.hasUnsavedChanges())
      throw new Error(
        'Die letzten Änderungen sind noch nicht gespeichert. Bitte gleich noch einmal versuchen.',
      );
    // Wie beim Öffnen: Hat dort ein anderer Rechner mit einer neueren Version gearbeitet, bleibt
    // dieser Ordner offen und gemerkt – sonst stünde der Startbildschirm danach ohne Weg zurück.
    const news = await lookAtFolder(
      marksOfFolder(
        new FolderStore(folder),
        syncState(folder, DATA_VERSION).then((st) => st.link),
      ),
      machineIdentity({ get: getConfig, set: setConfig }),
    );
    const refused = switchVerdict(news);
    if (refused) throw new Error(refused);
    await setConfig({ campaignDir: folder });
    // Erst „nicht mehr offen“ – sonst fragte der andere Rechner hier noch zehn Minuten lang nach.
    await leaveFolder();
    window.location.reload();
  };

  const choose = () =>
    run(async () => {
      const folder = await pickFolder('Kampagnenordner wählen');
      if (!folder) return;
      if (isInsideFolder(folder, db.store.location) && isInsideFolder(db.store.location, folder)) {
        toast({ title: 'Dieser Ordner ist bereits geöffnet' });
        return;
      }
      try {
        (await CampaignDb.open(new FolderStore(folder))).close();
      } catch (e) {
        if (!(e instanceof CampaignMissingError)) throw e;
        setEmptyFolder(folder);
        return;
      }
      await switchTo(folder);
    });

  /**
   * Zum Startbildschirm, ohne einen Ordner vorzumerken: Dort wird der leere Ordner neu gewählt.
   * Bliebe er vorgemerkt, meldete der Start „keine Kampagne mehr“, als wäre etwas verloren gegangen.
   */
  const startFresh = () =>
    run(async () => {
      await db.flush();
      if (db.hasUnsavedChanges())
        throw new Error(
          'Die letzten Änderungen sind noch nicht gespeichert. Bitte gleich noch einmal versuchen.',
        );
      await setConfig({ campaignDir: null });
      await leaveFolder();
      window.location.reload();
    });

  const copyThere = () =>
    run(async () => {
      if (!emptyFolder) return;
      await db.flush();
      (await CampaignDb.create(new FolderStore(emptyFolder), db.getSnapshot())).close();
      await switchTo(emptyFolder);
    });

  return (
    <>
      <ActionRow
        icon={<FolderOpen />}
        title="Anderen Kampagnenordner öffnen"
        action={
          <Button onClick={choose} disabled={busy}>
            Ordner wählen …
          </Button>
        }
      >
        Öffnet eine andere Kampagne – oder nimmt diese mit in einen neuen Ordner.
      </ActionRow>
      <Dialog
        open={emptyFolder !== null}
        onClose={() => setEmptyFolder(null)}
        title="In diesem Ordner liegt noch keine Kampagne"
        width={620}
        footer={<Button onClick={() => setEmptyFolder(null)}>Abbrechen</Button>}
      >
        <div className="wf-col">
          <p className="wf-soft">
            <span className="wf-gold wf-einstellungen-path">{emptyFolder}</span>
          </p>
          <button
            type="button"
            className="wf-einstellungen-choice"
            onClick={copyThere}
            disabled={busy}
            data-autofocus
          >
            <span className="wf-einstellungen-choice__title">
              „{data.campaign.name}“ dorthin mitnehmen
            </span>
            <span className="wf-mute">
              Kopiert den gesamten Spielstand in den neuen Ordner und arbeitet ab jetzt dort. Der
              bisherige Ordner bleibt unverändert liegen.
            </span>
          </button>
          <button
            type="button"
            className="wf-einstellungen-choice"
            onClick={startFresh}
            disabled={busy}
          >
            <span className="wf-einstellungen-choice__title">Dort etwas Neues beginnen</span>
            <span className="wf-mute">
              Schließt „{data.campaign.name}“ und wechselt zum Startbildschirm. Dort wählst du den
              Ordner noch einmal und beginnst eine neue Kampagne oder übernimmst den Spielstand der
              alten Version. Der bisherige Ordner bleibt unverändert liegen.
            </span>
          </button>
        </div>
      </Dialog>
    </>
  );
}

/**
 * Name dieses Rechners – so nennt ihn Wayfarer auf dem anderen („Auf dem PC ist Wayfarer noch
 * geöffnet“). Steht in der Konfiguration dieses Rechners, nie im Spielstand; leer = Vorgabe.
 */
function MachineNameField() {
  const [stored, setStored] = useState<string | null>(null);
  const [own, setOwn] = useState('');
  const [name, setName] = useState('');
  useEffect(() => {
    let alive = true;
    void machineIdentity({ get: getConfig, set: setConfig })
      .then((self) => {
        if (!alive) return;
        setStored(self.name);
        setOwn(self.ownName ?? '');
        setName(self.ownName ?? self.name);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (stored === null) return null;
  const dirty = name.trim() !== (own || stored);
  const reset = () => setName(own || stored);
  const save = async () => {
    if (!dirty) return;
    try {
      const shown = await renameMachine({ get: getConfig, set: setConfig }, name);
      setStored(shown);
      setOwn(name.trim() ? shown : '');
      setName(shown);
      toast({ title: 'Name dieses Rechners geändert', body: shown });
    } catch (e) {
      toast({ title: 'Nicht geändert', body: errorText(e), tone: 'danger' });
    }
  };
  return (
    <form
      className="wf-einstellungen-name"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Field
        label="Name dieses Rechners"
        className="wf-grow"
        hint="So heißt dieser Rechner auf dem anderen, etwa „Auf dem PC ist Wayfarer noch geöffnet“. Leer lassen für die Vorgabe."
      >
        <Input
          value={name}
          maxLength={MACHINE_NAME_MAX}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && dirty) {
              e.preventDefault();
              reset();
            }
          }}
          aria-label="Name dieses Rechners"
        />
      </Field>
      {dirty && (
        <div className="wf-einstellungen-name__actions">
          <Button type="submit">Speichern</Button>
          <Button variant="ghost" onClick={reset}>
            Verwerfen
          </Button>
        </div>
      )}
    </form>
  );
}

/** Was die anderen Rechner im Ordner tun: wer zuletzt gespeichert hat, wer gerade offen ist. */
function MachineLines() {
  const news = useFolderNews();
  const now = new Date();
  const saved = lastSaveText(news, now);
  const sign = machineSign(news, now);
  if (!saved && !sign) return null;
  return (
    <div className="wf-col">
      {saved && <p className="wf-mute">{saved}.</p>}
      {sign && <p className="wf-soft">{sign.detail}</p>}
    </div>
  );
}

export function CampaignSection() {
  const db = useDb();
  const desktop = isDesktopApp();

  const [resetOpen, setResetOpen] = useState(false);
  const demoStart = useMemo(() => {
    const demo = elarisCampaign();
    return formatDate(demo.campaign.calendar, demo.state.now);
  }, []);
  const resetDemo = async () => {
    setResetOpen(false);
    // Der gemeinsame Stand des Abgleichs gilt danach nicht mehr: Der nächste Abgleich fragt,
    // welcher Stand gilt, statt den eingespielten still zu verteilen.
    try {
      await replaceAllForSync(db, elarisCampaign());
    } catch (e) {
      toast({ title: 'Nicht zurückgesetzt', body: errorText(e), tone: 'danger' });
      return;
    }
    toast({ title: 'Vorschau zurückgesetzt' });
  };

  return (
    <div className="wf-col wf-einstellungen-stack">
      <NameField />

      <div className="wf-field">
        <div className="wf-field__label">Kampagnenordner</div>
        <div className="wf-einstellungen-location">
          <span className="wf-einstellungen-path">{db.store.location}</span>
        </div>
        {desktop && <MachineLines />}
      </div>

      {desktop ? (
        <>
          <MachineNameField />
          <FolderSwitch />
          <MoveCampaign />
        </>
      ) : (
        <Notice
          icon={<FlaskConical />}
          title="Vorschau im Browser"
          action={
            <Button icon={<RotateCcw />} onClick={() => setResetOpen(true)}>
              Vorschau zurücksetzen
            </Button>
          }
        >
          Hier lässt sich Wayfarer ausprobieren – zu Beginn mit dem Grundstand von Elaris: die sechs
          Gefährten und Session 12. Den echten Spielstand holst du unten über „Alten Spielstand
          übernehmen“ herein. Änderungen bleiben nur in diesem Browser. Erst die installierte App
          speichert die Kampagne als Ordner auf deinem Rechner.
        </Notice>
      )}

      <Dialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Vorschau zurücksetzen?"
        width={480}
        footer={
          <>
            <Button onClick={() => setResetOpen(false)}>Abbrechen</Button>
            <Button variant="danger" onClick={resetDemo} data-autofocus>
              Zurücksetzen
            </Button>
          </>
        }
      >
        <p className="wf-soft">
          Der jetzige Stand dieser Vorschau geht verloren – auch ein eingespielter oder
          übernommener. Die Vorschau beginnt wieder mit dem Grundstand von Elaris am {demoStart}.
        </p>
      </Dialog>
    </div>
  );
}
