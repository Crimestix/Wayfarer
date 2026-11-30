/**
 * Der Kampf als Reiter auf der Bühne des Spieltischs (Probe `docs/proben/kampf.html`): oben die
 * Runde mit „Zurück“ (nimmt den letzten Schritt zurück), wer dran ist und „Nächster Zug“; links die Reihe (`InitiativeRail`), in
 * der Mitte, wer dran ist (`TurnPanel`, mit den Hinweisen), unten die Schaden-Leiste
 * (`DamageDock`). Das Logbuch steht rechts im Fach „Kampf“ (`FightLog`).
 *
 * Gerechnet wird in `domain/fight.ts` und `kampf/model.ts`, geschrieben über `kampf/actions.ts`.
 * Ziele und Eingaben der Leiste sind Ansicht und leben nur hier.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import { ChevronLeft, ChevronRight, Clock, Flag, Map as MapIcon } from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import type { DamageType } from '../../domain/damage';
import {
  fightView,
  suggestedOutcome,
  unsyncedFightMinutes,
  type HpTarget,
} from '../../domain/fight';
import { lossPlan } from '../../domain/stock';
import { formatDuration } from '../../domain/time/calendar';
import { advanceAndReport } from '../../shell/dialogs';
import { Button, Checkbox, IconButton, toast } from '../../ui';
import { LootDialog } from '../beute/LootDialog';
import { FightDialog } from '../bestiarium/FightDialog';
import { encounterStoryId } from '../bestiarium/model';
import { lingeringConditions } from '../../domain/fightLinks';
import {
  finishFight,
  nextFightTurn,
  recordLingering,
  takeFightTime,
  undoFightStep,
} from './actions';
import { DamageDock } from './DamageDock';
import { InitiativeRail } from './InitiativeRail';
import { fightKey, isTyping, roundProgress, undoTitle } from './model';
import { report, say } from './report';
import { TurnPanel } from './TurnPanel';
import './kampf.css';

/** Was die Schaden-Leiste hält: Zahl, Art, kritisch. */
export interface DockState {
  amount: string;
  type: DamageType | null;
  crit: boolean;
}

export function FightStage({ fightId }: { fightId: string }) {
  const db = useDb();
  const data = useData();
  const [, navigate] = useLocation();
  const fight = data.fights[fightId];
  const view = useMemo(() => (fight ? fightView(data, fight) : null), [data, fight]);
  const [chosen, setTargets] = useState<HpTarget[]>([]);
  const [dock, setDock] = useState<DockState>({ amount: '', type: null, crit: false });
  const [ending, setEnding] = useState<'fight' | 'loot' | null>(null);
  const [takeTime, setTakeTime] = useState(true);
  /** Zustände ohne Ende, die beim Ende nicht festgehalten werden sollen (Vorgabe: alle festhalten). */
  const [dropKeys, setDropKeys] = useState<string[]>([]);

  // Ziele, deren Zeile es nicht mehr gibt, fallen weg.
  const targets = useMemo(
    () => chosen.filter((t) => fight?.combatants.some((c) => c.id === t.combatantId)),
    [chosen, fight],
  );

  const next = () => report(nextFightTurn(db, fightId));
  const undo = () => {
    const done = undoFightStep(db, fightId);
    if ('problem' in done) report(done);
    else say('Zurückgenommen', done.text);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const key = fightKey(event, isTyping(event.target));
      if (!key) return;
      event.preventDefault();
      if (key === 'next') next();
      else if (key === 'undo') undo();
      else setTargets([]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // Die Befehle lesen den Stand selbst – nur einmal anmelden.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fightId]);

  if (!fight || !view) return null;
  const encounter = data.encounters[fight.encounterId];
  const minutes = unsyncedFightMinutes(fight);
  const lastStep = undoTitle(fight);
  const progress = roundProgress(fight, view);

  const advance = (taken: number) => advanceAndReport(db, db.getSnapshot().state.now + taken);
  const take = () => {
    const taken = takeFightTime(db, fightId);
    if (taken > 0) advance(taken);
    return taken;
  };

  const lingering = ending === 'fight' && fight ? lingeringConditions(data, fight) : [];
  const finish = (undoLine: (() => void) | null, withTime = takeTime) => {
    // Angeboten sind sie nur im Fenster „Kampf beenden“ – ohne Fenster bleibt alles, wie es ist.
    const keep =
      fight && ending === 'fight'
        ? lingeringConditions(db.getSnapshot(), fight).filter((c) => !dropKeys.includes(c.key))
        : [];
    const kept = keep.length ? recordLingering(db, fightId, keep) : null;
    const done = finishFight(db, fightId, { takeTime: withTime, advance, undoLine });
    toast({
      slot: 'kampf',
      title: undoLine ? 'Kampf festgehalten' : 'Kampf beendet',
      body: [
        undoLine
          ? 'Die Zeile steht in der Chronik; das Logbuch liest man von dort.'
          : 'Das Logbuch bleibt.',
        kept?.count
          ? `${kept.count === 1 ? 'Ein Zustand bleibt' : `${kept.count} Zustände bleiben`} und steht in der Chronik.`
          : '',
        done.taken
          ? `${formatDuration(done.taken)} in die Weltzeit übernommen – „Rückgängig“ hier lässt den Kampf weiterlaufen, die Weltzeit nimmt ihre eigene Meldung zurück.`
          : '',
      ]
        .filter(Boolean)
        .join(' '),
      action: {
        label: 'Rückgängig',
        run: () =>
          db.batch(() => {
            done.undo();
            kept?.undo();
          }),
      },
    });
  };

  return (
    <div className="wf-kampf">
      <div className="wf-kampf-bar">
        <div className="wf-kampf-bar__round" aria-label={`Runde ${fight.round}`}>
          {fight.round > 0 ? fight.round : '–'}
          <small>Runde</small>
        </div>
        <Button
          size="sm"
          icon={<ChevronLeft aria-hidden />}
          disabled={!lastStep}
          title={
            lastStep
              ? `Nimmt den letzten Schritt zurück: ${lastStep} (Strg+Z)`
              : 'Noch nichts zum Zurücknehmen'
          }
          onClick={undo}
        >
          Zurück
        </Button>
        <div className="wf-kampf-bar__progress" aria-hidden>
          <i style={{ width: `${progress}%` }} />
        </div>
        <span
          className="wf-kampf-bar__who"
          title={view.current ? `dran: ${view.current.name}` : undefined}
        >
          {fight.round === 0 ? (
            'Initiative festlegen – tippen oder würfeln'
          ) : view.current ? (
            <>
              dran: <b>{view.current.name}</b>
              {view.next && view.next.key !== view.current.key && <> · danach {view.next.name}</>}
            </>
          ) : (
            'niemand ist dran'
          )}
        </span>
        {fight.board && (
          <Button
            size="sm"
            icon={<MapIcon aria-hidden />}
            onClick={() =>
              navigate(
                fight.board!.kind === 'dungeon'
                  ? `/dungeons/${fight.board!.id}`
                  : `/erkundung/${fight.board!.id}`,
              )
            }
          >
            Auf der Karte
          </Button>
        )}
        {minutes >= 1 && (
          // Nur ein Zeichen – der Name dessen, der dran ist, braucht den Platz.
          <IconButton
            size="sm"
            label={`Zeit übernehmen (${formatDuration(minutes)}) – stellt die Weltzeit um die Dauer des Kampfes vor (6 Sekunden je Runde); Termine und Uhren treten dabei ein.`}
            onClick={() => {
              const taken = take();
              if (taken) say('Zeit übernommen', `${formatDuration(taken)} in die Weltzeit.`);
            }}
          >
            <Clock aria-hidden />
          </IconButton>
        )}
        <Button
          size="sm"
          icon={<Flag aria-hidden />}
          title={
            encounter
              ? 'Den Kampf beenden – mit Ausgang, Verlusten und Beute in der Chronik'
              : 'Die Begegnung gibt es nicht mehr – der Kampf endet ohne Zeile, das Logbuch bleibt'
          }
          onClick={() => (encounter ? setEnding('fight') : finish(null, false))}
        >
          {encounter ? 'Kampf beenden …' : 'Kampf beenden'}
        </Button>
        <Button
          variant="primary"
          title={fight.round === 0 ? 'Runde 1 beginnt (N)' : 'Der nächste ist dran (N)'}
          onClick={next}
        >
          {fight.round === 0 ? 'Kampf beginnen' : 'Nächster Zug'}
          <ChevronRight aria-hidden />
        </Button>
      </div>

      <div className="wf-kampf-arena">
        <InitiativeRail fight={fight} view={view} targets={targets} onTargets={setTargets} />
        <TurnPanel
          fight={fight}
          view={view}
          onDamage={(fill) =>
            // Die Art des Wurfs gilt – ohne erkannte Art „ohne Art“, nie die des vorigen Schritts.
            setDock({ amount: String(fill.amount), type: fill.type, crit: fill.crit })
          }
        />
      </div>

      <DamageDock
        fight={fight}
        targets={targets}
        onTargets={setTargets}
        dock={dock}
        onDock={setDock}
      />

      {ending === 'fight' && encounter && (
        <FightDialog
          encounterId={encounter.id}
          name={encounter.name}
          outcome={suggestedOutcome(view)}
          losses={lossPlan(data, encounter).foeIds.length}
          fightId={fightId}
          onClose={() => setEnding(null)}
          onLoot={() => setEnding('loot')}
          onSaved={(undoLine) => finish(undoLine)}
        >
          {lingering.map((c) => (
            <Checkbox
              key={c.key}
              checked={!dropKeys.includes(c.key)}
              onChange={(on) =>
                setDropKeys((keys) => (on ? keys.filter((k) => k !== c.key) : [...keys, c.key]))
              }
            >
              {`${c.name} bleibt „${c.label}“ – als Zustand festhalten`}
            </Checkbox>
          ))}
          {minutes >= 1 && (
            <Checkbox checked={takeTime} onChange={setTakeTime}>
              {`Die Zeit des Kampfes übernehmen (${formatDuration(minutes)})`}
            </Checkbox>
          )}
          <Button
            size="sm"
            title="Ohne Zeile in der Chronik – das Logbuch bleibt"
            onClick={() => {
              setEnding(null);
              finish(null);
            }}
          >
            Ohne Zeile beenden
          </Button>
        </FightDialog>
      )}
      {ending === 'loot' && encounter && (
        <LootDialog
          give
          storyId={encounterStoryId(data, encounter.id)}
          placeId={encounter.placeId}
          preset={{ text: '', gold: null, toId: null, source: encounter.name }}
          onClose={() => setEnding(null)}
        />
      )}
    </div>
  );
}
