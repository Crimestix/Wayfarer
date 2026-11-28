/**
 * „Karte füllen“ im Kopf jeder Hexkarte (Entscheidung des Spielleiters, 28. 11.: „Vorschläge auch
 * oben“): ein kleines Menü für die Dichte, danach eine Meldung mit der Zahl und „Rückgängig“ – kein
 * Dialog. Alles bleibt gestrichelt, bis es angenommen ist; „N“ führt von Vorschlag zu Vorschlag.
 * Gerechnet wird in `fillArea`.
 */
import { ChevronDown, Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { useDb } from '../../data/hooks';
import type { Area } from '../../domain/schema';
import { Button, MenuItem, Popover, toast } from '../../ui';
import { fillArea } from './actions';
import { DENSITY_LABEL, type Density } from './freeMap';
import type { HexEditor } from './HexEditor';
import { fillBlocker, type FillBlocker } from './proposals';

const CHOICES: { density: Density; label: string; hint: string }[] = [
  { density: 'sparse', label: 'Spärlich', hint: 'hier und da etwas, die meisten Felder bleiben leer' },
  { density: 'busy', label: 'Belebt', hint: 'etwa doppelt so viel' },
];

/** In Worten, was „Karte füllen“ vorgeschlagen hat. */
function filledWords(done: { fields: number; lairs: number }): string {
  const parts = [
    done.fields && `${done.fields} ${done.fields === 1 ? 'Feld' : 'Felder'}`,
    done.lairs && `${done.lairs} ${done.lairs === 1 ? 'Bau' : 'Baue'}`,
  ].filter(Boolean);
  return `${parts.join(' und ')} mit Vorschlag. Sie gelten erst, wenn du sie annimmst – N führt von einem zum nächsten.`;
}

/** Warum nichts dazukam – in Worten, die weiterhelfen. */
const BLOCKED: Record<FillBlocker, string> = {
  'no-cave':
    'Noch führt kein Gang durch den Fels. Grab erst Gänge und Höhlen mit dem Pinsel – oder leg die Karte „Mit Gangnetz“ neu an.',
  'all-done':
    'Die übrigen Felder sind schon so voll wie gewählt, von dir beschrieben oder weggeklickt.',
};

export function FillMap({ area, editor }: { area: Area; editor: HexEditor }) {
  const db = useDb();
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const fill = (density: Density) => {
    setOpen(false);
    const done = fillArea(db, area.id, density);
    if (!done) return;
    // Ein Schritt im Verlauf: Strg+Z nimmt Felder und Baue zusammen zurück.
    if (done.fields || done.lairs || done.cleared) editor.recordAction(done.undo);
    if (!done.fields && !done.lairs) {
      toast({
        slot: 'hexkarte',
        title: 'Nichts zu füllen',
        body: BLOCKED[fillBlocker(db.getSnapshot().areas[area.id] ?? area)],
        ...(done.cleared ? { action: { label: 'Rückgängig', run: done.undo } } : {}),
      });
      return;
    }
    toast({
      slot: 'hexkarte',
      title: `Karte gefüllt (${DENSITY_LABEL[density]})`,
      body: `${filledWords(done)} Strg+Z nimmt es zurück.`,
      action: { label: 'Rückgängig', run: done.undo },
    });
  };
  return (
    <>
      <span ref={anchor}>
        <Button
          size="sm"
          icon={<Sparkles />}
          aria-haspopup="menu"
          aria-expanded={open}
          title="Vorschläge für leere Felder würfeln – Gemaltes, Angenommenes und Weggeklicktes bleibt"
          onClick={() => setOpen((o) => !o)}
        >
          Karte füllen <ChevronDown aria-hidden />
        </Button>
      </span>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} align="right" width={300}>
        {CHOICES.map((choice) => (
          <MenuItem
            key={choice.density}
            active={choice.density === 'sparse'}
            onClick={() => fill(choice.density)}
          >
            <b>{choice.label}</b>
            <span className="wf-mute"> – {choice.hint}</span>
          </MenuItem>
        ))}
      </Popover>
    </>
  );
}
