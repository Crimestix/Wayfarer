/**
 * „Was ist hier?“ – die Zeile oben im geöffneten Feld (oben wie unter der Erde): tippen, Eingabe.
 * Ein Name wird Ort (vorhanden oder als Platzhalter, im Gebiet des Feldes), ein Dungeon Dungeon,
 * „3 Wölfe“ ein Bau; freier Text wird Fundstelle, Verborgenes oder Notiz nur, wenn diese Zeile
 * gewählt ist (`quickAdd.ts`). Jeder Handgriff ist ein Schritt für Strg+Z und eine Meldung.
 *
 * Die Zeile hat den Fokus nur ohne Pinsel (Entscheidung des Spielleiters, 28. 11. 2026) – mit
 * Pinsel bringt die Eingabetaste oder ein Klick ihn hierher (`focusHexAddLine`). Ist das Feld leer,
 * stehen darunter die Orte, die noch nicht auf der Karte stehen – ein Klick setzt einen hierher, oder
 * er wird auf ein anderes Feld gezogen. Wurde ein Ort auf dieses Feld gezogen, auf dem schon einer
 * steht, fragt die Zeile leise: Tauschen oder Ersetzen (`placeDrag.ts`).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useData, useDb } from '../../data/hooks';
import { KIND_LABEL } from '../../domain/derive';
import { NO_STATS_LABEL } from '../../domain/creature';
import { hexKey, sameHex } from '../../domain/hex';
import type { Area, Hex } from '../../domain/schema';
import { Button, EntityPicker, toast, useHoldDraft } from '../../ui';
import type { HexEditor } from './HexEditor';
import { partLabel, PART_LABEL } from './proposals';
import {
  hexAddAction,
  hexAddRows,
  isHexAddChoice,
  moveHexAddMark,
  newPlaceParent,
  unplacedPlaces,
  type HexAddRow,
} from './quickAdd';
import { applyHexAdd, dropPlaceOnField } from './quickAddActions';
import { setPendingDrop, startPlaceDrag, usePendingDrop } from './placeDrag';

/** Bringt den Fokus in „Was ist hier?“ (Eingabetaste beim Auswählen). Gibt zurück, ob es die Zeile gibt. */
export function focusHexAddLine(): boolean {
  const input = document.querySelector<HTMLInputElement>('input[data-hex-add-line]');
  if (!input) return false;
  input.focus();
  return true;
}

/** Wie viele Orte ohne Feld unter der leeren Zeile stehen. */
const FREE_SHOWN = 8;

export function HexAddLine({
  area,
  hex,
  editor,
  onClose,
}: {
  area: Area;
  hex: Hex;
  editor: HexEditor;
  /** Escape in der leeren Zeile: das Feld schließen. */
  onClose: () => void;
}) {
  const db = useDb();
  const data = useData();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [marked, setMarked] = useState<number | null>(null);
  /** „liegt in“ von Hand: undefined = der Vorschlag, null = nirgends. */
  const [parent, setParent] = useState<string | null | undefined>(undefined);
  const [changeParent, setChangeParent] = useState(false);
  const field = hexKey(hex);
  // Ein angefangener Name hält den Abgleich an, bis er geschrieben ist (`ui/drafts.ts`).
  useHoldDraft(query.trim() !== '', `hexkarte-was-ist-hier-${area.id}`);
  // Ein anderes Feld: die Zeile beginnt leer. Ohne Pinsel hat sie gleich den Fokus.
  useEffect(() => {
    setQuery('');
    setMarked(null);
    setParent(undefined);
    setChangeParent(false);
    if (editor.tool === 'select') input.current?.focus({ preventScroll: true });
    // Nur beim Wechsel des Feldes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field]);
  const rows = useMemo(() => hexAddRows(data, area, hex, query), [data, area, hex, query]);
  const suggested = newPlaceParent(data, area, hex);
  const parentId = parent === undefined ? suggested : parent;
  const free = useMemo(
    () => (!query.trim() && !hex.placeId ? unplacedPlaces(data, area).slice(0, FREE_SHOWN) : []),
    [data, area, query, hex.placeId],
  );

  const pending = usePendingDrop();
  const asking =
    pending && pending.areaId === area.id && sameHex(pending.to, hex) && hex.placeId === pending.otherId
      ? pending
      : null;
  const answer = (mode: 'replace' | 'swap') => {
    if (!asking) return;
    setPendingDrop(null);
    const done = dropPlaceOnField(db, area.id, asking.placeId, asking.to, mode);
    if (done.type === 'problem') toast({ slot: 'hexkarte', title: done.title, body: done.body });
    if (done.type !== 'done') return;
    editor.commit(done.before);
    toast({ slot: 'hexkarte', title: done.title, body: done.body });
  };

  const run = (row: HexAddRow | null) => {
    if (!row) return;
    const done = applyHexAdd(db, area.id, hex, row, { parentId });
    if (!done) return;
    if ('problem' in done) {
      toast({ slot: 'hexkarte', title: done.title, body: done.problem });
      return;
    }
    if (done.hexesOnly) editor.commit(done.before);
    else editor.recordAction(done.undo);
    toast({ slot: 'hexkarte', title: done.title, ...(done.body ? { body: done.body } : {}) });
    setQuery('');
    setMarked(null);
    setParent(undefined);
    setChangeParent(false);
  };
  const placeFree = (placeId: string) => {
    const place = data.entities[placeId];
    if (place?.kind === 'place') run({ type: 'place', place, dungeon: null, elsewhere: false });
  };

  const name = (entityId: string | null) => (entityId ? (data.entities[entityId]?.name ?? '?') : '');
  const label = (row: HexAddRow) => {
    switch (row.type) {
      case 'place':
        return (
          <>
            <b>{row.place.name}</b> hierher
            {row.place.place.parentId && (
              <span className="wf-mute"> · in {name(row.place.place.parentId)}</span>
            )}
            {row.dungeon && <span className="wf-mute"> · mit Dungeon</span>}
            {row.elsewhere && <span className="wf-mute"> · zieht von seinem Feld hierher</span>}
          </>
        );
      case 'newPlace':
        return (
          <>
            „{row.name}“ neu als Ort
            <span className="wf-mute"> · Platzhalter</span>
          </>
        );
      case 'dungeon':
        return (
          <>
            Dungeon <b>{row.dungeon.name}</b>
            {hex.placeId ? ` – gehört dann zu ${name(hex.placeId)}` : ' hierher'}
          </>
        );
      case 'newDungeon':
        return (
          <>
            „{row.name}“ neu als Dungeon
            {hex.placeId && <span className="wf-mute"> · gehört zu {name(hex.placeId)}</span>}
          </>
        );
      case 'lair':
        return (
          <>
            Bau: <b>{row.creature.name}</b> ({row.count})
            {row.noStats && <span className="wf-mute"> · {NO_STATS_LABEL}</span>}
          </>
        );
      case 'newCreature':
        return (
          <>
            „{row.name}“ neu als Wesen, Bau mit {row.count}
            <span className="wf-mute"> · nur der Name, {NO_STATS_LABEL}</span>
          </>
        );
      case 'taken':
        return (
          <span className="wf-mute">
            „{row.entity.name}“ ist schon {KIND_LABEL[row.entity.kind]} – kein Ort
          </span>
        );
      case 'text':
        return (
          <>
            als{' '}
            {row.field === 'feature'
              ? partLabel(hex, 'site')
              : row.field === 'hidden'
                ? PART_LABEL.hidden
                : 'Notiz'}
          </>
        );
    }
  };
  const enter = hexAddAction(rows, marked, query);

  return (
    <div className="wf-erk-add">
      {asking && (
        <div className="wf-erk-add__ask" role="group" aria-label="Hier steht schon ein Ort">
          <span>
            <b>{name(asking.placeId)}</b> hierher? Hier steht <b>{name(asking.otherId)}</b>.
          </span>
          <span className="wf-row" style={{ gap: 'var(--s-1)' }}>
            {asking.canSwap && (
              <Button size="sm" variant="ghost" onClick={() => answer('swap')}>
                Tauschen
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => answer('replace')}>
              Ersetzen
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPendingDrop(null)}>
              Lassen
            </Button>
          </span>
        </div>
      )}
      <label className="wf-erk-add__label wf-caps" htmlFor={`${id}-in`}>
        Was ist hier?
      </label>
      <input
        id={`${id}-in`}
        ref={input}
        data-hex-add-line
        className="wf-input wf-erk-add__input"
        value={query}
        autoComplete="off"
        role="combobox"
        aria-expanded={rows.length > 0}
        aria-controls={`${id}-rows`}
        placeholder={hex.placeId ? 'Noch etwas: Dungeon, „3 Wölfe“, Notiz …' : 'Ort, Dungeon, „3 Wölfe“ …'}
        onChange={(event) => {
          setQuery(event.target.value);
          setMarked(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setMarked((at) => moveHexAddMark(rows, at, event.key === 'ArrowDown' ? 1 : -1));
          } else if (event.key === 'Enter') {
            event.preventDefault();
            run(enter);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            if (query) {
              setQuery('');
              setMarked(null);
            } else {
              input.current?.blur();
              onClose();
            }
          } else if (event.key === 'Delete' && !query && hex.placeId) {
            event.preventDefault();
            editor.removePlaceAt(hex);
          }
        }}
      />
      {rows.length > 0 && (
        <ul className="wf-erk-add__rows" id={`${id}-rows`} role="listbox">
          {rows.map((row, index) => (
            <li
              key={index}
              role="option"
              aria-selected={marked === index}
              aria-disabled={!isHexAddChoice(row) || undefined}
              data-enter={row === enter || undefined}
              className="wf-erk-add__row"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => (isHexAddChoice(row) ? run(row) : undefined)}
            >
              {row === enter && <kbd className="wf-erk-add__key">↵</kbd>}
              <span>{label(row)}</span>
              {row.type === 'newPlace' && (
                <span
                  className="wf-erk-add__parent"
                  onClick={(event) => event.stopPropagation()}
                >
                  liegt in: {parentId ? <b>{name(parentId)}</b> : 'nirgends'}{' '}
                  <button
                    type="button"
                    className="wf-erk-add__change"
                    aria-expanded={changeParent}
                    onClick={() => setChangeParent((open) => !open)}
                  >
                    ändern
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {changeParent && rows.some((row) => row.type === 'newPlace') && (
        <div className="wf-erk-add__pick">
          <EntityPicker
            create={{ onlyKinds: true }}
            value={parentId}
            onChange={(next) => {
              setParent(next);
              setChangeParent(false);
              input.current?.focus();
            }}
            kinds={['place']}
            placeholder="Liegt in … (leer: nirgends)"
          />
        </div>
      )}
      {free.length > 0 && (
        <div className="wf-erk-add__free" aria-label="Noch nicht auf der Karte">
          <span className="wf-erk-tools__caption">Noch nicht auf der Karte</span>
          <div className="wf-erk-placehere__free">
            {free.map((place) => (
              <Button
                key={place.id}
                size="sm"
                variant="ghost"
                data-place-source
                title={`„${place.name}“ auf dieses Feld setzen – oder auf ein anderes Feld ziehen`}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.preventDefault();
                  startPlaceDrag({ placeId: place.id, name: place.name, from: null, armed: false });
                }}
                onClick={() => placeFree(place.id)}
              >
                {place.name}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
