/**
 * Eine Hexkarte: Kopf, Karte und rechts das Feld – herausgelöst aus der Seite der Hexkarten
 * (`index.tsx`), damit der Spieltisch dieselbe Karte auf seiner Bühne zeigen kann.
 */
import { MaterialBack } from '../welt/MaterialBox';
import { currentWorkView, localWorkView } from '../../shell/workView';
import { kindLabelOf } from '../../domain/hexKinds';
import { natureOnHex } from '../../domain/nature';
import { NatureFold } from '../welt/NatureList';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type UIEvent } from 'react';
import { useLocation } from 'wouter';
import {
  Dices,
  Eye,
  EyeOff,
  Footprints,
  Minus,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import { currentSession, entityName } from '../../domain/derive';
import { hexCenter, hexDistance, sameHex, type HexCoord } from '../../domain/hex';
import {
  DIR_DOWN,
  DIR_UP,
  PASSAGE_LABEL,
  across,
  indexHexes,
  levelCount,
  passagesFrom,
} from '../../domain/passages';
import { senseLine, sensesAt } from '../../domain/senses';
import { afarFrom, sightingLine } from '../../domain/afar';
import { PACES, type Area, type Hex } from '../../domain/schema';
import { PACE_LABEL, TERRAIN_LABEL, formatDays, travelDays } from '../../domain/terrain';
import { formatDuration } from '../../domain/time/calendar';
import {
  Button,
  EntityLink,
  IconButton,
  Panel,
  Select,
  confirmDialog,
  cx,
  toast,
  useHoldDraft,
} from '../../ui';
import { LootDialog } from '../beute/LootDialog';
import {
  placeParty,
  removeArea,
  canReroll,
  isFreeCaveMap,
  rerollArea,
  setAllDiscovered,
  travelTo,
  searchHex,
  findAsLoot,
  encounterFromHex,
  meetingsToField,
  type TravelResult,
} from './actions';
import { NO_STATS_LABEL } from '../../domain/creature';
import { PageBack } from '../../shell/PageBack';
import { FillMap } from './FillMap';
import { ZoomBack, ZoomButton } from './ZoomButton';
import { AreaWay } from './AreaWay';
import { scaleWords } from './freeMap';
import { areaLine, terrainShares } from './generate';
import { HexMap } from './HexMap';
import {
  HexToolPanel,
  HexToolRail,
  brushTool,
  toolKeysLine,
  toolOfKey,
  useHexEditor,
} from './HexEditor';
import { HexInspector } from './HexInspector';
import { CAVE_STATE_NOTE, caveState } from './inspect';
import { keptLevel, keptPicked, mapViews, markSelection, scrollAt, toggleSelection } from './prep';
import { regionCoords } from './mapLabels';
import { HexHoverLine } from './HexHoverLine';
import { keyActionOf } from './press';
import { mapProposals, nextProposal } from './proposals';
import { focusHexAddLine } from './HexAddLine';
import { endPlaceDrag, pendingDropNow, placeDragNow, setPendingDrop } from './placeDrag';
import { dropPlaceOnField } from './quickAddActions';
import { partyMeans } from '../../domain/mounts';
import { isLedFigure } from '../../domain/partyMap';
import {
  STEP_PROBLEM,
  hexOfPlace,
  replacedFigureText,
  routeTo,
  searchMinutes,
  stepMinutesTo,
  stepProblem,
} from './travel';
import { TravelPanel } from './TravelPanel';
import { TravelPanel as JourneyPanel } from '../reise/TravelPanel';
import { hexNavigation, journeyUnderway } from '../../domain/journey';
import { forcedMarch, marchedMinutes } from '../../domain/march';
import { stageAlert } from './stageAlert';
import { focusOn } from '../../shell/focus';
import {
  Compass,
  ExternalLink,
  PanelRightClose,
  PanelRightOpen,
  TriangleAlert,
} from 'lucide-react';
import './erkundung.css';

/** Feldgrößen in Bildpunkten, von „ganze Karte im Blick“ bis „jedes Feld lesbar“. */
const SIZES = [9, 13, 18, 26, 36, 48, 64];

/**
 * Die größte Darstellung, bei der die ganze Karte in die Breite passt – in den Platz, den die
 * Kartenfläche wirklich hat (`room`); solange sie noch nicht gemessen ist, geschätzt aus der
 * Fensterbreite abzüglich Navigation, Liste und Feldansicht.
 */
function fitZoom(area: Area, room?: number): number {
  if (!area.hexes.length) return 4;
  const xs = area.hexes.map((hex) => hexCenter(hex, area.orientation).x);
  const units = Math.max(...xs) - Math.min(...xs) + 2.4;
  room ??= Math.max(320, window.innerWidth - 212 - (window.innerWidth <= 1500 ? 508 : 610) - 40);
  let best = 0;
  SIZES.forEach((size, i) => {
    if (units * size <= room) best = i;
  });
  return best;
}

const km = (n: number) => `${Math.round(n).toLocaleString('de-DE')} km`;
/** Vorbereiten (Editor) oder Spielen (Reise mit Nebel). */
export type View = 'prep' | 'play';

/** Ein angesprungenes Feld (`focusOn({ type: 'hex', … })`). */
export interface HexTarget {
  areaId: string;
  q: number;
  r: number;
  level: number;
}

export function AreaView({
  area,
  areas,
  view,
  onView,
  onNew,
  target,
  onTargetShown,
  stage = false,
}: {
  area: Area;
  /** Alle Karten – beim Vorbereiten ist die Liste weggeklappt, dann wählt man oben. */
  areas: readonly Area[];
  /** Die Ansicht, die der Spielleiter auf dieser Seite gewählt hat (null = keine). */
  view: View | null;
  onView: (view: View) => void;
  onNew: () => void;
  /** Ein angesprungenes Feld dieser Karte – es wird gewählt, dann gilt es als gezeigt. */
  target: HexTarget | null;
  onTargetShown: () => void;
  /**
   * Auf der Bühne des Spieltischs: immer „Spielen“ (mit Nebel), ohne Kartenliste und Werkzeuge; im
   * Kopf nur Ebenen, Größe und „Vorbereiten“ (führt zur Seite der Hexkarte). Die Angaben rechts
   * liegen als einklappbares Blatt über der Karte; läuft eine Reise, steht dort die Reise.
   */
  stage?: boolean;
}) {
  const db = useDb();
  const data = useData();
  const [, navigate] = useLocation();
  // Wie die Karte zuletzt dastand (Größe, Rollstelle, Ebene, Auswahl) – bis zum Neustart.
  // Die Bühne des Spieltischs merkt sich ihre eigene Lage – getrennt von der Seite der Hexkarten.
  const keepKey = stage ? `tisch:buehne:${area.id}` : area.id;
  const [kept] = useState(() => mapViews.get(keepKey));
  /**
   * Auf der Bühne: liegt das Blatt mit den Angaben offen über der Karte? Zu Beginn zu – am Tisch
   * gehört die Fläche der Karte; ein Feld zu wählen oder der Hinweis auf der Karte öffnet es.
   */
  const [detailOpen, setDetailOpen] = useState(false);
  const journey = stage ? journeyUnderway(data) : null;
  const [zoom, setZoom] = useState(() => kept.zoom ?? fitZoom(area));
  const [selected, setSelected] = useState<HexCoord | null>(null);
  // Die gezeigte Ebene folgt der Gruppe, wenn sie einen Schacht nimmt.
  const levels = levelCount(area.hexes);
  const partyLevel = area.party?.level ?? null;
  // Eine gemerkte Ebene gilt beim Öffnen – außer die Gruppe hat seither die Ebene gewechselt.
  const [level, setLevel] = useState(() => keptLevel(kept, partyLevel));
  const partyLevelBefore = useRef(partyLevel);
  useEffect(() => {
    // Danach nur, wenn die Gruppe die Ebene wechselt.
    if (partyLevel === partyLevelBefore.current) return;
    partyLevelBefore.current = partyLevel;
    if (partyLevel !== null) setLevel(partyLevel);
  }, [partyLevel]);
  const caves = area.hexes.some((h) => h.exits !== null);
  /** Vorbereiten (Editor) oder Spielen (Reise mit Nebel). Eine neue Karte beginnt beim Vorbereiten. */
  // Beginnt passend zur Arbeitsansicht: Spielen nur beim Spielen und mit Gruppe auf der Karte (F13)
  // – außer der Spielleiter hat hier schon selbst gewählt: Dann bleibt es bei seiner Wahl.
  const [mode, setModeState] = useState<View>(() =>
    stage
      ? 'play'
      : (view ?? localWorkView(currentWorkView(currentSession(data) !== null), !!area.party)),
  );
  const editing = mode === 'prep';
  // Die Karte füllt die Fläche, die sie hat: Beim Vorbereiten klappt die Liste weg, dann passt
  // sie größer. Wer selbst vergrößert oder verkleinert hat, behält seine Größe.
  const mapRef = useRef<HTMLDivElement>(null);
  const zoomedByHand = useRef(kept.handZoom ?? false);
  useLayoutEffect(() => {
    const width = mapRef.current?.clientWidth;
    if (!zoomedByHand.current && width) setZoom(fitZoom(area, width - 32));
    // Nur beim Wechsel der Ansicht neu einpassen – nicht bei jeder Änderung der Karte.
  }, [mode]);
  // Mausrad: größer und kleiner, um die Stelle unter dem Zeiger (Rückmeldung des Spielleiters,
  // 18. 11. 2026). Mit Umschalt rollt das Rad wie gewohnt zur Seite.
  const zoomNow = useRef(zoom);
  zoomNow.current = zoom;
  const zoomAnchor = useRef<{ x: number; y: number; cx: number; cy: number; from: number } | null>(
    null,
  );
  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    let rolled = 0;
    const onWheel = (event: WheelEvent) => {
      if (event.shiftKey) return;
      event.preventDefault();
      rolled += event.deltaY;
      // Ein Rastschritt des Rades ist eine Stufe; ein Tastfeld liefert viele kleine Schritte.
      if (Math.abs(rolled) < 40) return;
      const from = zoomNow.current;
      const to = Math.max(0, Math.min(SIZES.length - 1, from + (rolled > 0 ? -1 : 1)));
      rolled = 0;
      if (to === from) return;
      const box = el.getBoundingClientRect();
      const cx = event.clientX - box.left;
      const cy = event.clientY - box.top;
      zoomAnchor.current = { x: el.scrollLeft + cx, y: el.scrollTop + cy, cx, cy, from };
      zoomedByHand.current = true;
      setZoom(to);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [mode]);
  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    const el = mapRef.current;
    if (!anchor || !el) return;
    zoomAnchor.current = null;
    const ratio = SIZES[zoom]! / SIZES[anchor.from]!;
    el.scrollLeft = anchor.x * ratio - anchor.cx;
    el.scrollTop = anchor.y * ratio - anchor.cy;
  }, [zoom]);
  // Beim Öffnen: zurück an die gemerkte Stelle. Danach merkt jedes Rollen sie neu.
  useLayoutEffect(() => {
    const el = mapRef.current;
    if (!el || !kept.scroll) return;
    const at = scrollAt(kept.scroll, zoomNow.current, SIZES);
    el.scrollLeft = at.left;
    el.scrollTop = at.top;
    // Nur beim Öffnen der Karte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const keepScroll = (event: UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    mapViews.keep(keepKey, {
      scroll: { left: el.scrollLeft, top: el.scrollTop, zoom: zoomNow.current },
    });
  };
  useEffect(() => {
    mapViews.keep(keepKey, { zoom, handZoom: zoomedByHand.current });
  }, [keepKey, zoom]);
  /** Die gewählten Felder beim Vorbereiten – eins oder mehrere. */
  const [picked, setPicked] = useState<HexCoord[]>(() => keptPicked(area, kept.picked ?? []));
  useEffect(() => {
    mapViews.keep(keepKey, { picked, level, partyLevel });
  }, [keepKey, picked, level, partyLevel]);
  // Malen und Auswählen sind getrennt (29. 11.): Nur „Auswählen“ (V) öffnet Felder und nimmt sie
  // mit Strg-Klick oder Umschalt + Ziehen dazu; ein Pinsel malt nur.
  /** Umschalt + Ziehen: nimmt der laufende Strich Felder dazu oder heraus? */
  const markAdd = useRef(true);
  const editor = useHexEditor(area, {
    onOpen: (coord, add) => setPicked((current) => toggleSelection(current, coord, add)),
    // Begonnen auf einem gewählten Feld, nimmt der Strich heraus – sonst kommt dazu, was er trifft.
    onMark: (at, coords, start) => {
      if (start) markAdd.current = !pickedNow.current.some((entry) => sameHex(entry, at));
      setPicked((current) => markSelection(current, coords, markAdd.current));
    },
  });
  // Angesprungen: auf die Ebene des Feldes und das Feld wählen – beim Vorbereiten im Inspektor,
  // beim Spielen in der Feldansicht. Das Werkzeug wird „Auswählen“, damit der Inspektor dasteht.
  useEffect(() => {
    if (!target) return;
    const coord = { q: target.q, r: target.r, level: target.level };
    if (area.hexes.some((h) => sameHex(h, coord))) {
      setLevel(target.level);
      if (editing) {
        setPicked([coord]);
        editor.setTool('select');
      } else setSelected(coord);
    }
    onTargetShown();
    // Nur, wenn ein neues Feld angesprungen wird.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  // Tastenkürzel beim Vorbereiten: Strg+Z, Strg+Y (Strg+Umschalt+Z), Escape hebt die Auswahl auf.
  useEffect(() => {
    if (!editing) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      // Wer in einer Auswahl lostippt (Ort, Gegend), sucht – die Auswahl hat die Taste schon
      // genommen. Das Werkzeug bleibt.
      const action = keyActionOf(
        {
          key: event.key,
          ctrl: event.ctrlKey || event.metaKey,
          shift: event.shiftKey,
          alt: event.altKey,
          inField:
            target instanceof Element &&
            !!target.closest('input, textarea, select, [contenteditable="true"]'),
          handled: event.defaultPrevented,
        },
        {
          brush: brushTool(editor.tool),
          toolOf: (key) => toolOfKey(key, editor.caves, editor.levels),
          selecting: editor.tool === 'select',
        },
      );
      if (!action) return;
      if (action.type === 'undo') {
        if (editor.undo()) event.preventDefault();
      } else if (action.type === 'redo') {
        if (editor.redo()) event.preventDefault();
      } else if (action.type === 'escape') {
        // Erst ein gewählter oder gezogener Ort, dann die Frage am Feld, dann die Auswahl.
        if (placeDragNow()) endPlaceDrag();
        else if (pendingDropNow()) setPendingDrop(null);
        else setPicked([]);
      } else if (action.type === 'focusLine') {
        // Die Eingabetaste bringt den Fokus in „Was ist hier?“. Auf einem Knopf oder Verweis gehört
        // sie ihm.
        if (
          target instanceof Element &&
          target.closest('button, a[href], [role="button"], [role="option"]')
        )
          return;
        if (pickedNow.current.length === 1 && focusHexAddLine()) event.preventDefault();
      } else if (action.type === 'nextProposal') {
        event.preventDefault();
        goNextProposal.current();
      } else if (action.type === 'removePlace') {
        // Entf: der Ort vom geöffneten Feld – er bleibt in der Welt (Strg+Z holt ihn zurück).
        if (pickedNow.current.length !== 1) return;
        event.preventDefault();
        editor.removePlaceAt(pickedNow.current[0]!);
      } else if (action.type === 'radius')
        editor.setRadius(Math.max(1, Math.min(5, editor.radius + action.by)));
      else editor.setTool(action.tool);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, editor]);
  const pickedNow = useRef(picked);
  pickedNow.current = picked;
  /**
   * „Nächster Vorschlag“ (N oder der Knopf rechts): das nächste Feld mit Vorschlag öffnen, die Karte
   * rückt es in die Mitte, und die Schreibmarke steht auf „Annehmen“ – die Eingabetaste nimmt an.
   */
  const centerNext = useRef(false);
  const goNextProposal = useRef(() => {});
  goNextProposal.current = () => {
    const snap = db.getSnapshot();
    const now = snap.areas[area.id] ?? area;
    const lairs = mapProposals(snap, now).lairs.flatMap((stock) => (stock.at ? [stock.at] : []));
    const next = nextProposal(now, pickedNow.current[0] ?? null, lairs);
    if (!next) {
      toast({
        slot: 'hexkarte',
        title: 'Kein Vorschlag offen',
        body: '„Karte füllen“ oben würfelt neue – sie gelten erst, wenn du sie annimmst.',
      });
      return;
    }
    centerNext.current = true;
    setLevel(next.level ?? 0);
    setPicked([next]);
  };
  useLayoutEffect(() => {
    if (!centerNext.current) return;
    centerNext.current = false;
    const el = mapRef.current;
    const chosen = el?.querySelector('.wf-hexmap__chosen');
    if (el && chosen) {
      const box = el.getBoundingClientRect();
      const cell = chosen.getBoundingClientRect();
      el.scrollLeft += cell.left + cell.width / 2 - (box.left + box.width / 2);
      el.scrollTop += cell.top + cell.height / 2 - (box.top + box.height / 2);
    }
    // Nach dem Feld: „Was ist hier?“ nimmt sich beim Öffnen sonst die Schreibmarke.
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('.wf-erk-detail [data-accept-proposal]')?.focus(),
    );
  }, [picked, level]);
  /**
   * Ein Ort wurde auf ein Feld gezogen (aus „Noch nicht auf der Karte“ oder als Ortspunkt): Das
   * Feld öffnet sich. Frei – er steht dort (ein Schritt für Strg+Z); besetzt – das Feld fragt leise
   * nach Tauschen oder Ersetzen; Start und Ziel bleiben, mit einem Hinweis.
   */
  const onPlaceDrop = (placeId: string, to: HexCoord) => {
    setPicked([to]);
    const done = dropPlaceOnField(db, area.id, placeId, to);
    if (done.type === 'ask')
      setPendingDrop({
        areaId: area.id,
        placeId,
        to,
        otherId: done.otherId,
        canSwap: done.canSwap,
      });
    else setPendingDrop(null);
    if (done.type === 'problem') toast({ slot: 'hexkarte', title: done.title, body: done.body });
    if (done.type === 'done') {
      editor.commit(done.before);
      toast({ slot: 'hexkarte', title: done.title, body: done.body });
    }
  };
  const size = SIZES[zoom]!;
  const hex = selected ? area.hexes.find((h) => sameHex(h, selected)) : undefined;
  // Auf der Bühne öffnet ein gewähltes Feld das Blatt – dort steht „Hierher ziehen“.
  useEffect(() => {
    if (stage && selected) setDetailOpen(true);
  }, [stage, selected]);
  // Was bei zugeklapptem Blatt nicht untergehen darf: Halt, Verirrt, Gewaltmarsch, Orientierung.
  const alert = useMemo(() => {
    if (!stage) return null;
    const partyAt = area.party;
    const partyHex = partyAt ? area.hexes.find((h) => sameHex(h, partyAt)) : undefined;
    const nav = partyHex ? hexNavigation(data, partyHex) : null;
    const march = partyAt || journey ? forcedMarch(marchedMinutes(data, data.state.now)) : null;
    return stageAlert({
      halt: journey?.halt ?? null,
      lost: !!partyAt?.lost,
      navDc: nav?.dc ?? null,
      marchDc: march?.dc ?? null,
    });
  }, [stage, area, data, journey]);
  const start = area.hexes.find((h) => h.placeId !== null && h.placeId === area.fromId);
  const shares = useMemo(() => terrainShares(area), [area]);
  const discovered = area.hexes.filter((h) => h.discovered).length;
  const features = area.hexes.filter((h) => h.feature).length;
  // Die Karte zeichnet den direkten Weg nur zwischen Start und Ziel, nie unter der Erde.
  const hasRoute = !caves && areaLine(area).length > 1;

  // Reise: der schnellste Weg zum Ziel der Karte und der letzte Schritt (zum Zurücknehmen).
  const goal = hexOfPlace(area, area.toId);
  const by = partyMeans(data);
  // Mit `data` rechnet der Weg jeden Schritt wie beim Ziehen – Straße, Pfad, langsame Gegend.
  const route = useMemo(
    () => (goal ? routeTo(area, goal, by, data) : null),
    [area, goal, by, data],
  );
  const [last, setLast] = useState<TravelResult | null>(null);
  /** Ein Fund beim Durchsuchen, der gerade als Beute ausgegeben wird. */
  const [findLoot, setFindLoot] = useState<ReturnType<typeof findAsLoot>>(null);
  const move = (coord: HexCoord) => {
    const result = travelTo(db, area.id, coord);
    if (typeof result === 'string') {
      toast({ title: 'Dorthin geht es nicht', body: STEP_PROBLEM[result] });
      return;
    }
    setLast(result);
    setSelected(null);
  };
  const undoLast = () => {
    last?.undo();
    setLast(null);
  };
  /**
   * Umschalten zwischen Vorbereiten und Spielen. Wer vorbereitet, ändert die Felder – danach nähme
   * „Zurück“ des letzten Schritts diese Änderungen mit; der Schritt ist dann nicht mehr
   * zurückzunehmen.
   */
  const setMode = (next: View) => {
    setModeState(next);
    onView(next);
    if (next === 'prep') setLast(null);
    if (next === 'play') editor.clearHistory();
  };
  /** Was ein Schritt auf das gewählte Feld kostet – oder warum er nicht geht. */
  // Getrennte Wege: Die Figur einer anderen Teilgruppe zieht nur, wer sie leitet.
  const foreign = !!area.party && !isLedFigure(data, area);
  const problem = hex ? (foreign && area.party ? 'other-group' : stepProblem(area, hex, by)) : null;
  // Genau die Zeit, die der Schritt danach verbraucht – mit Straße, Gegend und Gangart.
  const stepMinutes = hex && !problem ? stepMinutesTo(data, area, hex) : null;
  const partyHere = !!hex && !!area.party && !foreign && sameHex(area.party, hex);
  // Schächte vom Feld der Gruppe aus: hinauf oder hinab – mit der Zeit, die sie kosten.
  const shafts =
    partyHere && hex
      ? passagesFrom(indexHexes(area.hexes), hex)
          .filter((p) => p.dir === DIR_UP || p.dir === DIR_DOWN)
          .map((p) => ({ ...p, minutes: stepMinutesTo(data, area, across(hex, p.dir)) }))
      : [];
  const senses = partyHere && hex ? sensesAt(data, area, hex) : [];
  const far = partyHere && hex ? afarFrom(area, hex) : [];
  const searchTime = partyHere && hex ? searchMinutes(data, area, hex) : null;
  const search = () => {
    const result = searchHex(db, area.id);
    if (!result) return;
    setLast(null);
    toast({
      title: result.search.found ? 'Beim Durchsuchen gefunden' : 'Nichts gefunden',
      body: [
        `${formatDuration(result.search.minutes)} gesucht.`,
        result.search.found ?? '',
        ...result.search.encounters.map((e) => `Dabei: ${e.text}`),
      ]
        .filter(Boolean)
        .join(' '),
      action: { label: 'Rückgängig', run: result.undo },
    });
    // Ein Fund lässt sich gleich als Beute ausgeben – mit Ort und Herkunft vorbelegt.
    const asLoot = findAsLoot(db.getSnapshot(), area.id, result.search.hex, result.search.found);
    if (asLoot)
      toast({
        slot: 'hexkarte-fund',
        title: 'Fund als Beute?',
        body: asLoot.text,
        action: { label: 'Als Beute ausgeben', run: () => setFindLoot(asLoot) },
      });
    // Nennt die Zeile ein Wesen mit Werten, lässt sie sich gleich als Begegnung anlegen.
    const creatures = db.getSnapshot().creatures;
    const meetings = meetingsToField(creatures, result.search.encounters);
    const meet = meetings.ready[0];
    const unstated = meetings.noStats[0];
    if (!meet && unstated)
      toast({
        slot: 'hexkarte-begegnung',
        title: 'Begegnung beim Durchsuchen',
        body: `${creatures[unstated.creatureId!]!.name}: ${NO_STATS_LABEL} – mit Werten im Bestiarium lässt sich daraus eine Begegnung anlegen.`,
      });
    if (meet)
      toast({
        slot: 'hexkarte-begegnung',
        title: 'Begegnung beim Durchsuchen',
        body: meet.text,
        action: {
          label: 'Begegnung anlegen',
          run: () => {
            const done = encounterFromHex(db, area.id, result.search.hex, meet);
            if (done)
              toast({
                slot: 'hexkarte-begegnung',
                title: 'Begegnung angelegt',
                body: 'Mit Anzahl und eigenen Trefferpunkten. Die Zeile steht nur für dich in der Chronik.',
                action: { label: 'Rückgängig', run: done.undo },
              });
          },
        },
      });
  };

  const reroll = async () => {
    const ok = await confirmDialog({
      title: isFreeCaveMap(area) ? 'Gangnetz neu würfeln?' : 'Gelände neu würfeln?',
      body: isFreeCaveMap(area)
        ? 'Gänge und Höhlen entstehen neu, Vorschläge ebenso. Was du gegraben, angenommen oder an Feldern eingetragen hast, bleibt – auch die Orte.'
        : 'Die Landschaft entsteht neu. Was du von Hand gemalt, gezogen, angefügt oder an Feldern eingetragen hast, bleibt.',
      confirmLabel: 'Neu würfeln',
    });
    if (!ok) return;
    const done = rerollArea(db, area.id);
    setSelected(null);
    if (!done) return;
    // Ein Schritt im Verlauf: Strg+Z nimmt das ganze Neu würfeln zurück (auch die Baue).
    editor.recordAction(done.undo);
    toast({
      title: 'Neu gewürfelt',
      body: done.stranded
        ? done.stranded === 1
          ? 'Ein Bau liegt jetzt im Fels – grab einen Gang zu ihm oder nimm ihn am Feld weg. Strg+Z nimmt es zurück.'
          : `${done.stranded} Baue liegen jetzt im Fels – grab Gänge zu ihnen oder nimm sie am Feld weg. Strg+Z nimmt es zurück.`
        : 'Strg+Z nimmt es zurück.',
      action: { label: 'Rückgängig', run: done.undo },
    });
  };
  const remove = async () => {
    const ok = await confirmDialog({
      title: `„${area.name}“ löschen?`,
      body: 'Die Karte mit allen Einträgen an den Feldern wird entfernt.',
      confirmLabel: 'Löschen',
      danger: true,
    });
    if (!ok) return;
    const undo = removeArea(db, area.id);
    navigate('/erkundung');
    if (undo)
      toast({
        title: 'Karte gelöscht',
        body: area.name,
        action: {
          label: 'Rückgängig',
          run: () => {
            undo();
            navigate(`/erkundung/${area.id}`);
          },
        },
      });
  };

  return (
    <>
      <section className="wf-erk-stage">
        {stage ? (
          <header className="wf-erk-head wf-erk-head--stage">
            <span className="wf-erk-head__title wf-clamp-1" title={area.name}>
              {area.name}
            </span>
            <span className="wf-grow" />
            {levels > 1 && (
              <span className="wf-btn-group" role="group" aria-label="Ebene">
                {Array.from({ length: levels }, (_, i) => (
                  <button
                    key={i}
                    type="button"
                    className="wf-btn wf-btn--sm"
                    aria-pressed={level === i}
                    title={
                      i === 0
                        ? 'Die oberste Ebene: Start und Ziel'
                        : `${i} ${i === 1 ? 'Ebene' : 'Ebenen'} tiefer`
                    }
                    onClick={() => {
                      setLevel(i);
                      setSelected(null);
                    }}
                  >
                    Ebene {i + 1}
                    {area.party?.level === i ? ' ●' : ''}
                  </button>
                ))}
              </span>
            )}
            <IconButton
              label="Kleiner"
              size="sm"
              disabled={zoom === 0}
              onClick={() => {
                zoomedByHand.current = true;
                setZoom((z) => Math.max(0, z - 1));
              }}
            >
              <Minus />
            </IconButton>
            <IconButton
              label="Größer"
              size="sm"
              disabled={zoom === SIZES.length - 1}
              onClick={() => {
                zoomedByHand.current = true;
                setZoom((z) => Math.min(SIZES.length - 1, z + 1));
              }}
            >
              <Plus />
            </IconButton>
            <Button
              size="sm"
              icon={<ExternalLink />}
              onClick={() => navigate(`/erkundung/${area.id}`)}
              title="Die Karte auf ihrer Seite vorbereiten – malen, Felder füllen"
            >
              Vorbereiten
            </Button>
            <Button
              size="sm"
              icon={detailOpen ? <PanelRightClose /> : <PanelRightOpen />}
              aria-pressed={detailOpen}
              title={
                detailOpen
                  ? 'Das Blatt mit Reise und Feld zuklappen – die Karte hat dann die ganze Fläche'
                  : 'Das Blatt mit Reise und Feld aufklappen'
              }
              onClick={() => setDetailOpen((on) => !on)}
            >
              {journey ? 'Reise' : 'Angaben'}
            </Button>
          </header>
        ) : (
          <header className="wf-erk-head">
            <div className="wf-erk-head__main">
              <AreaName area={area} />
              <div className="wf-erk-head__facts">
                <PageBack />
                <ZoomBack area={area} />
                <AreaWay areaId={area.id} />
                {area.fromId && area.toId && (
                  <span>
                    <EntityLink id={area.fromId} icon={false} /> →{' '}
                    <EntityLink id={area.toId} icon={false} />
                  </span>
                )}
                {area.distanceKm && <span>{km(area.distanceKm)}</span>}
                <span>{scaleWords(area.hexKm)}</span>
                <MaterialBack refTo={{ type: 'area', id: area.id }} />
                {area.distanceKm && (
                  <span
                    title={PACES.map(
                      (p) => `${PACE_LABEL[p]}: ${formatDays(travelDays(area.distanceKm!, p))}`,
                    ).join('\n')}
                  >
                    zu Fuß etwa {formatDays(travelDays(area.distanceKm))}
                  </span>
                )}
              </div>
            </div>
            <div className="wf-erk-head__tools">
              {/* Beim Vorbereiten ist die Kartenliste weggeklappt: Hier wählt man eine andere Karte
                oder legt eine neue an. */}
              {editing && areas.length > 1 && (
                <Select
                  className="wf-erk-head__pick"
                  value={area.id}
                  aria-label="Andere Karte öffnen"
                  title="Andere Karte öffnen"
                  onChange={(event) => navigate(`/erkundung/${event.target.value}`)}
                >
                  {areas.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </Select>
              )}
              {editing && (
                <Button
                  size="sm"
                  icon={<Plus />}
                  onClick={onNew}
                  title="Eine neue Hexkarte anlegen"
                >
                  Neu
                </Button>
              )}
              {levels > 1 && (
                <span className="wf-btn-group" role="group" aria-label="Ebene">
                  {Array.from({ length: levels }, (_, i) => (
                    <button
                      key={i}
                      type="button"
                      className="wf-btn wf-btn--sm"
                      aria-pressed={level === i}
                      title={
                        i === 0
                          ? 'Die oberste Ebene: Start und Ziel'
                          : `${i} ${i === 1 ? 'Ebene' : 'Ebenen'} tiefer`
                      }
                      onClick={() => {
                        setLevel(i);
                        setSelected(null);
                      }}
                    >
                      Ebene {i + 1}
                      {area.party?.level === i ? ' ●' : ''}
                    </button>
                  ))}
                </span>
              )}
              <IconButton
                label="Kleiner"
                size="sm"
                disabled={zoom === 0}
                onClick={() => {
                  zoomedByHand.current = true;
                  setZoom((z) => Math.max(0, z - 1));
                }}
              >
                <Minus />
              </IconButton>
              <IconButton
                label="Größer"
                size="sm"
                disabled={zoom === SIZES.length - 1}
                onClick={() => {
                  zoomedByHand.current = true;
                  setZoom((z) => Math.min(SIZES.length - 1, z + 1));
                }}
              >
                <Plus />
              </IconButton>
              <span className="wf-btn-group" role="group" aria-label="Ansicht">
                <button
                  type="button"
                  className="wf-btn wf-btn--sm"
                  aria-pressed={editing}
                  title="Der Editor: malen, ziehen, Felder füllen – alles sichtbar"
                  onClick={() => {
                    setMode('prep');
                    setPicked(selected ? [selected] : []);
                  }}
                >
                  <Pencil aria-hidden /> Vorbereiten
                </button>
                <button
                  type="button"
                  className="wf-btn wf-btn--sm"
                  aria-pressed={!editing}
                  title="Die Reise am Tisch: Gruppe ziehen, Nebel über Unentdecktem"
                  onClick={() => {
                    setMode('play');
                    setSelected(null);
                  }}
                >
                  <Play aria-hidden /> Spielen
                </button>
              </span>
              {/* Neu würfeln und Löschen gehören zum Bearbeiten, nicht an den Tisch (F13). */}
              {editing && <FillMap area={area} editor={editor} />}
              {editing && canReroll(area) && (
                <Button
                  size="sm"
                  icon={<Dices />}
                  onClick={reroll}
                  title={
                    isFreeCaveMap(area)
                      ? 'Das Gangnetz neu entstehen lassen'
                      : 'Die Landschaft neu entstehen lassen'
                  }
                >
                  Neu würfeln
                </Button>
              )}
              {editing && (
                <IconButton label="Karte löschen" size="sm" variant="danger" onClick={remove}>
                  <Trash2 />
                </IconButton>
              )}
            </div>
          </header>
        )}
        {editing ? (
          <div className="wf-erk-prep">
            <aside className="wf-erk-prep__rail" aria-label="Werkzeuge">
              <HexToolRail editor={editor} />
            </aside>
            <div className="wf-erk-map" ref={mapRef} onScroll={keepScroll}>
              <HexMap
                area={area}
                data={data}
                size={size}
                selected={editor.marks || editor.tool !== 'select' ? null : (picked[0] ?? null)}
                marked={editor.marks ?? (editor.tool === 'select' ? picked : [])}
                fog={false}
                onSelect={(coord, add) =>
                  setPicked((current) => (coord ? toggleSelection(current, coord, !!add) : []))
                }
                level={level}
                paint={editor.paint}
                slots={editor.slots}
                onSlot={editor.onSlot}
                brush={editor.brush}
                openOnly={editor.tool === 'select'}
                onPlaceDrop={onPlaceDrop}
                onRegionPick={(regionId) => setPicked(regionCoords(area.hexes, regionId))}
              />
            </div>
            <HexHoverLine target={mapRef} area={area} data={data} prep />
            <div className="wf-erk-prep__keys" aria-hidden>
              {toolKeysLine(editor.tool, editor.tunnelBrush)}
            </div>
          </div>
        ) : (
          <div className="wf-erk-map" ref={mapRef} onScroll={keepScroll}>
            <HexMap
              area={area}
              data={data}
              size={size}
              selected={selected}
              onSelect={setSelected}
              plan={route?.steps}
              level={level}
            />
          </div>
        )}
        {!editing && <HexHoverLine target={mapRef} area={area} data={data} prep={false} />}
      </section>

      {stage && !detailOpen && alert && (
        <button
          type="button"
          className="wf-erk-stagealert"
          data-tone={alert.tone}
          title="Das Blatt mit Reise und Feld aufklappen"
          onClick={() => setDetailOpen(true)}
        >
          {alert.tone === 'halt' ? <TriangleAlert aria-hidden /> : <Compass aria-hidden />}
          {alert.text}
          <PanelRightOpen aria-hidden />
        </button>
      )}
      {(!stage || detailOpen) && (
        <aside
          className={cx('wf-erk-detail', stage && 'wf-erk-detail--float')}
          aria-label="Angaben"
        >
          {/* Auswählen (V): das geöffnete Feld (oder ohne Auswahl die Übersicht). Ein Pinsel: nur
            seine Tafel – Malen und Auswählen sind getrennt (29. 11.). */}
          {editing && editor.tool !== 'select' ? (
            <HexToolPanel editor={editor} />
          ) : editing ? (
            <HexInspector
              area={area}
              selection={picked}
              editor={editor}
              onSelect={setPicked}
              onNextProposal={() => goNextProposal.current()}
            />
          ) : (
            <>
              {journey ? (
                <JourneyPanel journey={journey} />
              ) : (
                <TravelPanel
                  area={area}
                  route={route}
                  last={last}
                  onMove={move}
                  onUndo={undoLast}
                />
              )}
              {hex ? (
                <Panel
                  title={hex.placeId ? entityName(data, hex.placeId) : hex.feature || 'Feld'}
                  actions={
                    <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
                      Zur Übersicht
                    </Button>
                  }
                >
                  <div className="wf-col" style={{ gap: 'var(--s-3)' }}>
                    {partyHere ? (
                      <>
                        <p className="wf-erk-travel__here">
                          <Footprints aria-hidden /> Hier steht die Gruppe.
                        </p>
                        {shafts.map((shaft) => (
                          <Button
                            key={shaft.dir}
                            icon={<Footprints />}
                            onClick={() => move(across(hex, shaft.dir))}
                            title={PASSAGE_LABEL[shaft.kind]}
                          >
                            {shaft.dir === DIR_DOWN ? 'Hinab' : 'Hinauf'} – Ebene{' '}
                            {shaft.to.level + 1}
                            {shaft.minutes !== null && ` · ${formatDuration(shaft.minutes)}`}
                          </Button>
                        ))}
                        {senses.length > 0 && (
                          <div className="wf-erk-senses">
                            <span className="wf-caps">Ringsum</span>
                            {senses.map((sense) => (
                              <p key={sense.dir}>{senseLine(sense)}</p>
                            ))}
                          </div>
                        )}
                        {far.length > 0 && (
                          <div className="wf-erk-senses">
                            <span className="wf-caps">In der Ferne</span>
                            {far.map((sight) => (
                              <p key={`${sight.hex.q},${sight.hex.r}`}>{sightingLine(sight)}</p>
                            ))}
                          </div>
                        )}
                        {searchTime !== null && (
                          <Button
                            icon={<Search />}
                            onClick={search}
                            title="Die Gruppe sucht das Feld ab – es dauert so lange wie das Durchqueren, und einmal wird auf Begegnungen gewürfelt"
                          >
                            {hex.searched ? 'Noch einmal durchsuchen' : 'Durchsuchen'} ·{' '}
                            {formatDuration(searchTime)}
                          </Button>
                        )}
                      </>
                    ) : caveState(hex) !== 'open' ? (
                      // Eine gemalte Höhle ohne Gang ist kein Fels, sondern eine geschlossene Kammer.
                      <p className="wf-erk-detail__where">
                        {caveState(hex) === 'closed'
                          ? `${CAVE_STATE_NOTE.closed} Zieh beim Vorbereiten einen Gang hierher.`
                          : CAVE_STATE_NOTE.rock}
                      </p>
                    ) : stepMinutes !== null ? (
                      <Button variant="primary" icon={<Footprints />} onClick={() => move(hex)}>
                        Hierher ziehen · {formatDuration(stepMinutes)}
                      </Button>
                    ) : (
                      <div className="wf-erk-travel__set">
                        {area.party && problem && problem !== 'no-party' && (
                          <span className="wf-erk-detail__where">{STEP_PROBLEM[problem]}</span>
                        )}
                        <Button
                          size="sm"
                          icon={<Footprints />}
                          onClick={() => {
                            const placed = placeParty(db, area.id, hex);
                            setLast(null);
                            // Am Ort angekommen (ohne Zeit): ein Ortswechsel – mit Rückgängig.
                            // Ging dabei die Figur einer anderen Teilgruppe von der Karte, ebenso.
                            if (placed && (placed.arrivedAt || placed.replaced))
                              toast({
                                slot: 'hexkarte',
                                title: placed.arrivedAt
                                  ? `Die Gruppe ist in ${entityName(data, placed.arrivedAt)}`
                                  : 'Die geleitete Teilgruppe steht hier',
                                ...(placed.replaced
                                  ? {
                                      body: replacedFigureText(
                                        placed.replaced.map((id) => entityName(data, id)),
                                      ),
                                    }
                                  : {}),
                                action: { label: 'Rückgängig', run: placed.undo },
                              });
                          }}
                          title={
                            foreign
                              ? 'Stellt die geleitete Teilgruppe auf dieses Feld, ohne dass Zeit vergeht – die Figur der anderen Teilgruppe geht dabei von der Karte'
                              : 'Stellt die Gruppe auf dieses Feld, ohne dass Zeit vergeht'
                          }
                        >
                          {area.party ? 'Gruppe hierher setzen' : 'Gruppe hier aufstellen'}
                        </Button>
                      </div>
                    )}
                    {start && (
                      <p className="wf-erk-detail__where">
                        {hexDistance(start, hex) === 0
                          ? 'Hier beginnt der Weg.'
                          : `${hexDistance(start, hex)} ${hexDistance(start, hex) === 1 ? 'Feld' : 'Felder'} vom Start · etwa ${km(hexDistance(start, hex) * area.hexKm)}`}
                      </p>
                    )}
                    <HexFacts hex={hex} />
                    <ZoomButton area={area} hex={hex} />
                    <Button
                      size="sm"
                      icon={<Pencil />}
                      onClick={() => {
                        if (stage) {
                          // Auf der Bühne: zur Seite der Hexkarte, das Feld ist dort gewählt.
                          focusOn({
                            type: 'hex',
                            areaId: area.id,
                            q: hex.q,
                            r: hex.r,
                            level: hex.level,
                          });
                          navigate(`/erkundung/${area.id}`);
                          return;
                        }
                        setPicked([hex]);
                        // Das Feld steht danach rechts im Inspektor – also mit „Auswählen“.
                        editor.setTool('select');
                        setMode('prep');
                      }}
                      title="Dieses Feld in der Ansicht „Vorbereiten“ bearbeiten"
                    >
                      Feld vorbereiten
                    </Button>
                    <NatureFold spot={`feld:${area.id}`} hits={natureOnHex(data, area, hex)} />
                  </div>
                </Panel>
              ) : (
                <Panel title="Die Karte">
                  <div className="wf-col" style={{ gap: 'var(--s-4)' }}>
                    <p className="wf-erk-detail__where">
                      {area.hexes.length} Felder, {features} mit einer Besonderheit. Klick auf ein
                      Feld, um es anzusehen oder zu ändern.
                    </p>
                    {caves && (
                      <p className="wf-erk-detail__where">
                        {levels > 1 ? `${levels} Ebenen. ` : ''}
                        Gänge sind hell gezeichnet, Höhlen als Kammer, Schächte als Dreieck.
                        Gepunktet: verborgen, blau: Wasser, gestrichelt: Kletterei.
                      </p>
                    )}
                    {!caves && (
                      <div className="wf-erk-legend">
                        {shares.map(({ terrain, count }) => (
                          <div key={terrain} className="wf-erk-legend__row">
                            <i data-terrain={terrain} />
                            <span>{TERRAIN_LABEL[terrain]}</span>
                            <em className="wf-num">
                              {Math.round((count / area.hexes.length) * 100)} %
                            </em>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="wf-erk-detail__found">
                      <span>
                        Entdeckt: <b className="wf-num">{discovered}</b> von {area.hexes.length}
                      </span>
                      <div className="wf-row" style={{ gap: 6 }}>
                        {/* Danach nähme „Zurück“ des letzten Schritts das Aufdecken mit – der
                          Schritt ist dann nicht mehr zurückzunehmen. */}
                        <Button
                          size="sm"
                          icon={<Eye />}
                          disabled={discovered === area.hexes.length}
                          onClick={() => {
                            setAllDiscovered(db, area.id, true);
                            setLast(null);
                          }}
                        >
                          Alles aufdecken
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<EyeOff />}
                          disabled={discovered <= 1}
                          onClick={() => {
                            setAllDiscovered(db, area.id, false);
                            setLast(null);
                          }}
                        >
                          Zudecken
                        </Button>
                      </div>
                    </div>
                    <div className={cx('wf-erk-key')}>
                      {/* Den direkten Weg gibt es nur auf einer Karte zwischen zwei Orten. */}
                      {hasRoute && (
                        <span>
                          <i className="wf-erk-key__route" /> direkter Weg
                        </span>
                      )}
                      <span>
                        <i className="wf-erk-key__feature" /> Besonderheit
                      </span>
                      <span>
                        <i className="wf-erk-key__note" /> eigener Eintrag
                      </span>
                    </div>
                  </div>
                </Panel>
              )}
            </>
          )}
        </aside>
      )}
      {findLoot && (
        <LootDialog
          give
          placeId={findLoot.placeId}
          preset={{ text: findLoot.text, gold: null, toId: null, source: findLoot.source }}
          onClose={() => setFindLoot(null)}
        />
      )}
    </>
  );
}

/**
 * Der Name der Karte im Kopf: geschrieben beim Verlassen und mit der Eingabetaste – und vor dem
 * Schließen der App, auch wenn das Feld noch nicht verlassen ist (`useHoldDraft`).
 */
function AreaName({ area }: { area: Area }) {
  const db = useDb();
  const [text, setText] = useState(area.name);
  // Ändert sich der Name woanders, gilt der neue – außer das Feld zeigt ihn schon (bis auf
  // Leerraum am Rand, den man gerade tippt).
  useEffect(
    () => setText((typed) => (typed.trim() === area.name ? typed : area.name)),
    [area.name],
  );
  const commit = () => {
    const name = text.trim();
    if (name && name !== area.name) db.patch('areas', area.id, { name });
    else if (!name) setText(area.name);
  };
  useHoldDraft(text.trim() !== area.name, 'hexkarte-name', commit);
  return (
    <input
      className="wf-erk-head__name"
      aria-label="Name der Karte"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        commit();
        if (text.trim() === area.name) setText(area.name);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

/** Beim Spielen: was an einem Feld steht, nur zum Ansehen. */
function HexFacts({ hex }: { hex: Hex }) {
  const data = useData();
  const region = hex.regionId ? data.entities[hex.regionId] : undefined;
  const state = caveState(hex);
  const rows: [string, string][] = [
    // Eine gemalte Höhle ohne Gang ist kein Fels, sondern eine geschlossene Kammer.
    [
      'Gelände',
      state === 'rock'
        ? 'Fels'
        : state === 'closed'
          ? `${kindLabelOf(hex)}, geschlossen – noch führt kein Gang hinein`
          : kindLabelOf(hex),
    ],
    ['Gebiet', region?.name ?? ''],
    ['Von fern', hex.exits === null ? hex.afar : ''],
    ['Von nebenan', hex.sign],
    ['Besonderheit', hex.feature],
    ['Was hier wartet', hex.prepared],
    ['Verborgen', hex.hidden ? `${hex.hidden}${hex.searched ? ' (gefunden)' : ''}` : ''],
    ['Notiz', hex.note],
  ];
  const shown = rows.filter(([, value]) => value.trim());
  return (
    <dl className="wf-erk-facts">
      {shown.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
