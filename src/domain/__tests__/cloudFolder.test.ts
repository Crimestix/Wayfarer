import { describe, expect, it } from 'vitest';
import {
  MACHINE_FORMAT,
  beatMark,
  cleanMachineName,
  closedMark,
  defaultMachineName,
  isMachineFile,
  machineIdOfPath,
  machineMarkText,
  machineNameOf,
  machinePath,
  newMachineId,
  openedMark,
  readMachineMark,
  renamedMark,
  savedMark,
} from '../cloudFolder';
import { isSyncedPath } from '../sync';
import { idOfPath } from '../sync';

const self = { id: 'ab12cd34ef56', name: 'PC', dataVersion: 51 };

describe('Zeichen je Rechner: Dateien', () => {
  it('liegt oben im Ordner und gehört nie zum Abgleich', () => {
    const path = machinePath(self.id);
    expect(path).toBe('rechner-ab12cd34ef56.json');
    expect(isMachineFile(path)).toBe(true);
    expect(isSyncedPath(path)).toBe(false);
    expect(idOfPath(path)).toBeNull();
    expect(machineIdOfPath(path)).toBe(self.id);
  });

  it('erkennt auch Kopien des Cloud-Laufwerks, aber nichts im Spielstand', () => {
    for (const yes of ['rechner-ab12cd34ef56 (1).json', 'Rechner-AB12.JSON', 'rechner-x.json']) {
      expect(isMachineFile(yes), yes).toBe(true);
      expect(isSyncedPath(yes), yes).toBe(false);
    }
    expect(machineIdOfPath('rechner-ab12cd34ef56 (1).json')).toBeNull();
    for (const no of [
      'campaign.json',
      'state.json',
      'entities/rechner-ab12cd34ef56.json',
      'testmodus.json',
      'rechner.json',
      'rechner-ab12.txt',
    ])
      expect(isMachineFile(no), no).toBe(false);
  });

  it('nimmt keine ungültige Kennung an', () => {
    expect(() => machinePath('../x')).toThrow();
    expect(() => machinePath('AB12CD34')).toThrow();
  });

  it('vergibt eine Kennung aus Zufallsbytes', () => {
    const id = newMachineId(Array.from({ length: 16 }, (_, i) => i * 17));
    expect(id).toMatch(/^[a-z0-9]{12}$/);
    expect(newMachineId(Array.from({ length: 16 }, (_, i) => i * 17))).toBe(id);
    expect(() => newMachineId([1, 2, 3])).toThrow();
  });
});

describe('Zeichen je Rechner: Name', () => {
  it('heißt am Mac „MacBook“, sonst „PC“', () => {
    expect(defaultMachineName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) MacIntel')).toBe(
      'MacBook',
    );
    expect(defaultMachineName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Win32')).toBe('PC');
    expect(defaultMachineName('')).toBe('PC');
  });

  it('nimmt den eigenen Namen, sauber – leer heißt Vorgabe', () => {
    expect(cleanMachineName('  Mein   Laptop \n')).toBe('Mein Laptop');
    expect(cleanMachineName('   ')).toBeNull();
    expect(cleanMachineName(null)).toBeNull();
    expect(cleanMachineName('x'.repeat(90))).toHaveLength(40);
    expect(machineNameOf('Arbeitszimmer', 'Macintosh')).toBe('Arbeitszimmer');
    expect(machineNameOf('', 'Macintosh')).toBe('MacBook');
  });
});

describe('Zeichen je Rechner: Inhalt', () => {
  it('öffnen, schlagen, speichern, schließen', () => {
    const opened = openedMark(null, self, '2026-11-29T20:14:00.000Z');
    expect(opened).toMatchObject({
      format: MACHINE_FORMAT,
      id: self.id,
      name: 'PC',
      dataVersion: 51,
      openSince: '2026-11-29T20:14:00.000Z',
      savedAt: null,
    });
    const beat = beatMark(opened, '2026-11-29T20:15:00.000Z');
    expect(beat.heartbeat).toBe('2026-11-29T20:15:00.000Z');
    expect(beat.openSince).toBe(opened.openSince);
    const saved = savedMark(beat, '2026-11-29T20:15:30.000Z');
    expect(saved.savedAt).toBe('2026-11-29T20:15:30.000Z');
    const closed = closedMark(saved, '2026-11-29T23:14:00.000Z');
    expect(closed.openSince).toBeNull();
    expect(closed.savedAt).toBe(saved.savedAt);
    // Beim nächsten Öffnen bleibt „zuletzt gespeichert“ stehen.
    const again = openedMark(closed, self, '2026-11-30T09:00:00.000Z');
    expect(again.savedAt).toBe(saved.savedAt);
    expect(renamedMark(again, 'Laptop').name).toBe('Laptop');
  });

  it('liest, was es schreibt – Kaputtes und Fremdes ist kein Zeichen', () => {
    const mark = savedMark(
      openedMark(null, self, '2026-11-29T20:14:00.000Z'),
      '2026-11-29T20:20:00.000Z',
    );
    const text = machineMarkText(mark);
    expect(readMachineMark(text)).toEqual(mark);
    expect(machineMarkText(readMachineMark(text)!)).toBe(text);
    expect(readMachineMark(null)).toBeNull();
    expect(readMachineMark('kaputt')).toBeNull();
    expect(readMachineMark('{"format":"etwas anderes","id":"ab12cd34ef56"}')).toBeNull();
    expect(readMachineMark(`{"format":"${MACHINE_FORMAT}","id":"../x"}`)).toBeNull();
    expect(
      readMachineMark(
        `{"format":"${MACHINE_FORMAT}","id":"ab12cd34ef56","savedAt":"gestern","neu":1}`,
      ),
    ).toMatchObject({ savedAt: null, dataVersion: 0, name: 'Rechner' });
  });
});
