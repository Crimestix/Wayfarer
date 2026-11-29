/**
 * Das ruhige Zeichen in der Leiste links, wenn ein anderer Rechner denselben Kampagnenordner
 * geöffnet hat oder mit einer neueren Wayfarer-Version gearbeitet hat (`domain/cloudFolder.ts`,
 * Schritt C2). Kein Dialog, kein Rot – nur ein Hinweis; die Worte stehen in `machineSign`.
 */
import { Monitor } from 'lucide-react';
import { useFolderNews } from '../data/cloudFolder';
import { machineSign } from '../domain/cloudFolder';

export function MachineSign() {
  const sign = machineSign(useFolderNews(), new Date());
  if (!sign) return null;
  return (
    <div className="wf-machine" role="status" title={sign.detail}>
      <Monitor aria-hidden />
      <span>{sign.label}</span>
    </div>
  );
}
