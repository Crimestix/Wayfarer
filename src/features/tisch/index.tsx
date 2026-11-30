/**
 * Spieltisch: „Hier und jetzt“. In der Mitte die Bühne (`Stage`) – Ort oder Reise, Hexkarte,
 * Wegenetz, Fadenbrett, Dungeon als Reiter auf einer großen Fläche. Rechts die Spalte
 * (`TableSide`): oben die Mitschrift, darunter Fächer, von denen eines offen ist. Die Gefährten
 * stehen als flache Reihe unten an der Bühne (`CompanionStrip`).
 */
import { Stage } from './Stage';
import { TableSide } from './TableSide';
import './tisch.css';

export default function TischPage() {
  return (
    <div className="wf-tisch">
      <Stage />
      <TableSide />
    </div>
  );
}
