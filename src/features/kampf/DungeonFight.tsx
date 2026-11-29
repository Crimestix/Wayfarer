/**
 * Kampf und Dungeon greifen ineinander (`docs/KAMPF.md`, K3): Auf dem Brett beginnt „Kampf am
 * Tisch“ einen Kampf aus den Figuren (`beginDungeonFight`); danach führt der Kampf – wer dort dran
 * ist, zieht auf dem Brett, „Zug beenden“ ist der nächste Zug des Kampfes (`nextFightTurn`), und
 * Trefferpunkte stehen auf beiden Seiten gleich (`followBoard`). Im Probelauf gibt es keinen.
 */
import { useLocation } from 'wouter';
import { Flame } from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import { boardFoesLeft, fightOnBoard } from '../../domain/fightLinks';
import type { Fight } from '../../domain/schema';
import { Button } from '../../ui';
import { chooseStage } from '../tisch/stageView';
import { addBoardFoes, nextFightTurn } from './actions';
import { report } from './report';
import { useStartFight } from './useStartFight';

/** Der laufende Kampf auf dem Brett dieses Dungeons. */
export function useBoardFight(dungeonId: string): Fight | null {
  const data = useData();
  return fightOnBoard(data, 'dungeon', dungeonId);
}

/** „Kampf am Tisch“ – läuft er schon, „Zum Kampf“. */
export function DungeonFightButton({ dungeonId, trial }: { dungeonId: string; trial: boolean }) {
  const fight = useBoardFight(dungeonId);
  const start = useStartFight();
  const [, navigate] = useLocation();
  if (trial) return null;
  return (
    <Button
      size="sm"
      icon={<Flame aria-hidden />}
      title={
        fight
          ? 'Der Kampf läuft am Spieltisch – dort Schaden, Zustände und Logbuch'
          : 'Ein Kampf aus den Figuren auf dem Brett: Initiative, Trefferpunkte und Logbuch am Spieltisch; das Brett folgt ihm'
      }
      onClick={() => {
        if (fight) {
          chooseStage('fight');
          navigate('/');
        } else void start.dungeon(dungeonId, true);
      }}
    >
      {fight ? 'Zum Kampf' : 'Kampf am Tisch'}
    </Button>
  );
}

/** „Zug beenden“ auf dem Brett, solange der Kampf führt: der nächste Zug des Kampfes. */
export function DungeonFightTurn({ fight }: { fight: Fight }) {
  const db = useDb();
  return (
    <Button
      size="sm"
      variant="primary"
      title="Der nächste ist im Kampf dran – und zieht hier auf dem Brett"
      onClick={() => report(nextFightTurn(db, fight.id))}
    >
      {fight.round === 0 ? 'Kampf beginnen' : 'Zug beenden'}
    </Button>
  );
}

/**
 * Gegner auf dem Brett, die nicht in der Reihe stehen (schlafend, nicht bemerkt, fern) – auf einen
 * Klick dazu, mit ihrer Figur. Nur ein Angebot; ohne solche steht nichts da.
 */
export function BoardFoesLeft({ fight }: { fight: Fight }) {
  const db = useDb();
  const data = useData();
  const dungeon = fight.board?.kind === 'dungeon' ? data.dungeons[fight.board.id] : undefined;
  const left = dungeon ? boardFoesLeft(dungeon, fight) : [];
  if (!left.length) return null;
  const names = left.map((t) => t.name.trim() || 'Gegner');
  return (
    <Button
      size="sm"
      variant="ghost"
      title={`Nicht in der Reihe: ${names.join(', ')}`}
      onClick={() =>
        report(
          addBoardFoes(
            db,
            fight.id,
            left.map((t) => t.id),
          ),
        )
      }
    >
      {left.length === 1 ? `${names[0]} dazu` : `${left.length} weitere Gegner dazu`}
    </Button>
  );
}
