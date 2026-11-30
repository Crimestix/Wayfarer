import { describe, expect, it } from 'vitest';
import {
  MACHINE_FORMAT,
  OPEN_FRESH_MS,
  busyText,
  folderNews,
  holdSavingText,
  isOpenNow,
  lastSaveText,
  machineMarkText,
  machineSign,
  marksOf,
  newerText,
  openingVerdict,
  sinceWords,
  switchVerdict,
  whenWords,
  type MachineMark,
} from '../cloudFolder';

const PC = 'ab12cd34ef56';
const MAC = 'zz99yy88xx77';

/** Ortszeit dieses Rechners – so rechnen „heute“ und „gestern“. */
const local = (day: number, hour: number, minute: number, month = 10, year = 2026) =>
  new Date(year, month, day, hour, minute);

function mark(id: string, name: string, over: Partial<MachineMark> = {}): MachineMark {
  return {
    format: MACHINE_FORMAT,
    version: 1,
    id,
    name,
    dataVersion: 40,
    openSince: null,
    heartbeat: null,
    savedAt: null,
    ...over,
  };
}

const self = { id: PC, dataVersion: 40 };
const now = local(29, 23, 30);
const fresh = new Date(now.getTime() - 60_000).toISOString();

describe('Zeichen im Ordner lesen', () => {
  it('nimmt nur echte Zeichen – keine Kopien, keine fremden Kennungen', () => {
    const mac = mark(MAC, 'MacBook');
    const marks = marksOf([
      { path: `rechner-${MAC}.json`, content: machineMarkText(mac) },
      { path: `rechner-${MAC} (1).json`, content: machineMarkText(mac) },
      { path: `rechner-${PC}.json`, content: machineMarkText(mac) },
      { path: 'rechner-kaputt.json', content: '{' },
    ]);
    expect(marks).toEqual([mac]);
  });
});

describe('Ist ein anderer Rechner noch offen?', () => {
  const at = (minutesAgo: number, open = true) =>
    mark(MAC, 'MacBook', {
      openSince: open ? local(29, 20, 14).toISOString() : null,
      heartbeat: new Date(now.getTime() - minutesAgo * 60_000).toISOString(),
    });

  it('mit frischem Herzschlag ja, nach zehn Minuten Stille nicht mehr', () => {
    expect(isOpenNow(at(1), now.getTime())).toBe(true);
    expect(isOpenNow(at(9), now.getTime())).toBe(true);
    expect(isOpenNow(at(OPEN_FRESH_MS / 60_000), now.getTime())).toBe(false);
  });

  it('geschlossen ist geschlossen, auch mit frischem Herzschlag', () => {
    expect(isOpenNow(at(0, false), now.getTime())).toBe(false);
  });

  it('eine Uhr, die Tage vorgeht, hält nicht ewig offen', () => {
    expect(isOpenNow(at(-3 * 24 * 60), now.getTime())).toBe(false);
    expect(isOpenNow(at(-5), now.getTime())).toBe(true);
  });
});

describe('Beim Öffnen', () => {
  it('öffnet, wenn sonst niemand offen ist', () => {
    const news = folderNews([mark(MAC, 'MacBook'), mark(PC, 'PC')], self, now.getTime());
    expect(openingVerdict(news)).toEqual({ kind: 'open' });
  });

  it('fragt, wenn der andere Rechner noch offen ist', () => {
    const mac = mark(MAC, 'MacBook', {
      openSince: local(29, 20, 14).toISOString(),
      heartbeat: fresh,
    });
    const news = folderNews([mac], self, now.getTime());
    expect(openingVerdict(news)).toEqual({ kind: 'busy', by: [mac] });
    expect(busyText([mac], now)).toBe(
      'Auf dem MacBook ist Wayfarer noch geöffnet (seit 20:14). Schließ es dort, sonst überschreibt ihr euch gegenseitig.',
    );
  });

  it('dieser Rechner selbst ist nie „ein anderer“', () => {
    const me = mark(PC, 'PC', { openSince: fresh, heartbeat: fresh });
    expect(openingVerdict(folderNews([me], self, now.getTime()))).toEqual({ kind: 'open' });
  });

  it('eine neuere Datenversion hält an – auch wenn der Rechner längst zu ist, und vor der Frage', () => {
    const newer = mark(MAC, 'MacBook', { dataVersion: 41, savedAt: fresh });
    const open = mark('openopen1234', 'Laptop', { openSince: fresh, heartbeat: fresh });
    const news = folderNews([newer, open], self, now.getTime());
    expect(openingVerdict(news)).toEqual({ kind: 'newer', by: newer });
    expect(newerText(newer)).toBe(
      'Auf dem MacBook wurde mit einer neueren Wayfarer-Version gespeichert – bitte erst Wayfarer aktualisieren.',
    );
    expect(newerText(mark(MAC, 'PC', { dataVersion: 41 }))).toContain('gearbeitet');
  });

  it('eine ältere Datenversion woanders hält nie an', () => {
    const older = mark(MAC, 'MacBook', { dataVersion: 39, savedAt: fresh });
    expect(openingVerdict(folderNews([older], self, now.getTime()))).toEqual({ kind: 'open' });
  });

  it('nennt mehrere offene Rechner zusammen', () => {
    const a = mark(MAC, 'MacBook', { openSince: fresh, heartbeat: fresh });
    const b = mark('openopen1234', 'Laptop', { openSince: fresh, heartbeat: fresh });
    expect(busyText([a, b], now)).toBe(
      'Auf dem MacBook und dem Laptop ist Wayfarer noch geöffnet. Schließ es dort, sonst überschreibt ihr euch gegenseitig.',
    );
  });
});

describe('Abgleich über eine Datei: ein offener anderer Rechner ist nur ein Hinweis', () => {
  const mac = mark(MAC, 'MacBook', {
    openSince: local(29, 20, 14).toISOString(),
    heartbeat: fresh,
  });

  it('beim Öffnen ruhig: zusammengeführt wird, Widersprüche kommen zum Entscheiden', () => {
    const news = folderNews([mac], self, now.getTime(), true);
    expect(news.merges).toBe(true);
    // „Trotzdem öffnen“ bleibt: Es hält weiter mit der Frage an.
    expect(openingVerdict(news)).toEqual({ kind: 'busy', by: [mac] });
    const text = busyText([mac], now, true);
    expect(text).toBe(
      'Auf dem MacBook ist Wayfarer vielleicht noch geöffnet (seit 20:14) – oder es wurde dort geschlossen, als der Cloud-Ordner nicht erreichbar war. Du kannst trotzdem hier arbeiten: Was ihr an beiden Rechnern ändert, führt Wayfarer zusammen; passt etwas nicht zusammen, zeigt es dir das zum Entscheiden.',
    );
    expect(text).not.toContain('überschreibt');
  });

  it('in der Leiste ebenso ruhig', () => {
    const sign = machineSign(folderNews([mac], self, now.getTime(), true), now);
    expect(sign?.label).toBe('Auch auf dem MacBook geöffnet');
    expect(sign?.detail).toContain('führt Wayfarer zusammen');
    expect(sign?.detail).not.toContain('überschreibt');
  });

  it('ohne Abgleich über eine Datei bleibt die Warnung', () => {
    expect(folderNews([mac], self, now.getTime()).merges).toBe(false);
    expect(machineSign(folderNews([mac], self, now.getTime()), now)?.detail).toContain(
      'überschreibt ihr euch',
    );
  });
});

describe('Zuletzt gespeichert', () => {
  it('nennt den Rechner, der zuletzt gespeichert hat, mit Tag und Uhrzeit', () => {
    const marks = [
      mark(PC, 'PC', { savedAt: local(28, 22, 0).toISOString() }),
      mark(MAC, 'MacBook', { savedAt: local(29, 23, 14).toISOString() }),
    ];
    expect(lastSaveText(folderNews(marks, self, now.getTime()), now)).toBe(
      'Zuletzt gespeichert auf dem MacBook, heute 23:14',
    );
  });

  it('war es dieser Rechner, heißt es „hier“', () => {
    const marks = [mark(PC, 'PC', { savedAt: local(28, 8, 5).toISOString() })];
    expect(lastSaveText(folderNews(marks, self, now.getTime()), now)).toBe(
      'Zuletzt gespeichert hier auf dem PC, gestern 08:05',
    );
  });

  it('ohne Speichern nichts', () => {
    expect(lastSaveText(folderNews([mark(MAC, 'MacBook')], self, now.getTime()), now)).toBeNull();
  });
});

describe('Zeiten in Worten', () => {
  it('heute, gestern, ein Tag in diesem oder einem anderen Jahr', () => {
    expect(whenWords(local(29, 23, 14).toISOString(), now)).toBe('heute 23:14');
    expect(whenWords(local(28, 0, 1).toISOString(), now)).toBe('gestern 00:01');
    expect(whenWords(local(3, 9, 30).toISOString(), now)).toBe('am 3. 11. um 09:30');
    expect(whenWords(local(27, 9, 30, 11, 2025).toISOString(), now)).toBe(
      'am 27. 12. 2025 um 09:30',
    );
    expect(sinceWords(local(29, 20, 14).toISOString(), now)).toBe('seit 20:14');
    expect(sinceWords(local(28, 20, 14).toISOString(), now)).toBe('seit gestern 20:14');
    expect(sinceWords(local(20, 20, 14).toISOString(), now)).toBe('seit dem 20. 11., 20:14');
  });
});

describe('Das Zeichen in der Leiste', () => {
  it('schweigt, solange nur dieser Rechner offen ist', () => {
    expect(machineSign(folderNews([mark(PC, 'PC')], self, now.getTime()), now)).toBeNull();
  });

  it('sagt ruhig, wenn ein anderer Rechner auch offen ist', () => {
    const mac = mark(MAC, 'MacBook', {
      openSince: local(29, 21, 0).toISOString(),
      heartbeat: fresh,
    });
    const sign = machineSign(folderNews([mac], self, now.getTime()), now);
    expect(sign?.label).toBe('Auch auf dem MacBook geöffnet');
    expect(sign?.detail).toContain('(seit 21:00)');
  });

  it('eine neuere Version woanders geht vor', () => {
    const mac = mark(MAC, 'MacBook', { dataVersion: 41, openSince: fresh, heartbeat: fresh });
    expect(machineSign(folderNews([mac], self, now.getTime()), now)?.label).toBe(
      'Neuere Version auf dem MacBook',
    );
  });
});

describe('Eine Uhr, die nachgeht (C2, Nachbesserung)', () => {
  const behind = (fileMinutesAgo?: number) =>
    marksOf([
      {
        path: `rechner-${MAC}.json`,
        // Seine Uhr geht eine Stunde nach: Der Herzschlag sieht alt aus.
        content: machineMarkText(
          mark(MAC, 'MacBook', {
            openSince: new Date(now.getTime() - 2 * 3600_000).toISOString(),
            heartbeat: new Date(now.getTime() - 3600_000).toISOString(),
          }),
        ),
        ...(fileMinutesAgo === undefined
          ? {}
          : { modifiedMs: now.getTime() - fileMinutesAgo * 60_000 }),
      },
    ])[0]!;

  it('gilt trotzdem als offen, wenn die Datei hier eben geändert wurde', () => {
    expect(isOpenNow(behind(1), now.getTime())).toBe(true);
    expect(folderNews([behind(1)], self, now.getTime()).openElsewhere).toHaveLength(1);
  });

  it('ist die Datei lange still, gilt er als geschlossen – ohne Änderungszeit wie bisher', () => {
    expect(isOpenNow(behind(30), now.getTime())).toBe(false);
    expect(isOpenNow(behind(), now.getTime())).toBe(false);
  });

  it('wer sich abgemeldet hat, ist zu, auch wenn die Datei frisch ist', () => {
    const closed = { ...behind(1), openSince: null };
    expect(isOpenNow(closed, now.getTime())).toBe(false);
  });

  it('die Änderungszeit wird nie ins Zeichen geschrieben', () => {
    expect(behind(1).touchedMs).toBeTypeOf('number');
    expect(machineMarkText(behind(1))).not.toContain('touched');
  });
});

describe('Ordner wechseln und neuere Version während des Arbeitens (C2, Nachbesserung)', () => {
  it('wechselt nicht in einen Ordner, in dem mit einer neueren Version gearbeitet wurde', () => {
    const newer = mark(MAC, 'MacBook', { dataVersion: 41, savedAt: fresh });
    expect(switchVerdict(folderNews([newer], self, now.getTime()))).toContain(
      'neueren Wayfarer-Version',
    );
  });

  it('ein offener anderer Rechner hält den Wechsel nicht auf – die Frage kommt beim Öffnen', () => {
    const open = mark(MAC, 'MacBook', { openSince: fresh, heartbeat: fresh });
    expect(switchVerdict(folderNews([open], self, now.getTime()))).toBeNull();
    expect(switchVerdict(folderNews([], self, now.getTime()))).toBeNull();
  });

  it('sagt beim Anhalten des Speicherns, warum und was zu tun ist', () => {
    const text = holdSavingText(mark(MAC, 'MacBook', { dataVersion: 41 }));
    expect(text).toMatch(/^Nicht gespeichert: Auf dem MacBook/);
    expect(text).toContain('Aktualisiere Wayfarer hier');
  });
});
