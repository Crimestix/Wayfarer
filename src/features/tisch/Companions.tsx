/**
 * Die Gefährten als flache Reihe unten über die ganze Breite der Bühne: je Gefährte Bild (zum
 * Charakterbogen), Name (Klick: Kurzblick auf der Bühne), Feder (Name in die Mitschrift),
 * Erschöpfung zum Anklicken, passive Wahrnehmung, Körperwechsel, Schicksal, abseits, Zustände. Am
 * Ende „Wer macht was …“ bzw. bei getrennten Wegen die Teilgruppen. Rückmeldung des Spielleiters
 * 30. 11. 2026: unten wie früher, nicht als Marken im Kopf – nur flacher.
 */
import {
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { Link } from 'wouter';
import { ExternalLink, Eye, Feather, MapPin, Swords, Users } from 'lucide-react';
import { nameIntoJournal } from './journalInsert';
import { useData, useDb } from '../../data/hooks';
import { useMediaSrc } from '../../data/media';
import { FATE_LABEL } from '../../domain/chronicleKinds';
import { cx } from '../../ui';
import { restingIn } from '../../domain/body';
import { isSplit } from '../../domain/party';
import { BodySwitch } from '../gruppe/parts';
import { setExhaustion } from './commands';
import { GroupsButton, SplitButton } from './PartyGroups';
import { openPeek } from './peek';
import {
  MAX_EXHAUSTION,
  companions,
  exhaustionAfterClick,
  exhaustionEffect,
  markOf,
  type Companion,
} from './model';

const LEVELS = Array.from({ length: MAX_EXHAUSTION }, (_, i) => i + 1);

function Mate({ companion, ids }: { companion: Companion; ids: string[] }) {
  const db = useDb();
  const data = useData();
  const { character, elsewhere, astray, sheet } = companion;
  const c = character.character;
  const apart = elsewhere !== null || astray;
  const resting = restingIn(data, character.id);
  const mark = markOf(companion, resting?.name ?? null);
  const whereabouts = elsewhere ? elsewhere.name : 'nicht bei der Gruppe';
  /** Tot, verschollen …: Der Gefährte bleibt in der Reihe, aber gekennzeichnet. */
  const fate = c.status === 'alive' ? null : FATE_LABEL[c.status];
  // Die sechs Marken sind zusammen ein Halt für die Tabulatortaste; Pfeiltasten ändern die Stufe.
  const focusLevel = Math.max(1, c.exhaustion);
  const onPipKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowUp'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
          ? -1
          : 0;
    if (!step) return;
    e.preventDefault();
    const next = Math.min(MAX_EXHAUSTION, Math.max(0, c.exhaustion + step));
    setExhaustion(db, character.id, next);
    e.currentTarget.querySelectorAll<HTMLButtonElement>('button')[Math.max(1, next) - 1]?.focus();
  };
  const src = useMediaSrc();
  // Ohne Bild der Anfangsbuchstabe: Sechs gleiche Schwert-Symbole würden niemanden unterscheiden.
  const face = (
    <span className="wf-portrait wf-tisch-mate__face" aria-hidden>
      {character.image ? (
        <img src={src(character.image)} alt="" />
      ) : (
        character.name.trim().charAt(0).toUpperCase() || '?'
      )}
    </span>
  );
  return (
    <div
      className={cx(
        'wf-tisch-mate',
        apart && 'wf-tisch-mate--apart',
        fate && 'wf-tisch-mate--fallen',
      )}
      data-tone={mark.tone}
    >
      {sheet ? (
        <a
          className="wf-tisch-mate__sheet"
          href={sheet}
          target="_blank"
          rel="noreferrer noopener"
          title={`Charakterbogen von ${character.name} öffnen`}
          aria-label={`Charakterbogen von ${character.name} öffnen`}
        >
          {face}
          <ExternalLink aria-hidden />
        </a>
      ) : (
        face
      )}
      <div className="wf-tisch-mate__main">
        <div className="wf-tisch-mate__head">
          <button
            type="button"
            className="wf-tisch-mate__name"
            title={[character.name, ...mark.detail, 'Klick: Kurzblick auf der Bühne'].join('\n')}
            onClick={() => openPeek(character.id, ids)}
          >
            {character.name}
          </button>
          <button
            type="button"
            className="wf-tisch-mate__write"
            title={`${character.name} in die Mitschrift setzen – wer hat was getan?`}
            aria-label={`${character.name} in die Mitschrift setzen`}
            onClick={() => nameIntoJournal({ id: character.id, name: character.name })}
          >
            <Feather aria-hidden />
          </button>
        </div>
        <div className="wf-tisch-mate__stats">
          <div
            className="wf-tisch-pips"
            role="group"
            aria-label={`Erschöpfung von ${character.name}: ${c.exhaustion} von ${MAX_EXHAUSTION}`}
            title={exhaustionEffect(c.exhaustion)}
            data-level={c.exhaustion}
            onKeyDown={onPipKey}
          >
            {LEVELS.map((level) => (
              <button
                key={level}
                type="button"
                className="wf-tisch-pip"
                aria-label={`Erschöpfung ${level}`}
                aria-pressed={level <= c.exhaustion}
                tabIndex={level === focusLevel ? 0 : -1}
                onClick={() =>
                  setExhaustion(db, character.id, exhaustionAfterClick(c.exhaustion, level))
                }
              >
                <i />
              </button>
            ))}
          </div>
          <span
            className="wf-tisch-mate__sense wf-num"
            title={
              c.passivePerception === null
                ? 'Passive Wahrnehmung ist noch nicht eingetragen.'
                : `Passive Wahrnehmung ${c.passivePerception}`
            }
          >
            <Eye aria-hidden />
            {c.passivePerception ?? '–'}
          </span>
        </div>
        {/* Schicksal, abseits, Zustände und der ruhende Zweite stehen in eigener Zeile – in der
            engen Reihe neben den Marken blieben ihnen kaum 30 Bildpunkte. */}
        {(fate || apart || c.conditions.length > 0 || resting) && (
          <div className="wf-tisch-mate__more">
            {(fate || apart || c.conditions.length > 0) && (
              <span
                className="wf-tisch-mate__notes"
                title={[
                  fate && `Schicksal: ${fate}`,
                  apart && `Abseits der Gruppe: ${whereabouts}`,
                  c.conditions.length > 0 && `Zustände: ${c.conditions.join(', ')}`,
                ]
                  .filter(Boolean)
                  .join('\n')}
              >
                {fate && <span className="wf-tisch-mate__fate">{fate}</span>}
                {apart && (
                  <span className="wf-tisch-mate__apart">
                    <MapPin aria-hidden />
                    {whereabouts}
                  </span>
                )}
                {c.conditions.length > 0 && (
                  <span className="wf-tisch-mate__conditions">{c.conditions.join(', ')}</span>
                )}
              </span>
            )}
            {/* Zwei Gefährten, ein Körper: wer gerade ruht, steht leise dabei – ein Klick wechselt. */}
            {resting && (
              <span className="wf-tisch-mate__body">
                <span className="wf-tisch-mate__bodylabel">ruht:</span>
                <BodySwitch character={character} />
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Meldungen stehen unten rechts. Solange die Reihe da ist, rücken sie über sie
 * (`--wf-toast-lift`, `ui.css`), sonst schluckt eine Meldung nach dem Festhalten den nächsten
 * Klick auf eine Feder oder „Wer macht was …“.
 */
function useToastsAbove(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const lift = () =>
      root.style.setProperty(
        '--wf-toast-lift',
        `${Math.max(0, window.innerHeight - el.getBoundingClientRect().top)}px`,
      );
    lift();
    const watch = new ResizeObserver(lift);
    watch.observe(el);
    window.addEventListener('resize', lift);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', lift);
      root.style.removeProperty('--wf-toast-lift');
    };
  }, [ref]);
}

export function CompanionStrip() {
  const data = useData();
  const list = useMemo(() => companions(data), [data]);
  const ids = useMemo(() => list.map((m) => m.character.id), [list]);
  const split = isSplit(data);
  const strip = useRef<HTMLElement>(null);
  useToastsAbove(strip);
  return (
    <section ref={strip} className="wf-tisch-party" aria-label="Gefährten">
      {/* Ein Zeichen statt der senkrechten Schrift – die hielte die Reihe höher als nötig. */}
      <Link
        href="/gruppe"
        className="wf-tisch-party__label"
        title="Gefährten – zur Gruppe"
        aria-label="Gefährten – zur Gruppe"
      >
        <Users aria-hidden />
      </Link>
      {list.length === 0 ? (
        <div className="wf-tisch-party__empty">
          <Swords aria-hidden />
          <span>
            Noch keine aktiven Gefährten. Hier stehen Erschöpfung, Zustände und passive Wahrnehmung
            der Gruppe.
          </span>
          <Link href="/gruppe" className="wf-btn wf-btn--sm">
            Gefährten anlegen
          </Link>
        </div>
      ) : (
        <>
          <div className="wf-tisch-party__list" style={{ '--mates': list.length } as CSSProperties}>
            {list.map((companion) => (
              <Mate key={companion.character.id} companion={companion} ids={ids} />
            ))}
          </div>
          {(split || list.length > 1) && (
            <div className="wf-tisch-party__split">
              {split ? <GroupsButton /> : <SplitButton iconOnly={list.length > 4} />}
            </div>
          )}
        </>
      )}
    </section>
  );
}
