/**
 * Das Logbuch eines Kampfes zum Nachlesen – von seiner Zeile in der Chronik aus
 * (`entry.fight.fightId`, `openFightLog`). Von oben nach unten, wie es geschah; zurückgenommene
 * Schritte durchgestrichen. Nur lesen.
 */
import { useData } from '../../data/hooks';
import { LOG_LIMIT } from '../../domain/fight';
import { formatDate } from '../../domain/time/calendar';
import { Button, Dialog, cx } from '../../ui';
import { logLines } from './model';
import './kampf.css';

export function FightLogDialog({ fightId, onClose }: { fightId: string; onClose: () => void }) {
  const data = useData();
  const fight = data.fights[fightId];
  const encounter = fight ? data.encounters[fight.encounterId] : undefined;
  const lines = fight ? [...logLines(fight, LOG_LIMIT)].reverse() : [];
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Logbuch: ${encounter?.name ?? 'Kampf'}`}
      footer={<Button onClick={onClose}>Schließen</Button>}
    >
      {!fight ? (
        <p className="wf-kampf-none">Dieser Kampf ist nicht mehr gespeichert.</p>
      ) : (
        <>
          <p className="wf-kampf-none">
            {formatDate(data.campaign.calendar, fight.startedAt)}
            {fight.round > 0 && ` · ${fight.round} ${fight.round === 1 ? 'Runde' : 'Runden'}`}
            {fight.status === 'running' && ' · läuft noch'}
          </p>
          {lines.length === 0 && <p className="wf-kampf-none">Im Logbuch steht nichts.</p>}
          <ol className="wf-kampf-log__list">
            {lines.map((line) => (
              <li
                key={line.id}
                className={cx(
                  'wf-kampf-log__line',
                  line.undone && 'is-undone',
                  line.kind === 'turn' && 'is-turn',
                )}
                title={line.undone ? 'Zurückgenommen' : undefined}
              >
                <small>{line.round}</small>
                {line.text}
              </li>
            ))}
          </ol>
        </>
      )}
    </Dialog>
  );
}
