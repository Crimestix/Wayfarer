/**
 * Das Schild unten links über Hexkarte, Wegenetz und Fadenbrett: der Ort der Gruppe in drei Zeilen
 * (`hereSummary`). Ein Klick führt zurück zum Reiter „Ort“ – dort steht alles. Über dem Ort selbst
 * steht es nicht.
 */
import { useMemo } from 'react';
import { MapPin } from 'lucide-react';
import { useData } from '../../data/hooks';
import { hereSummary } from './stagePlan';
import { chooseStage } from './stageView';

export function StageHere() {
  const data = useData();
  const here = useMemo(() => hereSummary(data), [data]);
  if (!here) return null;
  return (
    <button
      type="button"
      className="wf-tisch-here"
      onClick={() => chooseStage('place')}
      title={`${here.name}: alles, was hier ist – Wer hier ist, Wege, Szenen`}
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
