/**
 * Die ruhige Zeile unter der Karte (Bauplan Schritt 3, `docs/HEXKARTE-BELEBEN.md`): was auf dem
 * Feld unter dem Zeiger ist – „Wald · Grauforst · Köhlerlager (Vorschlag) · Wolf 3“. Sie ersetzt die
 * Tooltips der Felder. Das Feld unter dem Zeiger steht in ihrem eigenen kleinen Zustand: Die Karte
 * zeichnet sich bei einer Mausbewegung nie neu, nur diese Zeile. Den Text baut `hoverText`.
 */
import { useEffect, useMemo, useState, type RefObject } from 'react';
import { sameHex } from '../../domain/hex';
import type { Area, CampaignData } from '../../domain/schema';
import { SLOT_HOVER, hoverText } from './mapLabels';

/** Was unter dem Zeiger liegt: ein Feld, ein leerer Platz am Rand oder der Name eines Gebiets. */
type Under =
  | { type: 'hex'; q: number; r: number; level: number }
  | { type: 'slot' }
  | { type: 'region'; regionId: string };

const ATTRS = '[data-hex], [data-place-at], [data-lair-at], [data-slot], [data-region-label]';

function underOf(target: EventTarget | null): Under | null {
  const el = target instanceof Element ? target.closest(ATTRS) : null;
  if (!el) return null;
  if (el.hasAttribute('data-slot')) return { type: 'slot' };
  const region = el.getAttribute('data-region-label');
  if (region) return { type: 'region', regionId: region };
  const value =
    el.getAttribute('data-hex') ?? el.getAttribute('data-place-at') ?? el.getAttribute('data-lair-at');
  if (!value) return null;
  const [q, r, level] = value.split(',').map(Number);
  return { type: 'hex', q: q!, r: r!, level: level ?? 0 };
}

const same = (a: Under | null, b: Under | null): boolean => {
  if (!a || !b) return a === b;
  if (a.type === 'hex' && b.type === 'hex') return sameHex(a, b);
  if (a.type === 'region' && b.type === 'region') return a.regionId === b.regionId;
  return a.type === b.type;
};

export function HexHoverLine({
  target,
  area,
  data,
  prep,
}: {
  /** Die Fläche der Karte, über der die Maus fährt. */
  target: RefObject<HTMLElement | null>;
  area: Area;
  data: CampaignData;
  /** Vorbereiten: Vorschläge stehen mit „(Vorschlag)“ dabei; beim Spielen nie. */
  prep: boolean;
}) {
  const [under, setUnder] = useState<Under | null>(null);
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    const move = (event: PointerEvent) => {
      const next = underOf(event.target);
      setUnder((now) => (same(now, next) ? now : next));
    };
    const leave = () => setUnder(null);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
    };
  }, [target, prep]);
  const text = useMemo(() => {
    if (!under) return '';
    if (under.type === 'slot') return prep ? SLOT_HOVER : '';
    if (under.type === 'region') {
      const name = data.entities[under.regionId]?.name ?? 'Gebiet';
      return prep ? `Gebiet ${name} – ein Klick wählt alle seine Felder` : `Gebiet ${name}`;
    }
    const hex = area.hexes.find((entry) => sameHex(entry, under));
    return hex ? hoverText(data, area, hex, prep) : '';
  }, [under, area, data, prep]);
  return (
    <div className="wf-erk-hoverline" aria-live="off">
      {text && <span className="wf-erk-hoverline__text">{text}</span>}
    </div>
  );
}
