/**
 * Unten die Schaden-Leiste: Zahl, Schadensart, die Ziele (in der Reihe gewählt; je Ziel ½ oder ×2,
 * die Abwehr aus dem Werteblock steht daneben und gilt von selbst), Kritisch, dann „Schaden“
 * (Eingabetaste), „Heilen“ (Umschalt+Eingabe), „Temporäre TP“ und „Zustand …“ mit Dauer.
 */
import { useState } from 'react';
import { X } from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import type { DamageType } from '../../domain/damage';
import { CONDITION_SUGGESTIONS, combatantById, type HpTarget } from '../../domain/fight';
import type { Fight } from '../../domain/schema';
import { Button, Dialog, Field, Input, Select, useHoldDraft } from '../../ui';
import { applyDamageTo, giveTempHp, healTo, holdHpsHere, setFightConditions } from './actions';
import type { DockState } from './FightStage';
import {
  cycleFactor,
  DAMAGE_CHOICES,
  durationOf,
  forceTargets,
  heldAfter,
  parseAmount,
  setFactor,
  targetChips,
  untrackedHeads,
  headsStill,
  lastStepId,
  rowsByInitiative,
  type DurationChoice,
  type UntrackedHead,
} from './model';
import { report } from './report';
import { gated } from '../../shell/ToolOff';

const FACTOR_WORD = { 0.5: '½', 1: 'voll', 2: '×2' } as const;

function DamageDockView({
  fight,
  targets,
  onTargets,
  dock,
  onDock,
}: {
  fight: Fight;
  targets: HpTarget[];
  onTargets: (targets: HpTarget[]) => void;
  dock: DockState;
  onDock: (dock: DockState | ((d: DockState) => DockState)) => void;
}) {
  const db = useDb();
  const data = useData();
  const [condition, setCondition] = useState(false);
  const [hold, setHold] = useState<UntrackedHead[] | null>(null);
  useHoldDraft(dock.amount.trim() !== '', 'kampf-leiste');
  const amount = parseAmount(dock.amount);
  const chips = targetChips(data, fight, targets, dock.type);
  const ready = amount !== null && targets.length > 0;

  // Ohne geführte TP bietet die Meldung „TP hier führen“ an – Höchstwert tippen, der Schaden
  // eben ist gleich abgezogen (solange er nicht zurückgenommen ist).
  const damage = () => {
    if (!ready) return;
    const result = applyDamageTo(db, fight.id, {
      amount: amount!,
      type: dock.type,
      crit: dock.crit,
      targets,
    });
    const untracked = 'notes' in result ? untrackedHeads(fight, result.notes) : [];
    const stepId = lastStepId(db.getSnapshot().fights[fight.id]);
    const offer = {
      label: 'TP hier führen',
      run: () => setHold(headsStill(untracked, db.getSnapshot().fights[fight.id], stepId)),
    };
    if (report(result, untracked.length ? offer : null))
      onDock((d) => ({ ...d, amount: '', crit: false }));
  };
  // Was Wayfarer nicht setzt (tot, höhere temporäre TP), bietet die Meldung „Trotzdem …“ an.
  const heal = () => {
    if (!ready) return;
    const n = amount!;
    const result = healTo(db, fight.id, { amount: n, targets });
    const again = 'notes' in result ? forceTargets(result.notes, targets, 'heal') : [];
    if (
      report(
        result,
        again.length
          ? {
              label: 'Trotzdem heilen',
              run: () => report(healTo(db, fight.id, { amount: n, targets: again, force: true })),
            }
          : null,
      )
    )
      onDock((d) => ({ ...d, amount: '', crit: false }));
  };
  const temp = () => {
    if (!ready) return;
    const n = amount!;
    const result = giveTempHp(db, fight.id, { amount: n, targets });
    const again = 'notes' in result ? forceTargets(result.notes, targets, 'temp') : [];
    if (
      report(
        result,
        again.length
          ? {
              label: `Trotzdem ${n} setzen`,
              run: () =>
                report(giveTempHp(db, fight.id, { amount: n, targets: again, force: true })),
            }
          : null,
      )
    )
      onDock((d) => ({ ...d, amount: '', crit: false }));
  };

  return (
    <div className="wf-kampf-dock" aria-label="Schaden und Heilung">
      <Input
        className="wf-kampf-dock__num"
        value={dock.amount}
        inputMode="numeric"
        placeholder="0"
        aria-label="Wie viel"
        title="Eingabetaste: Schaden · Umschalt+Eingabetaste: Heilen"
        onChange={(event) => onDock((d) => ({ ...d, amount: event.target.value }))}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          if (event.shiftKey) heal();
          else damage();
        }}
      />
      <Select
        className="wf-kampf-dock__type"
        value={dock.type ?? ''}
        aria-label="Schadensart"
        onChange={(event) =>
          onDock((d) => ({ ...d, type: (event.target.value || null) as DamageType | null }))
        }
      >
        <option value="">ohne Art</option>
        {DAMAGE_CHOICES.map((choice) => (
          <option key={choice.key} value={choice.key}>
            {choice.label}
          </option>
        ))}
      </Select>
      <div className="wf-kampf-dock__targets">
        {chips.length === 0 && <span className="wf-kampf-dock__none">Ziele links wählen</span>}
        {chips.map((chip) => (
          <span key={chip.index} className="wf-kampf-target" title={chip.note ?? undefined}>
            {chip.label}
            <button
              type="button"
              className="wf-kampf-target__factor"
              title="Je Ziel: voll, halb (Rettungswurf geschafft) oder doppelt"
              onClick={() =>
                onTargets(setFactor(targets, chip.index, cycleFactor(targets[chip.index]?.factor)))
              }
            >
              {FACTOR_WORD[chip.factor]}
            </button>
            {chip.defense && <em>{chip.defense}</em>}
            {chip.note && <em>prüfen</em>}
            <button
              type="button"
              className="wf-kampf-target__drop"
              aria-label={`${chip.label} abwählen`}
              onClick={() => onTargets(targets.filter((_, i) => i !== chip.index))}
            >
              <X aria-hidden />
            </button>
          </span>
        ))}
      </div>
      <Button
        size="sm"
        aria-pressed={dock.crit}
        title="Kritischer Treffer – am Liegenden zählt er als zwei Fehlschläge"
        onClick={() => onDock((d) => ({ ...d, crit: !d.crit }))}
      >
        Kritisch
      </Button>
      <Button variant="danger" disabled={!ready} onClick={damage} title="Eingabetaste">
        Schaden
      </Button>
      <Button disabled={!ready} onClick={heal} title="Umschalt+Eingabetaste">
        Heilen
      </Button>
      <Button
        size="sm"
        disabled={!ready}
        onClick={temp}
        title="Temporäre Trefferpunkte – sie stapeln sich nicht"
      >
        Temporäre TP
      </Button>
      <Button size="sm" disabled={!targets.length} onClick={() => setCondition(true)}>
        Zustand …
      </Button>
      {hold && <HoldHpDialog fightId={fight.id} heads={hold} onClose={() => setHold(null)} />}
      {condition && (
        <ConditionDialog
          fight={fight}
          targets={targets}
          who={chips.map((chip) => chip.label).join(', ')}
          onClose={() => setCondition(false)}
        />
      )}
    </div>
  );
}

/** „Zustand …“: ein Wort (Vorschläge der Regeln, frei) und wie lange er gilt. */
function ConditionDialog({
  fight,
  targets,
  who,
  onClose,
}: {
  fight: Fight;
  targets: HpTarget[];
  /** Die gewählten Ziele in Worten – damit klar ist, wen es trifft. */
  who: string;
  onClose: () => void;
}) {
  const db = useDb();
  const [label, setLabel] = useState('');
  const [mode, setMode] = useState<'none' | 'start' | 'end' | 'rounds'>('none');
  const firstTarget = targets[0]?.combatantId ?? '';
  const [of, setOf] = useState<string>(
    fight.turn && fight.turn !== 'lair' ? fight.turn : firstTarget,
  );
  const [count, setCount] = useState('1');
  useHoldDraft(label.trim() !== '', 'kampf-zustand');
  // „Wessen Zug“ in der Reihenfolge der Initiative – wie die Reihe links.
  const rows = rowsByInitiative(fight);
  const save = () => {
    if (!label.trim()) return;
    const n = Math.max(1, parseAmount(count) ?? 1);
    const choice: DurationChoice =
      mode === 'none'
        ? { kind: 'none' }
        : mode === 'rounds'
          ? { kind: 'rounds', rounds: n }
          : { kind: 'turn', at: mode, of, turns: n };
    // Alle Ziele in einem Schritt – „Zurück“ nimmt sie zusammen zurück.
    const items = targets
      .filter((target) => combatantById(fight, target.combatantId))
      .map((target) => ({
        id: target.combatantId,
        label: label.trim(),
        who: target.head ?? null,
        ends: durationOf(fight, choice, target.combatantId),
      }));
    if (report(setFightConditions(db, fight.id, items))) onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Zustand"
      width={480}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" disabled={!label.trim()} onClick={save}>
            Setzen
          </Button>
        </>
      }
    >
      <div className="wf-col" style={{ gap: 'var(--s-4)' }}>
        {who && <p className="wf-mute">Für {who}</p>}
        <Field label="Welcher">
          <Input
            data-autofocus
            value={label}
            list="wf-kampf-conditions"
            placeholder="Vergiftet, Liegend … oder ein eigenes Wort"
            onChange={(event) => setLabel(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') save();
            }}
          />
          <datalist id="wf-kampf-conditions">
            {CONDITION_SUGGESTIONS.map((word) => (
              <option key={word} value={word} />
            ))}
          </datalist>
        </Field>
        <Field label="Wie lange">
          <Select
            value={mode}
            aria-label="Wie lange"
            onChange={(event) => setMode(event.target.value as typeof mode)}
          >
            <option value="none">bis ich ihn entferne</option>
            <option value="start">bis zum Anfang eines Zuges von …</option>
            <option value="end">bis zum Ende eines Zuges von …</option>
            <option value="rounds">für eine Anzahl Runden</option>
          </Select>
        </Field>
        {(mode === 'start' || mode === 'end') && (
          <div className="wf-row" style={{ gap: 'var(--s-3)' }}>
            <Field label="Wessen Zug" className="wf-grow">
              <Select
                value={of}
                aria-label="Wessen Zug"
                onChange={(event) => setOf(event.target.value)}
              >
                {rows.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Der wievielte">
              <Input
                value={count}
                inputMode="numeric"
                aria-label="Der wievielte Zug"
                onChange={(event) => setCount(event.target.value)}
              />
            </Field>
          </div>
        )}
        {mode === 'rounds' && (
          <Field
            label="Runden"
            hint="Endet am Ende des Zuges, der gerade läuft – so viele Runden später."
          >
            <Input
              value={count}
              inputMode="numeric"
              aria-label="Runden"
              onChange={(event) => setCount(event.target.value)}
            />
          </Field>
        )}
        <p className="wf-mute">
          Endet ein Zustand von selbst, meldet Wayfarer es am Zug – „Trotzdem behalten“ lässt ihn
          stehen.
        </p>
      </div>
    </Dialog>
  );
}

/**
 * „TP hier führen“ an der Meldung nach Schaden: je Kopf ohne geführte TP der Höchstwert; der
 * Schaden eben ist gleich abgezogen. Alle Köpfe zusammen sind ein Schritt („Zurück“ nimmt alle).
 */
function HoldHpDialog({
  fightId,
  heads,
  onClose,
}: {
  fightId: string;
  heads: UntrackedHead[];
  onClose: () => void;
}) {
  const db = useDb();
  const [values, setValues] = useState<string[]>(() => heads.map(() => ''));
  useHoldDraft(true, 'kampf-tp');
  const parsed = values.map((value) => parseAmount(value));
  const ok = parsed.some((n) => n !== null && n > 0);
  const save = () => {
    if (!ok) return;
    const items = heads.flatMap((head, i) => {
      const n = parsed[i];
      return n && n > 0
        ? [{ id: head.combatantId, head: head.head, value: heldAfter(n, head.amount) }]
        : [];
    });
    report(holdHpsHere(db, fightId, items));
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Trefferpunkte hier führen"
      width={440}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" disabled={!ok} onClick={save}>
            Führen
          </Button>
        </>
      }
    >
      <div className="wf-col" style={{ gap: 'var(--s-4)' }}>
        {heads.map((head, i) => {
          const n = parsed[i];
          return (
            <Field
              key={`${head.combatantId}:${head.head}`}
              label={`${head.name}: Höchstwert`}
              hint={
                n && n > 0
                  ? head.amount > 0
                    ? `Nach dem Schaden eben (${head.amount}): ${heldAfter(n, head.amount).hp} von ${heldAfter(n, head.amount).max}.`
                    : `Ohne Schaden abzuziehen: ${n} von ${n}.`
                  : 'Kein Werteblock mit Trefferpunkten – die Zahl tippen.'
              }
            >
              <Input
                data-autofocus={i === 0 || undefined}
                value={values[i] ?? ''}
                inputMode="numeric"
                aria-label={`Höchstwert der Trefferpunkte von ${head.name}`}
                onChange={(event) =>
                  setValues((all) => all.map((v, j) => (j === i ? event.target.value : v)))
                }
                onKeyDown={(event) => {
                  if (event.key === 'Enter') save();
                }}
              />
            </Field>
          );
        })}
        <p className="wf-mute">Die Trefferpunkte stehen danach nur in diesem Kampf.</p>
      </div>
    </Dialog>
  );
}

/** Nur mit dem Werkzeug „kampf“ (`shell/tools.ts`). */
export const DamageDock = gated('kampf', DamageDockView);
