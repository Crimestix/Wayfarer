import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { createEntity, type Place } from '../../domain/schema';
import { addBastion, patchBastion } from '../../features/bastion/actions';
import { blurChanged, blurFieldController, fieldKey, type BlurTarget } from '../blurField';

/** Ein Feld, wie der Browser es führt: `defaultValue` ist der Ausgang beim Anzeigen. */
const fieldOf = (stored: string): BlurTarget => ({ value: stored, defaultValue: stored });

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const keep = db.put('entities', createEntity({ kind: 'place', name: 'Graufeste' })) as Place;
  const bastion = addBastion(db, 'Graufeste', keep.id);
  patchBastion(db, bastion.id, { events: '1–50: Alles ruhig' });
  const events = () => db.getSnapshot().bastions[bastion.id]!.events;
  const field = () =>
    blurFieldController((value) => patchBastion(db, bastion.id, { events: value }));
  return { db, bastion, events, field };
}

describe('Felder ohne eigenen Zustand', () => {
  it('erkennen, ob sich etwas geändert hat', () => {
    expect(blurChanged({ value: 'a', defaultValue: 'a' })).toBe(false);
    expect(blurChanged({ value: 'b', defaultValue: 'a' })).toBe(true);
  });

  it('tragen den gespeicherten Wert im Schlüssel', () => {
    expect(fieldKey('b1', 'alt')).not.toBe(fieldKey('b1', 'neu'));
    expect(fieldKey('b1', 3)).toBe('b1:3');
    expect(fieldKey('b1', null)).toBe('b1:');
  });

  it('drehen eine Fassung von außen nicht zurück, wenn man nur hinein- und herausklickt', async () => {
    const { db, bastion, events, field } = await setup();
    // Das Feld zeigt den alten Stand …
    const shown = fieldOf(events());
    const control = field();
    // … dann kommt die Fassung vom anderen Rechner herein.
    db.patch('bastions', bastion.id, { events: '1–50: Sturm zieht auf' });
    control.focus(shown);
    control.blur(shown);
    expect(events()).toBe('1–50: Sturm zieht auf');
  });

  it('zeigen nach der Übernahme die neue Fassung und schreiben, was man tippt', async () => {
    const { db, bastion, events, field } = await setup();
    const oldKey = fieldKey(bastion.id, events());
    db.patch('bastions', bastion.id, { events: '1–50: Sturm zieht auf' });
    const newKey = fieldKey(bastion.id, events());
    // Neuer Schlüssel = neues Feld mit der neuen Fassung.
    expect(newKey).not.toBe(oldKey);
    const shown = fieldOf(events());
    const control = field();
    control.focus(shown);
    shown.value = '1–50: Sturm zieht auf\n51–60: Besuch';
    control.blur(shown);
    expect(events()).toBe('1–50: Sturm zieht auf\n51–60: Besuch');
  });

  it('schreiben vor dem Schließen und danach nicht noch einmal', async () => {
    const { db, bastion, events, field } = await setup();
    const shown = fieldOf(events());
    const control = field();
    control.focus(shown);
    shown.value = 'Getippt';
    control.flush();
    expect(events()).toBe('Getippt');
    // Von außen geändert – das Verlassen schreibt das schon Geschriebene nicht noch einmal.
    db.patch('bastions', bastion.id, { events: 'Von außen' });
    control.blur(shown);
    expect(events()).toBe('Von außen');
  });

  it('schreiben beim Abbau, was noch offen ist', async () => {
    const { events, field } = await setup();
    const shown = fieldOf(events());
    const control = field();
    control.focus(shown);
    shown.value = 'Noch offen';
    control.dispose();
    expect(events()).toBe('Noch offen');
  });
});
