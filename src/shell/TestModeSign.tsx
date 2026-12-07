/**
 * Das Zeichen des Testmodus in der Leiste links: Solange er läuft, steht es immer da – damit
 * niemand im Testmodus einen echten Abend spielt, ohne es zu merken. Ein Klick führt zum Schalter.
 */
import { FlaskConical } from 'lucide-react';
import { useLocation } from 'wouter';
import { useTestMode } from '../data/testMode';
import { focusOn } from './focus';

/**
 * `compact`: nur das Zeichen, die Worte im Titel (schmale Leiste) – auch dann immer zu sehen.
 * `toSettings`: läuft vor dem Weg zu den Einstellungen (Vorbereiten wechselt nach Leiten).
 */
export function TestModeSign({
  compact = false,
  toSettings,
}: {
  compact?: boolean;
  toSettings?: () => void;
}) {
  const testing = useTestMode();
  const [, navigate] = useLocation();
  if (!testing) return null;
  return (
    <button
      type="button"
      className="wf-testmode"
      data-compact={compact ? '' : undefined}
      aria-label={compact ? 'Testmodus – nichts bleibt' : undefined}
      title="Testmodus: Alles, was du jetzt tust, wird beim Ausschalten verworfen. Klick: zum Schalter in den Einstellungen."
      onClick={() => {
        toSettings?.();
        navigate('/einstellungen');
        focusOn({ type: 'settings', section: 'testmode' });
      }}
    >
      <FlaskConical aria-hidden />
      {!compact && (
        <span>
          <b>Testmodus</b> – nichts bleibt
        </span>
      )}
    </button>
  );
}
