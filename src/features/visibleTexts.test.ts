/**
 * Sichtbare Texte, die quer durch die Oberfläche gelten:
 *  - Platzhalter und Hinweise nennen nie etwas aus einer Welt – weder aus der Kampagne des
 *    Spielleiters noch aus den erfundenen Testwelten („Platzhaltertexte nennen nie etwas aus
 *    einer Welt“, „Keine mitgelieferten Beispielinhalte“).
 *  - Kein englisches „Key“, wo es „Schlüssel“ heißt.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { demoCampaign } from '../data/__fixtures__/demoWorld';

const SRC = fileURLToPath(new URL('..', import.meta.url));

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name === '__fixtures__' || name === '__tests__') continue;
      out.push(...sourceFiles(path));
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(path);
    }
  }
  return out;
}

const FILES = sourceFiles(SRC).map((path) => ({
  path: relative(SRC, path).replace(/\\/g, '/'),
  text: readFileSync(path, 'utf8'),
}));

/** Namen aus Welten: der Kampagne des Spielleiters und den erfundenen Welten der Tests. */
const WORLD_NAMES = [
  'Orvyndra',
  'Aalwächter',
  'Dunkelrobe',
  'Aalfischer',
  'Hohenfurt',
  'Graufels',
  'Alte Straße',
  'Anselm',
  'Mira Tannhaus',
  'Krummzahn',
  'Salzkahn',
  ...Object.values(demoCampaign().entities)
    .map((entity) => entity.name)
    .filter((name) => name.length >= 5),
];

/** Werte von placeholder= und hint= in JSX, als Zeichenkette oder in geschweiften Klammern. */
function shownHints(text: string): string[] {
  const out: string[] = [];
  const pattern = /\b(?:placeholder|hint)=(?:"([^"]*)"|\{\s*(['`"])([\s\S]*?)\2\s*\})/g;
  for (const match of text.matchAll(pattern)) out.push(match[1] ?? match[3] ?? '');
  return out;
}

describe('sichtbare Texte', () => {
  it('Platzhalter und Hinweise nennen keine Namen aus einer Welt', () => {
    const found: string[] = [];
    for (const file of FILES) {
      for (const hint of shownHints(file.text)) {
        for (const name of WORLD_NAMES) {
          if (hint.includes(name)) found.push(`${file.path}: „${hint}“ nennt ${name}`);
        }
      }
    }
    expect(found).toEqual([]);
  });

  it('sagt „Schlüssel“, nie „Key“', () => {
    const found: string[] = [];
    for (const file of FILES) {
      file.text.split('\n').forEach((line, index) => {
        const code = line.trim();
        if (code.startsWith('//') || code.startsWith('*') || code.startsWith('/*')) return;
        // Nur Texte: in Anführungszeichen oder als Text zwischen Zeichen von JSX.
        const texts = [
          ...line.matchAll(/'([^']*)'|"([^"]*)"|`([^`]*)`/g),
        ].map((m) => m[1] ?? m[2] ?? m[3] ?? '');
        if (!/[=(){};]/.test(code) || /^[^'"`]*>[^<]*$/.test(code)) texts.push(code);
        if (texts.some((text) => /(^|[\s-])Key\b/.test(text))) {
          found.push(`${file.path}:${index + 1}: ${code}`);
        }
      });
    }
    expect(found).toEqual([]);
  });
});
