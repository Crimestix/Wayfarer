/** Abschnitt „Probleme beim Laden“: Dateien, die Wayfarer nicht lesen konnte – mit Erklärung. */
import { FileWarning } from 'lucide-react';
import { useProblems } from '../../data/hooks';
import { Badge } from '../../ui';
import { otherProblems, type ProblemKind } from './model';

const KIND_BADGE: Record<ProblemKind, { label: string; tone: 'ember' | 'blood' | 'arcane' }> = {
  conflict: { label: 'Konfliktkopie', tone: 'ember' },
  damaged: { label: 'Beschädigt', tone: 'blood' },
  shape: { label: 'Unerwarteter Inhalt', tone: 'arcane' },
};

export function ProblemsSection() {
  // Konfliktkopien stehen für sich unter „Welche Fassung gilt?“ (`CopiesSection`).
  const problems = otherProblems(useProblems());
  return (
    <div className="wf-einstellungen-stack">
      <div className="wf-einstellungen-problems">
        {problems.map((p) => (
          <div key={p.path} className="wf-einstellungen-problem">
            <div className="wf-einstellungen-problem__icon">
              <FileWarning />
            </div>
            <div className="wf-grow">
              <div className="wf-einstellungen-problem__head">
                <span className="wf-einstellungen-path">{p.path}</span>
                <Badge tone={KIND_BADGE[p.kind].tone}>{KIND_BADGE[p.kind].label}</Badge>
              </div>
              <div className="wf-soft">
                {p.what}: {p.reason}
              </div>
              <details className="wf-einstellungen-problem__detail">
                <summary>Genaue Meldung</summary>
                <pre>{p.detail}</pre>
              </details>
            </div>
          </div>
        ))}
      </div>
      <div className="wf-einstellungen-help">
        <p>
          <strong>Beschädigte oder unerwartete Dateien:</strong> Oft schreibt gerade noch ein
          anderes Programm an der Datei – dann hilft es, kurz zu warten und Wayfarer neu zu starten.
          Bleibt die Meldung, hilft eine Sicherung. Wayfarer überschreibt die Datei nicht, und der
          Abgleich lässt sie aus, bis sie wieder lesbar ist.
        </p>
        <p>
          Beim nächsten Start verschwindet die Meldung. Im Zweifel vorher unter „Sicherung“ den
          jetzigen Stand sichern.
        </p>
      </div>
    </div>
  );
}
