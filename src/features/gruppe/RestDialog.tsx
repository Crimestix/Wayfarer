/**
 * Rast: Kurze Rast, Lager über Nacht oder Lange Rast für die Gruppe, mit Wachplan (Rasten nach
 * Nimble: Die Lange Rast ist nur an einem sicheren Ort vorgewählt, `defaultRestMode`). Zeigt vorab,
 * was sich ändert, und lässt die Rast auch gestört enden – dann steht da, wer gerade wacht.
 */
import { useMemo, useState } from 'react';
import { Flame, Moon, Tent } from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import { entityName } from '../../domain/derive';
import {
  CAMP_SLEEP_MINUTES,
  campEffects,
  changesSomething,
  defaultRestMinutes,
  longRestEffects,
  minutesUntilLongRest,
  proposeWatches,
  remainingMinutes,
  restMinutes,
  restModeOf,
  restedMinutes,
  restingParty,
  resumableRest,
  watchAt,
  watchLimit,
  watchMinutes,
  watchViews,
  type RestMode,
  type Watch,
} from '../../domain/rest';
import { defaultRestMode, partyCanLongRest } from '../../domain/restPlace';
import { newId } from '../../domain/schema';
import { formatClock, formatDate, formatDuration, weekdayName } from '../../domain/time/calendar';
import { Button, Checkbox, Dialog, Field, Input, Select, Tabs, cx } from '../../ui';
import { joinNames } from './model';
import { takeRest, type RestResult } from './rest';

const KINDS = [
  { id: 'short', label: 'Kurze Rast' },
  { id: 'long', label: 'Lange Rast' },
] as const;

/** Wählbare Dauer einer Kurzen Rast oder eines Lagers, in Stunden. */
const HOUR_CHOICES = Array.from({ length: 12 }, (_, i) => i + 1);

const DESCRIPTION: Record<RestMode, string> = {
  short:
    'Mindestens eine Stunde Ruhe. Danach gibt jeder beliebig viele Trefferwürfel aus; Termine in dieser Zeit treten ein.',
  camp: 'Eine Kurze Rast über Nacht: Mit Feuer und mindestens sechs Stunden Schlaf werden die Trefferwürfel mit Vorteil gewürfelt. Sie beendet den Reisetag, ist aber keine Lange Rast.',
  long: 'Acht Stunden, davon mindestens sechs Schlaf. Danach sind die Trefferpunkte voll und die Erschöpfung sinkt um eine Stufe.',
};

export function RestDialog({
  kind: initialKind = null,
  disturbed,
  onClose,
  onDone,
}: {
  /** Vorgewählte Art; ohne Angabe nach dem Ort (am sicheren Ort die Lange Rast). */
  kind?: RestMode | null;
  /** Eine Störung, die schon feststeht (Nachtprüfung im Lager): vorgewählt, abwählbar. */
  disturbed?: { hour: number; reason: string; onCancel?: () => void };
  onClose: () => void;
  /** Die Rast ist vorbei (oder gestört) – zum Melden, was in der Zeit eingetreten ist. */
  onDone: (result: RestResult) => void;
}) {
  const db = useDb();
  const data = useData();
  const cal = data.campaign.calendar;
  const now = data.state.now;
  const party = useMemo(() => restingParty(data), [data]);
  const rests = useMemo(() => Object.values(data.rests), [data.rests]);
  const open = useMemo(() => resumableRest(rests, now), [rests, now]);
  const safe = useMemo(() => partyCanLongRest(data), [data]);

  const [first] = useState<RestMode>(() =>
    open ? restModeOf(open) : (initialKind ?? defaultRestMode(data)),
  );
  const [tab, setTab] = useState<'short' | 'long'>(first === 'long' ? 'long' : 'short');
  const [camp, setCamp] = useState(first === 'camp');
  const [hours, setHours] = useState({ short: 1, camp: 8 });
  const mode: RestMode = tab === 'long' ? 'long' : camp ? 'camp' : 'short';
  const watched = mode !== 'short';
  const [resume, setResume] = useState(open !== null);
  const [chosen, setChosen] = useState<string[]>(() => party.map((c) => c.id));
  const [edited, setEdited] = useState<Watch[] | null>(null);
  const [stopHours, setStopHours] = useState(disturbed?.hour ?? 0);
  const [reason, setReason] = useState(disturbed?.reason ?? '');

  const resuming = resume && open !== null && restModeOf(open) === mode;
  const total = resuming
    ? remainingMinutes(open)
    : restMinutes(mode, mode === 'long' ? null : hours[mode] * 60);
  // Wie lange jeder wachen kann – im Lager so, dass über die ganze Nacht sechs Stunden Schlaf bleiben.
  const length = resuming ? (open.planned ?? defaultRestMinutes(mode)) : total;
  const limit = watchLimit(mode, length);
  const participants = party.filter((c) => chosen.includes(c.id));
  const end = now + total;

  // Der Wachplan folgt den Teilnehmern, bis er von Hand geändert wird.
  const proposed = useMemo(
    () =>
      watched
        ? proposeWatches(
            now,
            participants.map((c) => c.id),
            newId,
            total,
            // Bei einer fortgesetzten Rast zählt mit, wer vor der Störung schon gewacht hat.
            resuming
              ? Object.fromEntries(party.map((c) => [c.id, watchMinutes(open.watches, c.id)]))
              : {},
            limit,
          )
        : [],
    // Die Kennungen der Teilnehmer genügen als Auslöser.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, now, total, limit, resuming, chosen.join('|')],
  );
  const watches = edited ?? proposed;
  const allWatches = resuming ? [...open.watches, ...watches] : watches;
  const views = watchViews(watches, participants);
  const effects = mode === 'long' ? longRestEffects(participants, allWatches) : [];
  const changed = effects.filter(changesSomething);
  const overWatched = effects.filter((e) => e.overWatched);
  // Im Lager zählt der Schlaf der ganzen Nacht, auch vor einer Unterbrechung.
  const slept = (resuming ? restedMinutes(open) : 0) + total;
  const campers = mode === 'camp' ? campEffects(participants, slept, allWatches) : [];
  const lucky = campers.filter((e) => e.advantage);
  const unlucky = campers.filter((e) => !e.advantage);
  const wait = mode === 'long' && !resuming ? minutesUntilLongRest(rests, now) : 0;
  // Eine vorgewählte Störung passt immer in die Rast – auch in den Rest einer fortgesetzten.
  const stopAt = Math.min(stopHours, Math.max(0, Math.ceil(total / 60) - 1));
  const stop = watched && stopAt > 0 ? stopAt * 60 : null;
  const stopWatch = stop === null ? undefined : watchAt(watches, now + stop - 1);
  const stopView = stopWatch ? views.find((view) => view.watch.id === stopWatch.id) : undefined;
  const stopChoices = Array.from(
    { length: Math.max(0, Math.ceil(total / 60) - 1) },
    (_, i) => i + 1,
  );

  /** Art geändert oder fortsetzen umgeschaltet: Wachplan und Störung neu. */
  const reset = () => {
    setEdited(null);
    setStopHours(0);
  };
  /**
   * Dauer oder Lager geändert: Nur der Wachplan wird neu. Eine vorgewählte Störung (Nachtprüfung
   * unterwegs) bleibt – `stopAt` kürzt sie, wenn die Nacht kürzer wird.
   */
  const replan = () => setEdited(null);
  const toggle = (id: string) => {
    setEdited(null);
    setChosen((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  };
  const toggleWatch = (watchId: string, characterId: string) =>
    setEdited(
      watches.map((watch) =>
        watch.id !== watchId
          ? watch
          : {
              ...watch,
              characterIds: watch.characterIds.includes(characterId)
                ? watch.characterIds.filter((id) => id !== characterId)
                : [...watch.characterIds, characterId],
            },
      ),
    );

  const start = () => {
    const result = takeRest(db, {
      mode,
      ...(mode !== 'long' ? { minutes: total } : {}),
      participants: participants.map((c) => c.id),
      watches,
      ...(stop !== null ? { interruptedAfter: stop, reason } : {}),
      ...(resuming ? { resumeId: open.id } : {}),
    });
    onClose();
    onDone(result);
  };

  // Abbrechen nimmt auch zurück, was die vorgewählte Störung angelegt hat (die Begegnung der Nacht).
  const cancel = () => {
    disturbed?.onCancel?.();
    onClose();
  };
  const place = entityName(data, data.state.placeId);
  const hourKey = camp ? 'camp' : 'short';
  return (
    <Dialog
      open
      onClose={cancel}
      title="Rast"
      width={680}
      footer={
        <>
          <Button onClick={cancel}>Abbrechen</Button>
          <Button
            variant="primary"
            icon={mode === 'long' ? <Moon /> : mode === 'camp' ? <Flame /> : <Tent />}
            disabled={!participants.length}
            onClick={start}
            data-autofocus
          >
            {stop !== null
              ? `Bis zur Störung rasten · ${formatDuration(stop)}`
              : `${formatDuration(total)} rasten`}
          </Button>
        </>
      }
    >
      <div className="wf-col" style={{ gap: 'var(--s-4)' }}>
        <Tabs
          tabs={KINDS.map((entry) => ({ id: entry.id, label: entry.label }))}
          value={tab}
          onChange={(next) => {
            setTab(next);
            reset();
          }}
        />

        <p className="wf-soft">
          {place ? `${place} · ` : ''}
          {formatClock(now)} bis {formatClock(end)} ({weekdayName(cal, end)}, {formatDate(cal, end)}
          ). {DESCRIPTION[mode]}
        </p>

        {tab === 'long' && !safe && (
          <p className="wf-gruppe-rest__note">
            Hier ist kein sicherer Ort für eine Lange Rast eingetragen – nach euren Regeln wäre das
            ein Lager über Nacht. Du kannst sie trotzdem gewähren.
          </p>
        )}

        {tab === 'short' && (
          <div className="wf-row" style={{ gap: 'var(--s-4)', flexWrap: 'wrap' }}>
            <Checkbox
              checked={camp}
              onChange={(next) => {
                setCamp(next);
                replan();
              }}
            >
              Lager über Nacht (Feuer, mindestens 6 Stunden Schlaf)
            </Checkbox>
            {!resuming && (
              <Field label={camp ? 'Dauer der Nacht' : 'Dauer'}>
                <Select
                  value={String(hours[hourKey])}
                  onChange={(e) => {
                    const value = Number(e.target.value);
                    setHours((prev) => ({ ...prev, [hourKey]: value }));
                    replan();
                  }}
                >
                  {HOUR_CHOICES.map((hour) => (
                    <option key={hour} value={hour}>
                      {formatDuration(hour * 60)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
        )}

        {open && restModeOf(open) === mode && (
          <Checkbox
            checked={resume}
            onChange={(next) => {
              setResume(next);
              reset();
            }}
          >
            Die unterbrochene Rast fortsetzen – noch {formatDuration(remainingMinutes(open))}
            {mode === 'long' ? ' (je Unterbrechung eine Stunde mehr)' : ''}
          </Checkbox>
        )}
        {wait > 0 && (
          <p className="wf-gruppe-rest__warn">
            Eine Lange Rast ist nur einmal in 24 Stunden möglich – nach den Regeln erst wieder in{' '}
            {formatDuration(wait)}; du kannst sie trotzdem gewähren.
          </p>
        )}

        <div>
          <div className="wf-gruppe-rest__label">Wer rastet</div>
          {party.length ? (
            <div className="wf-gruppe-rest__chips">
              {party.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="wf-gruppe-rest__chip"
                  aria-pressed={chosen.includes(c.id)}
                  onClick={() => toggle(c.id)}
                >
                  {c.name}
                </button>
              ))}
            </div>
          ) : (
            <p className="wf-mute">
              Kein aktiver Gefährte ist bei der Gruppe. Lege unter „Gefährten“ jemanden an.
            </p>
          )}
        </div>

        {watched && participants.length > 0 && (
          <div>
            <div className="wf-gruppe-rest__label">
              Wachplan
              <span className="wf-gruppe-rest__hint">
                {mode === 'long'
                  ? `anklicken, wer wann wacht – höchstens ${formatDuration(limit)} je Gefährte`
                  : limit > 0
                    ? `anklicken, wer wann wacht – wer mehr als ${formatDuration(limit)} wacht, schläft keine sechs Stunden`
                    : 'anklicken, wer wann wacht – wer wacht, schläft keine sechs Stunden'}
              </span>
            </div>
            <div className="wf-gruppe-rest__watches">
              {views.map(({ watch, characters, best }) => (
                <div key={watch.id} className="wf-gruppe-rest__watch">
                  <span className="wf-num wf-gruppe-rest__time">
                    {formatClock(watch.start)}–{formatClock(watch.end)}
                  </span>
                  <span className="wf-gruppe-rest__chips">
                    {participants.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="wf-gruppe-rest__chip wf-gruppe-rest__chip--small"
                        aria-pressed={watch.characterIds.includes(c.id)}
                        onClick={() => toggleWatch(watch.id, c.id)}
                      >
                        {c.name}
                      </button>
                    ))}
                  </span>
                  <span
                    className={cx(
                      'wf-gruppe-rest__sense',
                      !characters.length && 'wf-gruppe-rest__sense--none',
                    )}
                    title={
                      best
                        ? `Höchste Passive Wahrnehmung dieser Wache: ${best.name}`
                        : characters.length
                          ? 'Bei den Wachenden ist keine Passive Wahrnehmung eingetragen'
                          : 'In dieser Zeit wacht niemand'
                    }
                  >
                    {characters.length
                      ? best
                        ? `Wahrnehmung ${best.value}`
                        : 'Wahrnehmung –'
                      : 'unbewacht'}
                  </span>
                </div>
              ))}
            </div>
            {overWatched.length > 0 && (
              <p className="wf-gruppe-rest__warn">
                {joinNames(overWatched.map((e) => e.name))}{' '}
                {overWatched.length === 1 ? 'wacht' : 'wachen'} länger als {formatDuration(limit)}{' '}
                und {overWatched.length === 1 ? 'erholt' : 'erholen'} sich deshalb nicht.
              </p>
            )}
          </div>
        )}

        {watched && participants.length > 0 && (
          <Field label="Verlauf der Nacht">
            <Select value={String(stopAt)} onChange={(e) => setStopHours(Number(e.target.value))}>
              <option value="0">Ungestört bis zum Ende</option>
              {stopChoices.map((hour) => (
                <option key={hour} value={hour}>
                  Störung nach {formatDuration(hour * 60)} – um {formatClock(now + hour * 60)}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {stop !== null ? (
          <div className="wf-col" style={{ gap: 'var(--s-2)' }}>
            <p className="wf-soft">
              Um {formatClock(now + stop)} wacht:{' '}
              <b>
                {stopView?.characters.length
                  ? joinNames(stopView.characters.map((c) => c.name))
                  : 'niemand'}
              </b>
              {stopView?.best &&
                ` – höchste Passive Wahrnehmung ${stopView.best.value} (${stopView.best.name})`}
              . Die Rast bringt bis dahin noch keine Erholung; sie lässt sich danach fortsetzen.
            </p>
            <Input
              value={reason}
              placeholder="Was stört die Rast? (steht in der Chronik)"
              aria-label="Was stört die Rast?"
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        ) : mode === 'camp' ? (
          participants.length > 0 && (
            <div className="wf-col" style={{ gap: 'var(--s-2)' }}>
              <div className="wf-gruppe-rest__label">Nach der Rast</div>
              {lucky.length ? (
                <p className="wf-gruppe-rest__advantage">
                  Trefferwürfel mit Vorteil
                  {unlucky.length ? ` – ${joinNames(lucky.map((e) => e.name))}` : ''}
                </p>
              ) : (
                <p className="wf-gruppe-rest__note">
                  {slept < CAMP_SLEEP_MINUTES
                    ? 'Unter sechs Stunden Schlaf: Die Trefferwürfel werden ohne Vorteil gewürfelt.'
                    : 'Niemand schläft sechs Stunden: Die Trefferwürfel werden ohne Vorteil gewürfelt.'}
                </p>
              )}
              {lucky.length > 0 && unlucky.length > 0 && (
                <p className="wf-gruppe-rest__note">
                  Ohne Vorteil, weil keine sechs Stunden Schlaf:{' '}
                  {joinNames(unlucky.map((e) => e.name))}.
                </p>
              )}
              <p className="wf-mute">
                Jeder gibt beliebig viele Trefferwürfel aus – gewürfelt wird am Tisch.
              </p>
            </div>
          )
        ) : (
          mode === 'long' &&
          participants.length > 0 && (
            <div>
              <div className="wf-gruppe-rest__label">Nach der Rast</div>
              {changed.length ? (
                <ul className="wf-gruppe-restlist">
                  {changed.map((e) => (
                    <li key={e.id}>
                      <b>{e.name}</b>
                      <span className="wf-num">
                        {[
                          e.hpAfter !== e.hpBefore
                            ? `Trefferpunkte ${e.hpBefore} → ${e.hpAfter}`
                            : '',
                          e.exhaustionAfter !== e.exhaustionBefore
                            ? e.exhaustionAfter === 0
                              ? 'nicht mehr erschöpft'
                              : `Erschöpfung ${e.exhaustionBefore} → ${e.exhaustionAfter}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="wf-mute">
                  Niemand ist verletzt oder erschöpft; es vergeht nur die Zeit, und die Rast steht
                  in der Chronik.
                </p>
              )}
            </div>
          )
        )}
      </div>
    </Dialog>
  );
}
