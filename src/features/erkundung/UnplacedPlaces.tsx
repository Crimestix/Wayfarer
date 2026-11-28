/**
 * „Noch nicht auf der Karte“ – in der Übersicht der Hexkarte (kein Feld gewählt): die Orte der
 * Gebiete und des Ortes der Karte, die noch auf keinem Feld stehen (`unplacedPlaces`), dazu eine
 * Suche über alle Orte der Welt. Ein Ort wird auf ein Feld gezogen – oder angeklickt und dann das
 * Feld angeklickt (`placeDrag.ts`). „Namen eintragen“ legt viele auf einmal an: ein Name je Zeile,
 * Vorhandenes wird genommen, Neues entsteht als Platzhalter im Ort der Karte (`enterNames`).
 * „Orte aus der Welt“ setzt Orte mit Lage auf ihr Feld (`placeWorldPlaces`).
 *
 * Jeder Handgriff ist ein Schritt für Strg+Z und eine Meldung.
 */
import { useMemo, useState } from 'react';
import { useData, useDb } from '../../data/hooks';
import type { Area } from '../../domain/schema';
import { Button, Input, TextArea, toast, useHoldDraft } from '../../ui';
import type { HexEditor } from './HexEditor';
import { placeWorldPlaces } from './actions';
import { endPlaceDrag, startPlaceDrag, usePlaceDrag } from './placeDrag';
import { UNPLACED_SHOWN, mapBelow, mapPlace, unplacedPlaces } from './quickAdd';
import { enterNames } from './quickAddActions';

const UNDO = 'Strg+Z nimmt es zurück.';

/**
 * Eben eingetragene Namen je Karte – sie bleiben vorn in der Liste, auch wenn zwischendurch ein Feld
 * offen war. Nur Ansicht, solange die App läuft, nie Spielstand.
 */
const enteredOn = new Map<string, string[]>();

export function UnplacedPlaces({ area, editor }: { area: Area; editor: HexEditor }) {
  const db = useDb();
  const data = useData();
  const drag = usePlaceDrag();
  const [query, setQuery] = useState('');
  /** Eben eingetragene Namen – sie stehen vorn. */
  const [first, setFirstState] = useState<string[]>(() => enteredOn.get(area.id) ?? []);
  const setFirst = (ids: string[]) => {
    enteredOn.set(area.id, ids);
    setFirstState(ids);
  };
  const [writing, setWriting] = useState(false);
  const [names, setNames] = useState('');
  useHoldDraft(names.trim() !== '', `hexkarte-namen-${area.id}`);
  const places = useMemo(
    () => unplacedPlaces(data, area, query, first),
    [data, area, query, first],
  );
  const owner = mapPlace(data, area);
  const ownerName = owner ? (data.entities[owner]?.name ?? '') : '';

  const enter = () => {
    const done = enterNames(db, names, owner, mapBelow(area));
    if (!done) return;
    if (done.created) editor.recordAction(done.undo);
    setFirst(done.ids);
    setNames('');
    setWriting(false);
    setQuery('');
    const parts = [
      done.created ? `${done.created} neu als Platzhalter${ownerName ? ` in „${ownerName}“` : ''}` : '',
      done.taken ? `${done.taken} gab es schon` : '',
    ].filter(Boolean);
    toast({
      slot: 'hexkarte',
      title: done.ids.length ? `${done.ids.length} Orte zum Setzen bereit` : 'Kein Ort eingetragen',
      body: [
        parts.join(', ') + (parts.length ? '. ' : ''),
        done.other.length ? `Schon in der Welt, aber kein Ort: ${done.other.join(', ')}. ` : '',
        done.ids.length ? 'Zieh sie auf ihr Feld. ' : '',
        done.created ? UNDO : '',
      ]
        .join('')
        .trim(),
    });
  };

  const fromWorld = () => {
    const done = placeWorldPlaces(db, area.id);
    const added = done?.added ?? 0;
    if (added && done) editor.recordAction(done.undo);
    toast({
      slot: 'hexkarte',
      title: added ? `${added} Orte aus der Welt gesetzt` : 'Keine weiteren Orte mit Lage',
      ...(added ? { body: UNDO } : {}),
    });
  };

  return (
    <section className="wf-erk-inspect__part" aria-label="Noch nicht auf der Karte">
      <h4 className="wf-caps">Noch nicht auf der Karte</h4>
      <Input
        value={query}
        placeholder="Ort der Welt suchen …"
        aria-label="Ort suchen, der noch nicht auf der Karte steht"
        onChange={(event) => setQuery(event.target.value)}
      />
      {places.length > 0 ? (
        <>
          <div className="wf-erk-placehere__free">
            {places.map((place) => (
              <Button
                key={place.id}
                size="sm"
                variant="ghost"
                data-place-source
                aria-pressed={drag?.armed && drag.placeId === place.id ? true : undefined}
                title={`„${place.name}“ auf ein Feld ziehen – oder anklicken und dann das Feld anklicken`}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.preventDefault();
                  startPlaceDrag({ placeId: place.id, name: place.name, from: null, armed: false });
                }}
                onClick={() =>
                  drag?.armed && drag.placeId === place.id
                    ? endPlaceDrag()
                    : startPlaceDrag({ placeId: place.id, name: place.name, from: null, armed: true })
                }
              >
                {place.name}
              </Button>
            ))}
          </div>
          <p className="wf-erk-detail__where">
            {drag?.armed
              ? `„${drag.name}“: Klick aufs Feld setzt ihn. Escape lässt ihn fallen.`
              : `Auf ein Feld ziehen – oder anklicken, dann das Feld.${places.length >= UNPLACED_SHOWN ? ' Die Suche findet weitere.' : ''}`}
          </p>
        </>
      ) : (
        <p className="wf-erk-detail__where">
          {query.trim()
            ? 'Kein Ort dieses Namens, der noch nicht auf der Karte steht. Ein neuer Ort entsteht im Feld über „Was ist hier?“ oder hier unter „Namen eintragen“.'
            : 'Alle Orte der Gebiete dieser Karte stehen schon auf einem Feld. Die Suche findet jeden Ort der Welt.'}
        </p>
      )}
      {writing ? (
        <div className="wf-col" style={{ gap: 'var(--s-1)' }}>
          <TextArea
            value={names}
            rows={4}
            autoFocus
            aria-label="Namen eintragen, einen je Zeile"
            placeholder="Ein Name je Zeile"
            onChange={(event) => setNames(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                setWriting(false);
                setNames('');
              }
            }}
          />
          <p className="wf-erk-detail__where">
            Was es schon gibt, wird genommen; Neues entsteht als Platzhalter
            {ownerName ? ` in „${ownerName}“` : ''}. Auf die Karte kommt dabei noch nichts.
          </p>
          <span className="wf-row" style={{ gap: 'var(--s-1)' }}>
            <Button size="sm" disabled={!names.trim()} onClick={enter}>
              Eintragen
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setWriting(false);
                setNames('');
              }}
            >
              Abbrechen
            </Button>
          </span>
        </div>
      ) : (
        <span className="wf-row" style={{ gap: 'var(--s-1)', flexWrap: 'wrap' }}>
          <Button size="sm" variant="ghost" onClick={() => setWriting(true)}>
            Namen eintragen
          </Button>
          {area.seed !== null && (
            <Button
              size="sm"
              variant="ghost"
              title="Orte mit einer Lage in der Welt auf ihr Feld setzen"
              onClick={fromWorld}
            >
              Orte aus der Welt
            </Button>
          )}
        </span>
      )}
    </section>
  );
}
