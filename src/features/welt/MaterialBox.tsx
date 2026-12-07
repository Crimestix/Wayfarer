/**
 * Die Mappe auf einem Text oder einer Geschichte (F05): was zur Arbeit daran gehört, mit einem Klick
 * zu öffnen; „Anheften“ sucht in allem, zuletzt Bearbeitetes zuerst. Und der Rückweg auf dem
 * Material: „Liegt in der Mappe von …“. Nur Verweise – nichts wird kopiert oder verschoben.
 */
import { useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Paperclip, X } from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import type { MaterialRef } from '../../domain/schema';
import { focusOn } from '../../shell/focus';
import { CreateDialog as NewHexMapDialog } from '../erkundung/CreateDialog';
import { Input, MenuItem, Popover, toast } from '../../ui';
import {
  materialChoices,
  materialEnter,
  materialHandouts,
  materialOf,
  newDungeonIn,
  newHandoutIn,
  ownerRef,
  pinMaterial,
  pinNewArea,
  pinnedIn,
  sameRef,
  unpinHandout,
  unpinMaterial,
  type MadeMaterial,
  type MaterialOwner,
} from './material';
import './material.css';
import { pathAllowed, useTool, useTools } from '../../shell/tools';

const SHOWN_CHOICES = 12;

export function MaterialBox({ owner: given }: { owner: MaterialOwner }) {
  const data = useData();
  // Der Aufrufer baut den Besitzer bei jedem Zeichnen neu – gemerkt wird nach Art und Kennung.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const owner = useMemo(() => given, [given.type, given.id]);
  const db = useDb();
  // Was zu einem ausgeschalteten Werkzeug gehört, steht nicht da (`shell/tools.ts`).
  const tools = useTools();
  const shown = useMemo(() => (href: string) => pathAllowed(tools, href), [tools]);
  const hexOn = tools.has('hexkarten');
  const dungeonsOn = tools.has('dungeons');
  const items = useMemo(() => materialOf(data, owner, shown), [data, owner, shown]);
  // Handouts gehören zu „Abend vorbereiten und Handouts“ (`shell/tools.ts`).
  const handoutsOn = useTool('abend');
  const handouts = useMemo(
    () => (handoutsOn ? materialHandouts(data, owner) : []),
    [data, owner, handoutsOn],
  );
  const [, navigate] = useLocation();
  /** Das Fenster „Neue Hexkarte“ ist offen – die Karte kommt danach in die Mappe. */
  const [newMap, setNewMap] = useState(false);
  const back = useMemo(() => pinnedIn(data, ownerRef(data, owner), shown), [data, owner, shown]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const anchor = useRef<HTMLButtonElement>(null);
  /** Die mit den Pfeiltasten markierte Zeile; null = keine. */
  const [marked, setMarked] = useState<number | null>(null);
  const candidates = useMemo(() => {
    if (!open) return [];
    const self = ownerRef(data, owner);
    return materialChoices(data, shown).filter(
      (c) => !sameRef(c.ref, self) && !items.some((i) => sameRef(i.ref, c.ref)),
    );
  }, [open, data, owner, items, shown]);
  const choices = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return candidates
      .filter((c) => !needle || c.title.toLowerCase().includes(needle))
      .slice(0, SHOWN_CHOICES);
  }, [candidates, query]);
  const move = (step: 1 | -1) => {
    if (!choices.length) return setMarked(null);
    if (marked === null) return setMarked(step > 0 ? 0 : choices.length - 1);
    setMarked((marked + step + choices.length) % choices.length);
  };

  const pin = (ref: MaterialRef) => {
    const undo = pinMaterial(db, owner, ref);
    setOpen(false);
    setQuery('');
    setMarked(null);
    if (undo)
      toast({ title: 'Angeheftet', action: { label: 'Rückgängig', run: undo }, slot: 'material' });
  };
  /** Neues Material ist entstanden: angeheftet, geöffnet, mit Rückgängig. */
  const made = (result: MadeMaterial | null, what: string, focus?: () => void) => {
    setOpen(false);
    setQuery('');
    setMarked(null);
    if (!result) return;
    toast({
      title: `${what} angelegt und angeheftet`,
      action: { label: 'Rückgängig', run: result.undo },
      slot: 'material',
    });
    focus?.();
    navigate(result.href);
  };
  const unpinPaper = (id: string, title: string) => {
    const undo = unpinHandout(db, id);
    toast({
      title: `„${title}“ aus der Mappe genommen`,
      body: 'Das Handout bleibt bestehen, nur ohne Geschichte.',
      action: { label: 'Rückgängig', run: undo },
      slot: 'material',
    });
  };
  const unpin = (ref: MaterialRef, title: string) => {
    const undo = unpinMaterial(db, owner, ref);
    toast({
      title: `„${title}“ aus der Mappe genommen`,
      body: 'Es selbst bleibt bestehen.',
      action: { label: 'Rückgängig', run: undo },
      slot: 'material',
    });
  };

  return (
    <div
      className="wf-welt-material"
      aria-label="Mappe"
      data-empty={items.length === 0 && handouts.length === 0 && back.length === 0 ? '' : undefined}
    >
      {items.length + handouts.length > 0 && (
        <span className="wf-welt-material__title">
          <Paperclip aria-hidden /> Mappe
        </span>
      )}
      {items.map((item) => (
        <span key={`${item.ref.type}:${item.ref.id}`} className="wf-welt-material__item">
          <Link href={item.href}>
            <span className="wf-welt-material__kind">{item.label}</span> {item.title}
          </Link>
          <button
            type="button"
            aria-label={`${item.title} aus der Mappe nehmen`}
            title="Aus der Mappe nehmen"
            onClick={() => unpin(item.ref, item.title)}
          >
            <X aria-hidden />
          </button>
        </span>
      ))}
      {handouts.map((paper) => (
        <span key={`handout:${paper.id}`} className="wf-welt-material__item">
          <Link href="/handouts" onClick={() => focusOn({ type: 'handout', id: paper.id })}>
            <span className="wf-welt-material__kind">Handout</span> {paper.title}
          </Link>
          <button
            type="button"
            aria-label={`${paper.title} aus der Mappe nehmen`}
            title="Aus der Mappe nehmen – das Handout bleibt"
            onClick={() => unpinPaper(paper.id, paper.title)}
          >
            <X aria-hidden />
          </button>
        </span>
      ))}
      <button
        ref={anchor}
        type="button"
        className="wf-welt-material__add"
        onClick={() => setOpen((v) => !v)}
        title="Text, Geschichte, Karte oder Eintrag hierher heften – nur ein Verweis"
      >
        {items.length + handouts.length ? (
          '+ Anheften'
        ) : (
          <>
            <Paperclip aria-hidden /> Material anheften
          </>
        )}
      </button>
      {back.length > 0 && (
        <span className="wf-welt-material__back">
          Liegt in der Mappe von{' '}
          {back.map((item, i) => (
            <span key={`${item.ref.type}:${item.ref.id}`}>
              {i > 0 && ', '}
              <Link href={item.href}>{item.title}</Link>
            </span>
          ))}
        </span>
      )}
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} width={320}>
        <div className="wf-welt-material__pick">
          <Input
            autoFocus
            value={query}
            placeholder="Suchen …"
            aria-label="Material suchen"
            onChange={(e) => {
              setQuery(e.target.value);
              setMarked(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                move(e.key === 'ArrowDown' ? 1 : -1);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                // Nur die markierte Zeile oder der genaue Name – nie ein ähnlicher Treffer.
                const ref = materialEnter(choices, marked, query, candidates);
                if (ref) pin(ref);
              }
            }}
          />
          {choices.map((choice, index) => (
            <MenuItem
              key={`${choice.ref.type}:${choice.ref.id}`}
              active={index === marked}
              onClick={() => pin(choice.ref)}
            >
              <span className="wf-welt-material__kind">{choice.label}</span> {choice.title}
            </MenuItem>
          ))}
          {choices.length === 0 && <p className="wf-welt-material__none">Nichts gefunden.</p>}
          {(hexOn || dungeonsOn || (owner.type === 'story' && handoutsOn)) && (
            <div className="wf-welt-material__new" aria-label="Neu anlegen">
              {hexOn && (
                <MenuItem
                  onClick={() => {
                    setOpen(false);
                    setNewMap(true);
                  }}
                >
                  + Neue Hexkarte
                </MenuItem>
              )}
              {dungeonsOn && (
                <MenuItem onClick={() => made(newDungeonIn(db, owner, query), 'Dungeon')}>
                  + Neuer Dungeon{query.trim() ? ` „${query.trim()}“` : ''}
                </MenuItem>
              )}
              {owner.type === 'story' && handoutsOn && (
                <MenuItem
                  onClick={() => {
                    const result = newHandoutIn(db, owner, query);
                    made(
                      result,
                      'Handout',
                      result ? () => focusOn({ type: 'handout', id: result.id }) : undefined,
                    );
                  }}
                >
                  + Neues Handout{query.trim() ? ` „${query.trim()}“` : ''}
                </MenuItem>
              )}
            </div>
          )}
        </div>
      </Popover>
      {newMap && hexOn && (
        <NewHexMapDialog
          onClose={() => setNewMap(false)}
          onCreated={(areaId) => {
            setNewMap(false);
            made(pinNewArea(db, owner, areaId), 'Hexkarte');
          }}
        />
      )}
    </div>
  );
}

/** Nur der Rückweg – für Material ohne eigene Mappe (Wegenetz, Hexkarte, Dungeon). */
export function MaterialBack({ refTo }: { refTo: MaterialRef }) {
  const data = useData();
  const { type, id } = refTo;
  const tools = useTools();
  const back = useMemo(
    () => pinnedIn(data, { type, id }, (href) => pathAllowed(tools, href)),
    [data, type, id, tools],
  );
  if (!back.length) return null;
  return (
    <span className="wf-welt-material__back">
      <Paperclip aria-hidden /> Liegt in der Mappe von{' '}
      {back.map((item, i) => (
        <span key={`${item.ref.type}:${item.ref.id}`}>
          {i > 0 && ', '}
          <Link href={item.href}>{item.title}</Link>
        </span>
      ))}
    </span>
  );
}
