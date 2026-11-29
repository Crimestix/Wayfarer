import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../db';
import {
  NewerElsewhereError,
  OpenElsewhereError,
  SyncInterruptedError,
  heldOpen,
  openCampaign,
} from '../openCampaign';
import { MACHINE_FORMAT, folderNews, type MachineMark } from '../../domain/cloudFolder';
import { SyncFailure } from '../platform';
import { elarisCampaign } from '../seed';
import { MemoryStore } from '../store';

describe('Kampagne öffnen', () => {
  it('bringt erst einen liegenden Merkzettel zu Ende, dann wird geöffnet', async () => {
    const store = new MemoryStore();
    await CampaignDb.create(store, elarisCampaign());
    const order: string[] = [];
    const db = await openCampaign('/kampagne', {
      recover: async () => {
        order.push('recover');
        return { finished: 3, left: [] };
      },
      open: async () => {
        order.push('open');
        return CampaignDb.open(store);
      },
    });
    expect(order).toEqual(['recover', 'open']);
    expect(db.getSnapshot().campaign.name).toBeTruthy();
  });

  it('bleibt ein Merkzettel liegen, wird nicht geöffnet', async () => {
    let opened = false;
    const open = async () => {
      opened = true;
      return CampaignDb.open(new MemoryStore());
    };
    await expect(
      openCampaign('/kampagne', {
        recover: async () => ({ finished: 1, left: [{ path: 'state.json', sha: 'abc' }] }),
        open,
      }),
    ).rejects.toBeInstanceOf(SyncInterruptedError);
    await expect(
      openCampaign('/kampagne', {
        recover: async () => {
          throw new SyncFailure('local', 'Der Merkzettel passt nicht.');
        },
        open,
      }),
    ).rejects.toBeInstanceOf(SyncInterruptedError);
    expect(opened).toBe(false);
  });
});

describe('Kampagne öffnen – ein anderer Rechner', () => {
  const now = Date.parse('2026-11-29T20:30:00.000Z');
  const mac = (over: Partial<MachineMark>): MachineMark => ({
    format: MACHINE_FORMAT,
    version: 1,
    id: 'zz99yy88xx77',
    name: 'MacBook',
    dataVersion: 5,
    openSince: null,
    heartbeat: null,
    savedAt: null,
    ...over,
  });
  const self = { id: 'ab12cd34ef56', dataVersion: 5 };

  function deps(mark: MachineMark) {
    const order: string[] = [];
    return {
      order,
      deps: {
        look: async () => folderNews([mark], self, now),
        recover: async () => {
          order.push('recover');
          return { finished: 0, left: [] };
        },
        open: async () => {
          order.push('open');
          return CampaignDb.open(await seeded());
        },
      },
    };
  }
  const seeded = async () => {
    const store = new MemoryStore();
    (await CampaignDb.create(store, elarisCampaign())).close();
    return store;
  };

  it('neuere Datenversion: nicht öffnen, auch nicht „trotzdem“, und nichts angefasst', async () => {
    const { order, deps: d } = deps(mac({ dataVersion: 6, savedAt: '2026-11-29T20:00:00.000Z' }));
    await expect(openCampaign('/k', d)).rejects.toBeInstanceOf(NewerElsewhereError);
    await expect(openCampaign('/k', d, { despiteOpen: true })).rejects.toBeInstanceOf(
      NewerElsewhereError,
    );
    expect(order).toEqual([]);
  });

  it('noch offen: erst die Frage, „Trotzdem öffnen“ öffnet', async () => {
    const open = mac({
      openSince: '2026-11-29T20:14:00.000Z',
      heartbeat: '2026-11-29T20:29:00.000Z',
    });
    const { order, deps: d } = deps(open);
    const error = await openCampaign('/k', d).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OpenElsewhereError);
    expect(order).toEqual([]);
    const held = heldOpen('/k', error, new Date(now));
    expect(held).toMatchObject({ dir: '/k', reason: 'busy' });
    expect(held?.text).toContain('Auf dem MacBook ist Wayfarer noch geöffnet');
    await openCampaign('/k', d, { despiteOpen: true });
    expect(order).toEqual(['recover', 'open']);
  });

  it('lange still: gilt als geschlossen und öffnet ohne Frage', async () => {
    const { order, deps: d } = deps(
      mac({ openSince: '2026-11-29T18:00:00.000Z', heartbeat: '2026-11-29T18:30:00.000Z' }),
    );
    await openCampaign('/k', d);
    expect(order).toEqual(['recover', 'open']);
  });

  it('lässt sich der Ordner nicht ansehen, wird ganz normal geöffnet', async () => {
    const { order, deps: d } = deps(mac({}));
    await openCampaign('/k', {
      ...d,
      look: async () => {
        throw new Error('weg');
      },
    });
    expect(order).toEqual(['recover', 'open']);
    expect(heldOpen('/k', new Error('anders'))).toBeNull();
  });
});
