import { describe, expect, it } from 'vitest';
import {
  CORE_COPY_MESSAGE,
  DISCARD_FOLDER,
  conflictOriginal,
  copyAge,
  copyDifferences,
  copySign,
  copyTarget,
  coreCopyOf,
  discardPath,
  isConflictProblem,
  isCopyFile,
  parsedCopy,
} from '../conflictCopy';
import { isSyncedPath } from '../sync';
import { createEntity } from '../schema';

describe('Konfliktkopien am Namen erkennen', () => {
  it('kennt die üblichen Muster der Cloud-Laufwerke', () => {
    const cases: Array<[string, string]> = [
      ['entities/abc (1).json', 'entities/abc.json'],
      ['entities/abc(2).json', 'entities/abc.json'],
      ['entities/abc (1) (1).json', 'entities/abc.json'],
      ['entities/abc (Konfliktkopie von PC 2026-11-29).json', 'entities/abc.json'],
      ['entities/abc (conflicted copy).json', 'entities/abc.json'],
      ['entities/abc - Kopie.json', 'entities/abc.json'],
      ['entities/abc - Copy (2).json', 'entities/abc.json'],
      ['entities/abc Kopie.json', 'entities/abc.json'],
      ['entities/abc copy 2.json', 'entities/abc.json'],
      ['entities/abc 2.json', 'entities/abc.json'],
      ['entities/abc-conflict-PC.json', 'entities/abc.json'],
      ['state (1).json', 'state.json'],
      ['campaign - Kopie.json', 'campaign.json'],
    ];
    for (const [copy, original] of cases) expect(conflictOriginal(copy)).toBe(original);
  });

  it('lässt gewöhnliche Dateien, Zeichen der Rechner und Verworfenes in Ruhe', () => {
    for (const path of [
      'entities/abc.json',
      'entities/a-b_c.json',
      'state.json',
      'rechner-ab12cd34ef56 (1).json',
      `${DISCARD_FOLDER}/entities/abc (1).json`,
      'entities/abc (1).txt',
    ])
      expect(conflictOriginal(path)).toBeNull();
  });

  it('meldet Kopien von Kampagne und Spielstand nur oben im Ordner', () => {
    expect(coreCopyOf('state (1).json')).toBe('state.json');
    expect(coreCopyOf('campaign 2.json')).toBe('campaign.json');
    expect(coreCopyOf('entities/state (1).json')).toBeNull();
    expect(coreCopyOf('testmodus (1).json')).toBeNull();
    expect(isConflictProblem({ path: 'state (1).json', message: CORE_COPY_MESSAGE })).toBe(true);
  });

  it('nimmt bei Sammlungen die Kennung im Inhalt – auch für Namen von OneDrive', () => {
    const doc = { id: 'abc', kind: 'person', name: 'Brann' };
    expect(copyTarget('entities/abc-DESKTOP-4F2K.json', JSON.stringify(doc))).toEqual({
      original: 'entities/abc.json',
      kind: 'entities',
      id: 'abc',
    });
    // Halb angekommen: dann zählt der Name.
    expect(copyTarget('entities/abc (1).json', '{"id":')).toEqual({
      original: 'entities/abc.json',
      kind: 'entities',
      id: 'abc',
    });
    expect(copyTarget('fremd/abc (1).json', '{}')).toBeNull();
    expect(copyTarget('state (1).json', '{}')).toMatchObject({
      original: 'state.json',
      kind: 'state',
    });
  });

  it('legt Verworfenes außerhalb des Abgleichs und nie über eine vorhandene Datei', () => {
    expect(discardPath('entities/abc (1).json')).toBe(`${DISCARD_FOLDER}/entities/abc (1).json`);
    expect(discardPath('entities/abc (1).json', 3)).toBe(
      `${DISCARD_FOLDER}/entities/abc (1) 3.json`,
    );
    expect(isSyncedPath(discardPath('state (1).json'))).toBe(false);
  });
});

describe('Kopie und geltende Fassung vergleichen', () => {
  const now = createEntity({ kind: 'person', name: 'Brann' });

  it('zeigt benannte Angaben einzeln und den Rest zusammen', () => {
    const copy = { ...now, name: 'Brann der Schmied', notes: 'neu', rev: 9, foo: 1, bar: 2 };
    const rows = copyDifferences(now, copy);
    expect(rows.find((r) => r.label === 'Name')).toEqual({
      label: 'Name',
      now: 'Brann',
      copy: 'Brann der Schmied',
    });
    expect(rows.find((r) => r.label === 'Notizen')?.copy).toBe('neu');
    expect(rows.at(-1)?.label).toBe('2 weitere Angaben');
    // Buchhaltung (rev, updated) zählt nicht.
    expect(copyDifferences(now, { ...now, rev: 5, updated: '2030-01-01T00:00:00Z' })).toEqual([]);
  });

  it('sagt, ob die Kopie gleich, jünger oder älter ist', () => {
    expect(copyAge(now, { ...now, rev: 3 })).toBe('same');
    const later = { ...now, name: 'X', updated: '2099-01-01T00:00:00.000Z' };
    expect(copyAge(now, later)).toBe('newer');
    expect(copyAge(later, now)).toBe('older');
    expect(copyAge(now, { ...now, name: 'X', updated: '' })).toBe('unknown');
  });

  it('übernimmt nur, was in Form ist und die Kennung der geltenden Fassung trägt', () => {
    const target = copyTarget('entities/x (1).json', JSON.stringify(now))!;
    expect(parsedCopy(target, JSON.stringify(now))).toMatchObject({ id: now.id });
    expect(parsedCopy(target, '{"id":')).toBeNull();
    expect(parsedCopy({ ...target, id: 'anders' }, JSON.stringify(now))).toBeNull();
  });

  it('hat ein ruhiges Zeichen nur, solange es Kopien gibt', () => {
    expect(copySign(0)).toBeNull();
    expect(copySign(1)?.label).toBe('Eine Konfliktkopie');
    expect(copySign(3)?.label).toBe('3 Konfliktkopien');
  });
});

describe('Kopie oder echte Datei', () => {
  it('nennt nur Kopien Kopien – nie eine beschädigte Datei mit Bindestrichen in der Kennung', () => {
    expect(isCopyFile('entities/abc (1).json', null)).toBe(true);
    expect(isCopyFile('state (1).json', null)).toBe(true);
    expect(isCopyFile('entities/abc-PC.json', JSON.stringify({ id: 'abc' }))).toBe(true);
    for (const path of [
      'relations/lk-a1b2-ally-c3d4.json',
      'entities/lk-0f3a9c2e-7b1d-4e5f-9a8b-1c2d3e4f5a6b.json',
      'entities/abc.json',
    ]) {
      const id = path.slice(path.indexOf('/') + 1, -5);
      expect(isCopyFile(path, '{"id":')).toBe(false);
      expect(isCopyFile(path, null)).toBe(false);
      expect(isCopyFile(path, JSON.stringify({ id }))).toBe(false);
      expect(isConflictProblem({ path, message: 'Unexpected end of JSON input' })).toBe(false);
    }
    expect(isCopyFile(`${DISCARD_FOLDER}/entities/abc (1).json`, null)).toBe(false);
  });
});
