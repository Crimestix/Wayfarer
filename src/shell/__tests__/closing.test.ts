import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { createEntity, type Entity } from '../../domain/schema';
import { writtenHandOver } from '../../ui/writtenDraft';
import { saveBeforeClosing } from '../closing';

/** Ein Textfeld, das erst beim Verlassen schreibt (`onBlur → db.patch`), ohne Browser. */
function fieldThatWritesOnLeave(db: CampaignDb, id: string) {
  const doc = {
    body: {},
    activeElement: null as { blur: () => void; typed: string } | null,
  };
  const field = {
    typed: '',
    blur() {
      db.patch('entities', id, { notes: field.typed });
      doc.activeElement = null;
    },
  };
  return {
    doc,
    focusAndType(text: string) {
      doc.activeElement = field;
      field.typed = text;
    },
  };
}

describe('Schließen schreibt, was gerade getippt wird', () => {
  it('verlässt das Feld mit der Schreibmarke, bevor gespeichert wird', async () => {
    const store = new MemoryStore();
    const db = await CampaignDb.create(store, elarisCampaign());
    const brann = db.put('entities', createEntity({ kind: 'person', name: 'Brann' }));
    await db.flush();
    const field = fieldThatWritesOnLeave(db, brann.id);
    field.focusAndType('Schuldet der Gilde noch Geld');

    expect(await saveBeforeClosing(db, field.doc)).toBe(true);
    expect((db.getSnapshot().entities[brann.id] as Entity).notes).toBe(
      'Schuldet der Gilde noch Geld',
    );
    // Und es steht auf der Platte, nicht nur im Abbild.
    const file = [...store.files].find(([path]) => path.includes(brann.id));
    expect(file?.[1]).toContain('Schuldet der Gilde noch Geld');
    expect(db.hasUnsavedChanges()).toBe(false);
  });

  it('ohne Feld mit Schreibmarke speichert es einfach', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    expect(await saveBeforeClosing(db, { activeElement: null })).toBe(true);
  });
});

describe('Ein Feld auf einem Blatt übergibt seinen Text nur einmal', () => {
  it('schreibt beim Abbau, was noch ungeschrieben ist', () => {
    const saved: string[] = [];
    const handOver = writtenHandOver();
    // Getippt, nie verlassen – das Feld verschwindet (Seite gewechselt).
    expect(handOver.commit('Ein Satz', '', (t) => saved.push(t))).toBe(true);
    expect(saved).toEqual(['Ein Satz']);
  });

  it('Verlassen, Schließen und Abbau hintereinander schreiben nicht doppelt', () => {
    const saved: string[] = [];
    const handOver = writtenHandOver();
    const save = (t: string) => saved.push(t);
    handOver.commit('Neue Zeile', '', save); // Verlassen
    handOver.commit('Neue Zeile', '', save); // Schließen der App
    handOver.commit('Neue Zeile', '', save); // Abbau
    expect(saved).toEqual(['Neue Zeile']);
    // Weitergetippt: wieder ungeschrieben.
    handOver.commit('Neue Zeile und mehr', '', save);
    expect(saved).toEqual(['Neue Zeile', 'Neue Zeile und mehr']);
  });

  it('schreibt nichts, wenn der Text dem gespeicherten gleicht', () => {
    const saved: string[] = [];
    const handOver = writtenHandOver();
    expect(handOver.commit('gleich', 'gleich', (t) => saved.push(t))).toBe(false);
    handOver.commit('a', '', (t) => saved.push(t));
    handOver.reset(); // Der Wert hat sich geändert (gespeichert oder von außen).
    handOver.commit('a', '', (t) => saved.push(t));
    expect(saved).toEqual(['a', 'a']);
  });
});
