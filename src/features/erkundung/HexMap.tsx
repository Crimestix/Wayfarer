/** Die gezeichnete Hexkarte: Gelände, Besonderheiten, Orte und der direkte Weg. */
import { liveLairsOnArea } from '../../domain/landscape';
import { isLairProposal } from '../../domain/stock';
import { kindKeyOf } from '../../domain/hexKinds';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  HEX_DIRECTIONS,
  hexCenter,
  hexCorners,
  hexDistance,
  hexKey,
  sameHex,
  type HexCoord,
} from '../../domain/hex';
import { indexHexes, isRock, passagesFrom } from '../../domain/passages';
import type { Area, CampaignData, Hex, Terrain } from '../../domain/schema';
import { areaLine } from './generate';
import { CAVE_GROUND, CaveDefs, CaveLayer, LineLayer, isSolid, isUnderground } from './HexLayers';
import { GroundDefs, GroundLayer, landGroundOf } from './HexGround';
import { SymbolLayer } from './HexSymbols';
import { partyMeans } from '../../domain/mounts';
import { isLedFigure } from '../../domain/partyMap';
import { hexMinutes } from './travel';
import { hasAnyProposal } from './proposals';
import type { PressKeys } from './press';
import { endPlaceDrag, placeDragNow, startPlaceDrag, usePlaceDrag } from './placeDrag';
import { lairLabel, regionLabels, type RegionLabel } from './mapLabels';

/** Zeichen im Feld, je Gelände; gezeichnet in einem Feld der Größe 1 um den Ursprung. */
export const GLYPH: Record<Terrain, ReactNode> = {
  grassland: <path d="M-0.16 0.1 l0.05 -0.12 l0.05 0.12 M0.06 0.14 l0.05 -0.12 l0.05 0.12" />,
  forest: (
    <path d="M-0.2 0.14 l0.1 -0.24 l0.1 0.24 z M0.02 0.16 l0.11 -0.28 l0.11 0.28 z" data-fill />
  ),
  hills: <path d="M-0.26 0.1 q0.12 -0.22 0.24 0 M-0.02 0.12 q0.13 -0.24 0.26 0" />,
  mountains: <path d="M-0.28 0.16 l0.15 -0.32 l0.1 0.2 l0.07 -0.12 l0.14 0.24" />,
  swamp: (
    <path d="M-0.24 0.02 h0.2 M-0.06 0.12 h0.26 M0.04 -0.08 h0.18 M-0.14 0.02 v-0.1 M0.08 0.12 v-0.1" />
  ),
  desert: (
    <path d="M-0.18 -0.04 h0.001 M0.02 0.06 h0.001 M0.16 -0.08 h0.001 M-0.06 0.14 h0.001 M0.12 0.14 h0.001" />
  ),
  arctic: <path d="M0 -0.16 v0.32 M-0.14 -0.08 l0.28 0.16 M-0.14 0.08 l0.28 -0.16" />,
  coast: (
    <path d="M-0.24 0.06 q0.06 -0.08 0.12 0 t0.12 0 t0.12 0 t0.12 0 M-0.1 -0.1 h0.001 M0.1 -0.08 h0.001" />
  ),
  water: (
    <path d="M-0.24 -0.04 q0.06 -0.08 0.12 0 t0.12 0 t0.12 0 t0.12 0 M-0.24 0.1 q0.06 -0.08 0.12 0 t0.12 0 t0.12 0 t0.12 0" />
  ),
  underdark: <path d="M-0.2 -0.12 l0.06 0.2 l0.06 -0.2 M0.04 -0.12 l0.07 0.26 l0.07 -0.26" />,
  urban: <path d="M-0.14 0.12 v-0.16 l0.14 -0.1 l0.14 0.1 v0.16 z" />,
};

/**
 * Zeichen der Geländearten (`domain/hexKinds.ts`) – kleine Striche in Feldgröße 1. Arten ohne
 * eigenes Zeichen tragen das ihres Grundgeländes.
 */
export const KIND_GLYPH: Record<string, ReactNode> = {
  meadow: (
    <path d="M-0.2 0.1 v-0.08 M-0.12 0.1 v-0.12 M0 0.12 v-0.1 M0.1 0.1 v-0.14 M0.2 0.12 v-0.08" />
  ),
  farmland: <path d="M-0.24 -0.08 h0.48 M-0.24 0.02 h0.48 M-0.24 0.12 h0.48" />,
  valley: <path d="M-0.26 -0.1 q0.26 0.3 0.52 0" />,
  heath: (
    <path d="M-0.18 0.1 l0.04 -0.08 l0.04 0.08 M0.02 0.12 l0.04 -0.08 l0.04 0.08 M-0.08 -0.04 l0.04 -0.08 l0.04 0.08" />
  ),
  steppe: (
    <path d="M-0.24 0.06 h0.12 M-0.04 0.06 h0.12 M0.14 0.06 h0.1 M-0.14 -0.06 h0.12 M0.06 -0.06 h0.12" />
  ),
  savanna: (
    <path d="M-0.02 0.14 v-0.18 M-0.16 -0.06 q0.14 -0.1 0.28 0 M-0.24 0.14 h0.08 M0.14 0.14 h0.1" />
  ),
  'dense-forest': (
    <path
      d="M-0.26 0.14 l0.09 -0.22 l0.09 0.22 z M-0.06 0.16 l0.1 -0.26 l0.1 0.26 z M0.12 0.12 l0.08 -0.2 l0.08 0.2 z"
      data-fill
    />
  ),
  pine: <path d="M0 -0.2 l0.12 0.18 h-0.08 l0.1 0.14 h-0.28 l0.1 -0.14 h-0.08 z" data-fill />,
  jungle: (
    <path d="M-0.16 0.14 q0 -0.2 0.12 -0.24 M-0.04 -0.1 q0.14 -0.04 0.2 0.08 M0.08 0.14 q0 -0.16 -0.1 -0.22" />
  ),
  glade: (
    <path d="M-0.2 0.12 l0.07 -0.18 l0.07 0.18 z M0.1 0.12 h0.001 M0.18 0.02 h0.001" data-fill />
  ),
  'dead-forest': (
    <path d="M-0.1 0.16 v-0.3 M-0.1 -0.04 l-0.08 -0.08 M-0.1 -0.08 l0.08 -0.08 M0.12 0.16 v-0.22 M0.12 0 l0.06 -0.06" />
  ),
  marsh: <path d="M-0.22 0.08 h0.44 M-0.12 0.08 v-0.14 M0 0.08 v-0.2 M0.12 0.08 v-0.12" />,
  bog: (
    <path d="M-0.22 0.02 q0.11 0.08 0.22 0 t0.22 0 M-0.12 0.14 h0.24 M-0.06 -0.1 h0.001 M0.1 -0.08 h0.001" />
  ),
  mangrove: (
    <path d="M0 -0.18 v0.2 M0 0.02 l-0.12 0.12 M0 0.02 l0.12 0.12 M-0.14 -0.12 q0.14 -0.1 0.28 0" />
  ),
  crag: (
    <path d="M-0.24 0.14 l0.08 -0.16 l0.06 0.06 l0.08 -0.18 l0.1 0.14 l0.06 -0.04 l0.08 0.18" />
  ),
  highpeak: (
    <path d="M-0.3 0.16 l0.18 -0.36 l0.1 0.18 l0.08 -0.14 l0.16 0.32 M-0.16 -0.08 l0.04 0.04 l0.04 -0.04" />
  ),
  volcano: (
    <path d="M-0.26 0.16 l0.16 -0.28 h0.2 l0.16 0.28 M-0.04 -0.16 q0.04 -0.08 0 -0.14 M0.06 -0.16 q0.06 -0.06 0.02 -0.12" />
  ),
  lava: <path d="M-0.24 -0.06 q0.12 0.1 0.24 0 t0.24 0 M-0.24 0.1 q0.12 0.1 0.24 0 t0.24 0" />,
  dunes: (
    <path d="M-0.26 0.08 q0.13 -0.16 0.26 0 M0 0.08 q0.13 -0.16 0.26 0 M-0.12 -0.06 q0.12 -0.12 0.24 0" />
  ),
  badlands: <path d="M-0.26 0.14 v-0.1 h0.1 v-0.08 h0.12 v0.08 h0.08 v-0.14 h0.1 v0.24" />,
  canyon: <path d="M-0.2 -0.16 q0.1 0.16 0 0.32 M0.2 -0.16 q-0.1 0.16 0 0.32" />,
  crater: <path d="M-0.18 0 a0.18 0.1 0 1 0 0.36 0 a0.18 0.1 0 1 0 -0.36 0" />,
  salt: (
    <path d="M-0.2 -0.06 l0.08 0.08 M0 -0.1 l0.08 0.08 M-0.12 0.08 l0.08 0.08 M0.1 0.06 l0.08 0.08" />
  ),
  oasis: (
    <path d="M-0.02 0.08 v-0.2 M-0.14 -0.08 q0.12 -0.1 0.24 0 M-0.2 0.14 q0.18 -0.08 0.36 0" />
  ),
  tundra: (
    <path d="M-0.2 0.06 h0.12 M0.04 0.06 h0.16 M-0.1 -0.06 h0.001 M0.12 -0.08 h0.001 M-0.02 0.14 h0.001" />
  ),
  glacier: (
    <path d="M-0.26 0.14 l0.12 -0.24 l0.08 0.1 l0.1 -0.14 l0.12 0.28 M-0.12 0.04 l0.08 0.04" />
  ),
  lake: <path d="M-0.16 0 q0.08 -0.06 0.16 0 t0.16 0" />,
  reef: (
    <path d="M-0.2 0.06 l0.06 -0.08 l0.06 0.08 l0.06 -0.08 l0.06 0.08 l0.06 -0.08 l0.06 0.08 M-0.2 -0.08 q0.1 -0.06 0.2 0" />
  ),
  village: (
    <path d="M-0.2 0.12 v-0.1 l0.08 -0.06 l0.08 0.06 v0.1 z M0.04 0.12 v-0.12 l0.08 -0.06 l0.08 0.06 v0.12 z" />
  ),
  ruins: (
    <path d="M-0.2 0.14 v-0.2 h0.06 v0.06 M0 0.14 v-0.12 h0.06 v0.04 M0.12 0.14 v-0.24 h0.06 v0.24" />
  ),
  fungus: (
    <path
      d="M-0.16 -0.02 q0.1 -0.14 0.2 0 z M-0.06 -0.02 v0.16 M0.08 0.04 q0.06 -0.08 0.12 0 z M0.14 0.04 v0.1"
      data-fill
    />
  ),
  crystal: (
    <path d="M-0.12 0.14 l-0.04 -0.16 l0.06 -0.12 l0.06 0.12 l-0.04 0.16 z M0.06 0.14 l0.02 -0.2 l0.08 0.08 l-0.02 0.12 z" />
  ),
  'deep-lake': <path d="M-0.2 0 q0.1 -0.08 0.2 0 t0.2 0 M-0.12 0.12 q0.06 -0.05 0.12 0 t0.12 0" />,
  magma: (
    <path d="M-0.22 -0.04 l0.1 0.06 l0.08 -0.08 l0.1 0.1 l0.12 -0.08 M-0.16 0.12 l0.1 -0.04 l0.12 0.06" />
  ),
  'solid-rock': <path d="M-0.22 0.1 l0.1 -0.2 l0.1 0.12 l0.08 -0.08 l0.14 0.16 z" data-fill />,
  'cave-floor': <path d="M-0.18 0.08 h0.001 M0 -0.04 h0.001 M0.14 0.1 h0.001 M-0.04 0.14 h0.001" />,
  cavern: <path d="M-0.26 0.12 q0.26 -0.4 0.52 0 M-0.1 0.12 v-0.08 M0.08 0.12 v-0.1" />,
  stalagmites: (
    <path
      d="M-0.22 0.14 l0.06 -0.24 l0.06 0.24 z M-0.04 0.14 l0.07 -0.32 l0.07 0.32 z M0.14 0.14 l0.05 -0.18 l0.05 0.18 z"
      data-fill
    />
  ),
  rubble: (
    <path
      d="M-0.22 0.12 l0.04 -0.1 l0.1 -0.02 l0.04 0.12 z M0 0.14 l0.03 -0.14 l0.12 0.02 l0.03 0.12 z M-0.08 -0.04 l0.05 -0.08 l0.09 0.03 l-0.02 0.07 z"
      data-fill
    />
  ),
  chasm: (
    <path d="M-0.2 -0.14 l0.1 0.12 l-0.06 0.06 l0.12 0.12 M0.06 -0.16 l0.06 0.14 l-0.04 0.08 l0.1 0.1" />
  ),
  'ice-cave': <path d="M0 -0.16 v0.32 M-0.14 -0.08 l0.28 0.16 M-0.14 0.08 l0.28 -0.16" />,
  'deep-ruins': (
    <path d="M-0.2 0.14 v-0.2 h0.06 v0.06 M0 0.14 v-0.12 h0.06 v0.04 M0.12 0.14 v-0.24 h0.06 v0.24" />
  ),
  mine: <path d="M-0.18 0.14 v-0.2 h0.36 v0.2 M-0.18 -0.06 l0.18 -0.1 l0.18 0.1 M0 -0.06 v0.2" />,
};

/** Unterreich-Arten ohne Zeichen auf der Karte: Ihr Bild ist der Höhlenboden selbst. */
const PLAIN_CAVE: ReadonlySet<string> = new Set([
  'underdark',
  'cave-floor',
  'cavern',
  'deep-lake',
  'chasm',
  'magma',
  'ice-cave',
]);

interface Props {
  area: Area;
  data: CampaignData;
  /** Größe eines Feldes in Bildpunkten (Abstand zweier Nachbarn). */
  size: number;
  selected: HexCoord | null;
  /** `add`: mit Umschalt- oder Strg-Taste geklickt – zur Auswahl dazu (Vorbereiten). */
  onSelect: (hex: HexCoord | null, add?: boolean) => void;
  /** Weitere gewählte Felder (Vorbereiten: mehrere Felder auf einmal). */
  marked?: readonly HexCoord[];
  /** Unentdecktes gedämpft zeigen (Spielen); beim Vorbereiten sieht man alles. */
  fog?: boolean;
  /** Der geplante Weg der Gruppe zum Ziel, ab dem nächsten Schritt. */
  plan?: readonly HexCoord[];
  /** Die Ebene, die gezeigt wird (Unterreich); ohne Angabe die oberste. */
  level?: number;
  /**
   * Bearbeiten: Ein Strich beginnt mit dem Drücken auf ein Feld und geht über jedes Feld, über das
   * die Maus mit gedrückter Taste fährt. Ohne `paint` ist die Karte nur zum Ansehen.
   */
  paint?: {
    /**
     * Ein Druck auf ein Feld, mit den Tasten dazu (`press.ts`: Umschalt nimmt zur Auswahl dazu,
     * Strg oder Alt mit dem Gelände-Pinsel nimmt das Gelände auf).
     */
    onStart: (hex: HexCoord, keys?: PressKeys) => void;
    onMove: (hex: HexCoord) => void;
    onEnd: () => void;
  };
  /**
   * Leere Felder am Rand (Vorbereiten): Sie gehören noch nicht zur Karte. Ein Klick fügt eines an
   * (`down`), der Gelände-Pinsel malt mit gedrückter Maus darüber hinweg (`move`).
   */
  slots?: readonly HexCoord[] | undefined;
  onSlot?: ((hex: HexCoord, phase: 'down' | 'move') => void) | undefined;
  /**
   * Wie viele Felder weit der Pinsel reicht (Vorbereiten, ab 2): Unter dem Zeiger steht dann,
   * welche Felder ein Strich treffen würde.
   */
  brush?: number | null | undefined;
  /** Vorbereiten ohne Pinsel: Ein Klick öffnet nur – der Zeiger ist dann kein Fadenkreuz. */
  openOnly?: boolean | undefined;
  /**
   * Vorbereiten: Ortspunkte lassen sich auf ein anderes Feld ziehen, Orte aus „Noch nicht auf der
   * Karte“ auf ein Feld (`placeDrag.ts`). Abgelegt wird hier – auch ein Klick auf den Ortspunkt
   * kommt so an (`to` = `from`): Er öffnet das Feld. Start und Ziel lassen sich nicht ziehen.
   */
  onPlaceDrop?: ((placeId: string, to: HexCoord, from: HexCoord | null) => void) | undefined;
  /** Vorbereiten: Ein Klick auf den Namen eines Gebiets wählt alle seine Felder. */
  onRegionPick?: ((regionId: string) => void) | undefined;
}

interface Cell {
  hex: Hex;
  x: number;
  y: number;
  points: string;
}

/**
 * Ein Druck auf die Karte beim Bearbeiten verhindert, dass der Fokus wandert (sonst begänne die
 * Maus, Text zu markieren). Ein Feld oder eine Auswahl daneben gibt ihn trotzdem ab – wie bei
 * jedem Klick: Was dort getippt war, wird geschrieben, und danach gelten die Tastenkürzel der
 * Werkzeuge wieder, statt in die Suche einer Auswahl zu tippen.
 */
function leaveField(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) active.blur();
}

/**
 * Was das Gangnetz (`CaveLayer`) nicht schon als Fläche zeigt: besondere Durchgänge als Zeichen an
 * der Seite – Kletterei, Abbruch, verborgen – und Schächte als Dreieck.
 */
function Passages({ hex, x, y, size }: { hex: Hex; x: number; y: number; size: number }) {
  const exits = hex.exits ?? [];
  const marks = exits.filter(
    (exit) =>
      exit.dir < 6 && (exit.kind === 'climb' || exit.kind === 'drop' || exit.kind === 'hidden'),
  );
  return (
    <g className="wf-hex__cave" pointerEvents="none">
      {marks.map((exit) => {
        const d = HEX_DIRECTIONS[exit.dir]!;
        const edge = hexCenter({ q: d.q, r: d.r });
        return (
          <line
            key={exit.dir}
            className={`wf-hex__gang wf-hex__gang--${exit.kind}`}
            x1={x + edge.x * size * 0.22}
            y1={y + edge.y * size * 0.22}
            x2={x + edge.x * size * 0.5}
            y2={y + edge.y * size * 0.5}
            style={{ strokeWidth: size * 0.07 }}
          />
        );
      })}
      {exits.some((exit) => exit.dir === 7) && (
        <path
          className="wf-hex__shaft"
          d={`M ${x - size * 0.12} ${y - size * 0.06} h ${size * 0.24} l ${-size * 0.12} ${size * 0.18} z`}
        />
      )}
      {exits.some((exit) => exit.dir === 6) && (
        <path
          className="wf-hex__shaft wf-hex__shaft--up"
          d={`M ${x - size * 0.12} ${y + size * 0.06} h ${size * 0.24} l ${-size * 0.12} ${-size * 0.18} z`}
        />
      )}
    </g>
  );
}

/**
 * Der Pinsel unter dem Zeiger: die Felder, die ein Strich hier treffen würde. Das Feld unter der
 * Maus steht in einem eigenen kleinen Zustand – die Karte selbst zeichnet sich bei einer
 * Mausbewegung nie neu.
 */
function BrushGhost({ cells, radius }: { cells: readonly Cell[]; radius: number }) {
  const anchor = useRef<SVGGElement>(null);
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    const svg = anchor.current?.ownerSVGElement;
    if (!svg) return;
    const move = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      setAt(target?.closest('[data-hex]')?.getAttribute('data-hex') ?? null);
    };
    const leave = () => setAt(null);
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerleave', leave);
    return () => {
      svg.removeEventListener('pointermove', move);
      svg.removeEventListener('pointerleave', leave);
    };
  }, []);
  const under = useMemo(() => {
    if (!at) return [];
    const [q, r, level] = at.split(',').map(Number);
    const centre = { q: q!, r: r!, level: level ?? 0 };
    return cells.filter(
      (cell) => cell.hex.level === centre.level && hexDistance(cell.hex, centre) <= radius - 1,
    );
  }, [at, cells, radius]);
  return (
    <g ref={anchor} className="wf-hexmap__brush" pointerEvents="none">
      {under.map((cell) => (
        <polygon key={hexKey(cell.hex)} points={cell.points} />
      ))}
    </g>
  );
}

/** Das Feld unter dem Zeiger beim Ziehen eines Ortes: ein Feld oder ein Ortspunkt darauf. */
function cellUnder(svg: SVGSVGElement | null | undefined, x: number, y: number): HexCoord | null {
  const under = document.elementFromPoint(x, y);
  if (!svg || !under || !svg.contains(under)) return null;
  const key = under.closest('[data-hex], [data-place-at]');
  const value = key?.getAttribute('data-hex') ?? key?.getAttribute('data-place-at');
  if (!value) return null;
  const [q, r, level] = value.split(',').map(Number);
  return { q: q!, r: r!, level: level ?? 0 };
}

/**
 * Ein Ort wird gezogen (`placeDrag.ts`): das Feld unter dem Zeiger mit dem Namen darüber. Wie
 * `BrushGhost` ein eigener kleiner Zustand – die Karte zeichnet sich dabei nie neu. Losgelassen auf
 * einem Feld legt ihn ab; mit einem Klick in der Liste gewählt („bereit“), legt ihn der nächste Klick
 * auf ein Feld ab, ein Klick daneben lässt ihn fallen.
 */
function PlaceDragGhost({
  cells,
  size,
  onDrop,
}: {
  cells: readonly Cell[];
  size: number;
  onDrop: (placeId: string, to: HexCoord, from: HexCoord | null) => void;
}) {
  const drag = usePlaceDrag();
  const anchor = useRef<SVGGElement>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;
  const [at, setAt] = useState<HexCoord | null>(null);
  useEffect(() => {
    setAt(null);
    if (!drag) return;
    const svg = anchor.current?.ownerSVGElement;
    const move = (event: PointerEvent) => {
      const next = cellUnder(svg, event.clientX, event.clientY);
      setAt((now) => (now && next && sameHex(now, next)) || now === next ? now : next);
    };
    const up = (event: PointerEvent) => {
      if (drag.armed) return;
      const to = cellUnder(svg, event.clientX, event.clientY);
      endPlaceDrag();
      if (to) drop.current(drag.placeId, to, drag.from);
    };
    // Bereit (Klick in der Liste): Der nächste Druck auf ein Feld legt ab – und malt dort nicht.
    const down = (event: PointerEvent) => {
      if (!drag.armed) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-place-source]')) return;
      const to = cellUnder(svg, event.clientX, event.clientY);
      endPlaceDrag();
      if (!to) return;
      event.preventDefault();
      event.stopPropagation();
      drop.current(drag.placeId, to, drag.from);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointerdown', down, true);
    return () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointerdown', down, true);
    };
  }, [drag]);
  const cell = drag && at ? cells.find((entry) => sameHex(entry.hex, at)) : undefined;
  return (
    <g ref={anchor} className="wf-hexmap__drop" pointerEvents="none">
      {cell && drag && (
        <>
          <polygon points={cell.points} />
          <text
            x={cell.x}
            y={cell.y - size * 0.34}
            textAnchor="middle"
            style={{ fontSize: Math.max(11, size * 0.3) }}
          >
            {drag.name}
          </text>
        </>
      )}
    </g>
  );
}

/** Die Ecken eines Feldes zur Mitte hin gezogen (`share` = Anteil des Abstands, der bleibt). */
function inset(points: string, x: number, y: number, share: number): string {
  return points
    .split(' ')
    .map((pair) => {
      const [px, py] = pair.split(',').map(Number);
      return `${(x + (px! - x) * share).toFixed(1)},${(y + (py! - y) * share).toFixed(1)}`;
    })
    .join(' ');
}

/** Eine Karte kann über tausend Felder haben; neu gezeichnet wird nur, wenn sich wirklich etwas ändert. */
const Cells = memo(function Cells({
  cells,
  size,
  onSelect,
  painting,
  fog,
}: {
  cells: Cell[];
  size: number;
  onSelect: (hex: HexCoord, add?: boolean) => void;
  painting: Props['paint'] | undefined;
  fog: boolean;
}) {
  return (
    <>
      {cells.map(({ hex, x, y, points }) => (
        <g
          key={hexKey(hex)}
          className="wf-hex"
          data-hex={`${hex.q},${hex.r},${hex.level}`}
          data-terrain={hex.terrain ?? 'none'}
          data-kind={kindKeyOf(hex) ?? undefined}
          data-hidden={(fog && !painting && !hex.discovered) || undefined}
          data-proposed={(!fog && hasAnyProposal(hex)) || undefined}
          onClick={
            painting
              ? undefined
              : (event) =>
                  onSelect(
                    { q: hex.q, r: hex.r, level: hex.level },
                    event.shiftKey || event.ctrlKey || event.metaKey,
                  )
          }
          onPointerDown={
            painting
              ? (event) => {
                  if (event.button !== 0) return;
                  event.preventDefault();
                  leaveField();
                  painting.onStart(
                    { q: hex.q, r: hex.r, level: hex.level },
                    {
                      shift: event.shiftKey,
                      ctrl: event.ctrlKey || event.metaKey,
                      alt: event.altKey,
                    },
                  );
                }
              : undefined
          }
        >
          <polygon
            points={points}
            data-under={isUnderground(hex) || undefined}
            data-rock={(isUnderground(hex) && isSolid(hex)) || undefined}
            data-land={!!landGroundOf(hex) || undefined}
          />
          {hex.exits !== null && !isRock(hex) && <Passages hex={hex} x={x} y={y} size={size} />}
          {!fog && hasAnyProposal(hex) && (
            // Beim Vorbereiten: ein leiser gestrichelter Rand – hier liegt ein Vorschlag von
            // Wayfarer, der noch nicht gilt. Beim Spielen nie.
            <polygon className="wf-erk-proposed" points={inset(points, x, y, 0.72)} />
          )}
          {hex.regionId && (
            <polygon
              className="wf-hex__region"
              points={inset(points, x, y, 0.8)}
            />
          )}
          {hex.terrain &&
            size >= 22 &&
            (isUnderground(hex)
              ? // Fels und Gänge zeichnet das Gangnetz; Seen und Abgründe sind eigene Flächen, und
                // was dort wächst oder liegt, ist ein eigener Boden – kein Zeichen auf dem Feld.
                !isSolid(hex) &&
                !PLAIN_CAVE.has(kindKeyOf(hex) ?? '') &&
                !CAVE_GROUND[kindKeyOf(hex) ?? ''] &&
                !!KIND_GLYPH[kindKeyOf(hex) ?? '']
              : // Oben machen gemalter Boden und gemalte Zeichen das Bild (`HexGround.tsx`,
                // `HexSymbols.tsx`); ein Strichzeichen trägt nur Gelände ohne eigenen Boden.
                !landGroundOf(hex)) && (
              <g
                className="wf-hex__glyph"
                data-under={isUnderground(hex) || undefined}
                transform={`translate(${x} ${y}) scale(${size})`}
              >
                {KIND_GLYPH[kindKeyOf(hex) ?? ''] ?? GLYPH[hex.terrain]}
              </g>
            )}
          {hex.feature && (
            <rect
              className="wf-hex__feature"
              x={x - size * 0.07}
              y={y + size * 0.24}
              width={size * 0.14}
              height={size * 0.14}
              transform={`rotate(45 ${x} ${y + size * 0.31})`}
            />
          )}
          {hex.afar && (
            // Von fern zu sehen: eine kleine Spitze oben links.
            <path
              className="wf-hex__afar"
              data-sighted={hex.sighted || hex.discovered || undefined}
              d={`M ${x - size * 0.3} ${y - size * 0.14} L ${x - size * 0.24} ${y - size * 0.36} L ${x - size * 0.18} ${y - size * 0.14} Z`}
            />
          )}
          {hex.hidden && (
            // Verborgen: ein Ring unten links – gestrichelt, solange niemand gesucht hat.
            <circle
              className="wf-hex__hidden"
              data-searched={hex.searched || undefined}
              cx={x - size * 0.26}
              cy={y + size * 0.24}
              r={size * 0.07}
            />
          )}
          {(hex.note || hex.prepared) && (
            <circle
              className="wf-hex__note"
              cx={x + size * 0.26}
              cy={y - size * 0.26}
              r={size * 0.07}
            />
          )}
          {/* Kein Tooltip: Was hier ist, sagt die ruhige Zeile unter der Karte (`HexHoverLine`). */}
        </g>
      ))}
    </>
  );
});

export function HexMap({
  area,
  data,
  size,
  selected,
  onSelect,
  plan,
  paint,
  slots: slotCoords,
  onSlot,
  brush,
  level = 0,
  marked = [],
  fog = true,
  onPlaceDrop,
  onRegionPick,
  openOnly = false,
}: Props) {
  const orientation = area.orientation;
  const caves = area.hexes.some((hex) => hex.exits !== null);
  const layout = useMemo(() => {
    // Der Rahmen umfasst alle Ebenen, damit die Karte beim Umschalten nicht springt – und den
    // leeren Rand, auf den sich die Karte erweitern lässt.
    const all = [...area.hexes, ...(slotCoords ?? [])].map((hex) => hexCenter(hex, orientation));
    const cells: Cell[] = area.hexes
      .filter((hex) => hex.level === level)
      .map((hex) => {
        const c = hexCenter(hex, orientation);
        return {
          hex,
          x: c.x * size,
          y: c.y * size,
          points: hexCorners(hex, orientation)
            .map((p) => `${(p.x * size).toFixed(1)},${(p.y * size).toFixed(1)}`)
            .join(' '),
        };
      });
    const xs = all.map((c) => c.x * size);
    const ys = all.map((c) => c.y * size);
    const pad = size * 1.2;
    const minX = Math.min(...xs, 0) - pad;
    const minY = Math.min(...ys, 0) - pad;
    return {
      cells,
      minX,
      minY,
      width: Math.max(...xs, 0) - minX + pad,
      height: Math.max(...ys, 0) - minY + pad,
    };
  }, [area.hexes, slotCoords, orientation, size, level]);

  const line = useMemo(
    () =>
      (caves ? [] : areaLine(area))
        .map((hex) => {
          const c = hexCenter(hex, orientation);
          return `${(c.x * size).toFixed(1)},${(c.y * size).toFixed(1)}`;
        })
        .join(' '),
    [area, orientation, size],
  );
  const places = layout.cells.filter((c) => c.hex.placeId && data.entities[c.hex.placeId]);
  /**
   * Baue auf der Karte (`Beleben`, Vorschläge unter der Erde): beim Vorbereiten alle – ein
   * Vorschlag gestrichelt –, beim Spielen nur angenommene auf entdeckten Feldern. Ein Vorschlag
   * zählt am Tisch nicht.
   */
  const lairCells = useMemo(() => {
    const lairs = liveLairsOnArea(data, area.id).filter((stock) => !fog || !isLairProposal(stock));
    return layout.cells
      .map((cell) => {
        const here = lairs.filter((stock) => sameHex(stock.at!, cell.hex));
        return { cell, lairs: here, proposed: here.every(isLairProposal) };
      })
      .filter((entry) => entry.lairs.length && (!fog || entry.cell.hex.discovered));
  }, [data, area.id, layout.cells, fog]);

  // Die Gruppe auf der Karte: wo sie steht, woher sie kam, wohin sie als Nächstes kann.
  const party = area.party;
  const by = partyMeans(data);
  const at = (hex: HexCoord) => {
    const c = hexCenter(hex, orientation);
    return `${(c.x * size).toFixed(1)},${(c.y * size).toFixed(1)}`;
  };
  const here = party && party.level === level ? hexCenter(party, orientation) : null;
  // Spur und Plan nur auf dieser Ebene – in Stücken, wo sie die Ebene wechseln.
  const runs = (coords: readonly HexCoord[]) => {
    const out: string[] = [];
    let run: HexCoord[] = [];
    for (const coord of coords) {
      if ((coord.level ?? 0) === level) run.push(coord);
      else {
        if (run.length > 1) out.push(run.map(at).join(' '));
        run = [];
      }
    }
    if (run.length > 1) out.push(run.map(at).join(' '));
    return out;
  };
  const trails = party && party.trail.length ? runs([...party.trail, party]) : [];
  const plans = party && plan?.length ? runs([party, ...plan]) : [];
  const partyCell = party ? area.hexes.find((hex) => sameHex(hex, party)) : undefined;
  // Getrennte Wege: Die Figur einer anderen Teilgruppe steht leise da, ohne Reichweite.
  const quiet = !!party && !isLedFigure(data, area);
  const reach =
    party && partyCell && !quiet
      ? passagesFrom(indexHexes(area.hexes), partyCell)
          .filter((p) => p.to.level === level)
          .map((p) => layout.cells.find((c) => c.hex === p.to))
          .filter(
            (cell): cell is Cell =>
              !!cell && hexMinutes(area.hexKm, cell.hex.terrain, party.pace, by) !== null,
          )
      : [];
  const chosen = selected ? layout.cells.find((c) => sameHex(c.hex, selected)) : undefined;
  const markedCells = marked
    .map((coord) => layout.cells.find((c) => sameHex(c.hex, coord)))
    .filter((cell): cell is Cell => !!cell && cell !== chosen);
  // Namen der Einträge, die Wege und Flüsse tragen – für ihre Beschriftung.
  const lineNames = useMemo(() => {
    const out: Record<string, string> = {};
    for (const hex of area.hexes)
      for (const entityId of [hex.roadId, hex.riverId])
        if (entityId && !out[entityId]) out[entityId] = data.entities[entityId]?.name ?? '';
    return out;
  }, [area.hexes, data.entities]);
  /**
   * Die Namen der Gebiete in der Mitte ihrer Fläche (`regionLabels`) – beim Spielen nur über
   * Entdecktem.
   */
  const regions = useMemo(() => {
    const shown = layout.cells.filter((cell) => !fog || cell.hex.discovered);
    const byCell = new Map(shown.map((cell) => [hexKey(cell.hex), cell]));
    return regionLabels(shown.map((cell) => cell.hex))
      .map((label) => ({
        label,
        cell: byCell.get(hexKey(label.at)),
        name: data.entities[label.regionId]?.name ?? '',
      }))
      .filter((entry): entry is { label: RegionLabel; cell: Cell; name: string } => !!entry.cell && !!entry.name);
  }, [layout.cells, fog, data.entities]);
  const slots = useMemo(
    () =>
      (level === 0 ? (slotCoords ?? []) : []).map((coord) => {
        const c = hexCenter(coord, orientation);
        return {
          coord,
          x: c.x * size,
          y: c.y * size,
          points: hexCorners(coord, orientation)
            .map((p) => `${(p.x * size).toFixed(1)},${(p.y * size).toFixed(1)}`)
            .join(' '),
        };
      }),
    [slotCoords, orientation, size, level],
  );

  if (!area.hexes.length) return null;
  return (
    <svg
      className="wf-hexmap"
      width={layout.width}
      height={layout.height}
      viewBox={`${layout.minX} ${layout.minY} ${layout.width} ${layout.height}`}
      role="img"
      aria-label={`Hexkarte ${area.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onSelect(null);
      }}
      onPointerMove={
        paint
          ? (event) => {
              if (!(event.buttons & 1)) return;
              // Wer einen Ort zieht, malt nicht.
              if (placeDragNow()) return;
              // Das Feld unter der Maus – auch, wenn die Maus schnell über mehrere hinweg fährt. Auch
              // unter dem Namen eines Gebiets, einem Bau oder einem Ortspunkt: Der Strich malt
              // durch sie hindurch, statt dort ein Loch zu lassen.
              let slot: string | null = null;
              let cell: string | null = null;
              for (const under of document.elementsFromPoint(event.clientX, event.clientY)) {
                slot = under.closest('[data-slot]')?.getAttribute('data-slot') ?? null;
                cell = under.closest('[data-hex]')?.getAttribute('data-hex') ?? null;
                if (slot || cell) break;
              }
              if (slot) {
                const [sq, sr] = slot.split(',').map(Number);
                onSlot?.({ q: sq!, r: sr!, level: 0 }, 'move');
                return;
              }
              if (!cell) return;
              const [q, r, lv] = cell.split(',').map(Number);
              paint.onMove({ q: q!, r: r!, level: lv ?? 0 });
            }
          : undefined
      }
      onPointerUp={paint ? () => paint.onEnd() : undefined}
      onPointerLeave={paint ? () => paint.onEnd() : undefined}
      data-painting={paint ? true : undefined}
      data-open-only={(paint && openOnly) || undefined}
    >
      <GroundDefs size={size} />
      <CaveDefs size={size} />
      <GroundLayer cells={layout.cells} size={size} orientation={orientation} />
      <SymbolLayer
        cells={layout.cells}
        size={size}
        orientation={orientation}
        fog={fog && !paint}
        where="land"
      />
      <CaveLayer cells={layout.cells} size={size} orientation={orientation} fog={fog && !paint} />
      <SymbolLayer
        cells={layout.cells}
        size={size}
        orientation={orientation}
        fog={fog && !paint}
        where="cave"
      />
      <Cells
        cells={layout.cells}
        size={size}
        onSelect={onSelect}
        painting={paint}
        fog={fog}
      />
      <LineLayer
        cells={layout.cells}
        size={size}
        orientation={orientation}
        fog={fog && !paint}
        names={lineNames}
      />
      {regions.map(({ label, cell, name }) => (
        // Der Name eines Gebiets in Versalien in der Mitte seiner Fläche; beim Vorbereiten wählt ein
        // Klick darauf alle seine Felder.
        <text
          key={`gebiet${label.regionId}`}
          className="wf-hexmap__region"
          data-pick={onRegionPick ? true : undefined}
          data-region-label={label.regionId}
          x={cell.x}
          y={cell.y + size * 0.08}
          textAnchor="middle"
          style={{ fontSize: Math.max(10, size * 0.28) }}
          onPointerDown={
            onRegionPick
              ? (event) => {
                  if (event.button !== 0) return;
                  // Der Name nimmt den Druck – darunter wird nicht gemalt.
                  event.preventDefault();
                  event.stopPropagation();
                  leaveField();
                  onRegionPick(label.regionId);
                }
              : undefined
          }
        >
          {name}
        </text>
      ))}
      {slots.map((slot) => (
        <g
          key={hexKey(slot.coord)}
          className="wf-hexmap__slot"
          data-slot={`${slot.coord.q},${slot.coord.r}`}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            leaveField();
            onSlot?.(slot.coord, 'down');
          }}
        >
          <polygon points={slot.points} />
          <path
            d={`M ${slot.x - size * 0.13} ${slot.y} h ${size * 0.26} M ${slot.x} ${slot.y - size * 0.13} v ${size * 0.26}`}
          />
        </g>
      ))}
      {paint && brush && brush > 1 && <BrushGhost cells={layout.cells} radius={brush} />}
      {onPlaceDrop && <PlaceDragGhost cells={layout.cells} size={size} onDrop={onPlaceDrop} />}
      {line && <polyline className="wf-hexmap__route" points={line} />}
      {places.map(({ hex, x, y }) => {
        const place = data.entities[hex.placeId!]!;
        const end = hex.placeId === area.fromId || hex.placeId === area.toId;
        const from = { q: hex.q, r: hex.r, level: hex.level };
        const drags = !!onPlaceDrop && !end;
        return (
          <g
            key={hexKey(hex)}
            className="wf-hexmap__place"
            data-end={end || undefined}
            data-drag={drags || undefined}
            data-place-at={`${hex.q},${hex.r},${hex.level}`}
            onPointerDown={
              drags
                ? (event) => {
                    if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey)
                      return;
                    // Ziehen statt malen: Der Ortspunkt nimmt den Druck, nicht das Feld darunter.
                    event.preventDefault();
                    event.stopPropagation();
                    leaveField();
                    startPlaceDrag({ placeId: place.id, name: place.name, from, armed: false });
                  }
                : undefined
            }
          >
            <circle cx={x} cy={y} r={size * (end ? 0.2 : 0.14)} />
            <text
              x={x}
              y={y - size * 0.34}
              textAnchor="middle"
              style={{ fontSize: Math.max(11, size * 0.3) }}
            >
              {place.name}
            </text>
          </g>
        );
      })}
      {lairCells.map(({ cell, lairs, proposed }) => (
        // Ein Bau mit Beschriftung („Wolf · 3“): Ein Klick öffnet sein Feld.
        <g
          key={`bau${hexKey(cell.hex)}`}
          className="wf-hexmap__lair"
          data-proposed={proposed || undefined}
          data-lair-at={`${cell.hex.q},${cell.hex.r},${cell.hex.level}`}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            // Der Bau nimmt den Druck – auf seinem Feld wird dabei nicht gemalt.
            event.preventDefault();
            event.stopPropagation();
            leaveField();
            onSelect(
              { q: cell.hex.q, r: cell.hex.r, level: cell.hex.level },
              event.shiftKey || event.ctrlKey || event.metaKey,
            );
          }}
        >
          <polygon
            points={[
              [cell.x + size * 0.22, cell.y + size * 0.12],
              [cell.x + size * 0.36, cell.y + size * 0.36],
              [cell.x + size * 0.08, cell.y + size * 0.36],
            ]
              .map(([px, py]) => `${px!.toFixed(1)},${py!.toFixed(1)}`)
              .join(' ')}
          />
          {size >= 22 && (
            <text
              x={cell.x + size * 0.22}
              y={cell.y + size * 0.52}
              textAnchor="middle"
              style={{ fontSize: Math.max(10, size * 0.22) }}
            >
              {lairLabel(data, lairs)}
            </text>
          )}
        </g>
      ))}
      {reach.map((cell) => (
        <polygon key={hexKey(cell.hex)} className="wf-hexmap__reach" points={cell.points} />
      ))}
      {trails.map((points) => (
        <polyline key={`t${points}`} className="wf-hexmap__trail" points={points} />
      ))}
      {plans.map((points) => (
        <polyline key={`p${points}`} className="wf-hexmap__plan" points={points} />
      ))}
      {here && (
        <g className="wf-hexmap__party" data-quiet={quiet || undefined}>
          <circle cx={here.x * size} cy={here.y * size} r={Math.max(6, size * 0.3)} />
          <circle
            className="wf-hexmap__party-core"
            cx={here.x * size}
            cy={here.y * size}
            r={Math.max(3, size * 0.14)}
          />
          <title>{quiet ? 'Hier steht eine andere Teilgruppe' : 'Hier ist die Gruppe'}</title>
        </g>
      )}
      {markedCells.map((cell) => (
        <polygon key={`m${hexKey(cell.hex)}`} className="wf-hexmap__marked" points={cell.points} />
      ))}
      {chosen && <polygon className="wf-hexmap__chosen" points={chosen.points} />}
    </svg>
  );
}
