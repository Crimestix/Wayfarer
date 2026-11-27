/**
 * Im Kopf des Ortes am Spieltisch: „Hexkarte“ springt zum Feld des Ortes (oder des nächsten Ortes
 * darüber, der auf einer Hexkarte steht – `tableHexSpot`), „Dungeon“ öffnet den Dungeon, der zum
 * Ort gehört (`tableDungeons`; bei mehreren eine kleine Wahl). Beides steht nur da, wenn es das
 * gibt. Gewöhnliche Knöpfe – der Messingknopf der Ansicht ist ein anderer.
 */
import { useMemo, useRef, useState } from 'react';
import { Castle, Hexagon } from 'lucide-react';
import { useLocation } from 'wouter';
import { useData } from '../../data/hooks';
import { hexSpotLine, tableDungeons, tableHexSpot } from '../../domain/hexSpots';
import { focusOn } from '../../shell/focus';
import { Button, MenuItem, Popover } from '../../ui';

export function PlaceJumps({ placeId }: { placeId: string }) {
  const data = useData();
  const [, navigate] = useLocation();
  const hex = useMemo(() => tableHexSpot(data, placeId), [data, placeId]);
  const dungeons = useMemo(() => tableDungeons(data, placeId), [data, placeId]);
  const [choosing, setChoosing] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);

  const openDungeon = (id: string) => {
    setChoosing(false);
    navigate(`/dungeons/${id}`);
  };
  const above = hex && !hex.own ? data.entities[hex.placeId]?.name : null;

  return (
    <>
      {hex && (
        <Button
          size="sm"
          icon={<Hexagon />}
          onClick={() => {
            focusOn({ type: 'hex', areaId: hex.spot.areaId, ...hex.spot.at });
            navigate(`/erkundung/${hex.spot.areaId}`);
          }}
          title={
            above
              ? `Die Hexkarte öffnen – gewählt ist ${above}: ${hexSpotLine(hex.spot)}`
              : `Die Hexkarte öffnen – das Feld dieses Ortes ist gewählt: ${hexSpotLine(hex.spot)}`
          }
          aria-label="Hexkarte"
        >
          <span className="wf-tisch-hero__label">Hexkarte</span>
        </Button>
      )}
      {dungeons.length > 0 && (
        <Button
          ref={anchor}
          size="sm"
          icon={<Castle />}
          aria-expanded={dungeons.length > 1 ? choosing : undefined}
          onClick={() =>
            dungeons.length === 1 ? openDungeon(dungeons[0]!.id) : setChoosing((on) => !on)
          }
          title={
            dungeons.length === 1
              ? `Den Dungeon „${dungeons[0]!.name}“ öffnen`
              : `${dungeons.length} Dungeons gehören zu diesem Ort – einen wählen`
          }
          aria-label="Dungeon"
        >
          <span className="wf-tisch-hero__label">Dungeon</span>
        </Button>
      )}
      {dungeons.length > 1 && (
        <Popover
          open={choosing}
          onClose={() => setChoosing(false)}
          anchor={anchor}
          align="right"
          width={260}
        >
          {dungeons.map((dungeon) => (
            <MenuItem key={dungeon.id} icon={<Castle />} onClick={() => openDungeon(dungeon.id)}>
              {dungeon.name}
            </MenuItem>
          ))}
        </Popover>
      )}
    </>
  );
}
