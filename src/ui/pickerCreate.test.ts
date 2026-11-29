/**
 * Jedes Auswahlfeld kann anlegen (Vision 5.2, „Geschichte zuerst“): Wer einen Namen wählt, den es
 * noch nicht gibt, legt ihn an Ort und Stelle als Platzhalter an. Dieser Test liest die Quelltexte
 * und meldet jedes `EntityPicker`/`EntityRefsEditor` (und `Picker` der Welt) ohne `create` – und jedes, das noch den alten
 * Weg `onCreate` nimmt. Ausgenommen sind nur reine Filter und Felder, die bewusst nur Vorhandenes
 * wählen (`FILTERS`).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('..', import.meta.url));

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name === '__fixtures__' || name === '__tests__') continue;
      out.push(...sourceFiles(path));
    } else if (/\.tsx$/.test(name)) out.push(path);
  }
  return out;
}

interface PickerTag {
  file: string;
  line: number;
  tag: string;
}

/** Alle Stellen `<EntityPicker …>` / `<EntityRefsEditor …>` / `<Picker …>` mit ihren Eigenschaften. */
function pickerTags(): PickerTag[] {
  const out: PickerTag[] = [];
  for (const path of sourceFiles(SRC)) {
    const text = readFileSync(path, 'utf8');
    const file = relative(SRC, path).replace(/\\/g, '/');
    for (const match of text.matchAll(/<(EntityPicker|EntityRefsEditor|Picker)\b/g)) {
      let depth = 0;
      let end = match.index;
      for (; end < text.length; end++) {
        const char = text[end];
        if (char === '{') depth++;
        else if (char === '}') depth--;
        else if (char === '>' && depth === 0 && text[end - 1] !== '=') break;
      }
      out.push({
        file,
        line: text.slice(0, match.index).split('\n').length,
        tag: text.slice(match.index, end + 1),
      });
    }
  }
  return out;
}

/**
 * Felder, die nur Vorhandenes wählen dürfen – je Datei mit einem Stück des Feldes, das es
 * eindeutig macht. Neues gehört nicht hierher, sondern bekommt `create`.
 */
const FILTERS: Record<string, string[]> = {
  // Gefährten entstehen nie in einer Auswahl, sondern in ihrem eigenen Bereich.
  'features/chronik/RecordFields.tsx': ['placeholder="Die ganze Gruppe"'],
  'features/nachtragen/ProposalDialog.tsx': ["kinds={['character']}"],
  // Filter: zeigen, was es schon gibt.
  'features/chronik/Verlauf.tsx': ['placeholder="Betrifft …"', 'placeholder="Ort …"'],
  'features/zeitleiste/index.tsx': ['addLane('],
  // Beobachten: nur, was in der Welt schon handelt.
  'features/geschehen/index.tsx': ['setWatch('],
  // Ein gelesener Name wird einem vorhandenen Eintrag zugeordnet – Anlegen hat dort einen eigenen Knopf.
  'features/nachtragen/SessionReview.tsx': ['Jemand anderes'],
  // Die Hülle reicht `create` des Aufrufers weiter – geprüft wird jeder Aufruf von `<Picker`.
  'features/welt/parts.tsx': ['{...props}'],
  // Filter der Kacheln und des Lexikons: zeigen, was es schon gibt.
  'features/welt/Gallery.tsx': ['placeholder="Überall"'],
  'features/welt/LexiconView.tsx': ['placeholder="Jede Gegend"'],
  // Zusammenlegen: nur mit einem Eintrag, den es schon gibt.
  'features/welt/MergeDialog.tsx': ['Den anderen Eintrag wählen'],
};

const exempt = (tag: PickerTag): boolean =>
  (FILTERS[tag.file] ?? []).some((piece) => tag.tag.includes(piece));

const hasCreate = (tag: string): boolean => /\screate=\{/.test(tag);

describe('Auswahlfelder legen an', () => {
  const tags = pickerTags();

  it('findet die Felder', () => {
    expect(tags.length).toBeGreaterThan(50);
  });

  it('jedes Feld hat `create`, außer reinen Filtern', () => {
    const missing = tags
      .filter((tag) => !hasCreate(tag.tag) && !exempt(tag))
      .map((tag) => `${tag.file}:${tag.line}`);
    expect(missing).toEqual([]);
  });

  it('kein Feld nimmt noch den alten Weg `onCreate`', () => {
    const legacy = tags
      .filter((tag) => /\sonCreate=\{/.test(tag.tag))
      .map((tag) => `${tag.file}:${tag.line}`);
    expect(legacy).toEqual([]);
  });

  it('die Ausnahmen gibt es noch', () => {
    const stale = Object.entries(FILTERS).flatMap(([file, pieces]) =>
      pieces
        .filter((piece) => !tags.some((tag) => tag.file === file && tag.tag.includes(piece)))
        .map((piece) => `${file}: ${piece}`),
    );
    expect(stale).toEqual([]);
  });
});
