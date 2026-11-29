/**
 * Die Leiste links: breit (Zeichen, Name, Hinweis) oder schmal (nur Zeichen). Am Spieltisch ist sie
 * immer schmal – dort gehört der Platz dem Spiel (Bauplan `docs/SPIELTISCH-MACBOOK.md`, S1). Sonst
 * gilt die eigene Wahl, Vorgabe breit.
 *
 * Reine Ansicht wie `workView.ts`: Die Wahl lebt im Arbeitsspeicher und gilt bis zum Neustart, nie
 * im Spielstand.
 */
import { useSyncExternalStore } from 'react';
import { AREAS, areaPaths } from '../features/registry';

export type RailMode = 'narrow' | 'wide';

/** Die geltende Leiste: am Spieltisch schmal, sonst die eigene Wahl, ohne Wahl breit. */
export function railModeFor(atTable: boolean, chosen: RailMode | null): RailMode {
  if (atTable) return 'narrow';
  return chosen ?? 'wide';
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

let chosen: RailMode | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

export function setRailMode(mode: RailMode): void {
  if (chosen === mode) return;
  chosen = mode;
  emit();
}

/** Die geltende Leiste für die offene Seite. */
export function useRailMode(atTable: boolean): RailMode {
  const own = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => chosen,
  );
  return railModeFor(atTable, own);
}

/** Die eigene Wahl, ohne Rücksicht auf die Seite – für den Umschalter. */
export function chosenRailMode(): RailMode | null {
  return chosen;
}

/** Nur für Tests: zurück zur Vorgabe. */
export function resetRailMode(): void {
  chosen = null;
  emit();
}
