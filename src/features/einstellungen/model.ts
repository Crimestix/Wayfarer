/**
 * Fachlogik der Einstellungen: Kampagnenname, Ordnerprüfung, Erklärung von Ladeproblemen und
 * die lesbare Beschreibung des Kalenders. Reine Funktionen ohne React.
 */
import type { LoadProblem } from '../../data/db';
import type { CampaignData, CollectionName } from '../../domain/schema';
import {
  changedAt,
  copyAge,
  copyAgeText,
  copyContent,
  copyDifferences,
  copyTarget,
  copyTitle,
  isConflictProblem,
  keptOnTake,
  parsedCopy,
  takeableKind,
  type CopyAge,
  type CopyDifference,
} from '../../domain/conflictCopy';
import { CLOUD_NAMES, cloudOf } from '../../domain/cloudFolder';
import { cleanSeasons, computedSeasons, seasonsFromComputed } from '../../domain/seasons';
import { warmestMonth } from '../../domain/weatherZone';
import {
  MINUTES_PER_DAY,
  formatYear,
  fromTime,
  isLeapYear,
  moonPhase,
  yearLength,
  type CalendarDef,
  type MoonDef,
  type WorldTime,
} from '../../domain/time/calendar';

// ── Kampagne ───────────────────────────────────────────────────────────────

export const CAMPAIGN_NAME_MAX = 60;

/** Bereinigt einen eingegebenen Kampagnennamen; null, wenn nichts Brauchbares übrig bleibt. */
export function cleanCampaignName(input: string): string | null {
  const name = input.replace(/\s+/g, ' ').trim().slice(0, CAMPAIGN_NAME_MAX).trim();
  return name || null;
}

const normalizePath = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/**
 * Liegt `candidate` im Ordner `folder` (oder ist es derselbe)? Vergleicht ohne Rücksicht auf
 * Groß-/Kleinschreibung und Schrägstrich-Richtung, wie es macOS und Windows tun.
 */
export function isInsideFolder(folder: string, candidate: string): boolean {
  const base = normalizePath(folder);
  const other = normalizePath(candidate);
  return !!base && (other === base || other.startsWith(base + '/'));
}

// ── Probleme beim Laden ────────────────────────────────────────────────────

export type ProblemKind = 'conflict' | 'damaged' | 'shape';

export interface ExplainedProblem {
  path: string;
  kind: ProblemKind;
  /** Um was für ein Dokument es geht: „Eintrag der Welt“, „Chronikeintrag“ … */
  what: string;
  /** Ein Satz, was mit der Datei nicht stimmt. */
  reason: string;
  /** Die ursprüngliche Meldung – für den Fall, dass jemand genauer hinsehen will. */
  detail: string;
}

const FOLDER_LABEL: Record<string, string> = {
  'campaign.json': 'Angaben zur Kampagne',
  'state.json': 'Stand am Spieltisch',
  entities: 'Eintrag der Welt',
  relations: 'Beziehung',
  chronicle: 'Chronikeintrag',
  events: 'Termin',
  sessions: 'Session',
  timers: 'Timer',
  maps: 'Karte',
  paths: 'Weg',
  journeys: 'Reise',
  mounts: 'Reittier, Fahrzeug oder Schiff',
  climates: 'Klimazone',
  weather: 'Tageswetter',
  areas: 'Erkundungsgebiet',
  tables: 'Tabelle',
  rests: 'Rast',
  articles: 'Artikel',
  atlas: 'Atlas',
  clocks: 'Uhren',
  threads: 'Fäden',
  stories: 'Geschichten',
  creatures: 'Bestiarium',
  encounters: 'Begegnungen',
  stocks: 'Bestände',
  runs: 'Abläufe',
  nets: 'Wegenetze',
  preps: 'Vorbereitung der Abende',
  loot: 'Beute-Buch',
  tracks: 'Fortschrittsleisten',
  handouts: 'Handouts',
  bastions: 'Bastionen',
  guesses: 'Vermutungen der Spieler',
  shops: 'Läden',
  assortments: 'Vorlagen für Ladenarten',
  versions: 'Frühere Fassung eines Artikels',
  dungeons: 'Dungeons',
  fights: 'Kämpfe',
};

export function explainProblem(problem: LoadProblem): ExplainedProblem {
  const folder = problem.path.split('/')[0] ?? '';
  const what = FOLDER_LABEL[folder] ?? 'Datei';
  const base = { path: problem.path, what, detail: problem.message };
  // Nur nach Meldung oder Zusatz einer Kopie im Namen – nie nach der Form einer Kennung: Kennungen
  // aus LegendKeeper oder v157 tragen Bindestriche und sind trotzdem echte Dateien.
  if (isConflictProblem(problem))
    return {
      ...base,
      kind: 'conflict',
      reason:
        'Vermutlich eine Konfliktkopie: Der Dateiname passt nicht zum Inhalt oder trägt einen Zusatz wie „(1)“ oder „Kopie“.',
    };
  if (
    /JSON|Unexpected|Unterminated|Expected .* in|end of data|Unlesbar/i.test(problem.message) &&
    !/^\[/.test(problem.message.trim())
  )
    return {
      ...base,
      kind: 'damaged',
      reason:
        'Die Datei ist beschädigt oder unvollständig – oft, weil sie beim Abgleich nur halb übertragen wurde.',
    };
  return {
    ...base,
    kind: 'shape',
    reason:
      'Der Inhalt hat nicht die erwartete Form – etwa von Hand geändert oder von einer neueren Wayfarer-Version geschrieben.',
  };
}

/**
 * Alle Ladeprobleme, je Datei einmal und nach Pfad sortiert. Meldet die Dateiüberwachung eine
 * unlesbare Datei mehrfach (etwa während ein anderes Programm sie schreibt), zählt die letzte Meldung.
 */
export function explainProblems(problems: readonly LoadProblem[]): ExplainedProblem[] {
  const byPath = new Map<string, LoadProblem>();
  for (const problem of problems) byPath.set(problem.path, problem);
  return [...byPath.values()]
    .map(explainProblem)
    .sort((a, b) => a.path.localeCompare(b.path, 'de'));
}

// ── Kalender lesbar ────────────────────────────────────────────────────────

const numberDe = (value: number, digits = 0) =>
  new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  }).format(value);

export interface MonthRow {
  index: number;
  name: string;
  days: number;
  /** Tage im Schaltjahr, wenn sie abweichen. */
  leapDays: number | null;
  /** Der Monat, in dem die Weltzeit gerade steht. */
  current: boolean;
}

export function monthRows(cal: CalendarDef, now: WorldTime): MonthRow[] {
  const today = fromTime(cal, now);
  return cal.months.map((month, index) => ({
    index,
    name: month.name,
    days: month.days,
    leapDays: cal.leapRule !== 'none' && month.leapDays ? month.days + month.leapDays : null,
    current: index === today.month,
  }));
}

export interface SeasonSettings {
  /** Hat der Spielleiter die Jahreszeiten festgelegt? Sonst rechnet Wayfarer sie. */
  own: boolean;
  /** Die festgelegten Jahreszeiten, wie sie gespeichert sind (Namen auch leer). */
  seasons: { name: string; months: number[] }[];
  /** Je Monat: die festgelegte Jahreszeit (Stelle in `seasons`) und die errechnete. */
  months: { index: number; season: number | null; computed: string }[];
  /** Die errechneten Jahreszeiten in Worten: „Frühling: Tauwind, Grünbruch, Blüthain“. */
  computedText: string[];
}

/**
 * Was die Einstellungen der Jahreszeiten zeigen: die festgelegten oder die errechneten (um den
 * wärmsten Monat, Nordhalbkugel) – je Monat beides, damit man vergleichen kann.
 */
export function seasonSettings(data: CampaignData): SeasonSettings {
  const cal = data.campaign.calendar;
  const count = cal.months.length;
  const computed = computedSeasons(count, warmestMonth(data));
  const seasons = cleanSeasons(cal.seasons, count);
  return {
    own: cal.seasons.length > 0,
    seasons,
    months: cal.months.map((_, index) => {
      const own = seasons.findIndex((season) => season.months.includes(index));
      return {
        index,
        season: own >= 0 ? own : null,
        computed: computed.find((season) => season.months.includes(index))?.name ?? '',
      };
    }),
    computedText: computed
      .filter((season) => season.months.length)
      .map(
        (season) =>
          `${season.name}: ${season.months.map((m) => cal.months[m]?.name ?? '').join(', ')}`,
      ),
  };
}

/** Der Ausgangspunkt zum Festlegen: die Jahreszeiten, wie Wayfarer sie errechnet. */
export const adoptComputedSeasons = (data: CampaignData) =>
  seasonsFromComputed(data.campaign.calendar.months.length, warmestMonth(data));

/** „12 Monate · 365 Tage, im Schaltjahr 366 · Woche mit 7 Tagen“ */
export function calendarSummary(cal: CalendarDef): string {
  const common = cal.months.reduce((n, m) => n + m.days, 0);
  const leap =
    common + (cal.leapRule === 'none' ? 0 : cal.months.reduce((n, m) => n + (m.leapDays ?? 0), 0));
  return [
    cal.months.length === 1 ? '1 Monat' : `${cal.months.length} Monate`,
    leap !== common ? `${common} Tage, im Schaltjahr ${leap}` : `${common} Tage`,
    cal.weekdays.length === 1 ? 'Woche mit 1 Tag' : `Woche mit ${cal.weekdays.length} Tagen`,
  ].join(' · ');
}

/** Erklärt die Schaltjahre in einem Satz und nennt das laufende bzw. nächste. */
export function leapText(cal: CalendarDef, now: WorldTime): string {
  const extra = cal.months.filter((m) => m.leapDays);
  if (cal.leapRule === 'none' || !extra.length) return 'Dieser Kalender kennt keine Schaltjahre.';
  const absolute = cal.eras.find((e) => e.offset === 0);
  const counting = absolute ? `der Zählung ${absolute.label}` : 'der absoluten Zählung';
  const months = extra
    .map((m) => `der ${m.name} ${m.days + (m.leapDays ?? 0)} statt ${m.days} Tage`)
    .join(' und ');
  const year = fromTime(cal, now).year;
  let next = year;
  while (!isLeapYear(cal, next) && next < year + 1000) next++;
  const when =
    next === year
      ? `${formatYear(cal, year)} ist ein Schaltjahr.`
      : `Das nächste Schaltjahr ist ${formatYear(cal, next)}.`;
  return `Jedes vierte Jahr ${counting} ist ein Schaltjahr – ausgenommen volle Jahrhunderte, die nicht durch 400 teilbar sind. Dann hat ${months}. ${when}`;
}

export interface EraRow {
  id: string;
  label: string;
  /** Das laufende Jahr in dieser Zeitrechnung. */
  year: number;
  /** Die erste Zeitrechnung ist die Hauptanzeige. */
  primary: boolean;
  /** Verhältnis zur Hauptzeitrechnung in Worten; leer bei der Hauptzeitrechnung. */
  relation: string;
}

export function eraRows(cal: CalendarDef, now: WorldTime): EraRow[] {
  const year = fromTime(cal, now).year;
  const main = cal.eras[0];
  return cal.eras.map((era, i) => {
    const diff = main ? main.offset - era.offset : 0;
    return {
      id: era.id,
      label: era.label,
      year: year - era.offset,
      primary: i === 0,
      relation:
        i === 0 || !main || diff === 0
          ? ''
          : `${numberDe(Math.abs(diff))} Jahre ${diff > 0 ? 'vor' : 'hinter'} ${main.label}`,
    };
  });
}

export interface WeekdayRow {
  index: number;
  name: string;
  today: boolean;
}

export function weekdayRows(cal: CalendarDef, now: WorldTime): WeekdayRow[] {
  const today = fromTime(cal, now).weekday;
  return cal.weekdays.map((name, index) => ({ index, name, today: index === today }));
}

/** Umlaufzeit eines Mondes: „22,9 Tage“ */
export function moonCycleText(moon: MoonDef): string {
  const days = moon.period / MINUTES_PER_DAY;
  return `${numberDe(days, 1)} ${days === 1 ? 'Tag' : 'Tage'}`;
}

export interface MoonRow {
  moon: MoonDef;
  cycle: string;
  phase: string;
  light: number;
  /** Der letzte Neumond vor (oder genau) jetzt – daran lässt sich die Kalibrierung prüfen. */
  lastNew: WorldTime | null;
  nextFull: WorldTime;
}

export function moonRows(cal: CalendarDef, now: WorldTime): MoonRow[] {
  return cal.moons.map((moon) => {
    const phase = moonPhase(moon, now);
    const lastNew = Math.round(now - phase.fraction * moon.period);
    return {
      moon,
      cycle: moonCycleText(moon),
      phase: phase.label,
      light: phase.light,
      lastNew: lastNew >= 0 ? lastNew : null,
      nextFull: phase.nextFull,
    };
  });
}

/** Länge des laufenden Jahres in Tagen. */
export function currentYearLength(cal: CalendarDef, now: WorldTime): number {
  return yearLength(cal, fromTime(cal, now).year);
}

// ── Konfliktkopien (Plan Cloud-Ordner, Schritt C6) ────────────────────────────

/** Die Konfliktkopien unter den Ladeproblemen, je Datei einmal, nach Pfad. */
export function conflictPaths(problems: readonly LoadProblem[]): string[] {
  return explainProblems(problems)
    .filter((p) => p.kind === 'conflict')
    .map((p) => p.path);
}

/** Alle anderen Ladeprobleme (beschädigt, unerwartete Form). */
export function otherProblems(problems: readonly LoadProblem[]): ExplainedProblem[] {
  return explainProblems(problems).filter((p) => p.kind !== 'conflict');
}

/** Was „Welche Fassung gilt?“ zu einer Kopie zeigt. */
export interface CopyView {
  path: string;
  /** Um was für ein Dokument es geht: „Eintrag der Welt“ … */
  what: string;
  /** Wie der Eintrag heißt (sonst `what`). */
  title: string;
  /** Gibt es eine geltende Fassung? */
  hasCurrent: boolean;
  /** Lässt sich die Kopie übernehmen („Diese Fassung nehmen“)? */
  takeable: boolean;
  age: CopyAge;
  /** Ein Satz, wie die beiden zueinander stehen. */
  ageText: string;
  /** Was „Diese Fassung nehmen“ hier nicht übernimmt (oder warum es fehlt); null = nichts. */
  note: string | null;
  differences: CopyDifference[];
  /** Zuletzt geändert (ISO) – geltende Fassung und Kopie; null = unbekannt. */
  currentWhen: string | null;
  copyWhen: string | null;
}

function currentOf(
  data: CampaignData,
  kind: CollectionName | 'campaign' | 'state',
  id: string | null,
) {
  if (kind === 'campaign') return data.campaign;
  if (kind === 'state') return data.state;
  return id === null ? undefined : (data[kind] as Record<string, unknown>)[id];
}

/** Die Kopie neben der geltenden Fassung – `content` ist der Text der Kopie (null = weg). */
export function copyView(data: CampaignData, path: string, content: string | null): CopyView {
  const folder = path.split('/')[0] ?? '';
  const target = copyTarget(path, content);
  const what =
    FOLDER_LABEL[
      target?.kind === 'campaign'
        ? 'campaign.json'
        : target?.kind === 'state'
          ? 'state.json'
          : folder
    ] ?? 'Datei';
  const copy = copyContent(content);
  const current = target ? currentOf(data, target.kind, target.id) : undefined;
  const hasCurrent = current !== undefined;
  const kept = target ? keptOnTake(target.kind) : [];
  const age = copyAge(current, copy, kept);
  const viewOnly = !!target && !takeableKind(target.kind);
  return {
    path,
    what,
    title: copyTitle(current ?? copy, what),
    hasCurrent,
    takeable: !!target && !viewOnly && parsedCopy(target, content) !== null && age !== 'same',
    age,
    ageText:
      copy === undefined
        ? 'Die Kopie ist unvollständig oder beschädigt – sie lässt sich nur verwerfen.'
        : !target
          ? 'Zu welcher Datei die Kopie gehört, lässt sich nicht sagen.'
          : copyAgeText(age, hasCurrent),
    note: viewOnly
      ? 'Einträge der Chronik übernimmst du in der Chronik – hier lässt sich die Kopie ansehen und verwerfen.'
      : kept.length > 0
        ? 'Weltzeit, Ort der Gruppe, Teilgruppen und der laufende Abend bleiben, wie sie sind – sie ändern sich nur über Zeit vorstellen, Ortswechsel und Abend beginnen.'
        : null,
    differences: copy === undefined ? [] : copyDifferences(current, copy, kept),
    currentWhen: changedAt(current),
    copyWhen: changedAt(copy),
  };
}

/**
 * Testmodus: Was mit dem anderen Rechner geschieht. Ohne Cloud ruht der Abgleich, nichts kommt
 * dort an. Liegt der Ordner in einer Cloud, bringt sie die Testwelt mit hinüber – samt dem
 * beiseitegelegten Stand; dort läuft der Testmodus dann ebenfalls, und wer ihn auf einem der
 * beiden Rechner ausschaltet, schaltet ihn für beide aus.
 */
export function testModeReachText(dir: string | null | undefined): string {
  const service = cloudOf(dir);
  if (!service) return 'Der Abgleich mit dem anderen Rechner ruht solange.';
  const name = CLOUD_NAMES[service];
  return `Dieser Ordner liegt in ${name}: ${name} bringt auch die Testwelt zum anderen Rechner, dort läuft der Testmodus dann ebenfalls. Probier am besten nur auf einem Rechner und schalte ihn dort wieder aus, bevor du wechselst.`;
}
