/**
 * Kampf und Dungeon greifen ineinander (`docs/KAMPF.md`, K3): Auf dem Brett beginnt „Kampf am
 * Tisch“ einen Kampf aus den Figuren (`beginDungeonFight`); danach führt der Kampf – wer dort dran
 * ist, zieht auf dem Brett, „Zug beenden“ ist der nächste Zug des Kampfes (`nextFightTurn`), und
 * Trefferpunkte stehen auf beiden Seiten gleich (`followBoard`). Im Probelauf gibt es keinen.
 */
import { useLocation } from 'wouter';
import { Flame } from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import { fightOnBoard } from '../../domain/fightLinks';
import type { Fight } from '../../domain/schema';
import { Button } from '../../ui';
import { chooseStage } from '../tisch/stageView';
import { nextFightTurn } from './actions';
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
