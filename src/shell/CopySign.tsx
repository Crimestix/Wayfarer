/**
 * Das ruhige Zeichen in der Leiste links, solange neben Dateien des Spielstands Konfliktkopien
 * liegen (Plan Cloud-Ordner, Schritt C6). Kein Dialog, kein Rot; ein Klick führt zu „Welche
 * Fassung gilt?“ in den Einstellungen. Die Worte stehen in `copySign`.
 */
import { Copy } from 'lucide-react';
import { useLocation } from 'wouter';
import { useProblems } from '../data/hooks';
import { copySign } from '../domain/conflictCopy';
import { conflictPaths } from '../features/einstellungen/model';

export function CopySign() {
  const sign = copySign(conflictPaths(useProblems()).length);
  const [, navigate] = useLocation();
  if (!sign) return null;
  return (
    <button
      type="button"
      className="wf-machine wf-copysign"
      title={sign.detail}
      onClick={() => {
        navigate('/einstellungen');
        // Der Abschnitt steht über allen Gruppen; nach dem Wechsel der Seite dorthin rollen.
        requestAnimationFrame(() =>
          document.getElementById('wf-einstellungen-copies')?.scrollIntoView({ block: 'start' }),
        );
      }}
    >
      <Copy aria-hidden />
      <span>{sign.label}</span>
    </button>
  );
}
