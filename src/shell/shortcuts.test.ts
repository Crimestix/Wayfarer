import { describe, expect, it } from 'vitest';
import {
  areaKeyLabel,
  claimShortcut,
  handleAreaKey,
  isEditableTarget,
  shortcutOwner,
  type AreaKeyEvent,
} from './shortcuts';

describe('F17: ein Kürzel, eine Aktion', () => {
  it('ohne Arbeitsfläche gilt die Vorgabe der Leiste', () => {
    expect(shortcutOwner('e')).toBeNull();
  });

  it('die zuletzt angemeldete Fläche ist zuständig, nach dem Abmelden wieder die davor', () => {
    const calls: string[] = [];
    const page = claimShortcut('e', () => calls.push('Seite'));
    const sheet = claimShortcut('e', () => calls.push('Seitenblatt'));
    shortcutOwner('e')!();
    sheet();
    shortcutOwner('e')!();
    page();
    expect(calls).toEqual(['Seitenblatt', 'Seite']);
    expect(shortcutOwner('e')).toBeNull();
  });
});

/** Ein Element, wie `closest` es sieht: passt der Auswahl-Ausdruck auf einen dieser Namen? */
const element = (tag: string) => ({
  closest: (selector: string) => (selector.split(',').some((part) => part.trim() === tag) ? {} : null),
});
const editor = { isContentEditable: true, closest: () => null };
const page = element('div');

function press(over: Partial<AreaKeyEvent>, mac: boolean) {
  const calls = { prevented: 0, went: [] as string[] };
  const event: AreaKeyEvent = {
    code: 'Digit5',
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    target: page,
    preventDefault: () => calls.prevented++,
    ...over,
  };
  const handled = handleAreaKey(event, mac, ['/a', '/b', '/c', '/d', '/e'], (path) =>
    calls.went.push(path),
  );
  return { handled, ...calls };
}

describe('5.1: Wahl+Ziffer verschluckt keine Klammern', () => {
  it('in einer Textarea bleibt Alt+5 ein Zeichen: kein Wechsel, kein preventDefault', () => {
    for (const mac of [true, false]) {
      const result = press({ altKey: true, target: element('textarea') }, mac);
      expect(result).toEqual({ handled: false, prevented: 0, went: [] });
    }
  });

  it('auch in einem Eingabefeld und im Editor (contenteditable) nie ein Seitenwechsel', () => {
    expect(press({ altKey: true, target: element('input') }, false).went).toEqual([]);
    expect(press({ ctrlKey: true, target: editor }, true).went).toEqual([]);
    expect(isEditableTarget(element('select'))).toBe(true);
    expect(isEditableTarget(page)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it('am Mac wechselt Ctrl+Ziffer, Wahl+Ziffer bleibt unberührt', () => {
    expect(press({ altKey: true }, true)).toEqual({ handled: false, prevented: 0, went: [] });
    expect(press({ ctrlKey: true }, true)).toEqual({ handled: true, prevented: 1, went: ['/e'] });
    expect(press({ metaKey: true }, true).went).toEqual([]);
  });

  it('unter Windows wechselt Alt+Ziffer; AltGr (Strg+Alt) und Strg+Ziffer nicht', () => {
    expect(press({ altKey: true }, false)).toEqual({ handled: true, prevented: 1, went: ['/e'] });
    expect(press({ altKey: true, ctrlKey: true }, false).went).toEqual([]);
    expect(press({ ctrlKey: true }, false).went).toEqual([]);
  });

  it('eine Ziffer ohne Bereich tut nichts, die Leiste nennt die richtige Taste', () => {
    expect(press({ altKey: true, code: 'Digit9' }, false).prevented).toBe(0);
    expect(areaKeyLabel(3, true)).toBe('Ctrl 3');
    expect(areaKeyLabel(3, false)).toBe('Alt 3');
  });
});
