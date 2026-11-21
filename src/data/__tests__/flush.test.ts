import { afterEach, describe, expect, it } from 'vitest';
import { createEntity, type Entity } from '../../domain/schema';
import { CampaignDb } from '../db';
import { elarisCampaign } from '../seed';
import { MemoryStore } from '../store';

const text = (v: unknown) => JSON.stringify(v, null, 1) + '\n';

/** Ein Schreibvorgang, der erst auf der Platte landet (oder scheitert), wenn der Test es sagt. */
interface OpenWrite {
  path: string;
  content: string;
  land: () => void;
  fail: (error: Error) => void;
}

/**
 * Eine langsame Ablage: Solange `hold` gilt, wartet jeder Schreibvorgang, bis der Test ihn
 * landen lässt – so lässt sich ein Umbenennen nachstellen, das wegen einer Sperre im Ziel
 * (Virenscanner, Cloud-Laufwerk) erst spät gelingt.
 */
class SlowStore extends MemoryStore {
  hold = false;
  readonly open: OpenWrite[] = [];
  /** Die meisten Schreibvorgänge, die je gleichzeitig unterwegs waren. */
  mostAtOnce = 0;

  override write(path: string, content: string): Promise<void> {
    if (!this.hold) return super.write(path, content);
    return new Promise<void>((resolve, reject) => {
      const done = () => {
        const at = this.open.indexOf(call);
        if (at >= 0) this.open.splice(at, 1);
      };
      const call: OpenWrite = {
        path,
        content,
        land: () => {
          done();
          this.files.set(path, content);
          resolve();
        },
        fail: (error) => {
          done();
          reject(error);
        },
      };
      this.open.push(call);
      this.mostAtOnce = Math.max(this.mostAtOnce, this.open.length);
    });
  }
}

/** Lässt alles Wartende (Promise-Ketten) einmal durchlaufen. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Lässt die Schreibvorgänge landen – immer den jüngsten zuerst, so dass ein früher begonnener
 * am längsten hängt –, bis `until` erfüllt ist. Gibt zurück, wie viele beim Erfüllen noch offen
 * waren.
 */
async function landNewestFirst(store: SlowStore, until: Promise<unknown>): Promise<number> {
  let finished = false;
  let openAtEnd = -1;
  void until.then(() => {
    finished = true;
    openAtEnd = store.open.length;
  });
  for (let round = 0; round < 100 && !finished; round++) {
    await settle();
    if (finished) break;
    store.open.at(-1)?.land();
  }
  await until;
  return openAtEnd;
}

let opened: CampaignDb | null = null;

afterEach(() => {
  opened?.close();
  opened = null;
});

async function setup() {
  const store = new SlowStore();
  const db = await CampaignDb.create(store, elarisCampaign());
  opened = db;
  const brann = db.put('entities', createEntity({ kind: 'person', name: 'Brann' }));
  await db.flush();
  return { store, db, brann, path: `entities/${brann.id}.json` };
}

describe('Speichern: ein Lauf nach dem anderen', () => {
  it('zwei Wartende nach einem gescheiterten Schreiben – auf der Platte steht die neueste Fassung', async () => {
    const { store, db, brann, path } = await setup();
    store.hold = true;
    db.patch('entities', brann.id, { tagline: 'eins' });
    const first = db.flush();
    await settle();
    expect(store.open.map((c) => c.path)).toEqual([path]);
    // Takt und Fensterwechsel warten beide auf das laufende Schreiben.
    const second = db.flush();
    const third = db.flush();
    // Das laufende Schreiben scheitert (Datei kurz gesperrt) – „eins“ wartet weiter.
    store.open[0]!.fail(new Error('Die Datei ist gerade gesperrt.'));
    await settle();
    // Während wieder geschrieben wird, entsteht eine neuere Fassung.
    const newest = db.patch('entities', brann.id, { tagline: 'zwei' }) as Entity;
    const openWhenDone = await landNewestFirst(store, Promise.all([first, second, third]));

    expect(store.files.get(path)).toBe(text(newest));
    expect(JSON.parse(store.files.get(path)!).tagline).toBe('zwei');
    expect(store.mostAtOnce).toBe(1);
    expect(openWhenDone).toBe(0);
    expect(db.hasUnsavedChanges()).toBe(false);
    expect(db.getStatus()).toBe('saved');
  });

  it('flush kehrt erst zurück, wenn nichts mehr unterwegs ist (Schließen der App)', async () => {
    const { store, db, brann, path } = await setup();
    store.hold = true;
    db.patch('entities', brann.id, { tagline: 'eins' });
    void db.flush(); // der Takt nach 250 ms
    await settle();
    db.patch('entities', brann.id, { tagline: 'zwei' });
    void db.flush(); // Fensterwechsel
    const newest = db.patch('entities', brann.id, { tagline: 'drei' }) as Entity;
    const closing = db.flush(); // Schließen: wartet auf alles
    const openWhenDone = await landNewestFirst(store, closing);

    expect(openWhenDone).toBe(0);
    expect(db.hasUnsavedChanges()).toBe(false);
    expect(store.files.get(path)).toBe(text(newest));
    expect(store.mostAtOnce).toBe(1);
  });

  it('nach einem Fehler beim Schreiben bleibt flush bedienbar', async () => {
    const { store, db, brann, path } = await setup();
    const write = store.write.bind(store);
    let broken = true;
    store.write = (p, c) => {
      // Scheitert sofort, ohne erst zu warten.
      if (broken) throw new Error('Laufwerk nicht erreichbar');
      return write(p, c);
    };
    db.patch('entities', brann.id, { tagline: 'eins' });
    await db.flush();
    expect(db.getStatus()).toBe('error');
    expect(db.hasUnsavedChanges()).toBe(true);
    broken = false;
    await db.flush();
    expect(db.getStatus()).toBe('saved');
    expect(JSON.parse(store.files.get(path)!).tagline).toBe('eins');
  });
});
