/**
 * Umziehen der Kampagne in einen anderen Ordner (Cloud-Ordner, Schritt C4): vollständige Kopie mit
 * Bildern (`campaign_copy`), prüfen, dann dort weiterarbeiten. Der bisherige Ordner bleibt
 * unverändert als Rückfall. Reine Rechnung ohne React – die Worte des Dialogs und die Prüfung der
 * Kopie.
 */
import { AFTER_MOVE_SETUP, OLD_FOLDER_STAYS } from '../../domain/cloudFile';
import { CLOUD_NAMES, cloudOf } from '../../domain/cloudFolder';
import { COLLECTION_NAMES, type CampaignData } from '../../domain/schema';
import type { SyncView } from '../abgleich/state';
import { COLLECTION_LABEL } from './backup';
import { isInsideFolder } from './model';

/** Wie der neue Ordner im Zielordner heißt: der Name der Kampagne. */
export function moveFolderName(campaignName: string): string {
  return campaignName.replace(/\s+/g, ' ').trim() || 'Kampagne';
}

/** Solange der Testmodus läuft, zieht nichts um – sonst zöge die Testwelt mit. */
export const MOVE_TEST_MODE =
  'Der Testmodus läuft. Schalte ihn erst aus (Sichern und Abgleich → Testmodus) – sonst zöge die Testwelt mit um.';

/** Passt der gewählte Zielordner? Null, wenn ja; sonst ein Satz, warum nicht. */
export function moveTargetProblem(current: string, target: string): string | null {
  if (isInsideFolder(current, target))
    return 'Dieser Ordner liegt im Kampagnenordner selbst. Wähle einen Ordner daneben, etwa in Google Drive.';
  return null;
}

/** So kommt man auf dem zweiten Rechner an die Kampagne: dort ist meist schon eine geöffnet. */
const SECOND_OPEN = 'Einstellungen → Kampagne → „Anderen Kampagnenordner öffnen“';

/** Die Hinweise im Dialog, bevor der Zielordner gewählt ist. */
export function moveIntroLines({ linked, from }: { linked: boolean; from?: string }): string[] {
  // Aus einer Cloud auf die Festplatte (der empfohlene Weg seit dem 30. 11.).
  if (from && cloudOf(from))
    return [
      `Die Kampagne liegt in ${CLOUD_NAMES[cloudOf(from)!]} – mit ihren vielen kleinen Dateien ist das langsam. Wähle einen Ordner auf der Festplatte, etwa „Dokumente/Wayfarer“.`,
      'Wayfarer kopiert die ganze Kampagne samt Bildern dorthin, prüft die Kopie und arbeitet danach dort weiter. Der bisherige Ordner bleibt unverändert liegen.',
      'Danach richtest du den Abgleich über eine einzige Datei im Cloud-Ordner ein – schnell, auch für Google Drive.',
    ];
  const lines = [
    'Wayfarer kopiert die ganze Kampagne samt Bildern in einen neuen Ordner im gewählten Ordner, prüft die Kopie und arbeitet danach dort weiter.',
    'Der bisherige Ordner bleibt unverändert als Rückfall liegen. Was du danach schreibst, steht nur noch im neuen Ordner.',
    `Auf dem zweiten Rechner öffnest du danach den neuen Ordner über ${SECOND_OPEN} – sobald Google Drive (oder deine Cloud) ihn dort ganz abgelegt hat.`,
  ];
  if (linked)
    lines.push(
      'Schließ vorher Wayfarer auf dem anderen Rechner, damit er seine letzten Änderungen zu GitHub hochlädt. Hier gleicht Wayfarer vor dem Kopieren noch einmal ab, damit nichts davon fehlt.',
      'Der Abgleich über GitHub zieht nicht mit. Liegt der neue Ordner in einer Cloud, hält sie die Rechner gleich und der Abgleich wird nicht mehr gebraucht; sonst richtest du ihn dort neu ein.',
    );
  return lines;
}

/** Name des Ordners und des Ordners darüber: „Elaris“ in „Wayfarer-Cloud“. */
export function folderParts(folder: string): { name: string; parent: string | null } {
  const parts = folder.split(/[\\/]+/).filter(Boolean);
  return { name: parts.at(-1) ?? folder, parent: parts.length > 1 ? parts.at(-2)! : null };
}

/** Was nach dem Umzug gilt – im Dialog, bevor es dort weitergeht. */
export function movedLines(
  folder: string,
  { linked, from }: { linked: boolean; from?: string },
): string[] {
  const service = cloudOf(folder);
  const lines: string[] = [];
  // Aus einer Cloud auf die Festplatte: Der andere Rechner holt die Kampagne aus der Datei.
  if (from && cloudOf(from) && !service) return [AFTER_MOVE_SETUP, OLD_FOLDER_STAYS];
  if (service) {
    const name = CLOUD_NAMES[service];
    lines.push(
      `Der neue Ordner liegt in ${name}. ${name} hält ihn auf deinen Rechnern gleich – arbeite immer nur auf einem Rechner zugleich und lass ${name} vor dem Wechsel kurz fertig hochladen.`,
    );
    if (linked)
      lines.push(
        'Der Abgleich über GitHub ruht dort; die Verbindung im bisherigen Ordner bleibt, wie sie ist.',
      );
  } else if (linked) {
    lines.push(
      'Der Abgleich über GitHub zog nicht mit. Brauchst du ihn weiter, richte ihn im neuen Ordner unter „Abgleich“ neu ein.',
    );
  }
  const { name, parent } = folderParts(folder);
  const which = parent
    ? `den Ordner „${name}“ in „${parent}“ wählen – nicht „${parent}“ selbst`
    : `den Ordner „${name}“ wählen`;
  lines.push(
    `Auf dem zweiten Rechner: ${SECOND_OPEN} und dort ${which}. Ist dort noch keine Kampagne geöffnet, geht es beim Start über „Kampagnenordner wählen“.`,
  );
  return lines;
}

/**
 * Ist der Abgleich über GitHub fertig, bevor kopiert wird? Sonst fehlte in der Kopie, was der
 * andere Rechner schon hochgeladen hat, dieser aber noch nicht geholt hat. Null, wenn alles da ist;
 * sonst ein Satz – umziehen kann man trotzdem.
 */
export function moveSyncGap(
  view: Pick<SyncView, 'phase' | 'due' | 'incoming' | 'conflicts'>,
): string | null {
  const settled =
    view.phase === 'synced' && !view.due && !view.incoming && view.conflicts.length === 0;
  if (settled || view.phase === 'off' || view.phase === 'unlinked') return null;
  const why =
    view.phase === 'offline'
      ? 'Der Abgleich über GitHub erreicht die Ablage gerade nicht.'
      : view.phase === 'needsYou'
        ? 'Der Abgleich über GitHub braucht dich erst (das Zeichen unter „Gespeichert“).'
        : 'Der Abgleich über GitHub ist noch nicht fertig.';
  return `${why} Was der andere Rechner zuletzt hochgeladen hat, fehlt dann womöglich in der Kopie. Gleiche erst ab und versuch es noch einmal – oder zieh trotzdem um.`;
}

/** Was die Kopie enthält und was die Prüfung braucht. */
export interface MoveCheckInput {
  before: CampaignData;
  after: CampaignData;
  /** Unlesbare Dateien im bisherigen und im neuen Ordner. */
  problemsBefore: number;
  problemsAfter: number;
  /** Bilder, die im bisherigen Ordner liegen, und Bilder, die kopiert wurden. */
  mediaBefore: number;
  mediaCopied: number;
}

/** JSON mit sortierten Schlüsseln – gleicher Inhalt gibt gleichen Text, unabhängig von der Reihenfolge. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Prüft die Kopie gegen den Stand, der umziehen soll: derselbe Name, dieselbe Weltzeit, je
 * Sammlung dieselben Dokumente mit demselben Inhalt, kein neues Ladeproblem, alle Bilder. Null,
 * wenn alles stimmt; sonst ein Satz, was nicht stimmt.
 */
export function moveCheck(input: MoveCheckInput): string | null {
  const { before, after } = input;
  const gaps: string[] = [];
  if (before.campaign.name !== after.campaign.name) gaps.push('der Name der Kampagne weicht ab');
  if (before.state.now !== after.state.now) gaps.push('die Weltzeit weicht ab');
  let differ = 0;
  for (const name of COLLECTION_NAMES) {
    const had = before[name] as Record<string, unknown>;
    const has = after[name] as Record<string, unknown>;
    const hadCount = Object.keys(had).length;
    const hasCount = Object.keys(has).length;
    if (hadCount !== hasCount) {
      const [one, many] = COLLECTION_LABEL[name];
      gaps.push(`${hasCount} statt ${hadCount} ${hadCount === 1 ? one : many}`);
      continue;
    }
    for (const [id, doc] of Object.entries(had))
      if (!(id in has) || stableJson(doc) !== stableJson(has[id])) differ++;
  }
  if (differ)
    gaps.push(
      differ === 1
        ? 'ein Dokument weicht im Inhalt ab'
        : `${differ} Dokumente weichen im Inhalt ab`,
    );
  if (input.problemsAfter > input.problemsBefore) {
    const n = input.problemsAfter - input.problemsBefore;
    gaps.push(n === 1 ? 'eine Datei ist unlesbar' : `${n} Dateien sind unlesbar`);
  }
  if (input.mediaCopied < input.mediaBefore) {
    const n = input.mediaBefore - input.mediaCopied;
    gaps.push(n === 1 ? 'ein Bild fehlt' : `${n} Bilder fehlen`);
  }
  if (!gaps.length) return null;
  return `Die Kopie stimmt nicht mit dem Stand überein: ${gaps.join(', ')}.`;
}

/**
 * Was nach einer Kopie gilt, die nicht taugt: Sie ist wieder gelöscht – oder liegt noch da und darf
 * nicht geöffnet werden (in einer Cloud käme sie sonst auf dem anderen Rechner an).
 */
export function moveFailedText(
  issue: string,
  copy: { folder: string; discarded: boolean },
): string {
  if (copy.discarded)
    return `${issue} Wayfarer hat die Kopie wieder gelöscht; du arbeitest weiter im bisherigen Ordner.`;
  return `${issue} Du arbeitest weiter im bisherigen Ordner. ${discardFailedText(copy.folder)}`;
}

/** Die Kopie ließ sich nicht wieder löschen: nicht öffnen, selbst löschen. */
export function discardFailedText(
  folder: string,
  { paused = false }: { paused?: boolean } = {},
): string {
  const text = `Die Kopie ließ sich nicht löschen und liegt noch in ${folder}. Öffne sie nicht, sondern lösche sie selbst – liegt sie in einer Cloud, ist sie sonst bald auch auf dem anderen Rechner.`;
  return paused ? `${text} Der Abgleich über GitHub läuft nach dem nächsten Start wieder.` : text;
}

/** Kopiert und geprüft, aber noch nicht umgezogen: Es geht nur über eine der beiden Wahlen weiter. */
export const MOVE_DONE_CHOICE =
  'Entweder arbeitest du ab jetzt im neuen Ordner weiter – oder Wayfarer verwirft die Kopie, und alles bleibt wie vorher. Liegen bleiben soll sie nicht: Mit dem nächsten Wort hier wäre sie veraltet.';

/** Ergebnis in einem Satz: „214 Dateien, davon 37 Bilder“. */
export function movedCountText(files: number, media: number): string {
  const f = files === 1 ? 'eine Datei' : `${files} Dateien`;
  if (!media) return `${f[0]!.toUpperCase()}${f.slice(1)}, keine Bilder`;
  return `${f[0]!.toUpperCase()}${f.slice(1)}, davon ${media === 1 ? 'ein Bild' : `${media} Bilder`}`;
}
