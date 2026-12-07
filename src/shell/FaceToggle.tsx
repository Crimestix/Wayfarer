/**
 * Der große Umschalter „Vorbereiten | Leiten“ (`face.ts`) – oben in beiden Gesichtern an
 * derselben Stelle. Beim Wechsel nach Vorbereiten bleibt die offene Seite, wenn es dort eine gibt.
 */
import { useLocation } from 'wouter';
import { useData } from '../data/hooks';
import { prepRouteOf } from '../features/vorbereiten/model';
import { FACE_HINT, FACE_LABEL, setFace, useFace, type Face } from './face';

const FACES: readonly Face[] = ['prep', 'lead'];

export function FaceToggle() {
  const data = useData();
  const face = useFace();
  const [location, navigate] = useLocation();
  const choose = (next: Face) => {
    if (next === face) return;
    setFace(next);
    if (next === 'prep') navigate(prepRouteOf(location, data), { replace: true });
  };
  return (
    <div className="wf-btn-group wf-face" role="group" aria-label="Vorbereiten oder Leiten">
      {FACES.map((entry) => (
        <button
          key={entry}
          type="button"
          className="wf-btn wf-face__btn"
          aria-pressed={entry === face}
          title={FACE_HINT[entry]}
          onClick={() => choose(entry)}
        >
          {FACE_LABEL[entry]}
        </button>
      ))}
    </div>
  );
}
