/**
 * Umziehen der Kampagne in einen anderen Ordner (Cloud-Ordner, Schritt C4): vollständige Kopie mit
 * Bildern (`campaign_copy`), prüfen, dann dort weiterarbeiten. Der bisherige Ordner bleibt
 * unverändert als Rückfall. Reine Rechnung ohne React – die Worte des Dialogs und die Prüfung der
 * Kopie.
 */
import { CLOUD_NAMES, cloudOf } from '../../domain/cloudFolder';
import { COLLECTION_NAMES, type CampaignData } from '../../domain/schema';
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

/** Die Hinweise im Dialog, bevor der Zielordner gewählt ist. */
export function moveIntroLines({ linked }: { linked: boolean }): string[] {
  const lines = [
    'Wayfarer kopiert die ganze Kampagne samt Bildern in einen neuen Ordner im gewählten Ordner, prüft die Kopie und arbeitet danach dort weiter.',
    'Der bisherige Ordner bleibt unverändert als Rückfall liegen. Was du danach schreibst, steht nur noch im neuen Ordner.',
    'Auf dem zweiten Rechner öffnest du den neuen Ordner beim Start über „Kampagne öffnen“ – sobald Google Drive (oder deine Cloud) ihn dort ganz abgelegt hat.',
  ];
  if (linked)
    lines.push(
      'Der Abgleich über GitHub zieht nicht mit. Liegt der neue Ordner in einer Cloud, hält sie die Rechner gleich und der Abgleich wird nicht mehr gebraucht; sonst richtest du ihn dort neu ein.',
    );
  return lines;
}

/** Was nach dem Umzug gilt – im Dialog, bevor es dort weitergeht. */
export function movedLines(folder: string, { linked }: { linked: boolean }): string[] {
  const service = cloudOf(folder);
  const lines: string[] = [];
  if (service) {
    const name = CLOUD_NAMES[service];
    lines.push(
      `Der neue Ordner liegt in ${name}. ${name} hält ihn auf deinen Rechnern gleich – arbeite immer nur auf einem Rechner zugleich und lass ${name} vor dem Wechsel kurz fertig hochladen.`,
    );
    if (linked) lines.push('Der Abgleich über GitHub ruht dort; die Verbindung im bisherigen Ordner bleibt, wie sie ist.');
  } else if (linked) {
    lines.push('Der Abgleich über GitHub zog nicht mit. Brauchst du ihn weiter, richte ihn im neuen Ordner unter „Abgleich“ neu ein.');
  }
  lines.push(
    'Auf dem zweiten Rechner: Wayfarer starten, „Kampagne öffnen“ und diesen Ordner wählen.',
  );
  return lines;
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

/**
 * Prüft die Kopie gegen den Stand, der umziehen soll: derselbe Name, dieselbe Weltzeit, gleich
 * viele Dokumente je Sammlung, kein neues Ladeproblem, alle Bilder. Null, wenn alles stimmt; sonst
 * ein Satz, was nicht stimmt.
 */
export function moveCheck(input: MoveCheckInput): string | null {
  const { before, after } = input;
  const gaps: string[] = [];
  if (before.campaign.name !== after.campaign.name) gaps.push('der Name der Kampagne weicht ab');
  if (before.state.now !== after.state.now) gaps.push('die Weltzeit weicht ab');
  for (const name of COLLECTION_NAMES) {
    const had = Object.keys(before[name]).length;
    const has = Object.keys(after[name]).length;
    if (had === has) continue;
    const [one, many] = COLLECTION_LABEL[name];
    gaps.push(`${has} statt ${had} ${had === 1 ? one : many}`);
  }
  if (input.problemsAfter > input.problemsBefore) {
    const n = input.problemsAfter - input.problemsBefore;
    gaps.push(n === 1 ? 'eine Datei ist unlesbar' : `${n} Dateien sind unlesbar`);
  }
  if (input.mediaCopied < input.mediaBefore) {
    const n = input.mediaBefore - input.mediaCopied;
    gaps.push(n === 1 ? 'ein Bild fehlt' : `${n} Bilder fehlen`);
  }
  if (!gaps.length) return null;
  return `Die Kopie stimmt nicht mit dem Stand überein: ${gaps.join(', ')}. Du arbeitest weiter im bisherigen Ordner; die unvollständige Kopie kannst du löschen.`;
}

/** Ergebnis in einem Satz: „214 Dateien, davon 37 Bilder“. */
export function movedCountText(files: number, media: number): string {
  const f = files === 1 ? 'eine Datei' : `${files} Dateien`;
  if (!media) return `${f[0]!.toUpperCase()}${f.slice(1)}, keine Bilder`;
  return `${f[0]!.toUpperCase()}${f.slice(1)}, davon ${media === 1 ? 'ein Bild' : `${media} Bilder`}`;
}
