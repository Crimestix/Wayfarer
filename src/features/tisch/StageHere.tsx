/**
 * Das Schild unten links über Hexkarte, Wegenetz und Fadenbrett: der Ort der Gruppe in drei Zeilen
 * (`hereSummary`). Ein Klick öffnet rechts das Fach „Hier“ – dort steht alles, ohne die Karte zu
 * verlassen. Über dem Ort selbst steht es nicht.
 */
import { useMemo } from 'react';
import { MapPin } from 'lucide-react';
import { useData } from '../../data/hooks';
import { hereSummary } from './stagePlan';
import { openFold } from './foldView';

export function StageHere() {
  const data = useData();
  const here = useMemo(() => hereSummary(data), [data]);
  if (!here) return null;
  return (
    <button
      type="button"
      className="wf-tisch-here"
      onClick={() => openFold('here')}
      title={`${here.name}: alles, was hier ist – rechts im Fach „Hier“`}
    >
      <span className="wf-tisch-here__name wf-clamp-1">
        <MapPin aria-hidden /> {here.name} – hier
      </span>
      {here.lines.map((line) => (
        <span key={line} className="wf-tisch-here__line wf-clamp-1">
          {line}
        </span>
      ))}
    </button>
  );
}
