/**
 * „Kampf festhalten“: der Ausgang (vorgewählt aus den Trefferpunkten, frei änderbar) und, wenn es
 * welche gibt, die Verluste im Bestand gleich mit. Danach lässt sich die Beute ausgeben. Genutzt
 * von der Seite der Begegnung und vom Kampf am Spieltisch (`fightId`: die Zeile führt zum Logbuch).
 */
import { useState, type ReactNode } from 'react';
import { Coins } from 'lucide-react';
import { useDb } from '../../data/hooks';
import { FIGHT_OUTCOME_LABEL } from '../../domain/chronicleKinds';
import { FIGHT_OUTCOMES, type FightOutcome } from '../../domain/schema';
import { Button, Checkbox, Dialog, Field, Select, toast } from '../../ui';
import { recordFight } from './encounterActions';

export function FightDialog({
  encounterId,
  name,
  outcome: suggested,
  losses,
  fightId = null,
  onClose,
  onLoot,
  onSaved,
  children,
}: {
  encounterId: string;
  name: string;
  outcome: FightOutcome;
  /** Wie viele Besiegte aus einem Bestand noch nicht verbucht sind. */
  losses: number;
  /** Der Kampf, aus dem die Zeile kommt. */
  fightId?: string | null;
  onClose: () => void;
  onLoot: () => void;
  /** Nach dem Festhalten – mit dem Rückgängig der Zeile. */
  onSaved?: (undo: () => void) => void;
  /** Weitere Angaben unter dem Ausgang (etwa die Zeit des Kampfes). */
  children?: ReactNode;
}) {
  const db = useDb();
  const [outcome, setOutcome] = useState<FightOutcome>(suggested);
  const [book, setBook] = useState(losses > 0);
  const save = () => {
    const done = recordFight(db, encounterId, { outcome, book: book && losses > 0, fightId });
    if ('problem' in done) {
      toast({ title: 'Nicht festgehalten', body: done.problem, tone: 'danger' });
      return;
    }
    onClose();
    if (onSaved) {
      onSaved(done.undo);
      return;
    }
    toast({
      title: 'Kampf festgehalten',
      body: done.booked
        ? `Steht in der Chronik. ${done.booked === 1 ? 'Ein Verlust' : `${done.booked} Verluste`} im Bestand verbucht.`
        : 'Steht in der Chronik.',
      action: { label: 'Rückgängig', run: done.undo },
    });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Kampf festhalten: ${name}`}
      width={480}
      footer={
        <>
          <Button
            icon={<Coins aria-hidden />}
            style={{ marginRight: 'auto' }}
            title="Ohne Kampfzeile gleich die Beute ausgeben"
            onClick={onLoot}
          >
            Nur Beute
          </Button>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" onClick={save}>
            Festhalten
          </Button>
        </>
      }
    >
      <div className="wf-col" style={{ gap: 'var(--s-4)' }}>
        <Field label="Wie ging es aus">
          <Select
            value={outcome}
            aria-label="Wie ging es aus"
            onChange={(event) => setOutcome(event.target.value as FightOutcome)}
          >
            {FIGHT_OUTCOMES.map((entry) => (
              <option key={entry} value={entry}>
                {FIGHT_OUTCOME_LABEL[entry]}
              </option>
            ))}
          </Select>
        </Field>
        {losses > 0 && (
          <Checkbox checked={book} onChange={setBook}>
            {losses === 1
              ? 'Den Verlust im Bestand verbuchen'
              : `Die ${losses} Verluste im Bestand verbuchen`}
          </Checkbox>
        )}
        {children}
        <p className="wf-mute">
          Die Zeile steht danach in der Chronik, am Ort der Begegnung. Löschst du sie später,
          bleiben verbuchte Verluste stehen.
        </p>
      </div>
    </Dialog>
  );
}
