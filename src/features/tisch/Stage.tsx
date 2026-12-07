/**
 * Die Bühne des Spieltischs: eine große Fläche mit Reitern – Ort (oder Unterwegs), Hexkarte,
 * Wegenetz, Fadenbrett und, wenn am Tisch einer läuft, Dungeon und Kampf. Was jeder Reiter zeigt, rechnet
 * `stagePlan.ts`; welcher gewählt ist, merkt `stageView.ts` (Arbeitsspeicher). Nur der gewählte Reiter
 * ist gemountet – so horchen eingebettete Seiten nur auf Tasten, solange sie zu sehen sind.
 * Der Kurzblick legt sich über die Fläche; danach steht derselbe Reiter wieder da. Unten über die
 * ganze Breite die Reihe der Gefährten (`CompanionStrip`).
 */
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import {
  ArrowRight,
  Castle,
  Footprints,
  Hexagon,
  History,
  MapPin,
  Plus,
  Route as RouteIcon,
  Swords,
  Waypoints,
  X,
} from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import { journeyUnderway } from '../../domain/journey';
import { formatDuration } from '../../domain/time/calendar';
import { unsyncedDungeons } from '../../domain/dungeonPlay';
import { openMoveParty } from '../../shell/commands';
import { advanceAndReport } from '../../shell/dialogs';
import { dismissResume, resumeLine, useResumeOffer } from '../../shell/resume';
import { Button, EmptyState, IconButton, cx, toast } from '../../ui';
import { syncDungeon } from '../dungeons/playWorld';
import { AreaView, type HexTarget } from '../erkundung/AreaView';
import { CreateDialog } from '../erkundung/CreateDialog';
import { FightStage } from '../kampf/FightStage';
import FaedenPage from '../faeden';
import { TravelPanel } from '../reise/TravelPanel';
import { NetSheet } from '../wegenetz';
import { addNet, addPoint, removeNet } from '../wegenetz/actions';
import { BoardNowBox } from './BoardNowBox';
import { CompanionStrip } from './Companions';
import { partyPlace } from './model';
import { closePeek, usePeek } from './peek';
import { PeekPanel } from './PeekPanel';
import { NoPlace, PlacePanel } from './PlacePanel';
import {
  stagePlan,
  stageShown,
  stageTabs,
  withStagesOff,
  type StageKey,
  type StagePlan,
} from './stagePlan';
import { focusOn } from '../../shell/focus';
import { ToolOff } from '../../shell/ToolOff';
import {
  keepTools,
  pathAllowed,
  stagesOff,
  useTool,
  useTools,
  useToolsChosen,
} from '../../shell/tools';
import { StageHere } from './StageHere';
import { chooseStage, settleStage, useHexPick, useStageMemo } from './stageView';

const TAB_ICON: Record<StageKey, typeof MapPin> = {
  place: MapPin,
  hex: Hexagon,
  net: RouteIcon,
  board: Waypoints,
  dungeon: Castle,
  fight: Swords,
};

export function Stage() {
  const data = useData();
  const tools = useTools();
  // Reiter ausgeschalteter Werkzeuge stehen nicht da (`shell/tools.ts`).
  const plan = useMemo(() => withStagesOff(stagePlan(data), stagesOff(tools)), [data, tools]);
  const memo = useStageMemo();
  const { shown, memo: next } = stageShown(plan, memo);
  // Die neue Front einmal merken – nach dem Zeichnen, nie währenddessen.
  useLayoutEffect(() => settleStage(next), [next.chosen, next.front]);
  const tabs = useMemo(() => stageTabs(data, plan), [data, plan]);
  const peek = usePeek();
  // Wer den Spieltisch verlässt, schließt den Kurzblick.
  useEffect(() => closePeek, []);

  return (
    <section className="wf-tisch-stage" aria-label="Bühne">
      <div className="wf-tisch-stage__bar">
        <div className="wf-tisch-stage__tabs" role="group" aria-label="Was die Bühne zeigt">
          {tabs.map((tab) => {
            const Icon = TAB_ICON[tab.key];
            return (
              <button
                key={tab.key}
                type="button"
                className={cx(
                  'wf-tisch-stage__tab',
                  tab.key === 'fight' && 'wf-tisch-stage__tab--fight',
                )}
                aria-pressed={shown === tab.key}
                title={`${tab.label}: ${tab.sub}`}
                aria-label={`${tab.label}: ${tab.sub}`}
                onClick={() => {
                  closePeek();
                  chooseStage(tab.key);
                }}
              >
                <Icon aria-hidden />
                {/* Einzeilig mit vollem Namen; was er gerade zeigt, steht im Titel. */}
                <span className="wf-tisch-stage__label">{tab.label}</span>
              </button>
            );
          })}
        </div>
        <div className="wf-tisch-stage__aside">
          <ToolsHint />
          <ResumeLine />
          <DungeonLine />
          {/* Am Ort steht „Weiterziehen“ schon in seinem Kopf. */}
          {shown !== 'place' && shown !== 'fight' && !plan.journey && plan.placeId && (
            <Button
              size="sm"
              icon={<Footprints />}
              onClick={() => openMoveParty()}
              title="Die Gruppe an einen anderen Ort bringen – über einen Weg, mit der Zeit des Weges"
              aria-label="Weiterziehen"
            >
              <span className="wf-tisch-stage__go-label">Weiterziehen …</span>
            </Button>
          )}
        </div>
      </div>
      <div className={cx('wf-tisch-stage__surface', `wf-tisch-stage__surface--${shown}`)}>
        <StageSurface shown={shown} plan={plan} />
        {shown !== 'place' && shown !== 'dungeon' && shown !== 'fight' && <StageHere />}
        {peek.id && (
          <div className="wf-tisch-stage__peek">
            <PeekPanel />
          </div>
        )}
      </div>
      <CompanionStrip />
    </section>
  );
}

function StageSurface({ shown, plan }: { shown: StageKey; plan: StagePlan }) {
  switch (shown) {
    case 'hex':
      return <HexStage plan={plan} />;
    case 'net':
      return <NetStage plan={plan} />;
    case 'board':
      return (
        <div className="wf-tisch-stage__board">
          <FaedenPage stage />
          <div className="wf-tisch-stage__now">
            <BoardNowBox />
          </div>
        </div>
      );
    case 'dungeon':
      return <DungeonStage plan={plan} />;
    case 'fight':
      return plan.fight ? (
        <FightStage key={plan.fight.fightId} fightId={plan.fight.fightId} />
      ) : null;
    default:
      return <PlaceStage />;
  }
}

/** Der Ort der Gruppe – oder die Reise, solange sie läuft; ohne Ort der Hinweis. */
function PlaceStage() {
  const data = useData();
  const place = partyPlace(data);
  const journey = journeyUnderway(data);
  const travels = useTool('reisen');
  return (
    <div className="wf-tisch-stage__place">
      {journey && !travels ? (
        // Eine Reise läuft, das Werkzeug ist aus: nie still verstecken, was Ort und Zeit bestimmt.
        <div className="wf-tisch-stage__blank">
          <ToolOff tool="reisen">
            Eine Reise läuft. Sie wartet, bis du das Werkzeug einschaltest.
          </ToolOff>
        </div>
      ) : journey ? (
        <TravelPanel journey={journey} />
      ) : place ? (
        <PlacePanel key={place.id} place={place} />
      ) : (
        <NoPlace />
      )}
    </div>
  );
}

function HexStage({ plan }: { plan: StagePlan }) {
  const data = useData();
  const [, navigate] = useLocation();
  const [creating, setCreating] = useState(false);
  const pick = useHexPick();
  const hex = plan.hex;
  const area = hex ? data.areas[hex.areaId] : undefined;
  // Steht die Gruppe nicht auf der Karte, ist das Feld ihres Ortes gewählt – auch noch einmal,
  // wenn „Hexkarte“ im Kopf des Ortes gedrückt wird.
  const fieldOf = (): HexTarget | null =>
    hex && !hex.onIt && hex.at ? { areaId: hex.areaId, ...hex.at } : null;
  const [target, setTarget] = useState<HexTarget | null>(fieldOf);
  useEffect(() => {
    if (pick) setTarget(fieldOf());
    // Nur, wenn erneut angesprungen wird.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick]);
  if (!area)
    return (
      <div className="wf-tisch-stage__blank">
        <EmptyState
          icon={<Hexagon />}
          title="Hier liegt noch keine Hexkarte"
          action={
            <Button icon={<Plus />} onClick={() => setCreating(true)}>
              Hexkarte anlegen
            </Button>
          }
        >
          Steht der Ort der Gruppe – oder ein Ort, in dem er liegt – auf einer Hexkarte, zeigt sie
          sich hier. Leg den Ort auf einer neuen Karte mit dem Werkzeug „Ort“ auf ein Feld.
        </EmptyState>
        {creating && (
          <CreateDialog
            onClose={() => setCreating(false)}
            onCreated={(areaId) => {
              setCreating(false);
              navigate(`/erkundung/${areaId}`);
            }}
          />
        )}
      </div>
    );
  return (
    <div className="wf-erk wf-erk--stage">
      <AreaView
        key={area.id}
        area={area}
        areas={[]}
        view="play"
        onView={() => {}}
        onNew={() => setCreating(true)}
        target={target}
        onTargetShown={() => setTarget(null)}
        stage
      />
      {creating && (
        <CreateDialog
          onClose={() => setCreating(false)}
          onCreated={(areaId) => {
            setCreating(false);
            navigate(`/erkundung/${areaId}`);
          }}
        />
      )}
    </div>
  );
}

function NetStage({ plan }: { plan: StagePlan }) {
  const db = useDb();
  const data = useData();
  const [, navigate] = useLocation();
  const net = plan.net ? data.nets[plan.net.netId] : undefined;
  const nets = useMemo(
    () => Object.values(data.nets).sort((a, b) => a.name.localeCompare(b.name, 'de')),
    [data.nets],
  );
  if (!net) {
    const create = () => {
      const made = addNet(db, plan.placeId ? `Rund um ${data.entities[plan.placeId]!.name}` : '');
      if (plan.placeId) addPoint(db, made.id, plan.placeId, { x: 0, y: 0 });
      toast({
        slot: 'tisch-buehne',
        title: 'Wegenetz angelegt',
        body: plan.placeId
          ? 'Der Ort der Gruppe ist sein erster Punkt. Strecken schreibst du beim Vorbereiten.'
          : 'Strecken schreibst du beim Vorbereiten.',
        action: { label: 'Rückgängig', run: () => removeNet(db, made.id) },
      });
      if (!plan.placeId) navigate(`/wegenetze/${made.id}`);
    };
    return (
      <div className="wf-tisch-stage__blank">
        <EmptyState
          icon={<RouteIcon />}
          title="Hier gehört der Ort zu keinem Wegenetz"
          action={
            <Button icon={<Plus />} onClick={create}>
              Wegenetz anlegen
            </Button>
          }
        >
          Ein Wegenetz zeigt, wohin es von hier geht und was unterwegs wartet. Ist der Ort der
          Gruppe – oder ein Ort, in dem er liegt – ein Punkt darin, steht es hier.
        </EmptyState>
      </div>
    );
  }
  return (
    <div className="wf-netz wf-netz--stage">
      <NetSheet
        key={net.id}
        net={net}
        nets={nets}
        onCreate={() => navigate(`/wegenetze/${addNet(db).id}`)}
        stage
      />
    </div>
  );
}

/** Schlank: der Dungeon am Tisch, seine Minuten und der Weg zu ihm. Die Zeichenfläche folgt später. */
function DungeonStage({ plan }: { plan: StagePlan }) {
  const db = useDb();
  const [, navigate] = useLocation();
  const dungeon = plan.dungeon;
  if (!dungeon) return null;
  return (
    <div className="wf-tisch-stage__blank">
      <EmptyState
        icon={<Castle />}
        title={`Dungeon ${dungeon.name}`}
        action={
          <div className="wf-row" style={{ gap: 'var(--s-2)' }}>
            <Button
              icon={<ArrowRight />}
              onClick={() => navigate(`/dungeons/${dungeon.dungeonId}`)}
            >
              Dungeon öffnen
            </Button>
            {dungeon.minutes >= 1 && (
              <Button
                title="Stellt die Weltzeit um die im Dungeon vergangenen Minuten vor – Termine und Uhren treten dabei ein."
                onClick={() => syncDungeon(db, dungeon.dungeonId, (to) => advanceAndReport(db, to))}
              >
                Übernehmen
              </Button>
            )}
          </div>
        }
      >
        {dungeon.minutes >= 1
          ? `Am Tisch läuft der Dungeon. ${formatDuration(dungeon.minutes)} darin stehen noch nicht in der Weltzeit.`
          : 'Am Tisch läuft der Dungeon; seine Zeit steht in der Weltzeit.'}
      </EmptyState>
    </div>
  );
}

/**
 * Nach dem Start: ein ruhiges Zeichen zurück dorthin, wo zuletzt gearbeitet wurde – wohin, steht
 * im Titel. Es teilt sich die Zeile mit den Reitern und schiebt nie etwas über sie.
 */
function ResumeLine() {
  const data = useData();
  const tools = useTools();
  const line = resumeLine(data, useResumeOffer());
  // Eine Seite eines ausgeschalteten Werkzeugs bietet Wayfarer nicht an.
  if (!line || !pathAllowed(tools, line.href)) return null;
  const said = `Weiterarbeiten: ${line.label}`;
  return (
    <div className="wf-tisch-resume wf-tisch-resume--sign">
      <Link
        href={line.href}
        className="wf-btn wf-btn--ghost wf-btn--icon"
        onClick={dismissResume}
        title={said}
        aria-label={said}
      >
        <History aria-hidden />
      </Link>
      <IconButton label="Weiterarbeiten ausblenden" variant="ghost" onClick={dismissResume}>
        <X aria-hidden />
      </IconButton>
    </div>
  );
}

/**
 * Beim ersten Start ist jedes Werkzeug aus – einmal leise der Weg dorthin. Weggeklickt gilt die
 * Wahl „nichts“ als getroffen (`keepTools`).
 */
function ToolsHint() {
  const chosen = useToolsChosen();
  const [, navigate] = useLocation();
  if (chosen) return null;
  return (
    <div className="wf-tisch-resume">
      <button
        type="button"
        className="wf-tisch-resume__go"
        onClick={() => {
          focusOn({ type: 'settings', section: 'tools' });
          navigate('/einstellungen');
        }}
        title="Fadenbrett, Hexkarten, Kampf … – schalte ein, was du brauchst"
      >
        Werkzeuge einschalten <ArrowRight aria-hidden />
      </button>
      <IconButton label="Hinweis ausblenden" variant="ghost" onClick={keepTools}>
        <X aria-hidden />
      </IconButton>
    </div>
  );
}

/** Ruhig: Im Dungeon ist Zeit vergangen, die noch nicht in der Weltzeit steht. */
function DungeonLine() {
  const data = useData();
  const dungeons = useTool('dungeons');
  const rows = dungeons ? unsyncedDungeons(data) : [];
  if (!rows.length) return null;
  return (
    <div className="wf-tisch-resume">
      {rows.slice(0, 2).map(({ dungeon, minutes }) => (
        <Link key={dungeon.id} href={`/dungeons/${dungeon.id}`} className="wf-tisch-resume__go">
          Dungeon {dungeon.name.trim() || 'ohne Namen'}: {formatDuration(minutes)} nicht übernommen{' '}
          <ArrowRight aria-hidden />
        </Link>
      ))}
    </div>
  );
}
