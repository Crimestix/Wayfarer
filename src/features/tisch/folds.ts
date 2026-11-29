/**
 * Die rechte Spalte des Spieltischs: oben die Mitschrift, darunter Fächer – Im Spiel, Hier, Dieser
 * Abend, Sonst noch, Verlauf. Höchstens eines ist offen; die anderen sagen in einer Zeile, was
 * drin ist. Hier steht, was jede Zeile sagt (`foldLines`), welches Fach von selbst offen ist
 * (`defaultFold`) und wie ein Klick wirkt (`toggleFold`).
 *
 * Reine Rechnung; gezählt wird nur, was die Rechnungen der Fächer schon liefern. Welches Fach offen
 * ist, ist Ansicht und lebt im Arbeitsspeicher (`foldView.ts`).
 */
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
import { hereSummary } from './stagePlan';

export const FOLD_KEYS = ['play', 'here', 'evening', 'agenda', 'log'] as const;
export type FoldKey = (typeof FOLD_KEYS)[number];

export const FOLD_LABEL: Record<FoldKey, string> = {
  play: 'Im Spiel',
  here: 'Hier',
  evening: 'Dieser Abend',
  agenda: 'Sonst noch',
  log: 'Verlauf',
};

/** So viele Tage voraus zeigt „Sonst noch“ Termine. */
export const AGENDA_DAYS = 7;

const counted = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** Was jedes Fach in seiner Kopfzeile sagt – in Zahlen und Titeln, die es schon gibt. */
export interface FoldInput {
  play: { count: number; lead: string | null; next: string | null };
  here: { name: string; lines: string[] } | null;
  /** Steht der Ort der Gruppe schon groß auf der Bühne? Dann sagt das Fach es nur. */
  placeOnStage: boolean;
  journey: boolean;
  evening: { blank: boolean; line: string };
  agenda: { count: number; overdue: number; first: string | null };
  log: { count: number; session: number | null };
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
  const line: Record<FoldKey, string> = {
    play: play.count
      ? `${play.lead ?? ''}${play.next ? `: ${play.next}` : ''}`
      : 'noch keine Geschichte im Spiel',
    here: input.placeOnStage
      ? 'steht auf der Bühne'
      : here
        ? here.lines.join(' · ') || here.name
        : input.journey
          ? 'unterwegs, an keinem Ort'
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
    play: play.count || null,
    here: null,
    evening: null,
    agenda: agenda.count || null,
    log: log.count || null,
  };
  return FOLD_KEYS.map((key) => ({
    key,
    label: FOLD_LABEL[key],
    line: line[key],
    count: count[key],
    overdue: key === 'agenda' && agenda.overdue > 0,
  }));
}

/**
 * Das Fach, das von selbst offen ist: Im Spiel, wenn etwas im Spiel ist; sonst Dieser Abend, wenn
 * das Blatt etwas hat; sonst Hier – außer der Ort steht schon auf der Bühne, dann der Verlauf.
 */
export function defaultFold(input: FoldInput): FoldKey {
  if (input.play.count > 0) return 'play';
  if (!input.evening.blank) return 'evening';
  if (input.here && !input.placeOnStage) return 'here';
  return 'log';
}

/** Ein Klick auf eine Kopfzeile: dieses Fach auf (die anderen zu) – oder, war es offen, zu. */
export const toggleFold = (open: FoldKey | null, key: FoldKey): FoldKey | null =>
  open === key ? null : key;

/** Was in „Sonst noch“ steht: alles, was ansteht – außer dem, was bei einer Geschichte im Spiel steht. */
export function sideAgenda(data: CampaignData): AgendaItem[] {
  const claimed = playClaims(playView(data));
  return buildAgenda(data, AGENDA_DAYS).filter((item) => !claimed.has(`${item.source}:${item.id}`));
}

/** „Dieser Abend“ in einer Zeile – und ob auf dem Blatt überhaupt etwas liegt. */
export function eveningSummary(data: CampaignData): { blank: boolean; line: string } {
  const { content } = prepView(data);
  const loot = eveningLoot(data);
  if (!prepHasContent(data, content) && loot.length === 0) return { blank: true, line: '' };
  const start = content.start.trim();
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
  return { blank: false, line };
}

/** Die Eingaben der Kopfzeilen aus dem Spielstand. */
export function foldInput(
  data: CampaignData,
  stage: { placeOnStage: boolean; journey: boolean },
): FoldInput {
  const view = playView(data);
  const lead = view.cards[0];
  const agenda = sideAgenda(data);
  const log = journal(data, 1);
  return {
    play: {
      count: view.cards.length,
      lead: lead ? lead.card.title : null,
      next: lead ? (nextUp(lead, data.state.now, data.encounters)?.text ?? null) : null,
    },
    here: hereSummary(data),
    placeOnStage: stage.placeOnStage,
    journey: stage.journey,
    evening: eveningSummary(data),
    agenda: {
      count: agenda.length,
      overdue: agenda.filter((item) => item.tone === 'overdue').length,
      first: agenda[0]?.title ?? null,
    },
    log: { count: log.total, session: log.session?.number ?? null },
  };
}
