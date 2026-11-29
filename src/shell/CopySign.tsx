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

/** Wie lange das Zeichen auf den Abschnitt wartet (Bilder des Browsers, etwa zwei Sekunden). */
const WAIT_FRAMES = 120;

function scrollWhenThere(id: string, frames = WAIT_FRAMES) {
  const element = document.getElementById(id);
  if (element) element.scrollIntoView({ block: 'start' });
  else if (frames > 0) requestAnimationFrame(() => scrollWhenThere(id, frames - 1));
}

/** `compact`: nur das Zeichen, die Worte im Titel (schmale Leiste). */
export function CopySign({ compact = false }: { compact?: boolean }) {
  const sign = copySign(conflictPaths(useProblems()).length);
  const [, navigate] = useLocation();
  if (!sign) return null;
  return (
    <button
      type="button"
      className="wf-machine wf-copysign"
      data-compact={compact ? '' : undefined}
      title={compact ? `${sign.label}\n${sign.detail}` : sign.detail}
      aria-label={compact ? sign.label : undefined}
      onClick={() => {
        navigate('/einstellungen');
        // Der Abschnitt steht über allen Gruppen; die Seite lädt verzögert – warten, bis er da ist.
        scrollWhenThere('wf-einstellungen-copies');
      }}
    >
      <Copy aria-hidden />
      {!compact && <span>{sign.label}</span>}
    </button>
  );
}
