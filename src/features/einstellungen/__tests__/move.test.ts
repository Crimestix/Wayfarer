import { describe, expect, it } from 'vitest';
import { demoCampaign } from '../../../data/__fixtures__/demoWorld';
import {
  discardFailedText,
  folderParts,
  moveCheck,
  moveFailedText,
  moveFolderName,
  moveIntroLines,
  moveSyncGap,
  moveTargetProblem,
  movedCountText,
  movedLines,
} from '../move';

const base = { problemsBefore: 0, problemsAfter: 0, mediaBefore: 3, mediaCopied: 3 };

describe('Umziehen', () => {
  it('nennt den neuen Ordner nach der Kampagne', () => {
    expect(moveFolderName('  Nebel   der Küste ')).toBe('Nebel der Küste');
    expect(moveFolderName('   ')).toBe('Kampagne');
  });

  it('lässt nicht in den Kampagnenordner selbst umziehen', () => {
    expect(moveTargetProblem('D:\\Spiele\\Nebel', 'd:/spiele/nebel/unter')).not.toBeNull();
    expect(moveTargetProblem('D:\\Spiele\\Nebel', 'D:\\Spiele\\Nebel')).not.toBeNull();
    expect(moveTargetProblem('D:\\Spiele\\Nebel', 'G:\\Meine Ablage\\Wayfarer-Cloud')).toBeNull();
  });

  it('nennt den zweiten Rechner und den Abgleich nur, wenn er verbunden ist', () => {
    expect(moveIntroLines({ linked: false }).join(' ')).toContain('Anderen Kampagnenordner öffnen');
    expect(moveIntroLines({ linked: false }).join(' ')).not.toContain('GitHub');
    expect(moveIntroLines({ linked: true }).join(' ')).toContain('GitHub');
    expect(moveIntroLines({ linked: true }).join(' ')).toContain('anderen Rechner');
  });

  it('führt den zweiten Rechner zum Unterordner, nicht zum Cloud-Ordner selbst', () => {
    const text = movedLines('G:\\Meine Ablage\\Wayfarer-Cloud\\Nebel', { linked: false }).join(' ');
    expect(text).toContain('Anderen Kampagnenordner öffnen');
    expect(text).toContain('„Nebel“ in „Wayfarer-Cloud“');
    expect(text).toContain('nicht „Wayfarer-Cloud“ selbst');
    expect(text).toContain('Kampagnenordner wählen');
    expect(folderParts('/Users/sl/Library/CloudStorage/GoogleDrive-x/Wayfarer-Cloud/Nebel/')).toEqual({
      name: 'Nebel',
      parent: 'Wayfarer-Cloud',
    });
    expect(folderParts('Nebel')).toEqual({ name: 'Nebel', parent: null });
  });

  it('kopiert nur ohne Rückfrage, wenn der Abgleich über GitHub fertig ist', () => {
    const calm = { phase: 'synced' as const, due: false, incoming: null, conflicts: [] };
    expect(moveSyncGap(calm)).toBeNull();
    expect(moveSyncGap({ ...calm, phase: 'off' })).toBeNull();
    expect(moveSyncGap({ ...calm, incoming: { count: 2, from: 'MacBook' } })).toContain('trotzdem');
    expect(moveSyncGap({ ...calm, due: true })).toContain('nicht fertig');
    expect(moveSyncGap({ ...calm, phase: 'offline' })).toContain('erreicht die Ablage');
    expect(moveSyncGap({ ...calm, phase: 'needsYou' })).toContain('braucht dich');
  });

  it('sagt, ob die fehlerhafte Kopie gelöscht ist oder liegen blieb', () => {
    expect(moveFailedText('Fehler.', { folder: 'G:\\X\\Nebel', discarded: true })).toContain(
      'wieder gelöscht',
    );
    const kept = moveFailedText('Fehler.', { folder: 'G:\\X\\Nebel', discarded: false });
    expect(kept).toContain('Öffne sie nicht');
    expect(kept).toContain('G:\\X\\Nebel');
    expect(discardFailedText('G:\\X', { paused: true })).toContain('nächsten Start');
    expect(discardFailedText('G:\\X')).not.toContain('GitHub');
  });

  it('sagt nach dem Umzug, welche Cloud den Ordner gleich hält', () => {
    const cloud = movedLines('G:\\Meine Ablage\\Wayfarer-Cloud\\Nebel', { linked: true }).join(' ');
    expect(cloud).toContain('Google Drive');
    expect(cloud).toContain('ruht');
    const plain = movedLines('D:\\Spiele\\Nebel', { linked: true }).join(' ');
    expect(plain).not.toContain('Google Drive');
    expect(plain).toContain('neu ein');
    expect(movedLines('D:\\Spiele\\Nebel', { linked: false }).join(' ')).not.toContain('GitHub');
  });

  it('findet an einer vollständigen Kopie nichts', () => {
    const data = demoCampaign();
    expect(moveCheck({ ...base, before: data, after: structuredClone(data) })).toBeNull();
  });

  it('meldet fehlende Dokumente, Bilder und unlesbare Dateien', () => {
    const before = demoCampaign();
    const firstId = Object.keys(before.entities)[0]!;
    const { [firstId]: _gone, ...entities } = before.entities;
    const after = { ...structuredClone(before), entities };
    const text = moveCheck({ ...base, before, after, problemsAfter: 2, mediaCopied: 1 });
    expect(text).toContain('Einträge der Welt');
    expect(text).toContain('2 Dateien sind unlesbar');
    expect(text).toContain('2 Bilder fehlen');
  });

  it('merkt, wenn ein Dokument im Inhalt abweicht', () => {
    const before = demoCampaign();
    const id = Object.keys(before.entities)[0]!;
    const after = {
      ...structuredClone(before),
      entities: { ...before.entities, [id]: { ...before.entities[id]!, name: 'Anders' } },
    };
    expect(moveCheck({ ...base, before, after })).toContain('ein Dokument weicht im Inhalt ab');
    // Nur eine andere Reihenfolge der Felder ist kein Unterschied.
    const doc = before.entities[id]!;
    const shuffled = {
      ...structuredClone(before),
      entities: {
        ...before.entities,
        [id]: Object.fromEntries(Object.entries(doc).reverse()) as typeof doc,
      },
    };
    expect(moveCheck({ ...base, before, after: shuffled })).toBeNull();
  });

  it('meldet eine andere Weltzeit', () => {
    const before = demoCampaign();
    const after = structuredClone(before);
    after.state.now += 60;
    expect(moveCheck({ ...base, before, after })).toContain('Weltzeit');
  });

  it('zählt in Worten', () => {
    expect(movedCountText(214, 37)).toBe('214 Dateien, davon 37 Bilder');
    expect(movedCountText(1, 0)).toBe('Eine Datei, keine Bilder');
    expect(movedCountText(5, 1)).toBe('5 Dateien, davon ein Bild');
  });
});
