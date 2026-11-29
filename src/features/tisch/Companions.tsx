/**
 * Ein Gefährte im Einzelnen: Bild oder Charakterbogen, Name zur Seite, Feder, Erschöpfung zum
 * Anklicken, passive Wahrnehmung, Körperwechsel, Schicksal, abseits, Zustände. Steht am Spieltisch
 * im Popover einer Marke im Kopf (`PartyMarks`).
 */
import type { KeyboardEvent } from 'react';
import { Link } from 'wouter';
import { ExternalLink, Eye, Feather, MapPin, ScanEye } from 'lucide-react';
import { nameIntoJournal } from './journalInsert';
import { useData, useDb } from '../../data/hooks';
import { useMediaSrc } from '../../data/media';
import { FATE_LABEL } from '../../domain/chronicleKinds';
import { Button, cx, entityHref } from '../../ui';
import { restingIn } from '../../domain/body';
import { BodySwitch } from '../gruppe/parts';
import { setExhaustion } from './commands';
import { openPeek } from './peek';
import { MAX_EXHAUSTION, exhaustionAfterClick, exhaustionEffect, type Companion } from './model';

const LEVELS = Array.from({ length: MAX_EXHAUSTION }, (_, i) => i + 1);

export function MateCard({
  companion,
  onDone,
}: {
  companion: Companion;
  /** Nach einem Schritt, der woanders weitergeht (Kurzblick, Feder): das Popover schließen. */
  onDone?: () => void;
}) {
  const db = useDb();
  const { character, elsewhere, astray, sheet } = companion;
  const c = character.character;
  const apart = elsewhere !== null || astray;
  const resting = restingIn(useData(), character.id);
  const whereabouts = elsewhere ? elsewhere.name : 'nicht bei der Gruppe';
  /** Tot, verschollen …: Der Gefährte bleibt in der Leiste, aber gekennzeichnet. */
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
        <Link
          href={entityHref(character)}
          className="wf-tisch-mate__name wf-clamp-1"
          title={[
            character.name,
            c.className && `${c.className} ${c.level}`,
            c.player && `gespielt von ${c.player}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        >
          {character.name}
        </Link>
        <button
          type="button"
          className="wf-tisch-mate__write"
          title={`${character.name} in die Mitschrift setzen – wer hat was getan?`}
          aria-label={`${character.name} in die Mitschrift setzen`}
          onClick={() => {
            nameIntoJournal({ id: character.id, name: character.name });
            onDone?.();
          }}
        >
          <Feather aria-hidden />
        </button>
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
        {/* Zwei Gefährten, ein Körper: wer gerade ruht, steht leise dabei – ein Klick wechselt. */}
        {resting && (
          <div className="wf-tisch-mate__body">
            ruht: <BodySwitch character={character} />
          </div>
        )}
        {(fate || apart || c.conditions.length > 0) && (
          <div
            className="wf-tisch-mate__notes wf-clamp-1"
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
          </div>
        )}
        <Button
          size="sm"
          variant="ghost"
          icon={<ScanEye />}
          className="wf-tisch-mate__peek"
          title={`${character.name} im Kurzblick – mitten auf dem Spieltisch`}
          onClick={() => {
            openPeek(character.id);
            onDone?.();
          }}
        >
          Kurzblick
        </Button>
      </div>
    </div>
  );
}
