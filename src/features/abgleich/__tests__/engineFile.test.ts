/**
 * Bote Datei (Plan `docs/ABGLEICH-EINE-DATEI.md`, A1): zwei „Rechner“ und ein Cloud-Ordner im
 * Speicher – derselbe Ablauf wie mit GitHub, nur liegt dort eine Datei. Die Welt ist erfunden.
 */
import { describe, expect, it } from 'vitest';
import { demoCampaign } from '../../../data/__fixtures__/demoWorld';
import type { SyncLink } from '../../../data/platform';
import {
  COPY_NO_BASE_TEXT,
  COPY_WAIT_TEXT,
  FILE_TIMING,
  lineageAfter,
} from '../../../domain/cloudFile';
import { DATA_VERSION, type Entity } from '../../../domain/schema';
import { isSyncedPath } from '../../../domain/sync';
import { fetchIntoEmptyFolder } from '../engine';
import { FakeCloud, type FakePackage } from '../fake';
import { FakeRepo, machine, settle, until, type Machine } from './fake';

const FILE = '/Cloud/Wayfarer-Cloud/Nebelmark.wayfarer';
const FILE_ID = '0123456789abcdef0123456789abcdef';

const fileLink = (device: string, machineId: string): SyncLink => ({
  owner: '',
  repo: '',
  branch: '',
  device,
  root: `/${device}`,
  kind: 'datei',
  file: FILE,
  fileId: FILE_ID,
  machine: machineId,
});

const synced = (m: Machine) =>
  new Map([...m.store.files].filter(([p]) => isSyncedPath(p)).sort(([a], [b]) => (a < b ? -1 : 1)));

const inCloud = (cloud: FakeCloud) =>
  new Map([...(cloud.files.get(FILE)?.texts ?? [])].sort(([a], [b]) => (a < b ? -1 : 1)));

const people = (m: Machine) =>
  Object.values(m.db.getSnapshot().entities)
    .filter((e: Entity) => e.kind === 'person')
    .sort((a, b) => (a.id < b.id ? -1 : 1));

async function onMachine(cloud: FakeCloud, name: string, id: string, seeded: boolean) {
  const m = await machine(new FakeRepo(), name, seeded ? demoCampaign() : undefined);
  m.port.cloud = cloud;
  m.link = fileLink(name, id);
  return m;
}

async function twoMachines() {
  const cloud = new FakeCloud();
  const pc = await onMachine(cloud, 'PC', 'pc0000000001', true);
  await pc.engine.firstSync('upload', pc.link);
  const mac = await onMachine(cloud, 'MacBook', 'mac000000001', false);
  await fetchIntoEmptyFolder(mac.port, '/MacBook', mac.link);
  await mac.restart();
  return { cloud, pc, mac };
}

describe('Bote Datei: Alltag', () => {
  it('der erste Rechner legt die Datei an, der zweite holt sie in einen leeren Ordner', async () => {
    const { cloud, pc, mac } = await twoMachines();
    expect(synced(mac)).toEqual(synced(pc));
    expect(inCloud(cloud)).toEqual(synced(pc));
    const head = cloud.files.get(FILE)!.head;
    expect(head).toMatchObject({
      fileId: FILE_ID,
      machine: { id: 'pc0000000001', name: 'PC' },
      dataVersion: DATA_VERSION,
      basedOn: null,
    });
    expect(mac.port.verbindung).toMatchObject({ kind: 'datei', device: 'MacBook' });
    // Ohne Schlüssel: Der Bote Datei fragt den Schlüsselbund nie.
    expect((await mac.port.state('/MacBook', DATA_VERSION)).key).toBe('yes');
    await mac.engine.syncNow();
    expect(mac.engine.view.get().phase).toBe('synced');
    // Der gemeinsame Stand liegt auch als Inhalte vor (Basis).
    expect(mac.port.basis.size).toBe(synced(mac).size);
  });

  it('der eine schreibt, der andere holt', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const id = people(pc)[0]!.id;
    pc.db.patch('entities', id, { tagline: 'vom PC' });
    await pc.engine.syncNow();
    expect(cloud.files.get(FILE)!.head.machine.name).toBe('PC');
    await mac.engine.syncNow();
    expect(mac.db.getSnapshot().entities[id]!.tagline).toBe('vom PC');
    expect(mac.engine.view.get().last).toMatchObject({ from: 'PC', down: { changed: 1 } });
    expect(synced(mac)).toEqual(synced(pc));
  });

  it('beide ändern: verschiedene Angaben werden zusammengeführt (über die Basis)', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const id = people(pc)[0]!.id;
    pc.db.patch('entities', id, { tagline: 'vom PC' });
    mac.db.patch('entities', id, { notes: 'Notiz vom Mac' });
    await pc.engine.syncNow();
    await mac.engine.syncNow();
    await pc.engine.syncNow();
    for (const m of [pc, mac])
      expect(m.db.getSnapshot().entities[id]).toMatchObject({
        tagline: 'vom PC',
        notes: 'Notiz vom Mac',
      });
    expect(synced(pc)).toEqual(synced(mac));
    expect(inCloud(cloud)).toEqual(synced(pc));
  });

  it('dieselbe Angabe: nur dieser Eintrag wartet', async () => {
    const { pc, mac } = await twoMachines();
    const [a, b] = people(pc);
    pc.db.patch('entities', a!.id, { name: 'Brann vom PC' });
    pc.db.patch('entities', b!.id, { tagline: 'auch vom PC' });
    await pc.engine.syncNow();
    mac.db.patch('entities', a!.id, { name: 'Brann vom Mac' });
    await mac.engine.syncNow();
    const view = mac.engine.view.get();
    expect(view.phase).toBe('needsYou');
    expect(view.conflicts).toMatchObject([{ path: `entities/${a!.id}.json`, kind: 'fields' }]);
    expect(mac.db.getSnapshot().entities[b!.id]!.tagline).toBe('auch vom PC');
    expect(mac.db.getSnapshot().entities[a!.id]!.name).toBe('Brann vom Mac');
  });

  it('Wettlauf beim Schreiben: von vorn, nichts geht verloren', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const [a, b] = people(pc);
    pc.db.patch('entities', a!.id, { tagline: 'vom PC' });
    // Unmittelbar bevor der PC schreibt, schreibt der Mac.
    mac.db.patch('entities', b!.id, { tagline: 'vom Mac' });
    cloud.beforeWrite = () => {
      cloud.beforeWrite = null;
      void mac.engine.syncNow();
    };
    await pc.engine.syncNow();
    await until(() => mac.engine.view.get().phase === 'synced');
    await pc.engine.syncNow();
    await mac.engine.syncNow();
    for (const m of [pc, mac]) {
      expect(m.db.getSnapshot().entities[a!.id]!.tagline).toBe('vom PC');
      expect(m.db.getSnapshot().entities[b!.id]!.tagline).toBe('vom Mac');
    }
    expect(inCloud(cloud)).toEqual(synced(pc));
  });
});

describe('Bote Datei: Sperren', () => {
  it('neuere Datenversion dort: nichts holen, nichts schreiben', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const id = people(pc)[0]!.id;
    const path = `entities/${id}.json`;
    const before = pc.store.files.get(path);
    cloud.writeAs(
      FILE,
      { id: 'mac000000001', name: 'MacBook' },
      { [path]: '{"neu":true}\n' },
      { dataVersion: DATA_VERSION + 1 },
    );
    const stand = cloud.files.get(FILE)!.head.stand;
    pc.db.patch('entities', people(pc)[1]!.id, { tagline: 'hier geändert' });
    await pc.engine.syncNow();
    expect(pc.engine.view.get()).toMatchObject({ phase: 'needsYou', needs: { why: 'version' } });
    expect(pc.store.files.get(path)).toBe(before);
    expect(cloud.files.get(FILE)!.head.stand).toBe(stand);
    void mac;
  });

  it('eine andere Kampagne gleichen Namens wird nie gelesen oder überschrieben', async () => {
    const { cloud, pc } = await twoMachines();
    cloud.writeAs(FILE, { id: 'fremd0000001', name: 'Laptop' }, {}, { fileId: 'f'.repeat(32) });
    const stand = cloud.files.get(FILE)!.head.stand;
    pc.db.patch('entities', people(pc)[0]!.id, { tagline: 'x' });
    await pc.engine.syncNow();
    expect(pc.engine.view.get().needs?.why).toBe('foreign');
    expect(cloud.files.get(FILE)!.head.stand).toBe(stand);
  });

  it('Cloud-Ordner nicht erreichbar: „offline“, nie „geleert“', async () => {
    const { cloud, pc } = await twoMachines();
    cloud.reachable = false;
    pc.db.patch('entities', people(pc)[0]!.id, { tagline: 'x' });
    await pc.engine.syncNow();
    expect(pc.engine.view.get().phase).toBe('offline');
    cloud.reachable = true;
    await pc.engine.syncNow();
    expect(pc.engine.view.get().phase).toBe('synced');
    expect(inCloud(cloud)).toEqual(synced(pc));
  });
});

describe('Bote Datei: Takt', () => {
  it('schreibt 25 s nach der letzten Änderung und sieht alle 45 s erst nur nach', async () => {
    const { cloud, pc, mac } = await twoMachines();
    pc.engine.start();
    mac.engine.start();
    await until(() => pc.engine.view.get().phase === 'synced');
    await until(() => mac.engine.view.get().phase === 'synced');
    await settle();
    const stand = cloud.files.get(FILE)!.head.stand;
    // Nichts geändert: Der Takt sieht nur nach (Größe und Änderungszeit), liest nichts.
    const scans = mac.port.calls.filter((c) => c === 'scan').length;
    await mac.timers.advance(FILE_TIMING.every);
    expect(mac.port.calls.filter((c) => c === 'scan').length).toBe(scans);
    expect(mac.port.calls.at(-1)).toBe('peek');
    // Der PC ändert: Nach 25 s steht es in der Datei.
    const id = people(pc)[0]!.id;
    pc.db.patch('entities', id, { tagline: 'vom PC' });
    await until(() => pc.db.getStatus() === 'saved');
    await pc.timers.advance(FILE_TIMING.quiet - 1000);
    expect(cloud.files.get(FILE)!.head.stand).toBe(stand);
    await pc.timers.advance(1000);
    await until(() => cloud.files.get(FILE)!.head.stand !== stand);
    expect(cloud.files.get(FILE)!.head.stand).not.toBe(stand);
    // Der Mac sieht beim nächsten Takt, dass sich die Datei geändert hat, und holt.
    await mac.timers.advance(FILE_TIMING.every);
    await until(() => mac.db.getSnapshot().entities[id]?.tagline === 'vom PC');
    expect(mac.db.getSnapshot().entities[id]!.tagline).toBe('vom PC');
    // Bilder werden nach einem Lauf gespiegelt (höchstens alle paar Minuten).
    expect(mac.port.mirrored).toBeGreaterThan(0);
    pc.engine.stop();
    mac.engine.stop();
  });
});

describe('Bote Datei: Verzögerung des Cloud-Dienstes', () => {
  /** Der Mac ist ohne Netz: Er sieht nur seine eigene Kopie des Cloud-Ordners. */
  function offline(cloud: FakeCloud, m: Machine) {
    const own = new FakeCloud();
    own.put(FILE, cloud.files.get(FILE)!);
    m.port.cloud = own;
    return own;
  }

  it('beide schrieben auf denselben Stand, der Dienst behält den Mac: nichts geht verloren', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const [a, b] = people(pc);
    const macCloud = offline(cloud, mac);
    pc.db.patch('entities', a!.id, { tagline: 'vom PC' });
    await pc.engine.syncNow();
    pc.db.patch('entities', b!.id, { tagline: 'auch vom PC' });
    await pc.engine.syncNow();
    mac.db.patch('entities', a!.id, { notes: 'Notiz vom Mac' });
    await mac.engine.syncNow();
    // Wieder Netz: Der Dienst behält die Fassung des Macs (sie baut auf dem alten Stand auf).
    cloud.put(FILE, macCloud.files.get(FILE)!);
    mac.port.cloud = cloud;
    await pc.engine.syncNow();
    await mac.engine.syncNow();
    for (const m of [pc, mac]) {
      expect(m.db.getSnapshot().entities[a!.id]).toMatchObject({
        tagline: 'vom PC',
        notes: 'Notiz vom Mac',
      });
      expect(m.db.getSnapshot().entities[b!.id]!.tagline).toBe('auch vom PC');
      expect(m.engine.view.get().phase).toBe('synced');
    }
    expect(synced(pc)).toEqual(synced(mac));
    expect(inCloud(cloud)).toEqual(synced(pc));
  });

  it('der Dienst behält den PC: Der Spielabend des Macs geht nicht verloren', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const [a, b] = people(pc);
    offline(cloud, mac);
    pc.db.patch('entities', a!.id, { tagline: 'vom PC' });
    await pc.engine.syncNow();
    mac.db.patch('entities', b!.id, { tagline: 'am Tisch' });
    await mac.engine.syncNow();
    mac.port.cloud = cloud;
    await mac.engine.syncNow();
    await pc.engine.syncNow();
    for (const m of [pc, mac]) {
      expect(m.db.getSnapshot().entities[a!.id]!.tagline).toBe('vom PC');
      expect(m.db.getSnapshot().entities[b!.id]!.tagline).toBe('am Tisch');
    }
    expect(synced(pc)).toEqual(synced(mac));
  });

  it('dieselbe Angabe auf beiden Seiten: nur dieser Eintrag wartet', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const [a, b] = people(pc);
    const macCloud = offline(cloud, mac);
    pc.db.patch('entities', a!.id, { name: 'Brann vom PC' });
    pc.db.patch('entities', b!.id, { tagline: 'vom PC' });
    await pc.engine.syncNow();
    mac.db.patch('entities', a!.id, { name: 'Brann vom Mac' });
    await mac.engine.syncNow();
    cloud.put(FILE, macCloud.files.get(FILE)!);
    mac.port.cloud = cloud;
    await pc.engine.syncNow();
    const view = pc.engine.view.get();
    expect(view.phase).toBe('needsYou');
    expect(view.conflicts).toMatchObject([{ path: `entities/${a!.id}.json`, kind: 'fields' }]);
    expect(pc.db.getSnapshot().entities[a!.id]!.name).toBe('Brann vom PC');
    expect(pc.db.getSnapshot().entities[b!.id]!.tagline).toBe('vom PC');
    // Auch nach einem weiteren Lauf bleibt der Widerspruch – nie still geholt.
    await pc.engine.syncNow();
    expect(pc.db.getSnapshot().entities[a!.id]!.name).toBe('Brann vom PC');
    expect(pc.engine.view.get().conflicts).toHaveLength(1);
  });

  it('Absturz nach dem Schreiben der Datei: der nächste Lauf zieht nach, nichts geht verloren', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const id = people(pc)[0]!.id;
    pc.db.patch('entities', id, { tagline: 'vom PC' });
    pc.port.crashAt('pushFile:afterWrite');
    await pc.engine.syncNow();
    expect(cloud.text(FILE, `entities/${id}.json`)).toContain('vom PC');
    await pc.engine.syncNow();
    expect(pc.engine.view.get().phase).toBe('synced');
    expect(pc.db.getSnapshot().entities[id]!.tagline).toBe('vom PC');
    await mac.engine.syncNow();
    expect(mac.db.getSnapshot().entities[id]!.tagline).toBe('vom PC');
    expect(inCloud(cloud)).toEqual(synced(pc));
  });

  it('fehlt die Basis, wartet nur der Eintrag, der sie bräuchte', async () => {
    const { pc, mac } = await twoMachines();
    const [a, b] = people(pc);
    mac.db.patch('entities', a!.id, { notes: 'Notiz vom Mac' });
    mac.db.patch('entities', b!.id, { tagline: 'vom Mac' });
    await mac.engine.syncNow();
    pc.db.patch('entities', a!.id, { tagline: 'vom PC' });
    // Die Basis ging verloren (Schreibfehler, Absturz).
    pc.port.basis.clear();
    pc.port.chain = null;
    await pc.engine.syncNow();
    const view = pc.engine.view.get();
    expect(view.phase).toBe('needsYou');
    expect(view.conflicts).toMatchObject([{ path: `entities/${a!.id}.json`, kind: 'whole' }]);
    expect(pc.db.getSnapshot().entities[b!.id]!.tagline).toBe('vom Mac');
  });
});

describe('Bote Datei: Entwurf und Version', () => {
  it('mit offenem Entwurf wird nichts übernommen, danach gleich', async () => {
    const { pc, mac } = await twoMachines();
    const id = people(pc)[0]!.id;
    pc.db.patch('entities', id, { tagline: 'vom PC' });
    await pc.engine.syncNow();
    mac.drafts.set(1);
    await mac.engine.syncNow();
    expect(mac.db.getSnapshot().entities[id]!.tagline).not.toBe('vom PC');
    expect(mac.engine.view.get().due).toBe(true);
    mac.drafts.set(0);
    await until(() => mac.db.getSnapshot().entities[id]?.tagline === 'vom PC');
    expect(mac.db.getSnapshot().entities[id]!.tagline).toBe('vom PC');
  });

  it('Holen in einen leeren Ordner: nie von einer neueren Version', async () => {
    const cloud = new FakeCloud();
    const pc = await onMachine(cloud, 'PC', 'pc0000000001', true);
    await pc.engine.firstSync('upload', pc.link);
    cloud.writeAs(FILE, { id: 'pc0000000001', name: 'PC' }, {}, { dataVersion: DATA_VERSION + 1 });
    const mac = await onMachine(cloud, 'MacBook', 'mac000000001', false);
    await expect(fetchIntoEmptyFolder(mac.port, '/MacBook', mac.link)).rejects.toMatchObject({
      kind: 'input',
    });
    expect([...mac.store.files.keys()].filter(isSyncedPath)).toEqual([]);
    expect(mac.port.note).toBeNull();
  });

  it('ein älteres Programm merkt sich, dass es hier gespeichert hat', async () => {
    const { cloud, pc } = await twoMachines();
    cloud.writeAs(
      FILE,
      { id: 'mac000000001', name: 'MacBook' },
      {},
      { dataVersion: DATA_VERSION + 1 },
    );
    await pc.engine.syncNow();
    expect(pc.engine.view.get().needs?.why).toBe('version');
    expect(pc.port.stand?.olderEdits).toBe(true);
  });
});

describe('Bote Datei: zweite Fassung im Cloud-Ordner', () => {
  const COPY = '/Cloud/Wayfarer-Cloud/Nebelmark (1).wayfarer';
  const ASIDE = '/Cloud/Wayfarer-Cloud/Verworfene Kopien';

  /** Der Mac schrieb auf `old`, der Cloud-Dienst legte seine Fassung als Kopie daneben. */
  function copyOn(cloud: FakeCloud, old: FakePackage, change: Record<string, string>) {
    const texts = new Map(old.texts);
    for (const [path, text] of Object.entries(change)) texts.set(path, text);
    cloud.put(
      COPY,
      cloud.pack(texts, {
        fileId: old.head.fileId,
        campaign: old.head.campaign,
        machine: { id: 'mac000000001', name: 'MacBook' },
        dataVersion: old.head.dataVersion,
        dataShape: old.head.dataShape,
        basedOn: old.head.stand,
        lineage: lineageAfter(old.head),
      }),
    );
  }

  it('wird gemeldet, nie gelesen; Verwerfen legt sie beiseite', async () => {
    const { cloud, pc } = await twoMachines();
    const [a, b] = people(pc);
    const old = cloud.files.get(FILE)!;
    pc.db.patch('entities', a!.id, { tagline: 'vom PC' });
    await pc.engine.syncNow();
    const path = `entities/${b!.id}.json`;
    copyOn(cloud, old, { [path]: '{"aus":"der Kopie"}\n' });
    await pc.engine.syncNow();
    await settle();
    expect(pc.engine.view.get().copy).toMatchObject({
      name: 'Nebelmark (1).wayfarer',
      file: COPY,
      action: 'merge',
      count: 1,
    });
    expect(pc.store.files.get(path)).not.toContain('der Kopie');
    expect(await pc.engine.settleCopy(COPY, false)).toEqual({ done: 'aside', kept: 0 });
    expect(cloud.files.has(COPY)).toBe(false);
    expect(cloud.files.has(`${ASIDE}/Nebelmark (1).wayfarer`)).toBe(true);
    expect(pc.engine.view.get().copy).toBeNull();
  });

  /** Eine Angabe der Kopie: Person `id` mit `over` auf dem Stand `old`. */
  const changedIn = (old: FakePackage, id: string, over: Record<string, unknown>) => {
    const path = `entities/${id}.json`;
    const text = old.texts.get(path)!;
    return { [path]: JSON.stringify({ ...JSON.parse(text), ...over }, null, 2) + '\n' };
  };

  it('Einarbeiten führt sie herein; die Datei bleibt, die Kopie liegt beiseite', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const [a, b] = people(pc);
    const old = cloud.files.get(FILE)!;
    pc.db.patch('entities', a!.id, { tagline: 'vom PC' });
    await pc.engine.syncNow();
    copyOn(cloud, old, changedIn(old, b!.id, { tagline: 'aus der Kopie' }));
    const copyStand = cloud.files.get(COPY)!.head.stand;
    await pc.engine.syncNow();
    await settle();
    expect(await pc.engine.settleCopy(COPY, true)).toEqual({ done: 'merged', kept: 0 });
    expect(pc.engine.view.get().phase).toBe('synced');
    expect(pc.db.getSnapshot().entities[a!.id]!.tagline).toBe('vom PC');
    expect(pc.db.getSnapshot().entities[b!.id]!.tagline).toBe('aus der Kopie');
    // Die Datei wurde nie ersetzt: Sie trägt den Stand davor und die Kopie unter den Vorgängern.
    expect(cloud.files.has(COPY)).toBe(false);
    expect(cloud.files.has(`${ASIDE}/Nebelmark (1).wayfarer`)).toBe(true);
    expect(cloud.files.has(`${ASIDE}/Nebelmark.wayfarer`)).toBe(false);
    expect(cloud.files.get(FILE)!.head.lineage).toContain(copyStand);
    expect(inCloud(cloud)).toEqual(synced(pc));
    await mac.engine.syncNow();
    expect(mac.engine.view.get().phase).toBe('synced');
    expect(synced(mac)).toEqual(synced(pc));
  });

  it('der andere Rechner hatte den Stand davor schon gesehen: kein „Zwei Spielstände“', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const [a, b, c] = people(pc);
    const old = cloud.files.get(FILE)!;
    pc.db.patch('entities', a!.id, { tagline: 'vom PC' });
    await pc.engine.syncNow();
    // Der Mac sieht P1 (er holt nur) und ändert danach etwas, ohne schon abzugleichen.
    await mac.engine.syncNow();
    expect(mac.db.getSnapshot().entities[a!.id]!.tagline).toBe('vom PC');
    mac.db.patch('entities', c!.id, { tagline: 'vom Mac' });
    copyOn(cloud, old, changedIn(old, b!.id, { tagline: 'aus der Kopie' }));
    await pc.engine.syncNow();
    await settle();
    expect((await pc.engine.settleCopy(COPY, true)).done).toBe('merged');
    await mac.engine.syncNow();
    expect(mac.engine.view.get().phase).toBe('synced');
    expect(mac.engine.view.get().needs).toBeNull();
    await pc.engine.syncNow();
    for (const m of [pc, mac]) {
      expect(m.db.getSnapshot().entities[a!.id]!.tagline).toBe('vom PC');
      expect(m.db.getSnapshot().entities[b!.id]!.tagline).toBe('aus der Kopie');
      expect(m.db.getSnapshot().entities[c!.id]!.tagline).toBe('vom Mac');
    }
    expect(synced(mac)).toEqual(synced(pc));
  });

  it('was sich widerspricht: hier gilt, die Fassung der Kopie liegt beiseite', async () => {
    const { cloud, pc } = await twoMachines();
    const [a, b] = people(pc);
    const old = cloud.files.get(FILE)!;
    pc.db.patch('entities', a!.id, { name: 'Brann vom PC' });
    await pc.engine.syncNow();
    copyOn(cloud, old, {
      ...changedIn(old, a!.id, { name: 'Brann aus der Kopie', tagline: 'aus der Kopie' }),
      ...changedIn(old, b!.id, { tagline: 'auch aus der Kopie' }),
    });
    await pc.engine.syncNow();
    await settle();
    const runsBefore = pc.port.beiseite.size;
    expect(await pc.engine.settleCopy(COPY, true)).toEqual({ done: 'merged', kept: 1 });
    const person = pc.db.getSnapshot().entities[a!.id]!;
    expect(person.name).toBe('Brann vom PC');
    expect(person.tagline).toBe('aus der Kopie');
    expect(pc.db.getSnapshot().entities[b!.id]!.tagline).toBe('auch aus der Kopie');
    const aside = [...pc.port.beiseite.values()].slice(runsBefore).flatMap((r) => r.entries);
    expect(aside).toContainEqual(
      expect.objectContaining({ side: 'dort', path: `entities/${a!.id}.json` }),
    );
    expect(inCloud(cloud)).toEqual(synced(pc));
  });

  it('mit offenem Entwurf: nichts geschieht, die Kopie bleibt liegen', async () => {
    const { cloud, pc } = await twoMachines();
    const [, b] = people(pc);
    const old = cloud.files.get(FILE)!;
    copyOn(cloud, old, changedIn(old, b!.id, { tagline: 'aus der Kopie' }));
    pc.drafts.set(1);
    await expect(pc.engine.settleCopy(COPY, true)).rejects.toThrow(COPY_WAIT_TEXT);
    expect(cloud.files.has(COPY)).toBe(true);
    expect(pc.db.getSnapshot().entities[b!.id]!.tagline).not.toBe('aus der Kopie');
  });

  it('kommt noch etwas vom anderen Rechner herein, steht es noch an: nichts wird eingearbeitet', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const [a, b] = people(pc);
    const old = cloud.files.get(FILE)!;
    copyOn(cloud, old, changedIn(old, b!.id, { tagline: 'aus der Kopie' }));
    mac.db.patch('entities', a!.id, { tagline: 'vom Mac' });
    await mac.engine.syncNow();
    // Der Lauf vor dem Einarbeiten holt, kann aber nicht anwenden (ein Feld geht gerade auf).
    pc.port.scanGate = async () => {
      pc.port.scanGate = null;
      pc.drafts.set(1);
    };
    await expect(pc.engine.settleCopy(COPY, true)).rejects.toThrow(COPY_WAIT_TEXT);
    pc.drafts.set(0);
    await until(() => pc.db.getSnapshot().entities[a!.id]?.tagline === 'vom Mac');
    expect(cloud.files.has(COPY)).toBe(true);
    expect(cloud.files.has(`${ASIDE}/Nebelmark.wayfarer`)).toBe(false);
  });

  it('schreibt der andere Rechner währenddessen, geht nichts davon verloren', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const [a, b] = people(pc);
    const old = cloud.files.get(FILE)!;
    copyOn(cloud, old, changedIn(old, b!.id, { tagline: 'aus der Kopie' }));
    await pc.engine.syncNow();
    await settle();
    // Zwischen dem ersten Lauf und dem Einarbeiten schreibt der Mac.
    const scanCopy = pc.port.copyScan.bind(pc.port);
    pc.port.copyScan = async (root, copy) => {
      mac.db.patch('entities', a!.id, { tagline: 'vom Mac' });
      await mac.engine.syncNow();
      return scanCopy(root, copy);
    };
    expect((await pc.engine.settleCopy(COPY, true)).done).toBe('merged');
    expect(pc.db.getSnapshot().entities[a!.id]!.tagline).toBe('vom Mac');
    expect(pc.db.getSnapshot().entities[b!.id]!.tagline).toBe('aus der Kopie');
    // Nichts vom Mac liegt beiseite: Die Datei wurde nie ersetzt.
    expect(cloud.files.has(`${ASIDE}/Nebelmark.wayfarer`)).toBe(false);
    await mac.engine.syncNow();
    expect(synced(mac)).toEqual(synced(pc));
    expect(inCloud(cloud)).toEqual(synced(pc));
  });

  it('eine Fassung ohne Neues wird nur beiseitegelegt', async () => {
    const { cloud, pc } = await twoMachines();
    const old = cloud.files.get(FILE)!;
    pc.db.patch('entities', people(pc)[0]!.id, { tagline: 'vom PC' });
    await pc.engine.syncNow();
    cloud.put(COPY, old);
    await pc.engine.syncNow();
    await settle();
    expect(pc.engine.view.get().copy?.action).toBe('nothing');
    const stand = cloud.files.get(FILE)!.head.stand;
    expect(await pc.engine.settleCopy(COPY, true)).toEqual({ done: 'aside', kept: 0 });
    expect(cloud.files.get(FILE)!.head.stand).toBe(stand);
    expect(cloud.files.has(`${ASIDE}/Nebelmark (1).wayfarer`)).toBe(true);
  });

  it('was der Schreiber schon zusammengeführt hat, gilt als enthalten', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const [a, b] = people(pc);
    // Der Mac ist ohne Netz und schreibt auf den alten Stand; der PC ist schneller.
    const macCloud = new FakeCloud();
    macCloud.put(FILE, cloud.files.get(FILE)!);
    mac.port.cloud = macCloud;
    pc.db.patch('entities', a!.id, { tagline: 'vom PC' });
    await pc.engine.syncNow();
    mac.db.patch('entities', b!.id, { tagline: 'am Tisch' });
    await mac.engine.syncNow();
    // Wieder Netz: Der Dienst behält den PC und legt die Fassung des Macs als Kopie daneben.
    cloud.put(COPY, macCloud.files.get(FILE)!);
    mac.port.cloud = cloud;
    await mac.engine.syncNow();
    await settle();
    expect(mac.db.getSnapshot().entities[a!.id]!.tagline).toBe('vom PC');
    expect(cloud.text(FILE, `entities/${b!.id}.json`)).toContain('am Tisch');
    // Die Kopie steckt schon in der Datei: „Einarbeiten“ legt sie nur beiseite.
    expect(mac.engine.view.get().copy?.action).toBe('nothing');
    await pc.engine.syncNow();
    await settle();
    expect(pc.engine.view.get().copy?.action).toBe('nothing');
    expect((await pc.engine.settleCopy(COPY, true)).done).toBe('aside');
    expect(synced(pc)).toEqual(synced(mac));
  });

  it('ohne bekannten gemeinsamen Stand: nichts eingearbeitet, nie still gemischt', async () => {
    const { cloud, pc } = await twoMachines();
    const [a, b] = people(pc);
    const old = cloud.files.get(FILE)!;
    // Der PC hat nur geholt (keine eigene Kette): Der Mac schrieb einmal auf den alten Stand …
    const bPath = `entities/${b!.id}.json`;
    const bJson = { ...JSON.parse(pc.store.files.get(bPath)!), tagline: 'vom Mac' };
    cloud.writeAs(
      FILE,
      { id: 'mac000000001', name: 'MacBook' },
      {
        [bPath]: `${JSON.stringify(bJson, null, 2)}\n`,
      },
    );
    await pc.engine.syncNow();
    expect(pc.engine.view.get().phase).toBe('synced');
    // … und noch einmal auf den alten – die Kopie baut nicht auf dem Gesehenen auf.
    copyOn(cloud, old, { [`entities/${a!.id}.json`]: '{"anders":true}\n' });
    await pc.engine.syncNow();
    await settle();
    await expect(pc.engine.settleCopy(COPY, true)).rejects.toThrow(COPY_NO_BASE_TEXT);
    expect(pc.engine.view.get().phase).toBe('synced');
    expect(pc.store.files.get(`entities/${a!.id}.json`)).not.toContain('anders');
    expect(cloud.files.has(COPY)).toBe(true);
  });
});

describe('Bote Datei: ein älterer Stand im Cloud-Ordner', () => {
  it('wird abgewartet; der gemeinsame Stand bleibt', async () => {
    const { cloud, pc, mac } = await twoMachines();
    const [a] = people(pc);
    pc.db.patch('entities', a!.id, { tagline: 'eins' });
    await pc.engine.syncNow();
    const older = cloud.files.get(FILE)!;
    pc.db.patch('entities', a!.id, { tagline: 'zwei' });
    await pc.engine.syncNow();
    const newest = cloud.files.get(FILE)!;
    await mac.engine.syncNow();
    expect(mac.db.getSnapshot().entities[a!.id]!.tagline).toBe('zwei');
    // Der Dienst zeigt kurz den älteren Stand.
    cloud.put(FILE, older);
    await mac.engine.syncNow();
    expect(mac.engine.view.get().phase).toBe('offline');
    expect(mac.engine.view.get().offline?.why).toBe('behind');
    expect(mac.db.getSnapshot().entities[a!.id]!.tagline).toBe('zwei');
    // Dann wieder der neueste: weiter wie gewohnt, keine Frage nach dem ganzen Stand.
    cloud.put(FILE, newest);
    await mac.engine.syncNow();
    expect(mac.engine.view.get().phase).toBe('synced');
    expect(mac.engine.view.get().needs).toBeNull();
  });
});
