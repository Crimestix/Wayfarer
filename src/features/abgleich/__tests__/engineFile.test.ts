/**
 * Bote Datei (Plan `docs/ABGLEICH-EINE-DATEI.md`, A1): zwei „Rechner“ und ein Cloud-Ordner im
 * Speicher – derselbe Ablauf wie mit GitHub, nur liegt dort eine Datei. Die Welt ist erfunden.
 */
import { describe, expect, it } from 'vitest';
import { demoCampaign } from '../../../data/__fixtures__/demoWorld';
import type { SyncLink } from '../../../data/platform';
import { FILE_TIMING } from '../../../domain/cloudFile';
import { DATA_VERSION, type Entity } from '../../../domain/schema';
import { isSyncedPath } from '../../../domain/sync';
import { fetchIntoEmptyFolder } from '../engine';
import { FakeCloud } from '../fake';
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
