/**
 * Die Leiste links: schmal (nur Zeichen, darunter die Reiter des Bereichs als Unterzeichen) oder
 * breit (Zeichen, Name, Hinweis; die Reiter stehen dann als Zeile über der Seite). Schmal ist die
 * Vorgabe – auf allen Seiten, auch am Spieltisch (Rückmeldung des Spielleiters, 30. 11. 2026: „Der
 * schmalere linke Balken … gefällt mir super gut. Den können wir für alles nutzen, aber man sollte
 * den breiten Balken einblenden können“).
 *
 * Die Wahl ist eine Ansicht dieses Rechners: In der installierten App steht sie in der
 * Konfiguration (`railWide`, neben dem Kampagnenordner) und gilt über einen Neustart – nie im
 * Spielstand, damit sie nicht über den Abgleich zum anderen Rechner wandert.
 */
import { useSyncExternalStore } from 'react';
import { inConfigStep, type ConfigPort } from '../data/platform';
import { AREAS, areaPaths } from '../features/registry';

export type RailMode = 'narrow' | 'wide';

/** Die geltende Leiste: die eigene Wahl, ohne Wahl schmal. */
export function railModeFor(chosen: RailMode | null): RailMode {
  return chosen ?? 'narrow';
}

/** Aus der Konfiguration: `railWide` fehlt oder ist leer = keine Wahl. */
export function railModeOfConfig(wide: boolean | null | undefined): RailMode | null {
  if (wide === true) return 'wide';
  if (wide === false) return 'narrow';
  return null;
}

/**
 * Adressen, die nicht der Spieltisch selbst sind: alle Bereiche und ihre Reiter (auch Abend,
 * Chronik … unter „Spieltisch“), die Einstellungen und Seiten ohne Eintrag in der Navigation.
 */
export const OFF_TABLE_PATHS: readonly string[] = [
  ...new Set([
    ...AREAS.flatMap(areaPaths).filter((path) => path !== '/'),
    '/einstellungen',
    '/karten',
  ]),
];

/** Ist das die Seite des Spieltischs? Auch unbekannte Adressen führen dorthin. */
export function isTablePage(
  location: string,
  elsewhere: readonly string[] = OFF_TABLE_PATHS,
): boolean {
  return !elsewhere.some((path) => location === path || location.startsWith(path + '/'));
}

/**
 * Merkt die Breite in der Konfiguration – der Reihe nach mit allem anderen, das sie liest und
 * schreibt (`inConfigStep`). Ordner und zuletzt offene Adresse bleiben, wie sie dastehen.
 */
export function railMemory(port: ConfigPort) {
  return (mode: RailMode): Promise<void> =>
    inConfigStep(async () => {
      const config = await port.get();
      await port.set({
        campaignDir: config.campaignDir,
        lastRoute: config.lastRoute ?? null,
        railWide: mode === 'wide',
      });
    }).catch(() => undefined);
}

let chosen: RailMode | null = null;
let remember: ((mode: RailMode) => Promise<void>) | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

/** Beim Start: die Wahl aus der Konfiguration und wohin eine neue Wahl geschrieben wird. */
export function loadRailMode(
  mode: RailMode | null,
  memory: ((mode: RailMode) => Promise<void>) | null = null,
): void {
  remember = memory;
  if (chosen === mode) return;
  chosen = mode;
  emit();
}

export function setRailMode(mode: RailMode): void {
  if (chosen === mode) return;
  chosen = mode;
  emit();
  void remember?.(mode);
}

/** Die geltende Leiste. */
export function useRailMode(): RailMode {
  const own = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => chosen,
  );
  return railModeFor(own);
}

/** Die eigene Wahl – für Tests. */
export function chosenRailMode(): RailMode | null {
  return chosen;
}

/** Nur für Tests: zurück zur Vorgabe, ohne Merken. */
export function resetRailMode(): void {
  chosen = null;
  remember = null;
  emit();
}
