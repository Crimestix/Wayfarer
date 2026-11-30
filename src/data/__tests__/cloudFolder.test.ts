import { afterEach, describe, expect, it } from 'vitest';
import { demoCampaign } from '../__fixtures__/demoWorld';
import {
  MachineMarker,
  activeMachineMarker,
  closingWithMark,
  leaveFolder,
  lookAtFolder,
  machineIdentity,
  markMachine,
  readMachineMarks,
  renameMachine,
  type ConfigPort,
  type MarkerClock,
} from '../cloudFolder';
import { CampaignDb } from '../db';
import type { AppConfig } from '../platform';
import { routeMemory } from '../../shell/resume';
import { MemoryStore } from '../store';
import { detectTestMode, endTestMode, realSnapshot, startTestMode } from '../testMode';
import {
  HEARTBEAT_MS,
  SAVED_DELAY_MS,
  machineMarkText,
  machinePath,
  openedMark,
  readMachineMark,
} from '../../domain/cloudFolder';
import { createEntity, DATA_VERSION } from '../../domain/schema';
import { isSyncedPath } from '../../domain/sync';
import { snapshotFiles } from '../../domain/testMode';
import { serializeBackup } from '../../features/einstellungen/backup';

const ID = 'ab12cd34ef56';
const OTHER = 'zz99yy88xx77';
const self = { id: ID, name: 'PC', dataVersion: DATA_VERSION };

/** Eine Uhr zum Stellen: `tick(ms)` lässt Zeit vergehen und ruft fällige Zeitgeber. */
function handClock(start = Date.parse('2026-11-29T20:14:00.000Z')) {
  let now = start;
  const timers: { at: number; every: number | null; fn: () => void; on: boolean }[] = [];
  const clock: MarkerClock = {
    now: () => new Date(now).toISOString(),
    every: (ms, fn) => {
      const timer = { at: now + ms, every: ms, fn, on: true };
      timers.push(timer);
      return () => void (timer.on = false);
    },
    after: (ms, fn) => {
      const timer = { at: now + ms, every: null, fn, on: true };
      timers.push(timer);
      return () => void (timer.on = false);
    },
  };
  const tick = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const due = timers.filter((t) => t.on && t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      now = due.at;
      if (due.every) due.at += due.every;
      else due.on = false;
      due.fn();
    }
    now = end;
  };
  return { clock, tick };
}

function configPort(initial: AppConfig = { campaignDir: 'D:/Kampagne' }) {
  let config: AppConfig = { ...initial };
  const port: ConfigPort = {
    get: async () => ({ ...config }),
    // Wie `config::merged` auf der Rust-Seite: Kennung und Name bleiben, wenn sie fehlen.
    set: async (next) => {
      config = {
        campaignDir: next.campaignDir,
        lastRoute: next.lastRoute ?? null,
        machineId: next.machineId ?? config.machineId ?? null,
        machineName:
          next.machineName === undefined || next.machineName === null
            ? (config.machineName ?? null)
            : next.machineName || null,
      };
    },
  };
  return { port, config: () => config };
}

async function setup() {
  const store = new MemoryStore();
  const db = await CampaignDb.create(store, demoCampaign());
  await db.flush();
  return { store, db };
}

afterEach(async () => {
  await detectTestMode(new MemoryStore());
});

describe('Name und Kennung dieses Rechners', () => {
  it('vergibt die Kennung einmal und behält sie, der Ordner bleibt gemerkt', async () => {
    const { port, config } = configPort({ campaignDir: 'D:/Kampagne', lastRoute: '/tisch' });
    const first = await machineIdentity(port, 'Windows', () => new Array(16).fill(7));
    expect(first).toEqual({ id: 'hhhhhhhhhhhh', name: 'PC', ownName: null });
    expect(config()).toMatchObject({ campaignDir: 'D:/Kampagne', lastRoute: '/tisch' });
    const again = await machineIdentity(port, 'Windows', () => {
      throw new Error('keine neue Kennung');
    });
    expect(again.id).toBe(first.id);
  });

  it('heißt am Mac von selbst „MacBook“ und lässt sich umbenennen', async () => {
    const { port, config } = configPort({ campaignDir: 'D:/K', machineId: ID });
    expect((await machineIdentity(port, 'Macintosh')).name).toBe('MacBook');
    expect(await renameMachine(port, '  Laptop  im Wohnzimmer ', 'Macintosh')).toBe(
      'Laptop im Wohnzimmer',
    );
    expect(config()).toMatchObject({ campaignDir: 'D:/K', machineId: ID });
    expect(await machineIdentity(port, 'Macintosh')).toMatchObject({
      name: 'Laptop im Wohnzimmer',
    });
    expect(await renameMachine(port, '', 'Macintosh')).toBe('MacBook');
    expect((await machineIdentity(port, 'Macintosh')).ownName).toBeNull();
  });

  it('verliert beim ersten Start weder Kennung noch gemerkte Adresse, wenn beides zugleich schreibt', async () => {
    let config: AppConfig = { campaignDir: 'D:/Kampagne', lastRoute: '/tisch' };
    const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
    // Langsames Lesen: Ohne Reihe läsen beide den alten Stand und der spätere schriebe den früheren weg.
    const port: ConfigPort = {
      get: async () => {
        const seen = { ...config };
        await pause();
        return seen;
      },
      // Wie `config_set`: laden, mischen, speichern – hier mit einer Pause dazwischen.
      set: async (next) => {
        const old = { ...config };
        await pause();
        config = {
          campaignDir: next.campaignDir,
          lastRoute: next.lastRoute ?? null,
          machineId: next.machineId ?? old.machineId ?? null,
          machineName: old.machineName ?? null,
        };
      },
    };
    const route = routeMemory('D:/Kampagne', port);
    const [who] = await Promise.all([
      machineIdentity(port, 'Windows', () => new Array(16).fill(7)),
      route.note('/welt'),
    ]);
    expect(config).toMatchObject({ machineId: who.id, lastRoute: '/welt' });
  });
});

describe('Das Zeichen im Ordner', () => {
  it('offen seit, Herzschlag, zuletzt gespeichert, geschlossen', async () => {
    const store = new MemoryStore();
    const { clock, tick } = handClock();
    const marker = await MachineMarker.start(store, self, clock);
    const read = () => readMachineMark(store.files.get(machinePath(ID)));
    expect(read()).toMatchObject({ openSince: '2026-11-29T20:14:00.000Z', savedAt: null });
    tick(HEARTBEAT_MS);
    await marker.settled();
    expect(read()?.heartbeat).toBe('2026-11-29T20:15:00.000Z');
    marker.noteSaved();
    marker.noteSaved();
    expect(read()?.savedAt).toBeNull();
    tick(SAVED_DELAY_MS);
    await marker.settled();
    expect(read()?.savedAt).toBe('2026-11-29T20:15:00.000Z');
    await marker.stop();
    expect(read()?.openSince).toBeNull();
    // Nach dem Schließen schlägt nichts mehr.
    const closed = store.files.get(machinePath(ID));
    tick(HEARTBEAT_MS * 3);
    await marker.settled();
    expect(store.files.get(machinePath(ID))).toBe(closed);
  });

  it('stört nie, wenn es sich nicht schreiben lässt', async () => {
    const store = new MemoryStore();
    store.write = async () => {
      throw new Error('Laufwerk weg');
    };
    const { clock, tick } = handClock();
    const marker = await MachineMarker.start(store, self, clock);
    tick(HEARTBEAT_MS);
    await expect(marker.stop()).resolves.toBeUndefined();
  });

  it('folgt dem Speichern der Datenbank', async () => {
    const { store, db } = await setup();
    const { clock, tick } = handClock();
    const unmark = markMachine(db, Promise.resolve({ id: ID, name: 'PC', ownName: null }), clock);
    await new Promise((resolve) => setTimeout(resolve, 0));
    db.put('entities', createEntity({ kind: 'place', name: 'Neuer Ort' }));
    await db.flush();
    tick(SAVED_DELAY_MS);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(readMachineMark(store.files.get(machinePath(ID)))?.savedAt).toBe(
      '2026-11-29T20:14:00.000Z',
    );
    await unmark();
    const mark = readMachineMark(store.files.get(machinePath(ID)));
    expect(mark).toMatchObject({ openSince: null, dataVersion: DATA_VERSION });
  });

  it('liegt beim Abgleich über eine Datei im eigenen Ordner der Zeichen, nie im Kampagnenordner', async () => {
    const { store, db } = await setup();
    const marks = new MemoryStore();
    const { clock } = handClock();
    const unmark = markMachine(
      db,
      Promise.resolve({ id: ID, name: 'PC', ownName: null }),
      clock,
      marks,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(readMachineMark(marks.files.get(machinePath(ID)))).toMatchObject({ name: 'PC' });
    expect(store.files.has(machinePath(ID))).toBe(false);
    await unmark();
    expect(readMachineMark(marks.files.get(machinePath(ID)))?.openSince).toBeNull();
  });
});

describe('Schließen', () => {
  it('nicht gespeichert, zurück zu Wayfarer: Das Zeichen bleibt offen und schlägt weiter', async () => {
    const { store, db } = await setup();
    const { clock, tick } = handClock();
    const unmark = markMachine(db, Promise.resolve({ id: ID, name: 'PC', ownName: null }), clock);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const read = () => readMachineMark(store.files.get(machinePath(ID)));
    const closing = closingWithMark(async () => false, unmark);
    expect(await closing()).toBe(false);
    tick(HEARTBEAT_MS);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(read()).toMatchObject({
      openSince: '2026-11-29T20:14:00.000Z',
      heartbeat: '2026-11-29T20:15:00.000Z',
    });
    // Beim nächsten Versuch ist gespeichert: jetzt „nicht mehr offen“.
    expect(await closingWithMark(async () => true, unmark)()).toBe(true);
    expect(read()?.openSince).toBeNull();
  });

  it('zurück im Fenster schlägt das Zeichen sofort', async () => {
    const store = new MemoryStore();
    const { clock, tick } = handClock();
    const marker = await MachineMarker.start(store, self, clock);
    tick(25_000);
    marker.beat();
    await marker.settled();
    expect(readMachineMark(store.files.get(machinePath(ID)))?.heartbeat).toBe(
      '2026-11-29T20:14:25.000Z',
    );
    await marker.stop();
  });
});

describe('Das Zeichen gehört nie zum Spielstand', () => {
  async function withMarks() {
    const { store, db } = await setup();
    const marker = await MachineMarker.start(store, self, handClock().clock);
    await store.write(machinePath(OTHER), '{"format":"wayfarer-rechner","id":"zz99yy88xx77"}');
    await store.write('rechner-zz99yy88xx77 (1).json', 'kaputt');
    return { store, db, marker };
  }

  it('wird nicht geladen und nie als Ladeproblem gemeldet', async () => {
    const { store } = await withMarks();
    const reopened = await CampaignDb.open(store);
    expect(reopened.problems).toEqual([]);
    // Derselbe Ordner ohne die Zeichen lädt genau denselben Stand.
    const without = new MemoryStore();
    for (const [path, text] of store.files)
      if (!path.startsWith('rechner-')) await without.write(path, text);
    expect(reopened.getSnapshot()).toEqual((await CampaignDb.open(without)).getSnapshot());
    const paths = [...store.files.keys()].filter((path) => path.startsWith('rechner-'));
    expect(paths).toHaveLength(3);
    for (const path of paths) expect(isSyncedPath(path)).toBe(false);
  });

  it('löst über die Dateiüberwachung kein Neuladen aus', async () => {
    const { store, db } = await withMarks();
    let notified = 0;
    db.subscribe(() => notified++);
    const reads: string[] = [];
    const read = store.read.bind(store);
    store.read = async (path) => {
      reads.push(path);
      return read(path);
    };
    store.externalWrite(
      machinePath(OTHER),
      '{"format":"wayfarer-rechner","id":"zz99yy88xx77","heartbeat":"x"}',
    );
    store.externalWrite('rechner-zz99yy88xx77 (2).json', 'kaputt');
    store.externalWrite(machinePath(OTHER), null);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(notified).toBe(0);
    expect(reads).toEqual([]);
    expect(db.problems).toEqual([]);
  });

  it('steht nicht in der Sicherung und nicht im Stand des Testmodus', async () => {
    const { store, db } = await withMarks();
    expect(serializeBackup(db.getSnapshot())).not.toContain('rechner');
    expect(serializeBackup(db.getSnapshot())).not.toContain(ID);
    const { manifest, parts } = snapshotFiles(db.getSnapshot(), '2026-11-29T20:00:00.000Z');
    expect([manifest, ...parts].join('')).not.toContain(ID);
    await startTestMode(db);
    expect(JSON.stringify(await realSnapshot(db))).not.toContain(ID);
    // Aus- und wieder eingesetzt: Das Zeichen bleibt liegen, wie es war.
    const before = store.files.get(machinePath(ID));
    await endTestMode(db);
    expect(store.files.get(machinePath(ID))).toBe(before);
    expect(db.problems).toEqual([]);
  });
});

describe('Die anderen Rechner im Blick (C2)', () => {
  const mac = (over: { dataVersion?: number; open?: boolean; beat?: string } = {}) =>
    machineMarkText({
      ...openedMark(
        null,
        { id: OTHER, name: 'MacBook', dataVersion: over.dataVersion ?? DATA_VERSION },
        '2026-11-29T20:10:00.000Z',
      ),
      heartbeat: over.beat ?? '2026-11-29T20:13:00.000Z',
      openSince: over.open === false ? null : '2026-11-29T20:10:00.000Z',
    });

  it('liest nur die Zeichen, keine Spielstandsdateien', async () => {
    const { store } = await setup();
    await store.write(machinePath(OTHER), mac());
    const reads: string[] = [];
    const read = store.read.bind(store);
    store.read = async (path) => {
      reads.push(path);
      return read(path);
    };
    expect((await readMachineMarks(store)).map((mark) => mark.id)).toEqual([OTHER]);
    expect(reads).toEqual([]);
  });

  it('vor dem Öffnen: ein offener anderer Rechner, aus Sicht dieses Rechners', async () => {
    const store = new MemoryStore();
    await store.write(machinePath(OTHER), mac());
    const news = await lookAtFolder(
      store,
      Promise.resolve({ id: ID, name: 'PC', ownName: null }),
      Date.parse('2026-11-29T20:14:00.000Z'),
    );
    expect(news.openElsewhere.map((mark) => mark.name)).toEqual(['MacBook']);
    expect(news.newerElsewhere).toBeNull();
  });

  it('meldet während des Arbeitens, wenn ein anderer Rechner aufmacht – und wenn er wieder geht', async () => {
    const { store, db } = await setup();
    const { clock, tick } = handClock();
    const unmark = markMachine(db, Promise.resolve({ id: ID, name: 'PC', ownName: null }), clock);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    await settle();
    const marker = activeMachineMarker()!;
    expect(marker.news().openElsewhere).toEqual([]);
    // Der MacBook öffnet: beim nächsten Herzschlag steht es da.
    await store.write(machinePath(OTHER), mac({ beat: '2026-11-29T20:14:30.000Z' }));
    tick(HEARTBEAT_MS);
    await settle();
    await settle();
    expect(marker.news().openElsewhere.map((mark) => mark.name)).toEqual(['MacBook']);
    // Er schließt: Das Zeichen verschwindet beim nächsten Blick.
    await store.write(machinePath(OTHER), mac({ open: false }));
    marker.beat();
    await settle();
    await settle();
    expect(marker.news().openElsewhere).toEqual([]);
    await unmark();
    expect(activeMachineMarker()).toBeNull();
  });
});

describe('Abgleich über eine Datei: das alte Zeichen im Kampagnenordner', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const merging = () => Object.assign(new MemoryStore(), { merges: async () => true });
  const foreign = () =>
    machineMarkText(
      openedMark(
        null,
        { id: OTHER, name: 'MacBook', dataVersion: DATA_VERSION },
        '2026-11-29T20:10:00.000Z',
      ),
    );

  it('beim Öffnen mit Verbindung verschwindet das eigene alte Zeichen, fremde bleiben', async () => {
    const { store, db } = await setup();
    await store.write(machinePath(ID), 'altes Zeichen');
    await store.write(machinePath(OTHER), foreign());
    const marks = merging();
    const { clock } = handClock();
    const unmark = markMachine(
      db,
      Promise.resolve({ id: ID, name: 'PC', ownName: null }),
      clock,
      marks,
    );
    await settle();
    await settle();
    expect(store.files.has(machinePath(ID))).toBe(false);
    expect(store.files.has(machinePath(OTHER))).toBe(true);
    expect(readMachineMark(marks.files.get(machinePath(ID)))).toMatchObject({ name: 'PC' });
    await unmark();
  });

  it('ohne Abgleich über eine Datei bleibt das Zeichen im Kampagnenordner', async () => {
    const { store, db } = await setup();
    const { clock } = handClock();
    const unmark = markMachine(db, Promise.resolve({ id: ID, name: 'PC', ownName: null }), clock);
    await settle();
    expect(store.files.has(machinePath(ID))).toBe(true);
    await unmark();
  });

  it('nach dem Einrichten zieht das Zeichen um und schlägt dort weiter', async () => {
    const root = new MemoryStore();
    await root.write(machinePath(OTHER), foreign());
    const { clock, tick } = handClock();
    const marker = await MachineMarker.start(root, self, clock);
    expect(root.files.has(machinePath(ID))).toBe(true);
    const cloud = merging();
    await marker.moveTo(cloud, root);
    expect(root.files.has(machinePath(ID))).toBe(false);
    expect(root.files.has(machinePath(OTHER))).toBe(true);
    expect(readMachineMark(cloud.files.get(machinePath(ID)))?.openSince).toBe(
      '2026-11-29T20:14:00.000Z',
    );
    expect(marker.news().merges).toBe(true);
    tick(HEARTBEAT_MS);
    marker.beat();
    await marker.settled();
    expect(root.files.has(machinePath(ID))).toBe(false);
    expect(readMachineMark(cloud.files.get(machinePath(ID)))?.heartbeat).not.toBe(
      '2026-11-29T20:14:00.000Z',
    );
    await marker.stop();
  });

  it('vor dem Öffnen sagt der Blick, dass zusammengeführt wird', async () => {
    const cloud = merging();
    const news = await lookAtFolder(cloud, Promise.resolve({ id: ID, name: 'PC', ownName: null }));
    expect(news.merges).toBe(true);
    const plain = await lookAtFolder(
      new MemoryStore(),
      Promise.resolve({ id: ID, name: 'PC', ownName: null }),
    );
    expect(plain.merges).toBe(false);
  });
});

describe('Neuere Version während des Arbeitens (C2, Nachbesserung)', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const newerMac = () =>
    machineMarkText({
      ...openedMark(
        null,
        { id: OTHER, name: 'MacBook', dataVersion: DATA_VERSION + 1 },
        '2026-11-29T20:14:10.000Z',
      ),
      savedAt: '2026-11-29T20:14:20.000Z',
    });

  it('speichert nichts mehr, sobald woanders mit einer neueren Version gearbeitet wurde', async () => {
    const { store, db } = await setup();
    const { clock, tick } = handClock();
    const unmark = markMachine(db, Promise.resolve({ id: ID, name: 'PC', ownName: null }), clock);
    await settle();
    // Der PC (neuere Version) öffnet „trotzdem“ und speichert mit neuen Feldern.
    await store.write(machinePath(OTHER), newerMac());
    tick(HEARTBEAT_MS);
    await settle();
    await settle();
    expect(db.savingHeld()).toContain('neueren Wayfarer-Version');
    // Was hier danach geändert wird, bleibt im Arbeitsspeicher und landet nie auf der Platte.
    const before = new Map(store.files);
    const person = createEntity({ kind: 'person', name: 'Erfundene Wirtin' });
    db.put('entities', person);
    await db.flush();
    expect(store.files.has(`entities/${person.id}.json`)).toBe(false);
    expect(db.hasUnsavedChanges()).toBe(true);
    expect(db.getStatus()).toBe('error');
    expect(db.getLastError()).toMatch(/^Nicht gespeichert: Auf dem MacBook/);
    for (const [path, content] of before)
      if (!path.startsWith('rechner-')) expect(store.files.get(path)).toBe(content);
    // Beim Schließen fragt Wayfarer nach (nicht gespeichert) – das Zeichen bleibt offen.
    const close = closingWithMark(async () => {
      await db.flush();
      return !db.hasUnsavedChanges();
    }, unmark);
    expect(await close()).toBe(false);
    await unmark();
  });

  it('gibt die Datenbank frei, speichert sie alles Wartende', async () => {
    const { store, db } = await setup();
    db.holdSaving('Nicht gespeichert: angehalten.');
    const person = createEntity({ kind: 'person', name: 'Erfundener Fährmann' });
    db.put('entities', person);
    await db.flush();
    expect(store.files.has(`entities/${person.id}.json`)).toBe(false);
    db.holdSaving(null);
    await db.flush();
    expect(store.files.has(`entities/${person.id}.json`)).toBe(true);
    expect(db.getStatus()).toBe('saved');
  });
});

describe('Ordner verlassen (C2, Nachbesserung)', () => {
  it('meldet sich vor dem Wechsel gleich ab – kein falsches „noch offen“ im alten Ordner', async () => {
    const { store, db } = await setup();
    const { clock } = handClock();
    const unmark = markMachine(db, Promise.resolve({ id: ID, name: 'PC', ownName: null }), clock);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(readMachineMark(store.files.get(machinePath(ID)))?.openSince).toBeTruthy();
    await leaveFolder();
    expect(activeMachineMarker()).toBeNull();
    expect(readMachineMark(store.files.get(machinePath(ID)))?.openSince).toBeNull();
    // Das spätere Aufräumen beim Neuladen stört nicht.
    await unmark();
    await leaveFolder();
    expect(readMachineMark(store.files.get(machinePath(ID)))?.openSince).toBeNull();
  });
});
