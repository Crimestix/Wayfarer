/**
 * Ein Kampf beginnt – von überall derselbe Weg (Begegnung, Abend-Blatt, Geschichte, Halt
 * unterwegs, Hexkarte, Dungeon, „/kampf …“ in der Mitschrift): Läuft am Spieltisch schon ein
 * anderer, fragt Wayfarer einmal (er endet ohne Zeile, das Logbuch bleibt); danach steht die Bühne
 * auf „Kampf“, und es geht zum Spieltisch, wenn man nicht schon dort ist.
 */
import { useLocation } from 'wouter';
import { Flame, Swords } from 'lucide-react';
import type { CampaignDb } from '../../data/db';
import { useData, useDb } from '../../data/hooks';
import { fightLine } from '../../domain/fightLinks';
import type { Fight } from '../../domain/schema';
import { Button, IconButton, confirmDialog, toast } from '../../ui';
import { chooseStage } from '../tisch/stageView';
import { beginDungeonFight, beginFight, endFight, fightFromLine } from './actions';

/**
 * Fragt, ob ein anderer laufender Kampf enden darf (`keep`: die Begegnung bzw. das Brett, dessen
 * Kampf bleiben darf). true = es darf weitergehen.
 */
export async function endOtherFight(
  db: CampaignDb,
  keep: { encounterId?: string; dungeonId?: string } = {},
): Promise<boolean> {
  const data = db.getSnapshot();
  const other = Object.values(data.fights).find(
    (fight) =>
      fight.status === 'running' &&
      fight.encounterId !== keep.encounterId &&
      !(keep.dungeonId && fight.board?.kind === 'dungeon' && fight.board.id === keep.dungeonId),
  );
  if (!other) return true;
  const name = data.encounters[other.encounterId]?.name ?? 'eine andere Begegnung';
  const ok = await confirmDialog({
    title: `Am Spieltisch läuft noch der Kampf „${name}“`,
    body: 'Er wird beendet (ohne Zeile in der Chronik, das Logbuch bleibt), und der neue beginnt. Festhalten lässt er sich vorher am Spieltisch über „Kampf beenden …“.',
    confirmLabel: 'Beenden und neu beginnen',
  });
  if (ok) endFight(db, other.id);
  return ok;
}

export interface StartFight {
  /** Ein Kampf aus einer Begegnung. */
  encounter: (encounterId: string) => Promise<Fight | null>;
  /** Ein Kampf auf dem Brett eines Dungeons; `stay`: auf der Seite bleiben. */
  dungeon: (dungeonId: string, stay?: boolean) => Promise<Fight | null>;
  /** „/kampf 3 Duergar“ – null, wenn die Zeile keinen Kampf nennt. */
  line: (text: string) => Promise<Fight | 'none' | null>;
}

export function useStartFight(): StartFight {
  const db = useDb();
  const [location, navigate] = useLocation();
  const toTable = () => {
    chooseStage('fight');
    if (location !== '/') navigate('/');
  };
  const problem = (body: string) => toast({ title: 'Kein Kampf', body, tone: 'danger' });
  return {
    encounter: async (encounterId) => {
      if (!(await endOtherFight(db, { encounterId }))) return null;
      const fight = beginFight(db, encounterId);
      if ('problem' in fight) {
        problem(fight.problem);
        return null;
      }
      toTable();
      return fight;
    },
    dungeon: async (dungeonId, stay = false) => {
      if (!(await endOtherFight(db, { dungeonId }))) return null;
      const done = beginDungeonFight(db, dungeonId);
      if ('problem' in done) {
        problem(done.problem);
        return null;
      }
      chooseStage('fight');
      if (!stay) toTable();
      toast({
        slot: 'kampf',
        title: 'Kampf beginnt',
        body: 'Die Figuren stehen in der Reihe am Spieltisch; das Brett folgt dem Kampf – wer dort dran ist, zieht hier.',
        action: { label: 'Rückgängig', run: done.undo },
      });
      return done.fight;
    },
    line: async (text) => {
      if (!fightLineOk(text)) return 'none';
      if (!(await endOtherFight(db))) return null;
      const done = fightFromLine(db, text);
      if (!done) return 'none';
      if ('problem' in done) {
        problem(done.problem);
        return null;
      }
      toTable();
      toast({
        slot: 'kampf',
        title: 'Kampf beginnt',
        body: done.created.length
          ? `Neu im Bestiarium, noch ohne Werte: ${done.created.join(', ')} – Trefferpunkte lassen sich im Kampf führen.`
          : 'Die Begegnung steht am Ort der Gruppe.',
        action: { label: 'Rückgängig', run: done.undo },
      });
      return done.fight;
    },
  };
}

/** Nennt die Zeile einen Kampf („3 Duergar“)? Ohne Anzahl bleibt sie ein Satz für die Chronik. */
const fightLineOk = (text: string) => fightLine(text) !== null;

/** „Kampf beginnen“ an einer Begegnung – als Knopf; läuft ihr Kampf schon, führt er dorthin. */
export function StartFightButton({
  encounterId,
  size = 'sm',
  label = 'Kampf beginnen',
}: {
  encounterId: string;
  size?: 'sm';
  label?: string;
}) {
  const data = useData();
  const start = useStartFight();
  const running = Object.values(data.fights).some(
    (fight) => fight.status === 'running' && fight.encounterId === encounterId,
  );
  return (
    <Button
      size={size}
      icon={<Swords aria-hidden />}
      title={
        running
          ? 'Der Kampf läuft am Spieltisch – dorthin'
          : 'Am Spieltisch: Initiative, Züge, Schaden und Logbuch'
      }
      onClick={() => void start.encounter(encounterId)}
    >
      {running ? 'Zum Kampf' : label}
    </Button>
  );
}

/** Dasselbe als leiser Verweis in einer Zeile (Spieltisch, Fächer). */
export function StartFightLink({
  encounterId,
  className,
}: {
  encounterId: string;
  className: string;
}) {
  const data = useData();
  const start = useStartFight();
  const running = Object.values(data.fights).some(
    (fight) => fight.status === 'running' && fight.encounterId === encounterId,
  );
  return (
    <button
      type="button"
      className={className}
      title="Am Spieltisch: Initiative, Züge, Schaden und Logbuch"
      onClick={() => void start.encounter(encounterId)}
    >
      {running ? 'zum Kampf' : 'Kampf beginnen'}
    </button>
  );
}

/** Dasselbe als Zeichen (Abend-Blatt, Blatt der Geschichte). */
export function StartFightIcon({ encounterId, name }: { encounterId: string; name: string }) {
  const start = useStartFight();
  return (
    <IconButton
      label={`Kampf „${name}“ am Spieltisch beginnen`}
      size="sm"
      variant="ghost"
      onClick={() => void start.encounter(encounterId)}
    >
      <Flame />
    </IconButton>
  );
}
