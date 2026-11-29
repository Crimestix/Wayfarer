/**
 * Spieltisch: „Hier und jetzt“. In der Mitte die Bühne (`Stage`) – Ort oder Reise, Hexkarte,
 * Wegenetz, Fadenbrett, Dungeon als Reiter auf einer großen Fläche. Rechts die Mitschrift, die
 * Geschichten im Spiel und was sonst noch ansteht. Die Gefährten stehen als Marken im Kopf
 * (`TableBar`).
 */
import { AgendaPanel } from './Agenda';
import { JournalPanel } from './Journal';
import { PlayPanel } from './PlayPanel';
import { Stage } from './Stage';
import './tisch.css';

export default function TischPage() {
  return (
    <div className="wf-tisch">
      <Stage />
      <div className="wf-tisch__side">
        <JournalPanel />
        <PlayPanel />
        <AgendaPanel />
      </div>
    </div>
  );
}
