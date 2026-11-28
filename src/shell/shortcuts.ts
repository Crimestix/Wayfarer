/**
 * Wer ist für ein Tastenkürzel zuständig? Ein Kürzel löst genau eine Aktion aus (F17): Global
 * gilt die Vorgabe der Leiste (Strg/Befehl+E = Festhalten); eine Arbeitsfläche, die dasselbe
 * Kürzel für sich braucht (der geöffnete Artikel: Lesen ↔ Schreiben), meldet sich hier an und
 * hat dann Vorrang. Die zuletzt angemeldete Fläche gewinnt – ein Seitenblatt vor der Seite
 * darunter. Gelesen wird nur von `useShortcuts` in `AppShell`, es gibt keinen zweiten Lauscher.
 */
import { useEffect, useRef } from 'react';

export type ShortcutKey = 'e';

const owners: Record<ShortcutKey, { id: number; run: () => void }[]> = { e: [] };
let nextId = 0;

/** Die zuständige Arbeitsfläche für ein Kürzel, oder null = die Vorgabe der Leiste. */
export function shortcutOwner(key: ShortcutKey): (() => void) | null {
  const list = owners[key];
  return list.length ? list[list.length - 1]!.run : null;
}

/** Meldet eine Arbeitsfläche für ein Kürzel an; gibt das Abmelden zurück. */
export function claimShortcut(key: ShortcutKey, run: () => void): () => void {
  const entry = { id: ++nextId, run };
  owners[key] = [...owners[key], entry];
  return () => {
    owners[key] = owners[key].filter((owner) => owner.id !== entry.id);
  };
}

/** Solange die Komponente steht, gehört ihr das Kürzel. */
export function useShortcut(key: ShortcutKey, run: () => void, active = true): void {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => (active ? claimShortcut(key, () => latest.current()) : undefined), [key, active]);
}

/** Läuft Wayfarer auf einem Mac? Dort ist Wahl+Ziffer ein Zeichen („[“, „]“, „{“ …). */
export const isMacAgent = (userAgent: string): boolean => /Mac/i.test(userAgent);

interface Closable {
  closest: (selector: string) => unknown;
}

/** Steht der Fokus in einem Textfeld, einer Auswahl oder einem Editor? Dann gehört jede Taste dorthin. */
export function isEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  if ('isContentEditable' in target && target.isContentEditable === true) return true;
  if (!('closest' in target) || typeof (target as Closable).closest !== 'function') return false;
  return !!(target as Closable).closest(
    'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor',
  );
}

/** Was eine Taste zum Seitenwechsel braucht – so klein, dass ein Test sie ohne Browser nachbauen kann. */
export interface AreaKeyEvent {
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  target: unknown;
  defaultPrevented?: boolean;
  preventDefault: () => void;
}

/** Wie das Kürzel für den n-ten Bereich heißt (in der Leiste neben dem Namen). */
export const areaKeyLabel = (n: number, mac: boolean): string => (mac ? `Ctrl ${n}` : `Alt ${n}`);

/**
 * Welcher Bereich (0-basiert) über die Tastatur gewählt ist, oder null. Windows: Alt+Ziffer, am Mac
 * Ctrl+Ziffer (Wahl+Ziffer schreibt dort Klammern). Nie aus einem Textfeld oder Editor heraus – dort
 * bleibt die Taste, was sie ist (Paket 5.1: am MacBook `[[Verweis]]` tippen).
 */
export function areaIndexOfKey(event: AreaKeyEvent, mac: boolean): number | null {
  if (event.defaultPrevented || event.shiftKey) return null;
  if (!/^Digit[1-9]$/.test(event.code)) return null;
  if (isEditableTarget(event.target)) return null;
  const wanted = mac
    ? event.ctrlKey && !event.altKey && !event.metaKey
    : event.altKey && !event.ctrlKey && !event.metaKey;
  return wanted ? Number(event.code.slice(5)) - 1 : null;
}

/** Wechselt bei passender Taste in den Bereich; sonst bleibt die Taste unberührt (kein `preventDefault`). */
export function handleAreaKey(
  event: AreaKeyEvent,
  mac: boolean,
  paths: readonly string[],
  navigate: (path: string) => void,
): boolean {
  const index = areaIndexOfKey(event, mac);
  const path = index === null ? undefined : paths[index];
  if (path === undefined) return false;
  event.preventDefault();
  navigate(path);
  return true;
}
