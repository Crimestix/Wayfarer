/**
 * Befehle, die jede Seite auslösen kann und die das Gerüst ausführt:
 * festhalten, Haltung ändern, Ort wechseln, suchen. So sehen diese Handgriffe überall gleich aus.
 */
import { useSyncExternalStore } from 'react';
import type { RestMode } from '../domain/rest';
import type { ChronicleKind, ChroniclePrecision } from '../domain/schema';
import type { WorldTime } from '../domain/time/calendar';
import type { RecordPart } from '../features/chronik/recordDraft';
import { toast } from '../ui/components';
import { allows, currentTools, setTool, toolInfo, toolOfRequest } from './tools';

export interface QuickLogRequest {
  kind?: Extract<ChronicleKind, 'note' | 'promise' | 'change'>;
  refs?: string[];
  text?: string;
  /** Vorgewählte Arten mit Angaben (aus der Mitschrift); gehen vor `kind`. */
  parts?: RecordPart[];
  /** Gleich Beute, Vermutung oder Handel öffnen. */
  own?: 'loot' | 'guess' | 'trade';
  /** Bei Beute: was die Mitschrift schon sagt. */
  loot?: { text: string; gold: number | null; toId: string | null };
  /** Zeitpunkt, wenn er vor jetzt liegt (eine Notiz nachträglich umwandeln). */
  at?: WorldTime;
  /** Die Notiz, an deren Stelle der neue Eintrag tritt – sie verschwindet beim Festhalten. */
  replaces?: string;
  /** Vorwahl „Nur für die Spielleitung“ (die umgewandelte Notiz war es schon). */
  secret?: boolean;
  /** Die Geschichte, zu der der Eintrag gehört (von der umgewandelten Notiz). */
  storyId?: string | null;
  /** Wie genau der Zeitpunkt bekannt ist (von der umgewandelten Notiz). */
  precision?: ChroniclePrecision;
  /** Nach dem Festhalten (etwa: die Zeile der Mitschrift leeren). */
  onSaved?: () => void;
}

export interface MoveRequest {
  placeId?: string;
  /** Was die Mitschrift dazu schon geschrieben hat. */
  text?: string;
  onSaved?: () => void;
}

export interface SpellRequest {
  /** Was in der Mitschrift stand („Unsichtbarkeit“). */
  text?: string;
  refs?: string[];
  onSaved?: () => void;
}

export interface AttitudeRequest {
  fromId: string;
  /** Vorgabe: die Gruppe. */
  toId?: string;
}

export type ShellRequest =
  | { type: 'log'; request: QuickLogRequest }
  | { type: 'attitude'; request: AttitudeRequest }
  | { type: 'move'; placeId?: string; text?: string; onSaved?: () => void }
  | { type: 'spell'; request: SpellRequest }
  | { type: 'search' }
  | { type: 'journey'; toId: string | null }
  | { type: 'time' }
  | { type: 'rest'; kind: RestMode | null; disturbed?: RestDisturbance }
  | { type: 'downtime' }
  | { type: 'shop'; shopId: string | null; direction: 'buy' | 'sell' }
  | { type: 'fightLog'; fightId: string }
  | null;

let current: ShellRequest = null;
const listeners = new Set<() => void>();

function set(next: ShellRequest) {
  // Ein Fenster eines ausgeschalteten Werkzeugs öffnet sich nie – auch nicht über ein Kürzel.
  // Kommt doch ein Aufruf durch, sagt ein ruhiger Satz, warum, mit dem Weg zum Einschalten.
  const tool = toolOfRequest(next);
  if (!allows(currentTools(), tool)) {
    if (tool)
      toast({
        title: `„${toolInfo(tool).label}“ ist ausgeschaltet`,
        action: {
          label: 'Werkzeug einschalten',
          run: () => {
            setTool(tool, true);
            set(next);
          },
        },
        slot: 'tool-off',
      });
    return;
  }
  current = next;
  listeners.forEach((l) => l());
}

/** Öffnet „Festhalten“: eine Notiz, Abmachung oder Veränderung für die Chronik. */
export const openQuickLog = (request: QuickLogRequest = {}) => set({ type: 'log', request });
/** Öffnet den Dialog, um die Haltung einer Person oder Fraktion zu ändern. */
export const openAttitude = (request: AttitudeRequest) => set({ type: 'attitude', request });
/**
 * Öffnet die Ortswahl für die Gruppe, auf Wunsch mit einem vorgeschlagenen Ort. Die Gruppe zieht
 * erst um, wenn der Spielleiter das bestätigt – ein bloßer Klick auf einen Ort versetzt sie nie.
 */
export const openMoveParty = (preset: MoveRequest = {}) => set({ type: 'move', ...preset });
/** Öffnet „Zauber“: wer wirkt was, wie lange, mit Konzentration. */
export const openSpell = (request: SpellRequest = {}) => set({ type: 'spell', request });
/** Öffnet „Reise antreten“, auf Wunsch mit einem Ziel. */
export const openJourney = (toId: string | null = null) => set({ type: 'journey', toId });
/** Öffnet die Suche. */
export const openSearch = () => set({ type: 'search' });
/** Öffnet „Zeit vergehen lassen“ mit freier Dauer oder Zieldatum. */
export const openTimeDialog = () => set({ type: 'time' });
/** Eine Störung, die schon feststeht, wenn die Rast beginnt (die Nachtprüfung im Lager). */
export interface RestDisturbance {
  /** Nach so vielen Stunden der Rast. */
  hour: number;
  /** Was stört – steht mit der Rast in der Chronik. */
  reason: string;
  /** Wird die Rast abgebrochen: nimmt zurück, was die Störung angelegt hat (die Begegnung). */
  onCancel?: () => void;
}
/**
 * Öffnet die Rast: Kurze Rast, Lager über Nacht oder Lange Rast mit Wachplan. Ohne Art wählt der
 * Dialog nach dem Ort vor (`defaultRestMode`: am sicheren Ort die Lange Rast). `disturbed` wählt
 * die Störung vor – die Rast zeigt dann gleich, wer zu der Stunde wacht; der Spielleiter kann sie
 * abwählen.
 */
export const openRest = (kind: RestMode | null = null, disturbed?: RestDisturbance) =>
  set({ type: 'rest', kind, ...(disturbed ? { disturbed } : {}) });
/** Öffnet „Freie Zeit“: Tage vergehen, die Gefährten gehen ihren Vorhaben nach. */
export const openDowntime = () => set({ type: 'downtime' });
/**
 * Öffnet den Laden zum Kaufen oder Verkaufen. Ohne Laden fragt der Dialog, wo gehandelt wird –
 * auch ohne Laden geht es.
 */
export const openShop = (shopId: string | null = null, direction: 'buy' | 'sell' = 'buy') =>
  set({ type: 'shop', shopId, direction });
/** Öffnet das Logbuch eines Kampfes zum Nachlesen (von seiner Zeile in der Chronik). */
export const openFightLog = (fightId: string) => set({ type: 'fightLog', fightId });
export const closeShellRequest = () => set(null);

/**
 * Darf ein Tastenkürzel (Strg+K, Strg+E) jetzt ein Fenster öffnen? Nur, wenn keines offen ist oder
 * nur die Suche – ein anderes Fenster hält Eingaben, die ein Kürzel sonst still wegwürfe.
 */
export function shortcutMayOpen(request: ShellRequest = current): boolean {
  return request === null || request.type === 'search';
}

export function useShellRequest(): ShellRequest {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
