/**
 * Die zwei Gesichter der App (Entscheidung des Spielleiters, 7. 12. 2026: „Leiten bleibt das
 * Wayfarer, wie es gerade ist. Vorbereiten wird die ganz schlanke Version.“):
 *
 * - **Leiten** (`'lead'`) – das ganze Wayfarer mit Leiste, Kopf und allen Bereichen.
 * - **Vorbereiten** (`'prep'`) – die schlanke Schreib-Ansicht (`features/vorbereiten`): Baum der
 *   Seiten, Text, ein Bild. Dieselben Artikel, derselbe Spielstand.
 *
 * Die Wahl ist eine Ansicht dieses Rechners: In der installierten App steht sie in der
 * Konfiguration (`face`, neben `railWide`) und gilt über einen Neustart – nie im Spielstand. Ohne
 * Wahl gilt Leiten. Im Browser bleibt sie nur im Arbeitsspeicher.
 */
import { useSyncExternalStore } from 'react';
import { inConfigStep, type ConfigPort } from '../data/platform';
import { flushEdits } from '../features/wiki/editing';
import { saveOpenDrafts } from '../ui/drafts';

export type Face = 'prep' | 'lead';

export const FACE_LABEL: Record<Face, string> = {
  prep: 'Vorbereiten',
  lead: 'Leiten',
};

export const FACE_HINT: Record<Face, string> = {
  prep: 'Vorbereiten: Seiten schreiben – Baum, Text und ein Bild, sonst nichts',
  lead: 'Leiten: das ganze Wayfarer – Spieltisch, Fadenbrett, Welt, Zeit …',
};

/** Das geltende Gesicht: die eigene Wahl, ohne Wahl Leiten. */
export function faceFor(chosen: Face | null): Face {
  return chosen ?? 'lead';
}

/** Aus der Konfiguration: Fehlt der Wert oder ist er unbekannt, gibt es keine Wahl. */
export function faceOfConfig(value: unknown): Face | null {
  return value === 'prep' || value === 'lead' ? value : null;
}

/**
 * Merkt das Gesicht in der Konfiguration – der Reihe nach mit allem anderen, das sie liest und
 * schreibt (`inConfigStep`). Ordner und zuletzt offene Adresse bleiben, wie sie dastehen.
 */
export function faceMemory(port: ConfigPort) {
  return (face: Face): Promise<void> =>
    inConfigStep(async () => {
      const config = await port.get();
      await port.set({
        campaignDir: config.campaignDir,
        lastRoute: config.lastRoute ?? null,
        face,
      });
    }).catch(() => undefined);
}

let chosen: Face | null = null;
let remember: ((face: Face) => Promise<void>) | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

/** Beim Start: die Wahl aus der Konfiguration und wohin eine neue Wahl geschrieben wird. */
export function loadFace(
  face: Face | null,
  memory: ((face: Face) => Promise<void>) | null = null,
): void {
  remember = memory;
  if (chosen === face) return;
  chosen = face;
  emit();
}

/**
 * Wechselt das Gesicht. Vorher geben offene Editoren und Felder ab, was noch nicht geschrieben
 * ist – sonst ginge beim Umschalten der letzte Satz verloren.
 */
export function setFace(face: Face): void {
  if (faceFor(chosen) === face) return;
  flushEdits();
  saveOpenDrafts();
  chosen = face;
  emit();
  void remember?.(face);
}

/** Das geltende Gesicht. */
export function useFace(): Face {
  const own = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => chosen,
  );
  return faceFor(own);
}

/** Das geltende Gesicht, ohne React. */
export function currentFace(): Face {
  return faceFor(chosen);
}

/** Nur für Tests: zurück zur Vorgabe, ohne Merken. */
export function resetFace(): void {
  chosen = null;
  remember = null;
  emit();
}
