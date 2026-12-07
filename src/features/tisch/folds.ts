/**
 * Die rechte Spalte des Spieltischs: oben die Mitschrift, darunter Fächer – Kampf (nur, solange einer
 * läuft), Im Spiel, Hier, Dieser
 * Abend, Sonst noch, Verlauf. Höchstens eines ist offen; die anderen sagen in einer Zeile, was
 * drin ist. Hier steht, was jede Zeile sagt (`foldLines`), welches Fach von selbst offen ist
 * (`defaultFold`) und wie ein Klick wirkt (`toggleFold`).
 *
 * Reine Rechnung; gezählt wird nur, was die Rechnungen der Fächer schon liefern. Welches Fach offen
 * ist, ist Ansicht und lebt im Arbeitsspeicher (`foldView.ts`).
 */
import { fightView, runningFight } from '../../domain/fight';
import { eveningLoot } from '../../domain/loot';
import { nextUp, playClaims, playView } from '../../domain/play';
import {
  openScenes,
  openSecrets,
  prepHasContent,
  prepView,
  readyEncounters,
} from '../../domain/prep';
import type { CampaignData } from '../../domain/schema';
import { buildAgenda, journal, type AgendaItem } from './model';
import { hereSummary, type StageKey, type StagePlan } from './stagePlan';
import {
  ALL_TOOLS,
  TOOL_OF_AGENDA,
  TOOL_OF_FOLD,
  allows,
  foldsOff,
  type ToolSet,
} from '../../shell/tools';

export const FOLD_KEYS = ['fight', 'play', 'here', 'evening', 'agenda', 'log'] as const;
export type FoldKey = (typeof FOLD_KEYS)[number];

export const FOLD_LABEL: Record<FoldKey, string> = {
  fight: 'Kampf',
  play: 'Im Spiel',
  here: 'Hier',
  evening: 'Dieser Abend',
  agenda: 'Sonst noch',
  log: 'Verlauf',
};

/** So viele Tage voraus zeigt „Sonst noch“ Termine. */
export const AGENDA_DAYS = 7;

const counted = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/**
 * Was das Fach „Hier“ zeigt: `place` – den Ort der Gruppe (wer hier ist, Szenen, Brett, Wege);
 * `stage` – nur, dass der Ort groß auf der Bühne steht (nie doppelt); `journey` – die Gruppe ist
 * unterwegs, an keinem Ort (auch wenn `state.placeId` noch der Ort ist, von dem sie aufbrach);
 * `none` – kein Ort.
 */
export type HereMode = 'place' | 'stage' | 'journey' | 'none';

export function hereMode(plan: Pick<StagePlan, 'placeId' | 'journey'>, shown: StageKey): HereMode {
  if (plan.journey) return 'journey';
  if (plan.placeId === null) return 'none';
  return shown === 'place' ? 'stage' : 'place';
}

/** Was jedes Fach in seiner Kopfzeile sagt – in Zahlen und Titeln, die es schon gibt. */
export interface FoldInput {
  /** Der laufende Kampf – null: das Fach steht nicht da. */
  fight?: { round: number; fallen: number; steps: number } | null;
  play: { count: number; lead: string | null; next: string | null };
  here: { name: string; lines: string[] } | null;
  hereMode: HereMode;
  /** `started`: der Einstieg ist gespielt – dann klappt das Fach nicht mehr von selbst auf. */
  evening: { blank: boolean; started: boolean; line: string };
  agenda: { count: number; overdue: number; first: string | null };
  log: { count: number; session: number | null };
  /** Fächer ausgeschalteter Werkzeuge (`shell/tools.ts`) – sie stehen nicht da. */
  off?: readonly FoldKey[];
}

export interface FoldHead {
  key: FoldKey;
  label: string;
  /** Eine Zeile: was drin ist. */
  line: string;
  /** Eine Zahl daneben – null, wenn keine passt. */
  count: number | null;
  /** Überfälliges steht in „Sonst noch“ – die Zeile darf es zeigen. */
  overdue: boolean;
}

/** Die Kopfzeilen der Fächer in ihrer Reihenfolge. */
export function foldLines(input: FoldInput): FoldHead[] {
  const { play, here, evening, agenda, log } = input;
  const fight = input.fight ?? null;
  const line: Record<FoldKey, string> = {
    fight: fight
      ? fight.round > 0
        ? [`Runde ${fight.round}`, fight.fallen ? `${fight.fallen} gefallen` : '']
            .filter(Boolean)
            .join(' · ')
        : 'Initiative wird festgelegt'
      : '',
    play: play.count
      ? `${play.lead ?? ''}${play.next ? `: ${play.next}` : ''}`
      : 'noch keine Geschichte im Spiel',
    here:
      input.hereMode === 'stage'
        ? 'steht auf der Bühne'
        : input.hereMode === 'journey'
          ? 'unterwegs, an keinem Ort'
          : here && input.hereMode === 'place'
            ? here.lines.join(' · ') || here.name
            : 'kein Ort',
    evening: evening.blank ? 'noch nichts vorbereitet' : evening.line || 'vorbereitet',
    agenda: agenda.count
      ? [agenda.overdue ? `${agenda.overdue} überfällig` : '', agenda.first ?? '']
          .filter(Boolean)
          .join(' · ')
      : `nichts in den nächsten ${AGENDA_DAYS} Tagen`,
    log:
      log.session === null
        ? log.count
          ? 'keine Session · zuletzt festgehalten'
          : 'noch nichts festgehalten'
        : log.count
          ? `${counted(log.count, 'Eintrag', 'Einträge')} in Session ${log.session}`
          : `Session ${log.session}: noch leer`,
  };
  const count: Record<FoldKey, number | null> = {
    fight: null,
    play: play.count || null,
    here: null,
    evening: null,
    agenda: agenda.count || null,
    log: log.count || null,
  };
  const off = input.off ?? [];
  return FOLD_KEYS.filter((key) => (key !== 'fight' || fight !== null) && !off.includes(key)).map(
    (key) => ({
      key,
      label: FOLD_LABEL[key],
      line: line[key],
      count: count[key],
      overdue: key === 'agenda' && agenda.overdue > 0,
    }),
  );
}

/**
 * Das Fach, das von selbst offen ist: das Logbuch, solange ein Kampf läuft; sonst Im Spiel, wenn etwas im Spiel ist; sonst Dieser Abend, wenn
 * das Blatt etwas hat und der Einstieg noch nicht gespielt ist; sonst Hier – nur, wenn es den Ort
 * zeigt (nicht auf der Bühne, nicht unterwegs); sonst der Verlauf.
 */
export function defaultFold(input: FoldInput): FoldKey {
  const on = (key: FoldKey) => !(input.off ?? []).includes(key);
  if (input.fight && on('fight')) return 'fight';
  if (input.play.count > 0 && on('play')) return 'play';
  if (!input.evening.blank && !input.evening.started && on('evening')) return 'evening';
  if (input.here && input.hereMode === 'place') return 'here';
  return 'log';
}

/**
 * Der Einstieg ist gespielt: „Dieser Abend“ klappt zu. Stand es offen (gewählt oder von selbst),
 * gilt danach wieder `defaultFold` (undefined); ein anderes gewähltes Fach bleibt.
 */
export const foldAfterStart = (open: FoldKey | null | undefined): FoldKey | null | undefined =>
  open === 'evening' ? undefined : open;

/**
 * Welches Fach offen ist: die eigene Wahl – außer dem Kampf, wenn keiner mehr läuft (dann gilt
 * wieder `defaultFold`).
 */
export function shownFold(open: FoldKey | null | undefined, input: FoldInput): FoldKey | null {
  if (open === undefined || (open === 'fight' && !input.fight)) return defaultFold(input);
  if (open && (input.off ?? []).includes(open)) return defaultFold(input);
  return open;
}

/** Ein Klick auf eine Kopfzeile: dieses Fach auf (die anderen zu) – oder, war es offen, zu. */
export const toggleFold = (open: FoldKey | null, key: FoldKey): FoldKey | null =>
  open === key ? null : key;

/** Was in „Sonst noch“ steht: alles, was ansteht – außer dem, was bei einer Geschichte im Spiel steht. */
export function sideAgenda(data: CampaignData, tools: ToolSet = ALL_TOOLS): AgendaItem[] {
  // Ohne „Im Spiel“ (Werkzeug Geschichten aus) beansprucht keine Geschichte etwas; Schritte von
  // Uhren und Züge der Bastion stehen nur mit ihrem Werkzeug da (`shell/tools.ts`).
  const claimed = allows(tools, TOOL_OF_FOLD.play) ? playClaims(playView(data)) : new Set<string>();
  return buildAgenda(data, AGENDA_DAYS).filter(
    (item) =>
      !claimed.has(`${item.source}:${item.id}`) && allows(tools, TOOL_OF_AGENDA[item.source]),
  );
}

/** „Dieser Abend“ in einer Zeile – und ob auf dem Blatt überhaupt etwas liegt. */
export function eveningSummary(data: CampaignData): {
  blank: boolean;
  started: boolean;
  line: string;
} {
  const { content } = prepView(data);
  const loot = eveningLoot(data);
  const start = content.start.trim();
  const started = start !== '' && content.startDone;
  if (!prepHasContent(data, content) && loot.length === 0)
    return { blank: true, started, line: '' };
  const scenes = openScenes(content).length;
  const secrets = openSecrets(content).length;
  const encounters = readyEncounters(data, content).length;
  const people = content.personIds.filter((id) => !!data.entities[id]).length;
  const places = content.placeIds.filter((id) => !!data.entities[id]).length;
  const line = [
    content.text.trim() !== '' && 'Vorbereitung',
    start !== '' && (content.startDone ? 'Einstieg gespielt' : 'Einstieg'),
    scenes > 0 && counted(scenes, 'Szene', 'Szenen'),
    secrets > 0 && counted(secrets, 'Geheimnis', 'Geheimnisse'),
    encounters > 0 && counted(encounters, 'Begegnung', 'Begegnungen'),
    people > 0 && counted(people, 'Person', 'Personen'),
    places > 0 && counted(places, 'Ort', 'Orte'),
    loot.length > 0 ? `${loot.length}× Beute` : content.treasure.trim() !== '' && 'Beute',
  ]
    .filter(Boolean)
    .join(' · ');
  return { blank: false, started, line };
}

/** Die Eingaben der Kopfzeilen aus dem Spielstand. */
export function foldInput(
  data: CampaignData,
  mode: HereMode,
  tools: ToolSet = ALL_TOOLS,
): FoldInput {
  const off = foldsOff(tools);
  const view = playView(data);
  const lead = view.cards[0];
  const agenda = sideAgenda(data, tools);
  const log = journal(data, 1);
  const fight = off.includes('fight') ? null : runningFight(data);
  return {
    off,
    fight: fight
      ? {
          round: fight.round,
          fallen: fightView(data, fight).fallen,
          steps: fight.log.filter((step) => !step.undone).length,
        }
      : null,
    play: {
      count: view.cards.length,
      lead: lead ? lead.card.title : null,
      next: lead ? (nextUp(lead, data.state.now, data.encounters)?.text ?? null) : null,
    },
    here: mode === 'place' ? hereSummary(data, tools) : null,
    hereMode: mode,
    evening: eveningSummary(data),
    agenda: {
      count: agenda.length,
      overdue: agenda.filter((item) => item.tone === 'overdue').length,
      first: agenda[0]?.title ?? null,
    },
    log: { count: log.total, session: log.session?.number ?? null },
  };
}
