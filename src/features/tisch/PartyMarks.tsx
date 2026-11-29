/**
 * Die Gefährten im Kopf des Spieltischs: je Gefährte eine kleine Marke mit Namen und einem Wort
 * (`markOf`), daneben die Feder – ein Klick setzt den Namen in die Mitschrift. Ein Klick auf den
 * Namen öffnet die Einzelheiten (`MateCard`). Am Ende der Reihe „Wer macht was …“, bei getrennten
 * Wegen davor die Teilgruppen. Wird es eng, fällt erst das Wort weg – der Name bleibt immer lesbar.
 */
import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Link } from 'wouter';
import { Feather, Split, Users } from 'lucide-react';
import { useData } from '../../data/hooks';
import { restingIn } from '../../domain/body';
import { isSplit, partyOverview } from '../../domain/party';
import { Button, Popover } from '../../ui';
import { MateCard } from './Companions';
import { nameIntoJournal } from './journalInsert';
import { companions, markOf, marksFitWithWords, type Companion } from './model';
import { MergeDialog, PartyGroupBar, SplitButton, SplitDialog } from './PartyGroups';

function Mark({ companion }: { companion: Companion }) {
  const data = useData();
  const { character } = companion;
  const resting = restingIn(data, character.id);
  const mark = markOf(companion, resting?.name ?? null);
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className="wf-tisch-mark" data-tone={mark.tone}>
      <button
        ref={anchor}
        type="button"
        className="wf-tisch-mark__main"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${character.name}: ${mark.said}`}
        title={[character.name, ...mark.detail, 'Klick: Einzelheiten'].join('\n')}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="wf-tisch-mark__name">{character.name}</span>
        <span className="wf-tisch-mark__word">{mark.word}</span>
      </button>
      <button
        type="button"
        className="wf-tisch-mark__write"
        title={`${character.name} in die Mitschrift setzen – wer hat was getan?`}
        aria-label={`${character.name} in die Mitschrift setzen`}
        onClick={() => nameIntoJournal({ id: character.id, name: character.name })}
      >
        <Feather aria-hidden />
      </button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        width={320}
        className="wf-tisch-matecard"
      >
        <MateCard companion={companion} onDone={() => setOpen(false)} />
      </Popover>
    </div>
  );
}

/** Getrennte Wege: welche Teilgruppe geleitet wird – Umschalter, Nachholen, Zusammenführen. */
function GroupsButton() {
  const data = useData();
  const view = useMemo(() => partyOverview(data), [data]);
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<'split' | 'merge' | null>(null);
  const led = view.rows.find((row) => row.group.led);
  const openDialog = (which: 'split' | 'merge') => () => {
    setOpen(false);
    setDialog(which);
  };
  return (
    <>
      <Button
        ref={anchor}
        size="sm"
        icon={<Split />}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`Getrennte Wege: ${view.rows.length} Teilgruppen${
          led ? ` – du leitest ${led.names.join(', ')}` : ''
        }. Klick: umschalten, nachholen, zusammenführen.`}
        onClick={() => setOpen((o) => !o)}
      >
        Teilgruppen {view.rows.length}
      </Button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        align="right"
        width={720}
        className="wf-tisch-groupsmenu"
      >
        <PartyGroupBar onSplit={openDialog('split')} onMerge={openDialog('merge')} />
      </Popover>
      {dialog === 'split' && <SplitDialog onClose={() => setDialog(null)} />}
      {dialog === 'merge' && <MergeDialog onClose={() => setDialog(null)} />}
    </>
  );
}

/** Abstand zwischen Name und Wort und zwischen den Marken – wie in `tisch.css`. */
const INNER_GAP = 4;
const MARK_GAP = 3;

/**
 * Passen alle Marken mit Wort in die Reihe? Gemessen am Inhalt (auch ein weggeblendetes Wort hat
 * seine `scrollWidth`), nie am Ergebnis – so springt die Reihe nicht hin und her.
 */
function useWordsFit(box: RefObject<HTMLDivElement | null>, deps: unknown): boolean {
  const [fit, setFit] = useState(true);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const listEl = el.querySelector<HTMLElement>('.wf-tisch-marks__list');
      if (!listEl) return;
      const others = [...el.children]
        .filter((child) => child !== listEl)
        .reduce((sum, child) => sum + child.getBoundingClientRect().width + 8, 0);
      const marks = [...listEl.querySelectorAll<HTMLElement>('.wf-tisch-mark')].map((mark) => {
        const name = mark.querySelector<HTMLElement>('.wf-tisch-mark__name');
        const word = mark.querySelector<HTMLElement>('.wf-tisch-mark__word');
        const shownName = name?.getBoundingClientRect().width ?? 0;
        const shownWord = word?.getBoundingClientRect().width ?? 0;
        const shownInner = shownWord > 0 ? INNER_GAP : 0;
        return {
          chrome: mark.getBoundingClientRect().width - shownName - shownWord - shownInner,
          name: name?.scrollWidth ?? 0,
          word: word?.scrollWidth ?? 0,
        };
      });
      setFit(marksFitWithWords(el.clientWidth - others, marks, INNER_GAP, MARK_GAP));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [box, deps]);
  return fit;
}

export function PartyMarks() {
  const data = useData();
  const list = useMemo(() => companions(data), [data]);
  const split = isSplit(data);
  const box = useRef<HTMLDivElement>(null);
  const wordsFit = useWordsFit(box, list);
  if (list.length === 0)
    return (
      <div className="wf-tisch-marks">
        <Link
          href="/gruppe"
          className="wf-tisch-mark wf-tisch-mark--empty"
          title="Noch keine aktiven Gefährten. Hier stehen dann Zustände, Erschöpfung und passive Wahrnehmung der Gruppe."
        >
          <Users aria-hidden />
          Gefährten anlegen
        </Link>
      </div>
    );
  return (
    <div
      ref={box}
      className="wf-tisch-marks"
      data-tight={wordsFit ? undefined : true}
      aria-label="Gefährten"
      role="group"
    >
      <div className="wf-tisch-marks__list">
        {list.map((companion) => (
          <Mark key={companion.character.id} companion={companion} />
        ))}
      </div>
      {split ? <GroupsButton /> : list.length > 1 ? <SplitButton iconOnly /> : null}
    </div>
  );
}
