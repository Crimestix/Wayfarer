/**
 * Dunkel oder hell (Entscheidung des Spielleiters, 8. 12. 2026: dieselbe ruhige Gestaltung in zwei
 * Fassungen, Probe `docs/proben/ruhig.html`). Dunkel ist die Vorgabe; hell setzt
 * `data-theme='light'` am Wurzelelement, und `ui/tokens.css` belegt die Farben neu. Die Karten
 * selbst behalten ihre Farben.
 *
 * Die Wahl ist eine Ansicht dieses Rechners: In der installierten App steht sie in der
 * Konfiguration (`theme`, neben `railWide` und `face`) und gilt über einen Neustart – nie im
 * Spielstand. Im Browser bleibt sie nur im Arbeitsspeicher.
 */
import { useSyncExternalStore } from 'react';
import { inConfigStep, type ConfigPort } from '../data/platform';

export type Theme = 'dark' | 'light';

export const THEME_LABEL: Record<Theme, string> = {
  dark: 'Dunkel',
  light: 'Hell',
};

/** Die geltende Fassung: die eigene Wahl, ohne Wahl dunkel. */
export function themeFor(chosen: Theme | null): Theme {
  return chosen ?? 'dark';
}

/** Aus der Konfiguration: Fehlt der Wert oder ist er unbekannt, gibt es keine Wahl. */
export function themeOfConfig(value: unknown): Theme | null {
  return value === 'dark' || value === 'light' ? value : null;
}

/**
 * Merkt die Fassung in der Konfiguration – der Reihe nach mit allem anderen, das sie liest und
 * schreibt (`inConfigStep`). Ordner und zuletzt offene Adresse bleiben, wie sie dastehen.
 */
export function themeMemory(port: ConfigPort) {
  return (theme: Theme): Promise<void> =>
    inConfigStep(async () => {
      const config = await port.get();
      await port.set({
        campaignDir: config.campaignDir,
        lastRoute: config.lastRoute ?? null,
        theme,
      });
    }).catch(() => undefined);
}

let chosen: Theme | null = null;
let remember: ((theme: Theme) => Promise<void>) | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

/** Setzt die Fassung am Wurzelelement – ohne Dokument (Tests) geschieht nichts. */
function apply(theme: Theme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'light') root.dataset.theme = 'light';
  else delete root.dataset.theme;
}

/** Beim Start: die Wahl aus der Konfiguration und wohin eine neue Wahl geschrieben wird. */
export function loadTheme(
  theme: Theme | null,
  memory: ((theme: Theme) => Promise<void>) | null = null,
): void {
  remember = memory;
  chosen = theme;
  apply(themeFor(theme));
  emit();
}

/** Wechselt die Fassung und merkt sie. */
export function setTheme(theme: Theme): void {
  if (themeFor(chosen) === theme) return;
  chosen = theme;
  apply(theme);
  emit();
  void remember?.(theme);
}

/** Die geltende Fassung. */
export function useTheme(): Theme {
  const own = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => chosen,
  );
  return themeFor(own);
}

/** Die geltende Fassung, ohne React. */
export function currentTheme(): Theme {
  return themeFor(chosen);
}

/** Nur für Tests: zurück zur Vorgabe, ohne Merken. */
export function resetTheme(): void {
  chosen = null;
  remember = null;
  apply('dark');
  emit();
}
