/**
 * Dungeons: Orte mit Räumen und Ebenen, gebaut auf einem Raster von fünf Fuß. Links die Liste,
 * in der Mitte die Karte mit Werkzeugleiste, rechts Werkzeug und Gewähltes. Der Bereich steht
 * für sich (Wunsch des Spielleiters, 18. 11. 2026); mit der Welt verbunden ist er nur über seinen
 * Ort („Gehört zu“, `dungeon.placeId`) – und über den Ort mit einem Feld der Hexkarte.
 */
import { MaterialBack } from '../welt/MaterialBox';
import { currentSession } from '../../domain/derive';
import { currentWorkView, localWorkView } from '../../shell/workView';
import {
  BrickWall,
  DoorClosed,
  DoorOpen,
  Eraser,
  Hexagon,
  Layers,
  LayersPlus,
  MapPin,
  Maximize,
  Mountain,
  MousePointer2,
  Paintbrush,
  Plus,
  Redo2,
  Shapes,
  Skull,
  Slash,
  SquareDashed,
  Zap,
  ChartNoAxesColumn,
  Square,
  Trash2,
  TriangleAlert,
  Undo2,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'wouter';
import { PageBack } from '../../shell/PageBack';
import { useData, useDb } from '../../data/hooks';
import {
  addLevel,
  levelLine,
  levelsSorted,
  removeDweller,
  removeZone,
  removeEdgeRun,
  removeMarker,
  removeStair,
  removeTrap,
  dissolveRoom,
} from '../../domain/dungeon';
import type { Dungeon } from '../../domain/schema';
import { inTrial } from '../../domain/dungeonPlay';
import {
  Button,
  Dialog,
  EmptyState,
  EntityLink,
  EntityPicker,
  Field,
  IconButton,
  Input,
  Written,
  confirmDialog,
  toast,
} from '../../ui';
import { hexSpotsOf } from '../../domain/hexSpots';
import { focusOn } from '../../shell/focus';
import {
  beginTrial,
  finishTrial,
  newDungeon,
  patchDungeon,
  removeDungeon,
  setDungeonPlace,
} from './actions';
import { DungeonCanvas } from './DungeonCanvas';
import {
  TOOL_GROUPS,
  TOOL_HINT,
  TOOL_KEY,
  TOOL_LABEL,
  hasSize,
  isTyping,
  toolOfKey,
  partyLevelId,
  useDungeonEditor,
  type DungeonEditor,
  type Tool,
} from './editor';
import { LevelPanel, NotesPanel, PickBanner, SelectionPanel, ToolPanel } from './Inspector';
import { PlayPanel } from './PlayPanel';
import { usePlay, type DungeonPlayer } from './usePlay';
import './dungeons.css';

const TOOL_ICON: Record<Tool, ReactNode> = {
  select: <MousePointer2 />,
  room: <Square />,
  floor: <Paintbrush />,
  rock: <Mountain />,
  area: <Shapes />,
  wall: <BrickWall />,
  door: <DoorClosed />,
  trap: <TriangleAlert />,
  stair: <Layers />,
  marker: <MapPin />,
  dweller: <Skull />,
  zone: <Zap />,
  height: <ChartNoAxesColumn />,
  corner: <Slash />,
  region: <SquareDashed />,
  erase: <Eraser />,
};

const byName = (a: Dungeon, b: Dungeon) => a.name.localeCompare(b.name, 'de');

/**
 * „Gehört zu“: der Ort der Welt, der dieser Dungeon ist – gesucht oder an Ort und Stelle angelegt.
 * Steht der Ort auf einer Hexkarte, führt „Liegt auf“ zu seinem Feld (`hexSpotsOf`).
 */
function DungeonPlace({ dungeon }: { dungeon: Dungeon }) {
  const db = useDb();
  const data = useData();
  const [, navigate] = useLocation();
  const placeId = dungeon.placeId ?? null;
  const spot = placeId
    ? hexSpotsOf(data, placeId).find((entry) => entry.as === 'place')
    : undefined;
  return (
    <div className="wf-dungeon-head__place">
      <span className="wf-caps">Gehört zu</span>
      <EntityPicker
        value={placeId}
        onChange={(id) => {
          const undo = setDungeonPlace(db, dungeon.id, id);
          if (undo && id !== placeId)
            toast({
              title: id
                ? `Gehört jetzt zu ${data.entities[id]?.name ?? 'diesem Ort'}`
                : 'Gehört zu keinem Ort mehr',
              action: { label: 'Rückgängig', run: undo },
            });
        }}
        kinds={['place']}
        create={{ onlyKinds: true }}
        placeholder="Ort wählen oder anlegen"
      />
      {placeId && <EntityLink id={placeId} />}
      {spot && (
        <Button
          size="sm"
          variant="ghost"
          icon={<Hexagon aria-hidden />}
          title="Öffnet die Hexkarte – das Feld des Ortes ist gewählt"
          onClick={() => {
            focusOn({ type: 'hex', areaId: spot.areaId, ...spot.at });
            navigate(`/erkundung/${spot.areaId}`);
          }}
        >
          Liegt auf: {spot.areaName}
        </Button>
      )}
    </div>
  );
}

export default function DungeonsPage() {
  const data = useData();
  const db = useDb();
  const { id } = useParams<{ id?: string }>();
  const [, navigate] = useLocation();
  const [creating, setCreating] = useState(false);
  const dungeons = useMemo(() => Object.values(data.dungeons).sort(byName), [data.dungeons]);
  const dungeon = id ? data.dungeons[id] : dungeons[0];

  return (
    <div className="wf-dungeon">
      <aside className="wf-dungeon-side" aria-label="Dungeons">
        <div className="wf-dungeon-side__head">
          <span className="wf-dungeon-side__title">Dungeons</span>
          <Button size="sm" icon={<Plus />} onClick={() => setCreating(true)}>
            Neu
          </Button>
        </div>
        <div className="wf-dungeon-side__list">
          {dungeons.length === 0 && (
            <p className="wf-dungeon-side__none">Hier stehen später deine Dungeons.</p>
          )}
          {dungeons.map((d) => (
            <Link
              key={d.id}
              href={`/dungeons/${d.id}`}
              className="wf-dungeon-item"
              aria-current={d.id === dungeon?.id ? 'page' : undefined}
            >
              <span className="wf-dungeon-item__name wf-clamp-1">{d.name}</span>
              <span className="wf-dungeon-item__sub wf-clamp-1">
                {d.levels.length === 1 ? '1 Ebene' : `${d.levels.length} Ebenen`}
              </span>
            </Link>
          ))}
        </div>
      </aside>

      {dungeon ? (
        <DungeonView key={dungeon.id} dungeon={dungeon} />
      ) : (
        <div className="wf-dungeon-empty">
          <EmptyState
            icon={<DoorOpen />}
            title={id ? 'Diesen Dungeon gibt es nicht mehr' : 'Noch kein Dungeon'}
            action={
              <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>
                Dungeon anlegen
              </Button>
            }
          >
            Ein Dungeon ist jeder Ort mit Räumen und Ebenen – ein Haus, eine Gruft, eine Bucht mit
            Lagerhallen. Du baust ihn auf einem Raster von fünf Fuß: Räume, Gänge, Türen,
            Geheimtüren, Fallen und Wege zwischen den Ebenen.
          </EmptyState>
        </div>
      )}

      {creating && (
        <CreateDialog
          onClose={() => setCreating(false)}
          onCreate={(name) => {
            const made = newDungeon(db, name);
            if (made) navigate(`/dungeons/${made.id}`);
            setCreating(false);
          }}
        />
      )}
    </div>
  );
}

function CreateDialog({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (name: string) => void;
}) {
  const [name, setName] = useState('');
  return (
    <Dialog
      open
      title="Neuer Dungeon"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" disabled={!name.trim()} onClick={() => onCreate(name)}>
            Anlegen
          </Button>
        </>
      }
    >
      <Field label="Name" hint="Gebaut wird gleich danach – mit einer ersten, leeren Ebene.">
        <Input
          autoFocus
          value={name}
          placeholder="Wie heißt er?"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && name.trim()) onCreate(name);
          }}
        />
      </Field>
    </Dialog>
  );
}

/** Die Tasten des Editors: Werkzeuge, Rückgängig, Pinselgröße, Ebenen, Löschen. */
function useEditorKeys(editor: DungeonEditor, on: boolean) {
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      // Ein offener Dialog hat die Tasten für sich.
      if (document.querySelector('[role="dialog"]')) return;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key;
      if (mod && key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) editor.redo();
        else editor.undo();
        return;
      }
      if (mod && key.toLowerCase() === 'y') {
        event.preventDefault();
        editor.redo();
        return;
      }
      if (mod || event.altKey) return;
      if (key === 'Escape') {
        if (editor.pickMode) editor.setPickMode(null);
        else editor.setSelection(null);
        return;
      }
      if ((key === 'Delete' || key === 'Backspace') && editor.selection && editor.level) {
        event.preventDefault();
        const pick = editor.selection;
        const levelId = editor.level.id;
        if (pick.type === 'stair')
          editor.apply((d) => removeStair(d, { levelId, stairId: pick.id }));
        else if (pick.type === 'trap') editor.applyLevel((lv) => removeTrap(lv, pick.id));
        else if (pick.type === 'marker') editor.applyLevel((lv) => removeMarker(lv, pick.id));
        else if (pick.type === 'dweller') editor.applyLevel((lv) => removeDweller(lv, pick.id));
        else if (pick.type === 'zone') editor.applyLevel((lv) => removeZone(lv, pick.id));
        else if (pick.type === 'edge') editor.applyLevel((lv) => removeEdgeRun(lv, pick.key));
        else editor.applyLevel((lv) => dissolveRoom(lv, pick.id));
        editor.setSelection(null);
        return;
      }
      if (key === ',' && hasSize(editor.tool)) return editor.setSize(Math.max(1, editor.size - 1));
      if (key === '.' && hasSize(editor.tool)) return editor.setSize(Math.min(5, editor.size + 1));
      if (key === 'PageUp' || key === 'PageDown') {
        const sorted = levelsSorted(editor.dungeon);
        const index = sorted.findIndex((level) => level.id === editor.level?.id);
        const next = sorted[key === 'PageUp' ? index - 1 : index + 1];
        if (next) {
          event.preventDefault();
          editor.openLevel(next.id);
        }
        return;
      }
      if (key.length !== 1) return;
      const found = toolOfKey(key);
      if (!found) return;
      editor.setTool(found.tool);
      if (found.edgeKind) editor.setEdgeKind(found.edgeKind);
      else if (found.tool === 'door' && editor.edgeKind === 'secret') editor.setEdgeKind('door');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor, on]);
}

/** Die Tasten am Tisch: Zurück, Auswahl aufheben, Zug beenden, Ebenen. */
function usePlayKeys(player: DungeonPlayer, editor: DungeonEditor, on: boolean) {
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || document.querySelector('[role="dialog"]')) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        player.back();
        return;
      }
      if (mod || event.altKey) return;
      if (event.key === 'Escape') {
        if (player.placing) player.setPlacing(null);
        else if (player.pick) player.setPick(null);
        else player.setSelected([]);
      } else if (event.key === 'Enter' && player.play?.rounds) {
        event.preventDefault();
        player.endTurn();
      } else if (event.key === 'PageUp' || event.key === 'PageDown') {
        const sorted = levelsSorted(editor.dungeon);
        const index = sorted.findIndex((level) => level.id === editor.level?.id);
        const next = sorted[event.key === 'PageUp' ? index - 1 : index + 1];
        if (next) {
          event.preventDefault();
          editor.openLevel(next.id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [player, editor, on]);
}

function ToolRail({ editor }: { editor: DungeonEditor }) {
  return (
    <div className="wf-dungeon-rail">
      <IconButton
        label="Rückgängig (Strg+Z)"
        size="sm"
        disabled={!editor.canUndo}
        onClick={editor.undo}
      >
        <Undo2 />
      </IconButton>
      <IconButton
        label="Wiederholen (Strg+Y)"
        size="sm"
        disabled={!editor.canRedo}
        onClick={editor.redo}
      >
        <Redo2 />
      </IconButton>
      {TOOL_GROUPS.map((group, index) => (
        <div key={index} className="wf-dungeon-rail__group" role="group">
          {group.map((tool) => (
            <button
              key={tool}
              type="button"
              className="wf-dungeon-rail__tool"
              aria-pressed={editor.tool === tool}
              aria-label={`${TOOL_LABEL[tool]} (${TOOL_KEY[tool]})`}
              title={`${TOOL_LABEL[tool]} (${TOOL_KEY[tool]}) – ${TOOL_HINT[tool]}`}
              onClick={() => editor.setTool(tool)}
            >
              {TOOL_ICON[tool]}
              <kbd>{TOOL_KEY[tool]}</kbd>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function DungeonView({ dungeon: stored }: { dungeon: Dungeon }) {
  const db = useDb();
  const [, navigate] = useLocation();
  // Beginnt passend zur Arbeitsansicht (F13); umschalten lässt sich jederzeit.
  const [mode, setMode] = useState<'prep' | 'play'>(() =>
    localWorkView(currentWorkView(currentSession(db.getSnapshot()) !== null), true),
  );
  const playing = mode === 'play';
  // Beim Spielen öffnet die Seite die Ebene, auf der die Gruppe steht (Vision 5.4).
  const editor = useDungeonEditor(db, stored, playing ? partyLevelId(stored) : null);
  const openLevel = editor.openLevel;
  useEffect(() => {
    if (!playing) return;
    const partyAt = partyLevelId(db.getSnapshot().dungeons[stored.id] ?? stored);
    if (partyAt) openLevel(partyAt);
    // Nur beim Wechsel nach „Spielen“ – danach wählt der Spielleiter die Ebene selbst.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);
  const player = usePlay(db, editor.dungeon, editor);
  // Der beiseitegelegte Stand ist gespeichert (`dungeon.aside`) – er übersteht auch einen Neustart.
  const trial = inTrial(stored);
  const startTrial = () => {
    if (beginTrial(db, stored.id)) setMode('play');
  };
  const endTrial = () => {
    if (finishTrial(db, stored.id)) setMode('prep');
  };
  // Wer die Seite mitten im Probelauf verlässt, findet den Stand am Tisch wieder vor – solange es
  // den Dungeon noch gibt (gelöscht nimmt er den beiseitegelegten Stand mit, „Rückgängig“ auch).
  useEffect(() => () => void finishTrial(db, stored.id), [db, stored.id]);
  useEditorKeys(editor, !playing);
  usePlayKeys(player, editor, playing);
  const { dungeon, level } = editor;
  const sorted = levelsSorted(dungeon);

  const addLevelAt = (where: 'above' | 'below') => {
    let levelId = '';
    editor.apply((d) => {
      const made = addLevel(d, where);
      levelId = made.level.id;
      return made.dungeon;
    });
    if (levelId) editor.openLevel(levelId);
  };

  const remove = async () => {
    const ok = await confirmDialog({
      title: `„${dungeon.name}“ löschen?`,
      body: 'Der Dungeon verschwindet mit allen Ebenen.',
      confirmLabel: 'Löschen',
      danger: true,
    });
    if (!ok) return;
    const undo = removeDungeon(db, dungeon.id);
    navigate('/dungeons');
    if (undo)
      toast({
        title: `„${dungeon.name}“ gelöscht.`,
        action: {
          label: 'Rückgängig',
          run: () => {
            undo();
            navigate(`/dungeons/${dungeon.id}`);
          },
        },
      });
  };

  return (
    <>
      <section className="wf-dungeon-stage">
        <header className="wf-dungeon-head">
          <div className="wf-dungeon-head__main">
            <Written
              className="wf-dungeon-head__name"
              label="Name des Dungeons"
              value={dungeon.name}
              onSave={(name) => patchDungeon(db, dungeon.id, { name })}
            />
            <p className="wf-dungeon-head__facts">
              {level ? `${level.name || 'Ebene'} · ${levelLine(level)}` : ''} · ein Feld ={' '}
              {dungeon.cellFeet} Fuß
            </p>
            <DungeonPlace dungeon={dungeon} />
            <MaterialBack refTo={{ type: 'dungeon', id: dungeon.id }} />
            <PageBack />
          </div>
          <div className="wf-dungeon-head__tools">
            <div className="wf-btn-group" role="group" aria-label="Ansicht">
              <Button size="sm" aria-pressed={!playing} onClick={() => setMode('prep')}>
                Vorbereiten
              </Button>
              <Button size="sm" aria-pressed={playing} onClick={() => setMode('play')}>
                Spielen
              </Button>
            </div>
            {trial ? (
              <Button
                size="sm"
                title="Beendet den Probelauf. Der Stand am Tisch liegt danach wieder da wie vorher."
                onClick={endTrial}
              >
                Probelauf beenden
              </Button>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                title="Den Dungeon einmal durchgehen, ohne den Stand am Tisch anzurühren."
                onClick={startTrial}
              >
                Probelauf
              </Button>
            )}
            <Button
              size="sm"
              aria-pressed={editor.ghost}
              disabled={sorted.length < 2}
              title="Die Ebene darunter (sonst die darüber) scheint blass durch – zum Ausrichten von Treppen."
              onClick={() => editor.setGhost(!editor.ghost)}
            >
              Nachbarebene zeigen
            </Button>
            <IconButton label="Alles ins Bild" size="sm" onClick={editor.fit}>
              <Maximize />
            </IconButton>
            <IconButton label="Dungeon löschen" size="sm" variant="ghost" onClick={remove}>
              <Trash2 />
            </IconButton>
          </div>
        </header>

        <div className="wf-dungeon-levels" role="tablist" aria-label="Ebenen">
          <IconButton
            label="Neue Ebene darüber"
            size="sm"
            variant="ghost"
            onClick={() => addLevelAt('above')}
          >
            <LayersPlus />
          </IconButton>
          {sorted.map((lv) => (
            <button
              key={lv.id}
              type="button"
              role="tab"
              className="wf-dungeon-level"
              aria-selected={lv.id === level?.id}
              title={levelLine(lv)}
              onClick={() => editor.openLevel(lv.id)}
            >
              {lv.name.trim() || 'Ebene'}
            </button>
          ))}
          <Button size="sm" variant="ghost" icon={<Plus />} onClick={() => addLevelAt('below')}>
            Ebene darunter
          </Button>
        </div>

        <div className="wf-dungeon-work" data-mode={mode}>
          {/* Die Leiste bleibt auch am Tisch stehen: So liegt die Karte beim Umschalten an derselben Stelle. */}
          <aside className="wf-dungeon-work__rail" aria-label={playing ? 'Am Tisch' : 'Werkzeuge'}>
            {playing ? (
              <div className="wf-dungeon-rail">
                <IconButton
                  label="Zurück (Strg+Z)"
                  size="sm"
                  disabled={!player.canBack}
                  onClick={player.back}
                >
                  <Undo2 />
                </IconButton>
              </div>
            ) : (
              <ToolRail editor={editor} />
            )}
          </aside>
          <div className="wf-dungeon-map">
            {!playing && <PickBanner editor={editor} />}
            {level && <DungeonCanvas editor={editor} play={playing ? player.control : null} />}
            <div className="wf-dungeon-keys" aria-hidden>
              {playing
                ? 'Feld anklicken: dorthin gehen · Figur ziehen: von Hand versetzen · Strg+Z: zurück · rechte Maustaste: Karte verschieben'
                : 'Rad: vergrößern · Leertaste oder rechte Maustaste: verschieben · Bild auf/ab: Ebene'}
            </div>
          </div>
        </div>
      </section>

      <aside className="wf-dungeon-detail">
        {playing ? (
          <PlayPanel player={player} editor={editor} trial={trial} />
        ) : (
          <>
            <ToolPanel editor={editor} />
            <SelectionPanel editor={editor} />
            {!editor.selection && <LevelPanel editor={editor} />}
            <NotesPanel editor={editor} />
          </>
        )}
      </aside>
    </>
  );
}
