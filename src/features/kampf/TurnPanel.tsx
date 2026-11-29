/**
 * In der Mitte: wer dran ist. Oben die Hinweise (`FightHints`), darunter der Kopf mit RK und
 * Trefferpunkten, beim Wesen die Angriffe (würfeln – bei einer Truppe für jeden Kopf, der steht),
 * Rettungswürfe mit SG, Aufladen und legendäre Aktionen (`turnBlock`), beim Gefährten
 * Konzentration und Todesrettungswürfe. Gewürfelt wird mit `fairDie`; das Ergebnis steht nur da,
 * der Schaden kommt auf Klick in die Leiste.
 */
import { useState } from 'react';
import { ArrowDown, Dices, Hourglass } from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import type { DamageType } from '../../domain/damage';
import { combatantById, turnBlock, type FightRow, type FightView } from '../../domain/fight';
import type { Fight } from '../../domain/schema';
import { Button, Input, cx } from '../../ui';
import { StatBlock } from '../bestiarium/StatBlock';
import {
  delayFightTurn,
  recordDeathSave,
  setDeathSaves,
  setFightRecharge,
  spendLegendary,
} from './actions';
import { FightHints } from './FightHints';
import { parseAmount, rollAttackOf, selfHead, type AttackRoll } from './model';
import { report } from './report';

export function TurnPanel({
  fight,
  view,
  onDamage,
}: {
  fight: Fight;
  view: FightView;
  /** Schaden eines Wurfs in die Leiste. */
  onDamage: (amount: number, type: DamageType | null) => void;
}) {
  const current = view.current;
  return (
    <section className="wf-kampf-actor" aria-label="Wer dran ist">
      <FightHints fight={fight} />
      {fight.round === 0 ? (
        <div className="wf-kampf-actor__intro">
          <h3 className="wf-kampf-actor__name">Initiative festlegen</h3>
          <p>
            Tippe links die Initiative ein, die am Tisch gewürfelt wurde – oder lass Wayfarer für
            alle ohne Wert würfeln. Gleiche Gegner stehen als Truppe: ein Zug, Trefferpunkte je
            Kopf. Mit „Kampf beginnen“ ist Runde 1 dran.
          </p>
        </div>
      ) : !current ? (
        <div className="wf-kampf-actor__intro">
          <p>Gerade ist niemand dran. „Nächster Zug“ geht weiter.</p>
        </div>
      ) : current.kind === 'lair' ? (
        <div className="wf-kampf-actor__intro">
          <h3 className="wf-kampf-actor__name">
            Hortaktion<small>Initiative 20 · einmal je Runde</small>
          </h3>
          <p>{current.lairText || 'Was der Hort tut, steht noch nicht da.'}</p>
        </div>
      ) : (
        <Actor key={current.key} fight={fight} row={current} onDamage={onDamage} />
      )}
    </section>
  );
}

function Actor({
  fight,
  row,
  onDamage,
}: {
  fight: Fight;
  row: FightRow;
  onDamage: (amount: number, type: DamageType | null) => void;
}) {
  const db = useDb();
  const data = useData();
  const c = combatantById(fight, row.key);
  const [rolls, setRolls] = useState<Record<string, AttackRoll>>({});
  const [block, setBlock] = useState(false);
  if (!c) return null;
  const turn = turnBlock(data, fight, c);
  const live = row.heads.filter((head) => !head.gone);
  const troop = live.length > 1;
  const head = selfHead(row);
  const atZero = c.ref.kind === 'character' && head?.hp === 0;
  return (
    <>
      <div className="wf-kampf-actor__head">
        <h3 className="wf-kampf-actor__name">
          {row.name}
          <small>
            {[
              turn.resolved?.block.type,
              troop ? `${live.filter((h) => !h.down).length} von ${live.length} stehen` : '',
              turn.noStats ? 'Werte fehlen noch' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </h3>
        <span className="wf-grow" />
        <Stat value={turn.ac ?? row.ac} label="RK" />
        <Stat
          value={troop ? (live[0]?.max ?? null) : (row.hp?.now ?? null)}
          label={troop ? 'TP je' : row.hp ? `von ${row.hp.max}` : 'TP'}
        />
        <Stat value={row.init} label="Initiative" />
      </div>

      <div className="wf-kampf-acts">
        {turn.attacks.map((attack) => {
          const roll = rolls[attack.name];
          return (
            <div key={attack.name} className="wf-kampf-act">
              <div className="wf-kampf-act__line">
                <b>{attack.name}</b>
                <span>{attack.bonus >= 0 ? `+${attack.bonus}` : attack.bonus} zum Treffen</span>
                <span className="wf-grow" />
                <span className="wf-kampf-act__roll">
                  {attack.formula} {attack.type}
                </span>
                <Button
                  size="sm"
                  icon={<Dices aria-hidden />}
                  onClick={() =>
                    setRolls((all) => ({
                      ...all,
                      [attack.name]: rollAttackOf(attack, attack.times),
                    }))
                  }
                >
                  {attack.times > 1 ? `Würfeln × ${attack.times}` : 'Würfeln'}
                </Button>
              </div>
              {roll && (
                <div className="wf-kampf-act__result">
                  {roll.hits.map((hit, i) => (
                    <span
                      key={i}
                      className={cx(
                        'wf-kampf-act__hit',
                        hit.attack.mark === 'crit' && 'is-crit',
                        hit.attack.mark === 'fumble' && 'is-fumble',
                      )}
                      title={`${hit.attack.detail}${hit.damage ? ` · ${hit.damage.detail}` : ''}`}
                    >
                      {hit.attack.total} → {hit.damage ? hit.damage.total : '–'}
                    </span>
                  ))}
                  <span className="wf-grow" />
                  {roll.damage > 0 && (
                    <Button
                      size="sm"
                      icon={<ArrowDown aria-hidden />}
                      title="Diese Zahl in die Schaden-Leiste – wer getroffen ist, wählst du links"
                      onClick={() => onDamage(roll.damage, roll.type)}
                    >
                      {roll.damage} in die Leiste
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {turn.saves.map((save) => (
          <div key={save.name} className="wf-kampf-act">
            <div className="wf-kampf-act__line">
              <b>{save.name}</b>
              <span>Rettungswurf</span>
              <span className="wf-grow" />
              <span className="wf-kampf-act__roll">SG {save.dc}</span>
            </div>
          </div>
        ))}
        {turn.recharge.map((entry) => (
          <div key={entry.featureId} className="wf-kampf-act">
            <div className="wf-kampf-act__line">
              <b>{entry.name}</b>
              <span>
                Aufladen {entry.min === 6 ? '6' : `${entry.min}–6`}
                {entry.roll !== null ? ` · gewürfelt: ${entry.roll}` : ''}
              </span>
              <span className="wf-grow" />
              <button
                type="button"
                className="wf-kampf-act__toggle"
                aria-pressed={entry.ready}
                title="Von Hand umstellen"
                onClick={() =>
                  report(setFightRecharge(db, fight.id, c.id, entry.featureId, !entry.ready))
                }
              >
                {entry.ready ? 'bereit' : 'noch nicht bereit'}
              </button>
            </div>
          </div>
        ))}
        {turn.legendary && turn.legendary.max > 0 && (
          <div className="wf-kampf-act">
            <div className="wf-kampf-act__line">
              <b>Legendäre Aktionen</b>
              <span>füllen sich zu Beginn des eigenen Zuges</span>
              <span className="wf-grow" />
              <span
                className="wf-kampf-pips"
                aria-label={`${turn.legendary.left} von ${turn.legendary.max}`}
              >
                {Array.from({ length: turn.legendary.max }, (_, i) => (
                  <i key={i} data-full={i < turn.legendary!.left || undefined} />
                ))}
              </span>
              <Button
                size="sm"
                disabled={turn.legendary.left < 1}
                onClick={() => report(spendLegendary(db, fight.id, c.id))}
              >
                Eine nutzen
              </Button>
            </div>
          </div>
        )}
        {row.concentration.length > 0 && (
          <div className="wf-kampf-act">
            <div className="wf-kampf-act__line">
              <b>Konzentration</b>
              <span>{row.concentration.filter(Boolean).join(', ') || 'ja'}</span>
            </div>
          </div>
        )}
        {atZero && <DeathSaves fight={fight} id={c.id} death={c.death} />}
        {!turn.attacks.length && !turn.saves.length && !turn.recharge.length && !atZero && (
          <p className="wf-kampf-none">
            {c.ref.kind === 'character'
              ? 'Die Spieler würfeln am Tisch. Schaden und Heilung trägst du unten ein.'
              : turn.noStats
                ? 'Für dieses Wesen stehen noch keine Werte im Bestiarium – Schaden und Zustände gehen trotzdem.'
                : 'Keine Angriffe im Werteblock.'}
          </p>
        )}
      </div>

      <div className="wf-kampf-actor__foot">
        <Button
          size="sm"
          icon={<Hourglass aria-hidden />}
          title="Wartet auf seinen Moment – handelt später in dieser Runde"
          onClick={() => report(delayFightTurn(db, fight.id, c.id))}
        >
          Verzögern
        </Button>
        {turn.resolved && (
          <Button size="sm" aria-pressed={block} onClick={() => setBlock((v) => !v)}>
            Werteblock
          </Button>
        )}
      </div>
      {block && turn.resolved && (
        <div className="wf-kampf-actor__block">
          <StatBlock resolved={turn.resolved} />
        </div>
      )}
    </>
  );
}

function Stat({ value, label }: { value: number | null; label: string }) {
  return (
    <div className="wf-kampf-stat">
      <b>{value ?? '–'}</b>
      <span>{label}</span>
    </div>
  );
}

/** Todesrettungswürfe: Erfolge und Fehlschläge, ein Wurf vom Tisch oder von Wayfarer. */
function DeathSaves({
  fight,
  id,
  death,
}: {
  fight: Fight;
  id: string;
  death: { ok: number; fail: number; stable: boolean } | null;
}) {
  const db = useDb();
  const [roll, setRoll] = useState('');
  const state = death ?? { ok: 0, fail: 0, stable: false };
  const enter = () => {
    const value = parseAmount(roll);
    if (value === null || value < 1 || value > 20) return;
    report(recordDeathSave(db, fight.id, id, value));
    setRoll('');
  };
  return (
    <div className="wf-kampf-act wf-kampf-death">
      <div className="wf-kampf-act__line">
        <b>Todesrettungswürfe</b>
        <span className="wf-kampf-death__marks">
          Erfolge{' '}
          <span className="wf-kampf-pips">
            {[0, 1, 2].map((i) => (
              <i key={i} data-full={i < state.ok || undefined} />
            ))}
          </span>{' '}
          Fehlschläge{' '}
          <span className="wf-kampf-pips wf-kampf-pips--blood">
            {[0, 1, 2].map((i) => (
              <i key={i} data-full={i < state.fail || undefined} />
            ))}
          </span>
        </span>
        <span className="wf-grow" />
        {state.stable ? (
          <span>stabil</span>
        ) : (
          <>
            <Input
              className="wf-kampf-death__roll"
              value={roll}
              inputMode="numeric"
              placeholder="W20"
              aria-label="Gewürfelter Todesrettungswurf"
              onChange={(event) => setRoll(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') enter();
              }}
            />
            <Button size="sm" onClick={enter} disabled={parseAmount(roll) === null}>
              Eintragen
            </Button>
            <Button
              size="sm"
              title="Stabil – ohne weitere Würfe (Heilkunde, Zauber)"
              onClick={() => report(setDeathSaves(db, fight.id, id, { ...state, stable: true }))}
            >
              Stabil
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
