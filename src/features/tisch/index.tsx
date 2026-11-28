/**
 * Spieltisch: „Hier und jetzt“. Links der Ort der Gruppe – wer hier ist, wohin es geht. In der
 * Mitte die Geschichten, die gerade im Spiel sind, mit allem, was an ihnen hängt. Rechts die
 * Mitschrift und was sonst noch ansteht; unten die Gefährten.
 */
import { useEffect } from 'react';
import { Link } from 'wouter';
import { ArrowRight, X } from 'lucide-react';
import { useData } from '../../data/hooks';
import { dismissResume, resumeLine, useResumeOffer } from '../../shell/resume';
import { IconButton } from '../../ui';
import { AgendaPanel } from './Agenda';
import { CompanionStrip } from './Companions';
import { JournalPanel } from './Journal';
import { partyPlace } from './model';
import { NoPlace, PlacePanel } from './PlacePanel';
import { closePeek, usePeek } from './peek';
import { PeekPanel } from './PeekPanel';
import { PlayPanel } from './PlayPanel';
import { journeyUnderway } from '../../domain/journey';
import { TravelPanel } from '../reise/TravelPanel';
import './tisch.css';

export default function TischPage() {
  const data = useData();
  const place = partyPlace(data);
  // Solange die Gruppe reist, steht links die Reise statt eines Ortes.
  const journey = journeyUnderway(data);
  // Der Kurzblick steht in der Mitte, solange er offen ist; wer den Spieltisch verlässt, schließt ihn.
  const peek = usePeek();
  useEffect(() => closePeek, []);
  return (
    <div className="wf-tisch">
      <div className="wf-tisch__place">
        {journey ? (
          <TravelPanel journey={journey} />
        ) : place ? (
          <PlacePanel key={place.id} place={place} />
        ) : (
          <NoPlace />
        )}
      </div>
      <div className="wf-tisch__play">
        <ResumeLine />
        {peek.id ? <PeekPanel /> : <PlayPanel />}
      </div>
      <div className="wf-tisch__side">
        <JournalPanel />
        <AgendaPanel />
      </div>
      <CompanionStrip />
    </div>
  );
}

/** Nach dem Start: eine ruhige Zeile zurück dorthin, wo zuletzt gearbeitet wurde. */
function ResumeLine() {
  const data = useData();
  const line = resumeLine(data, useResumeOffer());
  if (!line) return null;
  return (
    <div className="wf-tisch-resume">
      <Link href={line.href} className="wf-tisch-resume__go" onClick={dismissResume}>
        Weiterarbeiten: {line.label} <ArrowRight aria-hidden />
      </Link>
      <IconButton label="Ausblenden" variant="ghost" onClick={dismissResume}>
        <X aria-hidden />
      </IconButton>
    </div>
  );
}
