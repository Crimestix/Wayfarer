/**
 * Im Kopf des Ortes am Spieltisch: „Hexkarte“ schaltet die Bühne auf die Hexkarte, das Feld des
 * Ortes (oder des nächsten Ortes darüber, der auf einer Hexkarte steht – `tableHexSpot`) ist dort
 * gewählt; „Dungeon“ schaltet auf den Reiter des Dungeons, wenn er am Tisch läuft, sonst öffnet es
 * den Dungeon, der zum Ort gehört (`tableDungeons`; bei mehreren eine kleine Wahl). Beides steht
 * nur da, wenn es das gibt. Gewöhnliche Knöpfe – der Messingknopf der Ansicht ist ein anderer.
 */
import { useMemo, useRef, useState } from 'react';
import { Castle, Hexagon } from 'lucide-react';
import { useLocation } from 'wouter';
import { useData } from '../../data/hooks';
import { hexSpotLine, tableDungeons, tableHexSpot } from '../../domain/hexSpots';
import { dungeonOnStage } from './stagePlan';
import { chooseStage, showHexOnStage } from './stageView';
import { Button, MenuItem, Popover } from '../../ui';
import { useTools } from '../../shell/tools';

export function PlaceJumps({ placeId }: { placeId: string }) {
  const data = useData();
  const [, navigate] = useLocation();
  // Hexkarte und Dungeon stehen nur mit ihrem Werkzeug da (`shell/tools.ts`).
  const tools = useTools();
  const hex = useMemo(
    () => (tools.has('hexkarten') ? tableHexSpot(data, placeId) : null),
    [data, placeId, tools],
  );
  const dungeons = useMemo(
    () => (tools.has('dungeons') ? tableDungeons(data, placeId) : []),
    [data, placeId, tools],
  );
  const [choosing, setChoosing] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);

  const openDungeon = (id: string) => {
    setChoosing(false);
    // Läuft er am Tisch, steht er als Reiter auf der Bühne.
    if (dungeonOnStage(data, id)) chooseStage('dungeon');
    else navigate(`/dungeons/${id}`);
  };
  const above = hex && !hex.own ? data.entities[hex.placeId]?.name : null;

  return (
    <>
      {hex && (
        <Button
          size="sm"
          icon={<Hexagon />}
          onClick={showHexOnStage}
          title={
            above
              ? `Die Hexkarte auf der Bühne zeigen – gewählt ist ${above}: ${hexSpotLine(hex.spot)}`
              : `Die Hexkarte auf der Bühne zeigen – das Feld dieses Ortes ist gewählt: ${hexSpotLine(hex.spot)}`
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
