/**
 * Links die Reihe: Initiative (tippbar, „Würfeln“ für alle ohne Wert), Name mit Lebensbalken,
 * Zuständen und Konzentration, die Köpfe einer Truppe. Ein Klick auf eine Zeile oder einen Kopf
 * wählt ihn als Ziel für die Schaden-Leiste. „+ Dazu“ holt Gefährten, Exemplare der Begegnung oder
 * freie Figuren herein; das Menü an der Zeile ändert sie von Hand.
 */
import { useRef, useState } from 'react';
import { Dices, MoreHorizontal, Plus, X } from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import { FRESH_DEATH } from '../../domain/damage';
import { canMarkDown, headName, type FightRow, type FightView, type HpTarget } from '../../domain/fight';
import type { Fight } from '../../domain/schema';
import { BlurInput, Button, IconButton, Input, MenuItem, Popover, Select, cx } from '../../ui';
import {
  addCombatant,
  editFightRow,
  endFightCondition,
  groupTroop,
  holdHpHere,
  removeFromFight,
  resumeFightTurn,
  rollFightInits,
  setFightConcentration,
  setFightInit,
  setDeathSaves,
  setFightLair,
  ungroupTroop,
} from './actions';
import {
  addChoices,
  conditionTag,
  headChips,
  hpPercent,
  hpText,
  hpTone,
  isTarget,
  parseAmount,
  parseInit,
  rowSub,
  toggleTarget,
  troopCandidate,
} from './model';
import { report } from './report';

export function InitiativeRail({
  fight,
  view,
  targets,
  onTargets,
}: {
  fight: Fight;
  view: FightView;
  targets: HpTarget[];
  onTargets: (targets: HpTarget[]) => void;
}) {
  const db = useDb();
  const data = useData();
  const missing = fight.combatants.some((c) => c.init === null);
  const troop = troopCandidate(data, fight, targets);
  return (
    <section className="wf-kampf-order" aria-label="Initiative">
      <header className="wf-kampf-order__head">
        <h4 className="wf-kampf-h">Initiative</h4>
        <span className="wf-grow" />
        {missing && (
          <Button
            size="sm"
            icon={<Dices aria-hidden />}
            title="Würfelt W20 plus Bonus für alle, die noch keine Initiative haben – eine Truppe einmal"
            onClick={() => report(rollFightInits(db, fight.id))}
          >
            Würfeln
          </Button>
        )}
        <AddButton fight={fight} />
      </header>
      {troop && (
        <div className="wf-kampf-order__troop">
          <span>{troop.length} gleiche Wesen gewählt.</span>
          <Button
            size="sm"
            onClick={() => {
              if (report(groupTroop(db, fight.id, troop))) onTargets([]);
            }}
          >
            Zur Truppe fassen
          </Button>
        </div>
      )}
      <div className="wf-kampf-order__list">
        {view.rows.map((row) => (
          <Row
            key={row.key}
            fight={fight}
            row={row}
            targets={targets}
            onTargets={onTargets}
            onRemoveCondition={(conditionId) =>
              report(endFightCondition(db, fight.id, row.key, conditionId))
            }
          />
        ))}
        {!view.rows.length && (
          <p className="wf-kampf-none">Noch niemand in der Reihe. „+ Dazu“ holt jemanden herein.</p>
        )}
      </div>
    </section>
  );
}

function Row({
  fight,
  row,
  targets,
  onTargets,
  onRemoveCondition,
}: {
  fight: Fight;
  row: FightRow;
  targets: HpTarget[];
  onTargets: (targets: HpTarget[]) => void;
  onRemoveCondition: (conditionId: string) => void;
}) {
  const db = useDb();
  if (row.kind === 'lair')
    return (
      <div className={cx('wf-kampf-row', 'wf-kampf-row--lair', row.current && 'is-now')}>
        <span className="wf-kampf-row__ini">20</span>
        <span className="wf-kampf-row__name">
          Hortaktion
          <small>{rowSub(row)}</small>
        </span>
        <IconButton
          size="sm"
          variant="ghost"
          label="Hortaktion entfernen"
          onClick={() => report(setFightLair(db, fight.id, null))}
        >
          <X aria-hidden />
        </IconButton>
      </div>
    );
  const selected = isTarget(targets, row.key);
  const chips = row.heads.length > 1 ? headChips(row.heads) : [];
  const single = row.heads.length === 1 ? row.heads[0]! : null;
  return (
    <>
      <div
        className={cx(
          'wf-kampf-row',
          row.current && 'is-now',
          selected && 'is-target',
          row.out && 'is-out',
          (row.waiting || row.delayed) && 'is-waiting',
        )}
      >
        <BlurInput
          docId={`${fight.id}:${row.key}:init`}
          value={row.init === null ? '' : String(row.init)}
          className="wf-kampf-row__ini-input"
          inputMode="numeric"
          placeholder="–"
          aria-label={`Initiative von ${row.name}`}
          title="Initiative – tippen; leer = noch offen"
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
          onWrite={(value) => {
            const n = parseInit(value);
            if (n !== 'keep') report(setFightInit(db, fight.id, row.key, n));
          }}
        />
        <button
          type="button"
          className="wf-kampf-row__main"
          aria-pressed={selected}
          title={selected ? 'Als Ziel abwählen' : 'Als Ziel wählen (Schaden, Heilen, Zustand)'}
          onClick={() => onTargets(toggleTarget(targets, row.key))}
        >
          <span className="wf-kampf-row__name">
            {row.name}
            {rowSub(row) && <small>{rowSub(row)}</small>}
          </span>
          {(row.conditions.length > 0 || row.concentration.length > 0 || row.reaction) && (
            <span className="wf-kampf-tags">
              {row.concentration.map((label) => (
                <span key={label} className="wf-kampf-tag wf-kampf-tag--conc">
                  Konzentration{label ? `: ${label}` : ''}
                </span>
              ))}
              {row.reaction && <span className="wf-kampf-tag">Reaktion verbraucht</span>}
            </span>
          )}
          {single?.hp != null && single.max != null && (
            <span className="wf-kampf-bar-hp" aria-hidden>
              <i
                data-tone={hpTone(single.hp, single.max)}
                style={{ width: `${hpPercent(single.hp, single.max)}%` }}
              />
            </span>
          )}
        </button>
        <span className="wf-kampf-row__hp">{hpText(row)}</span>
        <RowMenu fight={fight} row={row} />
      </div>
      {row.conditions.length > 0 && (
        <div className="wf-kampf-row__conds">
          {row.conditions.map((condition) => {
            const tag = conditionTag(fight, row.key, condition);
            return (
              <button
                key={condition.id}
                type="button"
                className="wf-kampf-tag wf-kampf-tag--cond"
                title={`${tag.title} – Klick nimmt ihn weg`}
                onClick={() => onRemoveCondition(condition.id)}
              >
                {tag.label} ×
              </button>
            );
          })}
        </div>
      )}
      {chips.length > 0 && (
        <div className="wf-kampf-heads" role="group" aria-label={`Köpfe von ${row.name}`}>
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className="wf-kampf-head"
              data-tone={chip.tone}
              data-hurt={chip.hurt || undefined}
              aria-pressed={isTarget(targets, row.key, chip.key)}
              title={`${row.name} ${chip.number}${chip.hp === null ? ' – Trefferpunkte nicht geführt' : ` – ${chip.hp} TP`}`}
              onClick={() => onTargets(toggleTarget(targets, row.key, chip.key))}
            >
              {chip.label}
            </button>
          ))}
        </div>
      )}
      {row.delayed && fight.turn && fight.turn !== row.key && (
        <div className="wf-kampf-row__resume">
          <Button size="sm" onClick={() => report(resumeFightTurn(db, fight.id, row.key))}>
            {row.name} handelt jetzt
          </Button>
        </div>
      )}
    </>
  );
}

/** Das Menü an einer Zeile: Name, TP hier führen, Konzentration, aus dem Kampf, Köpfe herauslösen. */
function RowMenu({ fight, row }: { fight: Fight; row: FightRow }) {
  const db = useDb();
  const data = useData();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<'name' | 'hp' | 'conc' | null>(null);
  const [text, setText] = useState('');
  const close = () => {
    setOpen(false);
    setForm(null);
    setText('');
  };
  const c = fight.combatants.find((entry) => entry.id === row.key);
  if (!c) return null;
  const untracked = row.heads.find((head) => head.where === 'none' && !head.gone) ?? null;
  const ownHeld = row.heads.find((head) => head.where === 'own') ?? null;
  const submit = () => {
    if (form === 'name' && text.trim())
      report(editFightRow(db, fight.id, c.id, { name: text.trim() }));
    if (form === 'hp' && untracked) {
      const n = parseAmount(text);
      if (n && n > 0) report(holdHpHere(db, fight.id, c.id, untracked.key, { hp: n, max: n }));
    }
    if (form === 'conc') report(setFightConcentration(db, fight.id, c.id, { label: text.trim() }));
    close();
  };
  return (
    <>
      <IconButton
        ref={anchor}
        size="sm"
        variant="ghost"
        label={`${row.name} ändern`}
        onClick={() => setOpen((v) => !v)}
      >
        <MoreHorizontal aria-hidden />
      </IconButton>
      <Popover open={open} onClose={close} anchor={anchor} align="right" width={280}>
        {form ? (
          <form
            className="wf-kampf-pop"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <Input
              autoFocus
              value={text}
              inputMode={form === 'hp' ? 'numeric' : undefined}
              placeholder={
                form === 'name' ? 'Name' : form === 'hp' ? 'Trefferpunkte' : 'Worauf? (Zauber …)'
              }
              aria-label={
                form === 'name' ? 'Name' : form === 'hp' ? 'Trefferpunkte' : 'Konzentration'
              }
              onChange={(event) => setText(event.target.value)}
            />
            <Button size="sm" type="submit">
              Übernehmen
            </Button>
          </form>
        ) : (
          <div className="wf-kampf-pop">
            <MenuItem
              onClick={() => {
                setText(c.name);
                setForm('name');
              }}
            >
              Umbenennen …
            </MenuItem>
            {untracked && (
              <MenuItem onClick={() => setForm('hp')}>
                {row.heads.length > 1
                  ? `TP hier führen (${headName(c, untracked.key)}) …`
                  : 'TP hier führen …'}
              </MenuItem>
            )}
            {ownHeld && row.heads.length === 1 && (
              <MenuItem
                onClick={() => {
                  report(holdHpHere(db, fight.id, c.id, ownHeld.key, null));
                  close();
                }}
              >
                TP nicht mehr führen
              </MenuItem>
            )}
            {canMarkDown(data, fight, c) && (
              <MenuItem
                onClick={() => {
                  report(setDeathSaves(db, fight.id, c.id, c.death ? null : FRESH_DEATH));
                  close();
                }}
              >
                {c.death
                  ? 'Steht wieder (keine Todesrettungswürfe)'
                  : 'Liegt bei 0 (Todesrettungswürfe)'}
              </MenuItem>
            )}
            {c.concentration ? (
              <MenuItem
                onClick={() => {
                  report(setFightConcentration(db, fight.id, c.id, null));
                  close();
                }}
              >
                Konzentration endet
              </MenuItem>
            ) : (
              <MenuItem onClick={() => setForm('conc')}>Konzentriert sich …</MenuItem>
            )}
            <MenuItem
              onClick={() => {
                report(editFightRow(db, fight.id, c.id, { reaction: !c.reaction }));
                close();
              }}
            >
              {c.reaction ? 'Reaktion wieder frei' : 'Reaktion verbraucht'}
            </MenuItem>
            <MenuItem
              onClick={() => {
                report(editFightRow(db, fight.id, c.id, { out: !c.out }));
                close();
              }}
            >
              {c.out ? 'Wieder in den Kampf' : 'Aus dem Kampf (geflohen, aufgegeben …)'}
            </MenuItem>
            {c.ref.kind === 'foes' &&
              c.ref.foeIds.length > 1 &&
              row.heads
                .map((head, i) => ({ head, i }))
                .filter(({ head }) => !head.gone)
                .map(({ head, i }) => (
                  <MenuItem
                    key={head.key}
                    onClick={() => {
                      report(ungroupTroop(db, fight.id, c.id, [head.key]));
                      close();
                    }}
                  >
                    {`Kopf ${i + 1} herauslösen`}
                  </MenuItem>
                ))}
            <MenuItem
              onClick={() => {
                report(removeFromFight(db, fight.id, c.id));
                close();
              }}
            >
              Aus der Reihe nehmen
            </MenuItem>
          </div>
        )}
      </Popover>
    </>
  );
}

/** „+ Dazu“: Gefährten, Exemplare der Begegnung (auch als Truppe), freie Figur, Hortaktion. */
function AddButton({ fight }: { fight: Fight }) {
  const db = useDb();
  const data = useData();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [hp, setHp] = useState('');
  const [side, setSide] = useState<'ally' | 'foe'>('foe');
  const [lair, setLair] = useState('');
  const choices = addChoices(data, fight);
  const later = fight.round > 0;
  const done = (result: Parameters<typeof report>[0]) => {
    if (report(result)) setOpen(false);
  };
  return (
    <>
      <Button
        ref={anchor}
        size="sm"
        icon={<Plus aria-hidden />}
        title={
          later
            ? 'Wer jetzt dazukommt, handelt ab der nächsten Runde'
            : 'Jemanden in die Reihe holen'
        }
        onClick={() => setOpen((v) => !v)}
      >
        Dazu
      </Button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} width={320}>
        <div className="wf-kampf-pop wf-kampf-add">
          {later && <p className="wf-kampf-pop__note">Kommt in Runde {fight.round + 1} dazu.</p>}
          {choices.characters.map((character) => (
            <MenuItem
              key={character.id}
              onClick={() =>
                done(addCombatant(db, fight.id, { kind: 'character', id: character.id }))
              }
            >
              {character.name}
            </MenuItem>
          ))}
          {choices.foes.map((group) => (
            <MenuItem
              key={group.creatureId}
              onClick={() =>
                done(addCombatant(db, fight.id, { kind: 'foes', foeIds: group.foeIds }))
              }
            >
              {group.foeIds.length > 1
                ? `${group.foeIds.length}× ${group.name} (als Truppe)`
                : group.name}
            </MenuItem>
          ))}
          <form
            className="wf-kampf-add__free"
            onSubmit={(event) => {
              event.preventDefault();
              if (!name.trim()) return;
              done(
                addCombatant(db, fight.id, {
                  kind: 'free',
                  name: name.trim(),
                  side,
                  hp: parseAmount(hp),
                }),
              );
              setName('');
              setHp('');
            }}
          >
            <Input
              value={name}
              placeholder="Freie Figur: Name"
              aria-label="Name der freien Figur"
              onChange={(event) => setName(event.target.value)}
            />
            <div className="wf-kampf-add__row">
              <Input
                value={hp}
                inputMode="numeric"
                placeholder="TP (frei)"
                aria-label="Trefferpunkte der freien Figur"
                onChange={(event) => setHp(event.target.value)}
              />
              <Select
                value={side}
                aria-label="Seite"
                onChange={(event) => setSide(event.target.value as 'ally' | 'foe')}
              >
                <option value="foe">Gegner</option>
                <option value="ally">Verbündet</option>
              </Select>
              <Button size="sm" type="submit" disabled={!name.trim()}>
                Dazu
              </Button>
            </div>
          </form>
          {!fight.lair && (
            <form
              className="wf-kampf-add__free"
              onSubmit={(event) => {
                event.preventDefault();
                if (!lair.trim()) return;
                done(setFightLair(db, fight.id, lair.trim()));
                setLair('');
              }}
            >
              <Input
                value={lair}
                placeholder="Hortaktion bei 20: was geschieht?"
                aria-label="Hortaktion"
                onChange={(event) => setLair(event.target.value)}
              />
            </form>
          )}
        </div>
      </Popover>
    </>
  );
}
