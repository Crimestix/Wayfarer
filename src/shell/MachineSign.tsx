/**
 * Das ruhige Zeichen in der Leiste links, wenn ein anderer Rechner denselben Kampagnenordner
 * geöffnet hat oder mit einer neueren Wayfarer-Version gearbeitet hat (`domain/cloudFolder.ts`,
 * Schritt C2). Kein Dialog, kein Rot – nur ein Hinweis; die Worte stehen in `machineSign`.
 */
import { Monitor } from 'lucide-react';
import { useFolderNews } from '../data/cloudFolder';
import { machineSign } from '../domain/cloudFolder';

/** `compact`: nur das Zeichen, die Worte im Titel (schmale Leiste). */
export function MachineSign({ compact = false }: { compact?: boolean }) {
  const sign = machineSign(useFolderNews(), new Date());
  if (!sign) return null;
  return (
    <div
      className="wf-machine"
      role="status"
      data-compact={compact ? '' : undefined}
      title={compact ? `${sign.label}\n${sign.detail}` : sign.detail}
      aria-label={compact ? sign.label : undefined}
    >
      <Monitor aria-hidden />
      {!compact && <span>{sign.label}</span>}
    </div>
  );
}
