/**
 * Abschnitt „Welche Fassung gilt?“ (Plan Cloud-Ordner, Schritt C6): jede Konfliktkopie neben der
 * geltenden Fassung, mit „Diese Fassung nehmen“ und „Kopie verwerfen“ – beides mit Rückgängig,
 * nichts wird gelöscht. Was dasteht, rechnet `copyView`; die Befehle stehen in `copies.ts`.
 */
import { Check, Copy, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useData, useDb, useProblems } from '../../data/hooks';
import { DISCARD_FOLDER } from '../../domain/conflictCopy';
import { whenWords } from '../../domain/cloudFolder';
import { Badge, Button, toast } from '../../ui';
import { discardCopy, takeCopy } from './copies';
import { conflictPaths, copyView } from './model';

export function CopiesSection() {
  const paths = conflictPaths(useProblems());
  return (
    <div className="wf-einstellungen-stack">
      <div className="wf-einstellungen-copies">
        {paths.map((path) => (
          <CopyRow key={path} path={path} />
        ))}
      </div>
      <div className="wf-einstellungen-help">
        <p>
          Google Drive (oder eine andere Cloud) legt eine Kopie an, wenn zwei Rechner dieselbe Datei zugleich ändern.
          Wayfarer lädt die Kopie nicht. „Diese Fassung nehmen“ macht sie zur geltenden Fassung,
          „Kopie verwerfen“ legt sie beiseite. Gelöscht wird nichts: Beiseitegelegtes liegt im
          Kampagnenordner unter „{DISCARD_FOLDER}“.
        </p>
      </div>
    </div>
  );
}

/**
 * Der Text einer Kopie; null = nicht (mehr) da, undefined = wird gelesen. Neu gelesen, sobald sich
 * die Ladeprobleme ändern – die Datenbank meldet es auch, wenn das Cloud-Laufwerk die Kopie neu
 * schreibt, damit nie nach einem alten Bild entschieden wird.
 */
function useCopyText(path: string): string | null | undefined {
  const db = useDb();
  const problems = useProblems();
  const [text, setText] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    db.store.read(path).then(
      (content) => live && setText(content),
      () => live && setText(null),
    );
    return () => {
      live = false;
    };
  }, [db, path, problems]);
  return text;
}

function CopyRow({ path }: { path: string }) {
  const db = useDb();
  const data = useData();
  const text = useCopyText(path);
  const [busy, setBusy] = useState(false);
  if (text === undefined) return null;
  const view = copyView(data, path, text);
  const now = new Date();

  const run = async (work: () => Promise<() => Promise<void>>, title: string) => {
    setBusy(true);
    try {
      const undo = await work();
      toast({
        title,
        action: {
          label: 'Rückgängig',
          run: () =>
            void undo().catch((error: unknown) =>
              toast({
                tone: 'danger',
                title: 'Ließ sich nicht zurücknehmen',
                body: error instanceof Error ? error.message : String(error),
              }),
            ),
        },
      });
    } catch (error) {
      toast({
        tone: 'danger',
        title: 'Das ging nicht',
        body: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wf-einstellungen-copy">
      <div className="wf-einstellungen-copy__icon">
        <Copy aria-hidden />
      </div>
      <div className="wf-grow">
        <div className="wf-einstellungen-copy__head">
          <span className="wf-einstellungen-copy__title">{view.title}</span>
          <Badge tone="ember">{view.what}</Badge>
        </div>
        <p className="wf-soft">{view.ageText}</p>
        {view.note && <p className="wf-soft">{view.note}</p>}
        {(view.currentWhen || view.copyWhen) && (
          <p className="wf-einstellungen-copy__when">
            {view.hasCurrent &&
              `Geltende Fassung: ${view.currentWhen ? `geändert ${whenWords(view.currentWhen, now)}` : 'ohne Zeit'}`}
            {view.hasCurrent && ' · '}
            {`Kopie: ${view.copyWhen ? `geändert ${whenWords(view.copyWhen, now)}` : 'ohne Zeit'}`}
          </p>
        )}
        {view.differences.length > 0 && (
          <details className="wf-einstellungen-copy__diff">
            <summary>Was verschieden ist</summary>
            <table>
              <thead>
                <tr>
                  <th scope="col">Angabe</th>
                  <th scope="col">Geltende Fassung</th>
                  <th scope="col">Kopie</th>
                </tr>
              </thead>
              <tbody>
                {view.differences.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td>{row.now}</td>
                    <td>{row.copy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
        <div className="wf-einstellungen-copy__actions">
          {view.takeable && (
            <Button
              size="sm"
              icon={<Check aria-hidden />}
              disabled={busy}
              onClick={() =>
                void run(() => takeCopy(db, path), `„${view.title}“: die Kopie gilt jetzt`)
              }
            >
              Diese Fassung nehmen
            </Button>
          )}
          <Button
            size="sm"
            icon={<Trash2 aria-hidden />}
            disabled={busy}
            onClick={() =>
              void run(() => discardCopy(db, path), `Kopie von „${view.title}“ beiseitegelegt`)
            }
          >
            Kopie verwerfen
          </Button>
        </div>
      </div>
    </div>
  );
}
