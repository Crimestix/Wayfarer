/** F01, F03, F04: frei schreiben, ohne Pflichtangaben und ohne neue Aufgaben. */
import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { createEntity } from '../../domain/schema';
import { gapCount, wikiGaps } from '../wiki/gaps';
import { patchPrep } from '../abend/actions';
import { saveHandout } from '../handouts/actions';
import { newDungeon } from '../dungeons/actions';
import { NO_TOOLS, pathAllowed } from '../../shell/tools';
import { materialChoices } from './material';
import { importedWithoutEntry, recentWork, textsWithoutEntry } from './model';
import { draftTitle, startFreeText } from './writing';

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  return { db, data: () => db.getSnapshot() };
}

describe('F01: frei schreiben', () => {
  it('ein Text ohne Namen heißt „Entwurf“, der nächste „Entwurf 2“', async () => {
    const { db, data } = await setup();
    const first = startFreeText(db)!;
    expect(first.created).toBe(true);
    expect(first.entity).toBeNull();
    expect(first.article!.title).toBe('Entwurf');
    expect(draftTitle(data().articles)).toBe('Entwurf 2');
    expect(startFreeText(db)!.article!.title).toBe('Entwurf 2');
  });

  it('mit Namen trägt er den Namen – und es gibt keinen zweiten gleichen Namens', async () => {
    const { db } = await setup();
    const a = startFreeText(db, 'Reise nach Norden')!;
    const b = startFreeText(db, 'Reise nach Norden')!;
    expect(b.created).toBe(false);
    expect(b.article!.id).toBe(a.article!.id);
  });
});

describe('F03: ein kurzer freier Text ist keine offene Arbeit', () => {
  it('zählt weder bei „Noch zu schreiben“ noch als zu sortieren', async () => {
    const { db, data } = await setup();
    const before = gapCount(wikiGaps(data()));
    startFreeText(db, 'Reise nach Norden');
    expect(gapCount(wikiGaps(data()))).toBe(before);
    // In „Ohne Kategorie“ steht er (erreichbar), als Aufgabe zählt er nicht.
    expect(textsWithoutEntry(data()).map((a) => a.title)).toContain('Reise nach Norden');
    expect(importedWithoutEntry(data()).map((a) => a.title)).not.toContain('Reise nach Norden');
  });
});

describe('F04: Weiterarbeiten', () => {
  it('zeigt eigenständige Texte und Einträge der Welt, jüngstes zuerst', async () => {
    const { db, data } = await setup();
    db.put('entities', createEntity({ kind: 'place', name: 'Hohenfurt' }));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const text = startFreeText(db, 'Reise nach Norden')!.article!;
    const work = recentWork(data(), 5);
    expect(work[0]).toMatchObject({ key: text.id, label: 'Text', href: `/wiki/${text.id}` });
    expect(work.map((w) => w.title)).toContain('Hohenfurt');
  });

  it('nimmt das offene Abend-Blatt und Handouts dazu – angeheftet werden sie nicht', async () => {
    const { db, data } = await setup();
    patchPrep(db, { start: 'Ein Schrei in der Nacht.' }, 'next');
    const letter = saveHandout(db, { title: 'Brief an Varek', text: 'Kommt allein.' });
    const work = recentWork(data(), 20);
    expect(work.find((w) => w.label === 'Abend-Blatt')).toMatchObject({
      title: 'Nächster Abend',
      href: '/abend',
      focus: { type: 'prep', which: 'next' },
    });
    expect(work.find((w) => w.key === letter.id)).toMatchObject({
      title: 'Brief an Varek',
      label: 'Handout',
      href: '/handouts',
      focus: { type: 'handout', id: letter.id },
    });
    const pinnable = materialChoices(data()).map((c) => c.label);
    expect(pinnable).not.toContain('Abend-Blatt');
    expect(pinnable).not.toContain('Handout');
  });

  it('lässt weg, was zu einem ausgeschalteten Werkzeug gehört', async () => {
    const { db, data } = await setup();
    const keller = newDungeon(db, 'Alter Keller')!;
    const letter = saveHandout(db, { title: 'Brief an Varek', text: 'Kommt allein.' });
    startFreeText(db, 'Reise nach Norden');
    const shown = (href: string) => pathAllowed(NO_TOOLS, href);
    const keys = recentWork(data(), 20, shown).map((w) => w.key);
    expect(keys).not.toContain(keller.id);
    expect(keys).not.toContain(letter.id);
    expect(recentWork(data(), 20, shown).map((w) => w.title)).toContain('Reise nach Norden');
    expect(materialChoices(data(), shown).map((c) => c.ref.id)).not.toContain(keller.id);
    expect(materialChoices(data()).map((c) => c.ref.id)).toContain(keller.id);
  });
});
