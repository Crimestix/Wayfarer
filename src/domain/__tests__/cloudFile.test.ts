import { describe, expect, it } from 'vitest';
import {
  FILE_TIMING,
  LINEAGE_MAX,
  PACKAGE_FORMAT,
  besidePackage,
  chainVerdict,
  cloudHomeText,
  copiesOf,
  copyAction,
  copyActionText,
  descendsFrom,
  joinPath,
  lineageAfter,
  packageChoices,
  packageDirOf,
  packageFileName,
  packageLine,
  suggestedCloudDir,
  copyText,
  isFileId,
  isTempName,
  lastWrittenText,
  machinesDirOf,
  mediaDirOf,
  newFileId,
  newerVersionText,
  packageCopyOf,
  packageName,
  packageStem,
  packageVerdict,
  peekChanged,
  readPackageHead,
  sortPackages,
  standOf,
  standText,
  takenText,
  tempNameOf,
  type PackageHead,
} from '../cloudFile';
import { COPY_ASIDE_TEXT, copySettledText } from '../cloudFile';
import { copiedName } from '../conflictCopy';

const FILE_ID = '0123456789abcdef0123456789abcdef';
const OTHER_ID = 'fedcba9876543210fedcba9876543210';
const STAND = 'a8546474e61f5c5e5d9afea90e6b1bf9bb706d0d';

const head = (over: Partial<PackageHead> = {}): PackageHead => ({
  format: PACKAGE_FORMAT,
  version: 1,
  fileId: FILE_ID,
  campaign: 'Nebelmark',
  machine: { id: 'abcdef123456', name: 'MacBook' },
  dataVersion: 10,
  dataShape: 'abc',
  savedAt: '2026-11-30T19:14:03.000Z',
  stand: STAND,
  basedOn: null,
  lineage: [],
  files: 2,
  bytes: 100,
  ...over,
});

describe('Kopf der Datei', () => {
  it('liest die erste Zeile und prüft sie', () => {
    const line = JSON.stringify(head());
    expect(readPackageHead(`${line}\n{"x":1}\n`)).toEqual(head());
    expect(readPackageHead(head())).toEqual(head());
    // Ältere Dateien ohne Vorgänger: leer.
    const { lineage: _lineage, ...old } = head();
    expect(readPackageHead(old)?.lineage).toEqual([]);
  });

  it('lehnt Fremdes, Beschädigtes und neuere Fassungen des Formats ab', () => {
    expect(readPackageHead('kein json')).toBeNull();
    expect(readPackageHead({ ...head(), format: 'etwas' })).toBeNull();
    expect(readPackageHead({ ...head(), fileId: 'kurz' })).toBeNull();
    expect(readPackageHead({ ...head(), stand: 'xyz' })).toBeNull();
    expect(readPackageHead({ ...head(), version: 2 })).toBeNull();
    expect(readPackageHead(null)).toBeNull();
  });
});

describe('Namen', () => {
  it('macht aus dem Namen der Kampagne einen Dateinamen', () => {
    expect(packageStem('Nebelmark')).toBe('Nebelmark');
    expect(packageStem('  Die: Graue/Küste?  ')).toBe('Die Graue Küste');
    expect(packageStem('...')).toBe('Kampagne');
    expect(packageStem('')).toBe('Kampagne');
    expect([...packageStem('x'.repeat(100))]).toHaveLength(60);
  });

  it('überschreibt nie die Datei einer anderen Kampagne', () => {
    expect(packageName('Nebelmark', [], FILE_ID)).toBe('Nebelmark.wayfarer');
    expect(
      packageName('Nebelmark', [{ name: 'Nebelmark.wayfarer', fileId: FILE_ID }], FILE_ID),
    ).toBe('Nebelmark.wayfarer');
    expect(
      packageName('Nebelmark', [{ name: 'nebelmark.wayfarer', fileId: OTHER_ID }], FILE_ID),
    ).toBe('Nebelmark-2.wayfarer');
    expect(
      packageName(
        'Nebelmark',
        [
          { name: 'Nebelmark.wayfarer', fileId: null },
          { name: 'Nebelmark-2.wayfarer', fileId: OTHER_ID },
        ],
        FILE_ID,
      ),
    ).toBe('Nebelmark-3.wayfarer');
  });

  it('der Name mit Zusatz sieht nie wie eine Kopie aus', () => {
    expect(copiedName('Nebelmark-2.wayfarer', '.wayfarer')).toBeNull();
    expect(copiedName('Nebelmark (1).wayfarer', '.wayfarer')).toBe('Nebelmark.wayfarer');
  });

  it('nennt Ordner und Zwischendatei neben der Datei', () => {
    expect(machinesDirOf('G:/Wolke/Nebelmark.wayfarer')).toBe('G:/Wolke/Nebelmark.rechner');
    expect(mediaDirOf('G:/Wolke/Nebelmark.wayfarer')).toBe('G:/Wolke/Nebelmark.bilder');
    expect(tempNameOf('Nebelmark.wayfarer', 'abcdef123456')).toBe(
      'Nebelmark.wayfarer.abcdef123456.tmp',
    );
    expect(isTempName('Nebelmark.wayfarer.abcdef123456.tmp')).toBe(true);
    expect(isTempName('Nebelmark.wayfarer')).toBe(false);
  });

  it('erkennt Kopien des Cloud-Dienstes', () => {
    const names = ['Nebelmark.wayfarer', 'Nebelmark (1).wayfarer', 'Andere (1).wayfarer'];
    expect(packageCopyOf('Nebelmark (1).wayfarer', names)).toBe('Nebelmark.wayfarer');
    expect(packageCopyOf('Nebelmark - Kopie.wayfarer', names)).toBe('Nebelmark.wayfarer');
    expect(packageCopyOf('Andere (1).wayfarer', names)).toBeNull();
    expect(packageCopyOf('Nebelmark.wayfarer', names)).toBeNull();
  });

  it('trennt Kampagnen, Kopien und Zwischendateien', () => {
    const entry = (name: string, h: PackageHead | null) => ({
      name,
      head: h,
      size: 1,
      modified: null,
    });
    const sorted = sortPackages([
      entry('Nebelmark.wayfarer', head()),
      entry('Nebelmark (1).wayfarer', head({ machine: { id: 'pc1234567890', name: 'PC' } })),
      entry('Andere.wayfarer', head({ fileId: OTHER_ID })),
      entry('Andere (1).wayfarer', head()),
      entry('Nebelmark.wayfarer.abcdef123456.tmp', null),
    ]);
    expect(sorted.packages.map((p) => p.name)).toEqual([
      'Andere (1).wayfarer',
      'Andere.wayfarer',
      'Nebelmark.wayfarer',
    ]);
    expect(sorted.copies).toEqual([
      expect.objectContaining({ name: 'Nebelmark (1).wayfarer', original: 'Nebelmark.wayfarer' }),
    ]);
  });
});

describe('Kennungen', () => {
  it('rechnet die Kennung des Stands wie Rust (stand_of)', async () => {
    const dir = {
      'state.json': 'ce013625030ba8dba906f756967f9e9ca394464a',
      'campaign.json': 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
    };
    expect(standText(dir)).toBe(
      'campaign.json e69de29bb2d1d6434b8b29ae775ad8c2e48c5391\nstate.json ce013625030ba8dba906f756967f9e9ca394464a\n',
    );
    expect(await standOf(dir)).toBe(STAND);
    expect(await standOf(new Map(Object.entries(dir)))).toBe(STAND);
    // Fremdes zählt nicht mit.
    expect(await standOf({ ...dir, 'media/bild.png': 'x' })).toBe(STAND);
  });

  it('vergibt Kennungen der Datei aus Zufallsbytes', () => {
    const id = newFileId(Array.from({ length: 16 }, (_, i) => i * 17));
    expect(isFileId(id)).toBe(true);
    expect(id).toBe('00112233445566778899aabbccddeeff');
    expect(() => newFileId([1, 2])).toThrow();
  });
});

describe('Urteil über den Kopf', () => {
  const here = { fileId: FILE_ID, seen: STAND, dataVersion: 10 };
  it('unterscheidet alle Fälle', () => {
    expect(packageVerdict('missing', here).kind).toBe('none');
    expect(packageVerdict(null, here).kind).toBe('unreadable');
    expect(packageVerdict(head({ fileId: OTHER_ID }), here).kind).toBe('foreign');
    expect(packageVerdict(head({ dataVersion: 11 }), here).kind).toBe('newerVersion');
    expect(packageVerdict(head(), here).kind).toBe('same');
    expect(packageVerdict(head({ stand: 'b'.repeat(40) }), here).kind).toBe('changed');
    expect(packageVerdict(head(), { ...here, seen: null }).kind).toBe('changed');
    // Eine ältere Version dort ist kein Hindernis.
    expect(packageVerdict(head({ dataVersion: 9 }), here).kind).toBe('same');
  });

  it('sieht nur bei veränderter Datei genauer hin', () => {
    const a = { size: 10, modified: '2026-11-30T19:14:03Z' };
    expect(peekChanged(null, a)).toBe(true);
    expect(peekChanged(a, { ...a })).toBe(false);
    expect(peekChanged(a, { ...a, size: 11 })).toBe(true);
    expect(peekChanged(a, { ...a, modified: '2026-11-30T19:15:03Z' })).toBe(true);
    expect(peekChanged(a, null)).toBe(true);
  });

  it('wartet nach dem Speichern kürzer als der GitHub-Abgleich', () => {
    expect(FILE_TIMING.quiet).toBe(25_000);
    expect(FILE_TIMING.every).toBe(45_000);
  });
});

describe('Worte', () => {
  const now = new Date('2026-11-30T21:00:00');
  const at = new Date('2026-11-30T20:14:00').toISOString();
  it('sagt knapp, was geschah', () => {
    expect(takenText(head({ savedAt: at }), now)).toBe('Vom MacBook übernommen, heute 20:14');
    expect(lastWrittenText(head({ savedAt: at }), now)).toBe(
      'Zuletzt geschrieben vom MacBook, heute 20:14',
    );
    expect(copyText(head({ savedAt: at }), now)).toBe(
      'Eine zweite Fassung liegt im Cloud-Ordner (vom MacBook, heute 20:14).',
    );
    expect(copyText(null, now)).toBe('Eine zweite Fassung liegt im Cloud-Ordner.');
    expect(newerVersionText(head())).toContain('neueren Wayfarer-Version');
    for (const text of [takenText(head(), now), newerVersionText(head())])
      expect(text).not.toMatch(/Repository|Token|Commit|\\|\//);
  });
});

describe('Auseinandergelaufen über die Verzögerung des Cloud-Dienstes', () => {
  const s = (n: number) => n.toString(16).padStart(40, '0');
  const at = (stand: string, lineage: string[]) => ({ stand, lineage });

  it('der Kopf nennt seine Vorgänger, höchstens LINEAGE_MAX', () => {
    expect(lineageAfter(null)).toEqual([]);
    expect(lineageAfter(at(s(2), [s(1)]))).toEqual([s(1), s(2)]);
    const long = Array.from({ length: LINEAGE_MAX }, (_, i) => s(i + 1));
    const next = lineageAfter(at(s(LINEAGE_MAX + 1), long));
    expect(next).toHaveLength(LINEAGE_MAX);
    expect(next.at(-1)).toBe(s(LINEAGE_MAX + 1));
    expect(next[0]).toBe(s(2));
  });

  it('eingearbeitete Stände stehen vor dem letzten Vorgänger, keiner doppelt', () => {
    expect(lineageAfter(at(s(5), [s(1), s(2)]), [s(2), s(7), s(5), s(8), s(7)])).toEqual([
      s(1),
      s(2),
      s(7),
      s(8),
      s(5),
    ]);
    expect(lineageAfter(null, [s(3)])).toEqual([s(3)]);
  });

  it('ohne eigene Kette oder auf dem eigenen Stand: nichts', () => {
    expect(chainVerdict(null, s(1), at(s(2), [s(1)]))).toEqual({ kind: 'none' });
    const chain = { anchor: s(1), stands: [s(2)] };
    expect(chainVerdict(chain, s(2), at(s(2), [s(1)]))).toEqual({ kind: 'none' });
  });

  it('hier wurde inzwischen etwas anderes gesehen: Die Kette gilt nicht mehr', () => {
    expect(chainVerdict({ anchor: s(1), stands: [s(2)] }, s(7), at(s(8), [s(7)]))).toEqual({
      kind: 'stale',
    });
  });

  it('der andere baut auf dem eigenen letzten Stand auf: erledigt', () => {
    const chain = { anchor: s(1), stands: [s(2), s(3)] };
    expect(chainVerdict(chain, s(3), at(s(9), [s(1), s(2), s(3), s(8)]))).toEqual({
      kind: 'confirmed',
    });
  });

  it('beide schrieben auf denselben Stand: der gemeinsame ist der Anfang der Kette', () => {
    // PC: X → P1 → P2; der Mac ohne Netz: X → M. Google Drive behält M.
    const chain = { anchor: s(1), stands: [s(2), s(3)] };
    expect(chainVerdict(chain, s(3), at(s(9), [s(1)]))).toEqual({
      kind: 'diverged',
      ancestor: s(1),
    });
    // Der Mac sah noch P1, dann nichts mehr: gemeinsam ist P1.
    expect(chainVerdict(chain, s(3), at(s(9), [s(1), s(2), s(8)]))).toEqual({
      kind: 'diverged',
      ancestor: s(2),
    });
    // Nichts Gemeinsames bekannt: wie ein erster Abgleich.
    expect(chainVerdict(chain, s(3), at(s(9), [s(7)]))).toEqual({
      kind: 'diverged',
      ancestor: null,
    });
    // Beide legten die erste Datei an.
    expect(chainVerdict({ anchor: null, stands: [s(2)] }, s(2), at(s(9), []))).toEqual({
      kind: 'diverged',
      ancestor: null,
    });
  });
});

describe('Schritt A2: Einrichten und zweite Fassungen', () => {
  const S = (n: number) => n.toString(16).padStart(40, '0');

  it('baut auf dem Gesehenen auf – oder nicht (wie descends_from in Rust)', () => {
    const h = head({ stand: S(5), basedOn: S(4), lineage: [S(1), S(4)] });
    expect(descendsFrom(null, h)).toBe(true);
    expect(descendsFrom(S(5), h)).toBe(true);
    expect(descendsFrom(S(4), h)).toBe(true);
    expect(descendsFrom(S(1), h)).toBe(true);
    expect(descendsFrom(S(9), h)).toBe(false);
  });

  it('Pfade unter Windows und macOS', () => {
    const win = 'G:\\Meine Ablage\\Wayfarer-Cloud\\Elaris.wayfarer';
    expect(packageDirOf(win)).toBe('G:\\Meine Ablage\\Wayfarer-Cloud');
    expect(packageFileName(win)).toBe('Elaris.wayfarer');
    expect(besidePackage(win, 'Elaris (1).wayfarer')).toBe(
      'G:\\Meine Ablage\\Wayfarer-Cloud\\Elaris (1).wayfarer',
    );
    const mac =
      '/Users/x/Library/CloudStorage/GoogleDrive-a/My Drive/Wayfarer-Cloud/Elaris.wayfarer';
    expect(packageDirOf(mac)).toBe(
      '/Users/x/Library/CloudStorage/GoogleDrive-a/My Drive/Wayfarer-Cloud',
    );
    expect(joinPath('G:\\Meine Ablage\\Wayfarer-Cloud\\', 'Elaris.wayfarer')).toBe(
      'G:\\Meine Ablage\\Wayfarer-Cloud\\Elaris.wayfarer',
    );
    expect(joinPath('/Cloud', 'Elaris.wayfarer')).toBe('/Cloud/Elaris.wayfarer');
  });

  it('findet nur die Kopien der eigenen Datei', () => {
    const entries = [
      { name: 'Elaris.wayfarer', head: head(), size: 1, modified: null },
      { name: 'Elaris (1).wayfarer', head: head({ stand: S(7) }), size: 1, modified: null },
      { name: 'Nebel (1).wayfarer', head: head(), size: 1, modified: null },
      { name: 'Nebel.wayfarer', head: head(), size: 1, modified: null },
      { name: 'Elaris (2).wayfarer', head: head({ fileId: OTHER_ID }), size: 1, modified: null },
    ];
    expect(copiesOf(entries, '/C/Elaris.wayfarer').map((c) => c.name)).toEqual([
      'Elaris (1).wayfarer',
    ]);
  });

  it('was „Einarbeiten“ tut', () => {
    const here = { fileId: FILE_ID, dataVersion: 10 };
    const original = head({ stand: S(5), lineage: [S(3), S(4)], dataVersion: 10 });
    expect(copyAction(original, null, here)).toBe('unreadable');
    expect(copyAction(original, head({ fileId: OTHER_ID }), here)).toBe('foreign');
    expect(copyAction(original, head({ stand: S(6), dataVersion: 11 }), here)).toBe('newer');
    expect(copyAction(original, head({ stand: S(5), dataVersion: 10 }), here)).toBe('nothing');
    expect(copyAction(original, head({ stand: S(4), dataVersion: 10 }), here)).toBe('nothing');
    expect(copyAction(original, head({ stand: S(8), dataVersion: 10 }), here)).toBe('merge');
    expect(copyAction(null, head({ stand: S(8), dataVersion: 10 }), here)).toBe('merge');
    for (const a of ['nothing', 'merge', 'foreign', 'newer', 'unreadable'] as const)
      expect(copyActionText(a)).not.toMatch(/Repository|Token|Commit/);
  });

  it('schlägt einen vorhandenen Cloud-Ordner zuerst vor', () => {
    expect(suggestedCloudDir([])).toBeNull();
    expect(
      suggestedCloudDir([
        { path: 'G:/Meine Ablage/Wayfarer-Cloud', exists: false },
        { path: 'H:/My Drive/Wayfarer-Cloud', exists: true },
      ]),
    ).toBe('H:/My Drive/Wayfarer-Cloud');
    expect(suggestedCloudDir([{ path: 'G:/Meine Ablage/Wayfarer-Cloud', exists: false }])).toBe(
      'G:/Meine Ablage/Wayfarer-Cloud',
    );
  });

  it('zur Wahl: lesbare Kampagnen ohne Kopien, die eigene zuerst', () => {
    const entries = [
      { name: 'Andere.wayfarer', head: head({ campaign: 'Andere' }), size: 1, modified: null },
      { name: 'Nebelmark.wayfarer', head: head(), size: 1, modified: null },
      { name: 'Nebelmark (1).wayfarer', head: head(), size: 1, modified: null },
      { name: 'Halb.wayfarer', head: null, size: 1, modified: null },
    ];
    expect(packageChoices(entries, 'Nebelmark').map((e) => e.name)).toEqual([
      'Nebelmark.wayfarer',
      'Andere.wayfarer',
    ]);
    const now = new Date('2026-11-30T21:00:00');
    expect(packageLine(packageChoices(entries)[0]!, now)).toMatch(
      /^Andere – zuletzt gespeichert vom MacBook, /,
    );
  });

  it('die Meldung nach „Einarbeiten“ sagt, was beiseiteliegt', () => {
    expect(copySettledText({ done: 'aside', kept: 0 })).toEqual({
      title: 'Beiseitegelegt',
      body: COPY_ASIDE_TEXT,
    });
    expect(copySettledText({ done: 'merged', kept: 0 }).body).toBe(COPY_ASIDE_TEXT);
    expect(copySettledText({ done: 'merged', kept: 1 }).body).toContain('Ein Eintrag widersprach');
    const two = copySettledText({ done: 'needsYou', kept: 2 });
    expect(two.title).toBe('Eingearbeitet');
    expect(two.body).toContain('2 Einträge widersprachen');
    expect(two.body).toContain('braucht dich');
  });

  it('Hinweis, wenn die Kampagne in der Cloud liegt', () => {
    expect(cloudHomeText('Google Drive').label).toBe('Liegt in Google Drive');
    expect(cloudHomeText('Google Drive').text).toContain('Festplatte');
  });
});
