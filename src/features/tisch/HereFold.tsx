/**
 * Das Fach „Hier“ der rechten Spalte: wer am Ort der Gruppe ist (`CastList`, ein Klick öffnet den
 * Kurzblick über der Bühne), was hier passieren kann, was vom Fadenbrett hier liegt und die Wege
 * von hier. Steht der Ort schon groß auf der Bühne, sagt das Fach nur das – nie doppelt.
 */
import { MapPin } from 'lucide-react';
import { useData } from '../../data/hooks';
import { openMoveParty } from '../../shell/commands';
import { Button } from '../../ui';
import { BoardHere } from './BoardHere';
import { CastList } from './CastList';
import { ScenesHere } from './ScenesHere';
import { chooseStage } from './stageView';
import { WayRow } from './WayRow';

export function HereFold({ placeOnStage, journey }: { placeOnStage: boolean; journey: boolean }) {
  const data = useData();
  const placeId =
    data.state.placeId && data.entities[data.state.placeId] ? data.state.placeId : null;
  if (placeOnStage)
    return (
      <p className="wf-tisch-hint wf-tisch-fold__note">
        Der Ort steht groß auf der Bühne – dort steht alles, was hier ist.
      </p>
    );
  if (!placeId)
    return journey ? (
      <p className="wf-tisch-hint wf-tisch-fold__note">
        Die Gruppe ist unterwegs. Was am Weg liegt, steht auf der Bühne unter{' '}
        <button type="button" className="wf-tisch-fold__link" onClick={() => chooseStage('place')}>
          Unterwegs
        </button>
        .
      </p>
    ) : (
      <div className="wf-tisch-fold__note">
        <p className="wf-tisch-hint">Die Gruppe ist an keinem Ort.</p>
        <Button size="sm" icon={<MapPin />} onClick={() => openMoveParty()}>
          Ort der Gruppe festlegen
        </Button>
      </div>
    );
  return (
    <div className="wf-tisch-herefold">
      <CastList placeId={placeId} />
      <ScenesHere />
      <BoardHere placeId={placeId} />
      <WayRow placeId={placeId} />
    </div>
  );
}
