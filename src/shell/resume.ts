/**
 * Weiterarbeiten nach dem Neustart: Die zuletzt offene Adresse steht in der Konfiguration der App
 * auf diesem Rechner (neben dem Kampagnenordner, `config_set`) – nie im Spielstand, damit sie
 * nicht über den Abgleich zum anderen Rechner wandert. Nach dem Start bietet der Spieltisch sie als
 * ruhige Zeile an („Weiterarbeiten: …“), bis man woanders hingeht oder sie wegklickt.
 */
import { useSyncExternalStore } from 'react';
import type { AppConfig } from '../data/platform';
import { backFrom, type BackLink, type BackData, PLAIN } from './trail';

/**
 * Die Zeile zur gemerkten Adresse: wohin und mit welchem Namen – null, wenn nichts gemerkt ist,
 * zuletzt am Spieltisch gearbeitet wurde oder es das Ding nicht mehr gibt (dann bleibt höchstens
 * die Seite seines Bereichs, wenn sie einen Namen hat).
 */
export function resumeLine(data: BackData, route: string | null | undefined): BackLink | null {
  if (!route || route === '/' || !route.startsWith('/')) return null;
  const path = route.split('?')[0]!;
  const known = backFrom(data, path);
  if (known) return known;
  const area = `/${path.split('/')[1] ?? ''}`;
  const plain = PLAIN[area];
  return plain && area !== '/' ? { href: area, label: plain } : null;
}

// ── Das Angebot nach dem Start ──────────────────────────────────────────────

let offer: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

/** Beim Start: die Adresse, die beim letzten Mal offen war. */
export function offerResume(route: string | null | undefined): void {
  offer = route ?? null;
  emit();
}

/** Die Zeile verschwindet – weggeklickt oder befolgt. */
export function dismissResume(): void {
  if (offer === null) return;
  offer = null;
  emit();
}

/** Die gemerkte Adresse, solange sie angeboten wird (außerhalb von React). */
export const resumeOffer = (): string | null => offer;

/** Die gemerkte Adresse, solange sie angeboten wird. */
export function useResumeOffer(): string | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => offer,
    () => offer,
  );
}

// ── Merken ──────────────────────────────────────────────────────────────────

export interface ConfigPort {
  get: () => Promise<AppConfig>;
  set: (config: AppConfig) => Promise<void>;
}

/**
 * Merkt die Adressen für einen Kampagnenordner – der Reihe nach, jede nur einmal. Steht in der
 * Konfiguration inzwischen ein anderer Ordner (in den Einstellungen gewechselt), schreibt es nichts.
 */
export function routeMemory(dir: string, port: ConfigPort) {
  let chain: Promise<void> = Promise.resolve();
  let last: string | null = null;
  return {
    note(route: string): Promise<void> {
      if (route === last) return chain;
      last = route;
      chain = chain
        .then(async () => {
          const config = await port.get();
          if (config.campaignDir !== dir) return;
          await port.set({ campaignDir: dir, lastRoute: route });
        })
        .catch(() => undefined);
      return chain;
    },
  };
}

let memory: ReturnType<typeof routeMemory> | null = null;

/** Für die App: Ab jetzt wird für diesen Ordner gemerkt (null = nicht mehr). */
export function setRouteMemory(next: ReturnType<typeof routeMemory> | null): void {
  memory = next;
}

/**
 * Für das Gerüst: meldet die Adresse, auf der die App gerade steht. Wer den Spieltisch verlässt,
 * braucht das Angebot nicht mehr.
 */
export function noteResumeLocation(route: string): void {
  // Solange der Spieltisch die Zeile anbietet, bleibt die alte Adresse gemerkt.
  if (route === '/' && offer !== null) return;
  dismissResume();
  void memory?.note(route);
}
