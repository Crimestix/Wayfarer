import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../db';
import {
  NewerElsewhereError,
  OpenElsewhereError,
  SyncInterruptedError,
  heldOpen,
  openCampaign,
  openDespite,
  whyNotOpened,
} from '../openCampaign';
import { CampaignMissingError } from '../db';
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

  it('bleiben die Zeichen im Cloud-Ordner hängen, öffnet es nach der Zeitgrenze trotzdem', async () => {
    const { order, deps: d } = deps(mac({}));
    await openCampaign('/k', {
      ...d,
      // Eine Datei, die nie ankommt (noch nicht heruntergeladen, kein Netz).
      look: () => new Promise(() => undefined),
      lookLimitMs: 20,
    });
    expect(order).toEqual(['recover', 'open']);
  });
});

describe('Startbildschirm nach einem Halt (C2, Nachbesserung)', () => {
  const now = new Date('2026-11-29T20:30:00.000Z');
  const mac = (over: Partial<MachineMark>): MachineMark => ({
    format: MACHINE_FORMAT,
    version: 1,
    id: 'zz99yy88xx77',
    name: 'MacBook',
    dataVersion: 5,
    openSince: '2026-11-29T20:10:00.000Z',
    heartbeat: '2026-11-29T20:29:00.000Z',
    savedAt: null,
    ...over,
  });
  const self = { id: 'ab12cd34ef56', dataVersion: 5 };
  const newsOf = (mark: MachineMark) => folderNews([mark], self, now.getTime());

  it('beim Start: eine neuere Version ist kein „ließ sich nicht öffnen“, sondern ein Halt', () => {
    const newer = mac({ dataVersion: 6 });
    const why = whyNotOpened('/k', new NewerElsewhereError(newer, newsOf(newer)), now);
    expect(why).toMatchObject({ kind: 'held', held: { dir: '/k', reason: 'newer' } });
    const busy = mac({});
    expect(whyNotOpened('/k', new OpenElsewhereError([busy], newsOf(busy), now), now)).toMatchObject(
      { kind: 'held', held: { reason: 'busy' } },
    );
    expect(whyNotOpened('/k', new SyncInterruptedError([]))).toEqual({ kind: 'interrupted' });
    expect(whyNotOpened('/k', new CampaignMissingError())).toMatchObject({
      kind: 'failed',
      text: expect.stringContaining('liegt keine Kampagne mehr'),
    });
    expect(whyNotOpened('/k', new Error('kaputt'))).toMatchObject({
      kind: 'failed',
      text: expect.stringContaining('ließ sich nicht öffnen: kaputt'),
    });
  });

  it('„Trotzdem öffnen“ öffnet denselben Ordner, obwohl der andere noch offen ist', async () => {
    const store = new MemoryStore();
    (await CampaignDb.create(store, elarisCampaign())).close();
    const busy = mac({});
    const held = heldOpen('/k', new OpenElsewhereError([busy], newsOf(busy), now), now)!;
    const seen: { dir: string; despite: boolean }[] = [];
    const result = await openDespite(held, (dir, options) => {
      seen.push({ dir, despite: options.despiteOpen === true });
      return openCampaign(
        dir,
        {
          look: async () => newsOf(busy),
          recover: async () => ({ finished: 0, left: [] }),
          open: () => CampaignDb.open(store),
        },
        options,
      );
    });
    expect(seen).toEqual([{ dir: '/k', despite: true }]);
    expect(result.kind).toBe('opened');
  });

  it('kommt inzwischen eine neuere Version dazu, hält es wieder an – ohne zu öffnen', async () => {
    const busy = mac({});
    const held = heldOpen('/k', new OpenElsewhereError([busy], newsOf(busy), now), now)!;
    const newer = mac({ dataVersion: 6 });
    let opened = false;
    const result = await openDespite(
      held,
      (dir, options) =>
        openCampaign(
          dir,
          {
            look: async () => newsOf(newer),
            recover: async () => ({ finished: 0, left: [] }),
            open: async () => {
              opened = true;
              return CampaignDb.open(new MemoryStore());
            },
          },
          options,
        ),
      now,
    );
    expect(result).toMatchObject({ kind: 'held', held: { reason: 'newer' } });
    expect(opened).toBe(false);
    await expect(
      openDespite(held, async () => {
        throw new SyncInterruptedError([]);
      }),
    ).resolves.toEqual({ kind: 'interrupted' });
    await expect(
      openDespite(held, async () => {
        throw new Error('weg');
      }),
    ).rejects.toThrow('weg');
  });
});
