import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { forgetBoards, keepOnBoard, keptOnBoard, type BoardView } from './board';
import { closeSheet, openSheet, sheetStack } from './sideSheet';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('Ein Brett behält, was man sah (Vision 5.3)', () => {
  it('Brett verschieben, Blatt öffnen und schließen – der Ausschnitt ist gleich', () => {
    forgetBoards();
    const moved: BoardView = { x: -340, y: 120, k: 0.8 };
    keepOnBoard('fadenbrett:view', moved);
    keepOnBoard('fadenbrett:selected', 'node:mira');
    openSheet('mira');
    expect(sheetStack()).toEqual(['mira']);
    closeSheet();
    expect(keptOnBoard<BoardView>('fadenbrett:view')).toEqual(moved);
    expect(keptOnBoard<string>('fadenbrett:selected')).toBe('node:mira');
    // Je Brett für sich: Das Wegenetz kennt den Ausschnitt des Fadenbretts nicht.
    expect(keptOnBoard('wegenetz:view')).toBeUndefined();
  });

  it('das Fadenbrett merkt sich Ausschnitt, Auswahl und Rahmenansicht', () => {
    const board = source('../features/faeden/index.tsx');
    // Die Seite merkt unter `fadenbrett`, die Bühne des Spieltischs getrennt davon.
    expect(board).toMatch(/const keep = stage \? 'tisch:buehne:brett' : BOARD_KEEP;/);
    expect(board).toMatch(/useBoard\(frame, undefined, keep\)/);
    for (const part of ['selected', 'picked', 'area', 'look'])
      expect(board).toContain(`\`\${keep}:${part}\``);
    // Zurück auf dem Brett zeigt es nicht von selbst wieder alles.
    expect(board).toMatch(/if \(wall\.restored\) return;/);
  });

  it('Spieltisch und Kurzblick führen nicht mehr auf die Seite des Ortes', () => {
    for (const file of ['../features/tisch/PlacePanel.tsx', '../features/tisch/PeekPanel.tsx']) {
      const text = source(file);
      expect(text).not.toMatch(/<Link href=\{entityHref\(place\)\}/);
      expect(text).not.toMatch(/href=\{entityHref\(place\)\}/);
    }
    expect(source('../features/tisch/PeekPanel.tsx')).toMatch(
      /openSheet\(entity\.id, \{ full: true \}\)/,
    );
  });
});
