/**
 * Das ruhige Zeichen in der Leiste, solange die Kampagne direkt in einem Cloud-Ordner liegt
 * (Plan `docs/ABGLEICH-EINE-DATEI.md`, Umzug): Das ist langsam. Ein Klick führt zum Hinweis in den
 * Einstellungen („Auf die Festplatte holen …“); dort lässt er sich wegklicken. Nie ein Dialog.
 */
import { CloudAlert } from 'lucide-react';
import { useLocation } from 'wouter';
import { useData, useDb } from '../data/hooks';
import { isDesktopApp } from '../data/platform';
import { cloudHomeText } from '../domain/cloudFile';
import { CLOUD_NAMES, cloudOf } from '../domain/cloudFolder';
import { SUGGESTION, isDismissed } from '../domain/dismiss';
import { focusOn } from './focus';

/** Wo der Hinweis in den Einstellungen steht. */
export const CLOUD_HOME_ID = 'wf-einstellungen-cloudhome';

/** Wie lange das Zeichen auf den Abschnitt wartet (Bilder des Browsers, etwa zwei Sekunden). */
const WAIT_FRAMES = 120;

function scrollWhenThere(id: string, frames = WAIT_FRAMES) {
  const element = document.getElementById(id);
  if (element) element.scrollIntoView({ block: 'start' });
  else if (frames > 0) requestAnimationFrame(() => scrollWhenThere(id, frames - 1));
}

/** Liegt die Kampagne in einer Cloud und ist der Hinweis nicht weggeklickt? Dann ihr Name. */
export function useCloudHome(): string | null {
  const data = useData();
  const service = cloudOf(useDb().store.location);
  if (!service || !isDesktopApp() || isDismissed(data, SUGGESTION.cloudHome)) return null;
  return CLOUD_NAMES[service];
}

/** `compact`: nur das Zeichen, die Worte im Titel (schmale Leiste). */
export function CloudHomeSign({ compact = false }: { compact?: boolean }) {
  const service = useCloudHome();
  const [, navigate] = useLocation();
  if (!service) return null;
  const sign = cloudHomeText(service);
  return (
    <button
      type="button"
      className="wf-machine wf-copysign"
      data-compact={compact ? '' : undefined}
      title={compact ? `${sign.label}\n${sign.text}` : sign.text}
      aria-label={compact ? sign.label : undefined}
      onClick={() => {
        // Der Hinweis steht unter „Sichern und Abgleich“ – nicht in der Gruppe, die sich zuerst öffnet.
        focusOn({ type: 'settings', section: 'sync' });
        navigate('/einstellungen');
        scrollWhenThere(CLOUD_HOME_ID);
      }}
    >
      <CloudAlert aria-hidden />
      {!compact && <span>{sign.label}</span>}
    </button>
  );
}
