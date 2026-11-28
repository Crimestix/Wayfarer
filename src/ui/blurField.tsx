/**
 * Felder ohne eigenen Zustand (`defaultValue`), die beim Verlassen schreiben.
 *
 * Zwei Regeln, damit eine Fassung vom anderen Rechner nicht still zurückgedreht wird:
 * - Geschrieben wird nur, was sich seit dem Hineinklicken geändert hat (`value !== defaultValue`).
 *   Hinein- und wieder Herausklicken schreibt nichts.
 * - Der `key` des Feldes enthält den gespeicherten Wert (`fieldKey`): Ändert sich das Dokument von
 *   außen, zeigt das Feld die neue Fassung.
 *
 * Solange Getipptes noch nicht geschrieben ist, hält das Feld einen Entwurf (`useHoldDraft`) – der
 * Abgleich tauscht den Text dann nicht unter dem Tippen aus, und vor dem Schließen schreibt die App ihn
 * (`saveOpenDrafts`).
 */
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type InputHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Input, TextArea } from './components';
import { useHoldDraft } from './drafts';

/** Was ein Feld zum Vergleichen braucht – ein `<input>` oder `<textarea>`. */
export interface BlurTarget {
  value: string;
  defaultValue: string;
}

/** Der `key` eines Feldes: Dokument und gespeicherter Wert. */
export function fieldKey(id: string, stored: string | number | null | undefined): string {
  return `${id}:${stored ?? ''}`;
}

/** Hat sich das Feld seit dem Hineinklicken geändert? */
export function blurChanged(target: BlurTarget): boolean {
  return target.value !== target.defaultValue;
}

/**
 * Der Ablauf eines Feldes ohne React: `focus` merkt sich das Feld, `blur` schreibt nur
 * Geändertes, `flush` schreibt sofort (vor dem Schließen), `dispose` beim Abbau.
 */
export function blurFieldController(write: (value: string) => void) {
  let target: BlurTarget | null = null;
  const commit = () => {
    if (!target || !blurChanged(target)) return;
    const value = target.value;
    // Danach gilt das Geschriebene als Ausgang – ein zweites Schreiben bleibt aus.
    target.defaultValue = value;
    write(value);
  };
  return {
    focus(next: BlurTarget) {
      target = next;
    },
    blur(next: BlurTarget) {
      target = next;
      commit();
      target = null;
    },
    flush: commit,
    dispose() {
      commit();
      target = null;
    },
  };
}

type FieldElement = HTMLInputElement | HTMLTextAreaElement;

/**
 * `onFocus` und `onBlur` für ein Feld mit `defaultValue`. Dazu gehört `key={fieldKey(id, wert)}`.
 *
 * ```tsx
 * const events = useBlurField((v) => patchBastion(db, b.id, { events: v }));
 * <TextArea key={fieldKey(b.id, b.events)} defaultValue={b.events} {...events} />
 * ```
 */
export function useBlurField<E extends FieldElement = FieldElement>(
  write: (value: string) => void,
): {
  onFocus: (event: FocusEvent<E>) => void;
  onBlur: (event: FocusEvent<E>) => void;
  onChange: (event: ChangeEvent<E>) => void;
} {
  const latest = useRef(write);
  latest.current = write;
  const controller = useRef<ReturnType<typeof blurFieldController> | null>(null);
  if (!controller.current) controller.current = blurFieldController((v) => latest.current(v));
  // Ein Entwurf nur, solange etwas Getipptes noch nicht geschrieben ist – bloßes Hineinklicken
  // hält den Abgleich nicht auf (wie bei den übrigen Feldern).
  const [dirty, setDirty] = useState(false);
  useHoldDraft(dirty, 'feld', () => {
    controller.current?.flush();
    setDirty(false);
  });
  useEffect(() => () => controller.current?.dispose(), []);
  return {
    onFocus: (event) => {
      controller.current?.focus(event.target);
    },
    onChange: (event) => {
      controller.current?.focus(event.target);
      setDirty(blurChanged(event.target));
    },
    onBlur: (event) => {
      controller.current?.blur(event.target);
      setDirty(false);
    },
  };
}

type InputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'defaultValue' | 'onBlur' | 'onFocus' | 'onChange'
>;
type TextAreaProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'value' | 'defaultValue' | 'onBlur' | 'onFocus' | 'onChange'
>;

type Own = { docId: string; value: string; onWrite: (value: string) => void };

/**
 * Hält die Fassung, die das Feld zeigt: gespeicherter Wert und ein Zähler je Schreiben. Nach dem
 * Schreiben zeigt das Feld, was gespeichert wurde (auch wenn der Befehl den Wert angepasst hat).
 */
function useShown(docId: string, value: string, onWrite: (value: string) => void) {
  const [rev, setRev] = useState(0);
  return {
    key: `${fieldKey(docId, value)}:${rev}`,
    write: (next: string) => {
      onWrite(next);
      setRev((n) => n + 1);
    },
  };
}

function InputInner({ value, onWrite, ...rest }: InputProps & Omit<Own, 'docId'>) {
  const handlers = useBlurField<HTMLInputElement>(onWrite);
  return <Input defaultValue={value} {...rest} {...handlers} />;
}

function TextAreaInner({ value, onWrite, ...rest }: TextAreaProps & Omit<Own, 'docId'>) {
  const handlers = useBlurField<HTMLTextAreaElement>(onWrite);
  return <TextArea defaultValue={value} {...rest} {...handlers} />;
}

/**
 * Ein Eingabefeld, das beim Verlassen schreibt – nur, was sich geändert hat, und immer mit der
 * Fassung, die gerade gespeichert ist (`docId` + `value` im `key`).
 */
export function BlurInput({ docId, value, onWrite, ...rest }: InputProps & Own) {
  const shown = useShown(docId, value, onWrite);
  return <InputInner key={shown.key} value={value} onWrite={shown.write} {...rest} />;
}

/** Wie `BlurInput`, mehrzeilig. */
export function BlurTextArea({ docId, value, onWrite, ...rest }: TextAreaProps & Own) {
  const shown = useShown(docId, value, onWrite);
  return <TextAreaInner key={shown.key} value={value} onWrite={shown.write} {...rest} />;
}
