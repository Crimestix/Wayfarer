/**
 * Die Bühne des Spieltischs: die große Fläche in der Mitte mit Reitern – Ort (oder Unterwegs),
 * Hexkarte, Wegenetz, Fadenbrett und, wenn am Tisch einer läuft, Dungeon und Kampf. Hier steht, was jeder
 * Reiter zeigt (`stagePlan`), welcher von selbst vorn liegt (`stageFront`) und welcher gerade
 * gezeigt wird (`stageShown`: die eigene Wahl – bis sich die Lage der Gruppe ändert).
 *
 * Reine Rechnung. Der gewählte Reiter ist Ansicht und lebt nur im Arbeitsspeicher (`stageView.ts`).
 */
import { entityName } from '../../domain/derive';
import { inTrial, unsyncedMinutes } from '../../domain/dungeonPlay';
import { runningFight, unsyncedFightMinutes } from '../../domain/fight';
import { tableDungeons, tableHexSpot } from '../../domain/hexSpots';
import { journeyUnderway } from '../../domain/journey';
import { netsOfPlace } from '../../domain/net';
import { isUnderground } from '../../domain/passages';
import { partyArea } from '../../domain/partyMap';
import type { Area, CampaignData } from '../../domain/schema';
import { boardFocusKeys } from '../../domain/whiteboard';
import { foundAt } from '../../domain/boardFacts';
import { looseEndsHere } from '../../domain/looseEnds';
import { scenesHere } from '../../domain/scenesHere';
import { waysFrom } from '../../domain/ways';
import { castHereCount, castView } from './model';
import { ALL_TOOLS, TOOL_OF_SCENE, type ToolSet } from '../../shell/tools';

export const STAGE_KEYS = ['place', 'hex', 'net', 'board', 'dungeon', 'fight'] as const;
export type StageKey = (typeof STAGE_KEYS)[number];

export interface StageHex {
  areaId: string;
  name: string;
  /** Steht die Figur der geleiteten Gruppe auf dieser Karte? */
  onIt: boolean;
  /** Das Feld zum Anwählen, wenn die Gruppe nicht auf der Karte steht (Feld ihres Ortes). */
  at: { q: number; r: number; level: number } | null;
  /** Der Ort, dessen Feld es ist – der Ort der Gruppe oder einer darüber; null bei `onIt`. */
  placeId: string | null;
  under: boolean;
}

export interface StagePlan {
  placeId: string | null;
  /** Läuft eine Reise? Dann heißt der erste Reiter „Unterwegs“ und zeigt sie. */
  journey: boolean;
  hex: StageHex | null;
  net: { netId: string; name: string } | null;
  /** Worauf das Brett eingepasst wird – leer = das ganze Brett. */
  board: { focus: string[]; now: boolean };
  /** Ein Dungeon des Ortes mit einem Stand am Tisch (nicht im Probelauf). */
  dungeon: { dungeonId: string; name: string; minutes: number } | null;
  /** Der laufende Kampf (`runningFight`) – solange er läuft, liegt er vorn. */
  fight: { fightId: string; name: string; round: number; minutes: number } | null;
  /** Reiter ausgeschalteter Werkzeuge (`shell/tools.ts`) – sie stehen nicht da, nie vorn. */
  off: readonly StageKey[];
}

const underground = (area: Area) => area.hexes.some(isUnderground);

/** Ist dieser Dungeon der auf der Bühne? (Sonst öffnet man ihn auf seiner Seite.) */
export const dungeonOnStage = (data: CampaignData, dungeonId: string): boolean =>
  stagePlan(data).dungeon?.dungeonId === dungeonId;

/** Was die Reiter der Bühne zeigen. */
export function stagePlan(data: CampaignData): StagePlan {
  const placeId =
    data.state.placeId && data.entities[data.state.placeId] ? data.state.placeId : null;
  const running = journeyUnderway(data);
  const journey = running !== null;

  let hex: StageHex | null = null;
  // Auf einer Reise mit Hexkarte steht die Gruppe auf ihr, auch bevor die Figur den ersten Schritt tat.
  const leg = running ? running.legs[running.progress.leg] : undefined;
  const on = partyArea(data) ?? (leg?.areaId ? (data.areas[leg.areaId] ?? null) : null);
  if (on)
    hex = {
      areaId: on.id,
      name: on.name,
      onIt: true,
      at: null,
      placeId: null,
      under: underground(on),
    };
  else {
    const spot = tableHexSpot(data, placeId);
    const area = spot ? data.areas[spot.spot.areaId] : undefined;
    if (spot && area)
      hex = {
        areaId: area.id,
        name: area.name,
        onIt: false,
        at: spot.spot.at,
        placeId: spot.placeId,
        under: underground(area),
      };
  }

  const nets = netsOfPlace(data, placeId);
  const inPlay = (storyId: string | null) => !!storyId && !!data.stories[storyId]?.inPlay;
  const net = nets.find((entry) => inPlay(entry.storyId)) ?? nets[0] ?? null;

  const dungeon =
    tableDungeons(data, placeId).find((entry) => entry.play && !inTrial(entry)) ?? null;
  const fight = runningFight(data);

  return {
    placeId,
    journey,
    hex,
    net: net ? { netId: net.id, name: net.name } : null,
    board: { focus: boardFocusKeys(data), now: data.state.boardNow.length > 0 },
    dungeon: dungeon
      ? {
          dungeonId: dungeon.id,
          name: dungeon.name.trim() || 'ohne Namen',
          minutes: unsyncedMinutes(dungeon.play!),
        }
      : null,
    fight: fight
      ? {
          fightId: fight.id,
          name: data.encounters[fight.encounterId]?.name.trim() || 'Kampf',
          round: fight.round,
          minutes: unsyncedFightMinutes(fight),
        }
      : null,
    off: [],
  };
}

/** Der Plan ohne die Reiter ausgeschalteter Werkzeuge. */
export const withStagesOff = (plan: StagePlan, off: readonly StageKey[]): StagePlan =>
  off.length ? { ...plan, off } : plan;

/** Steht dieser Reiter gerade da? Alle außer Dungeon und Kampf stehen immer da. */
export const stageAvailable = (plan: StagePlan, key: StageKey): boolean =>
  plan.off.includes(key)
    ? false
    : key === 'dungeon'
      ? plan.dungeon !== null
      : key === 'fight'
        ? plan.fight !== null
        : true;

/**
 * Was von selbst vorn liegt: ein laufender Kampf, sonst ein Dungeon, solange darin Zeit offen ist
 * (noch nicht in der Weltzeit), sonst die Hexkarte, auf der die Gruppe steht, sonst der Ort. Ein
 * Stand am Tisch bleibt
 * nach dem Spielen stehen – er allein holt den Dungeon nie nach vorn, sonst verdeckte er den Ort.
 */
export function stageFront(plan: StagePlan): StageKey {
  const on = (key: StageKey) => !plan.off.includes(key);
  if (plan.fight && on('fight')) return 'fight';
  if (plan.dungeon && plan.dungeon.minutes >= 1 && on('dungeon')) return 'dungeon';
  if (plan.hex?.onIt && on('hex')) return 'hex';
  return 'place';
}

/** Was sich die Bühne merkt: die eigene Wahl und die Front, die zuletzt galt. */
export interface StageMemo {
  chosen: StageKey | null;
  front: StageKey | null;
}

/**
 * Der gezeigte Reiter: die eigene Wahl, solange es ihn gibt. Ändert sich die Front (die Gruppe
 * betritt eine Hexkarte, kommt an, ein Dungeon beginnt), gilt einmal die neue Front – die Wahl ist
 * dann vergessen, danach wählt der Spielleiter wieder selbst. `memo` ist der neue Stand zum Merken.
 */
export function stageShown(plan: StagePlan, memo: StageMemo): { shown: StageKey; memo: StageMemo } {
  const front = stageFront(plan);
  if (memo.front !== null && memo.front !== front)
    return { shown: front, memo: { chosen: null, front } };
  const shown = memo.chosen && stageAvailable(plan, memo.chosen) ? memo.chosen : front;
  return { shown, memo: { chosen: memo.chosen, front } };
}

export interface StageTab {
  key: StageKey;
  label: string;
  /** Die Unterzeile: wovon der Reiter gerade erzählt. */
  sub: string;
}

/** Die Reiter in ihrer Reihenfolge, mit Etikett und Unterzeile. */
export function stageTabs(data: CampaignData, plan: StagePlan): StageTab[] {
  const tabs: StageTab[] = [
    {
      key: 'place',
      label: plan.journey ? 'Unterwegs' : 'Ort',
      sub: plan.placeId
        ? entityName(data, plan.placeId)
        : plan.journey
          ? 'auf der Reise'
          : 'kein Ort',
    },
    {
      key: 'hex',
      label: 'Hexkarte',
      sub: plan.hex
        ? plan.hex.under
          ? `Unter der Erde · ${plan.hex.name}`
          : plan.hex.name
        : 'noch keine hier',
    },
    { key: 'net', label: 'Wegenetz', sub: plan.net ? plan.net.name : 'noch keines hier' },
    {
      key: 'board',
      label: 'Fadenbrett',
      sub: plan.board.now
        ? 'hier steht die Gruppe'
        : plan.board.focus.length
          ? `${plan.board.focus.length} im Spiel`
          : 'das ganze Brett',
    },
  ];
  if (plan.dungeon) tabs.push({ key: 'dungeon', label: 'Dungeon', sub: plan.dungeon.name });
  if (plan.fight)
    tabs.push({
      key: 'fight',
      label: plan.fight.round > 0 ? `Kampf · Runde ${plan.fight.round}` : 'Kampf',
      sub: plan.fight.round > 0 ? plan.fight.name : `Initiative festlegen · ${plan.fight.name}`,
    });
  return tabs.filter((tab) => !plan.off.includes(tab.key));
}

/** Was am Ort der Gruppe ist – gezählt, für das Schild „hier“ über Karte, Netz und Brett. */
export interface HereSummary {
  placeId: string;
  name: string;
  /** Höchstens drei kurze Zeilen: Personen, Szenen und Offenes, Wege und Brett. */
  lines: string[];
}

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Das Wichtigste vom Ort der Gruppe in Zahlen – null ohne Ort und unterwegs (beim Aufbruch bleibt
 * `state.placeId` der Ort, von dem sie aufbrach, bis der erste Abschnitt endet; dort ist sie nicht
 * mehr). Nichts wird neu gerechnet, nur gezählt.
 */
export function hereSummary(data: CampaignData, tools: ToolSet = ALL_TOOLS): HereSummary | null {
  const placeId = data.state.placeId;
  if (!placeId || !data.entities[placeId] || journeyUnderway(data)) return null;
  const cast = castView(data, placeId);
  const people = castHereCount(cast);
  // Gezählt wird nur, was mit eingeschalteten Werkzeugen dasteht (`shell/tools.ts`).
  const scenes = scenesHere(data).filter((scene) => tools.has(TOOL_OF_SCENE[scene.from])).length;
  const open = tools.has(TOOL_OF_SCENE.loose) ? looseEndsHere(data).length : 0;
  const ways = waysFrom(data, placeId).length;
  const board = tools.has('geschichten') ? foundAt(data, placeId).length : 0;
  const lines = [
    people ? counted(people, 'Person hier', 'Personen hier') : 'niemand eingetragen',
    [scenes ? counted(scenes, 'Szene', 'Szenen') : '', open ? `${open} offen` : '']
      .filter(Boolean)
      .join(' · '),
    [ways ? counted(ways, 'Weg', 'Wege') : '', board ? `${board} vom Fadenbrett` : '']
      .filter(Boolean)
      .join(' · '),
  ].filter(Boolean);
  return { placeId, name: entityName(data, placeId), lines };
}
