/**
 * „Auf der Hexkarte“ auf der Seite eines Ortes: auf welchen Feldern er steht, wo er als Gegend
 * Felder hat und welcher Dungeon er ist – je mit Sprung dorthin. Gespeichert ist nur, was am Feld
 * steht (`hex.placeId`, `hex.regionId`) und am Dungeon (`dungeon.placeId`); gelesen über
 * `hexSpotsOf` und `dungeonsOfPlace`. Ohne beides steht hier nichts.
 */
import { Hexagon } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { useData } from '../../data/hooks';
import { Button } from '../../ui';
import { dungeonsOfPlace, hexSpotLine, hexSpotsOf } from '../../domain/hexSpots';
import type { Place } from '../../domain/schema';
import { focusOn } from '../../shell/focus';
import { Section } from './parts';
import { useTool } from '../../shell/tools';

/** Felder nur mit „Hexkarten“, Dungeons nur mit „Dungeons“ (`shell/tools.ts`). */
export function OnHexMaps({ place }: { place: Place }) {
  const data = useData();
  const [, navigate] = useLocation();
  const hexOn = useTool('hexkarten');
  const dungeonsOn = useTool('dungeons');
  const spots = hexOn ? hexSpotsOf(data, place.id) : [];
  const dungeons = dungeonsOn ? dungeonsOfPlace(data, place.id) : [];
  if (!spots.length && !dungeons.length) return null;
  return (
    <Section
      title={spots.length ? 'Auf der Hexkarte' : 'Als Dungeon'}
      count={spots.length + dungeons.length}
    >
      <ul className="wf-welt-schemes">
        {spots.map((spot) => (
          <li key={`${spot.areaId},${spot.as},${spot.at.q},${spot.at.r},${spot.at.level}`}>
            <Button
              size="sm"
              variant="ghost"
              icon={<Hexagon aria-hidden />}
              title="Öffnet die Hexkarte – das Feld ist gewählt"
              onClick={() => {
                focusOn({ type: 'hex', areaId: spot.areaId, ...spot.at });
                navigate(`/erkundung/${spot.areaId}`);
              }}
            >
              {hexSpotLine(spot)}
            </Button>
          </li>
        ))}
        {dungeons.map((dungeon) => (
          <li key={dungeon.id}>
            <Link href={`/dungeons/${dungeon.id}`} className="wf-welt-scheme__title">
              Dungeon: {dungeon.name} öffnen
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
