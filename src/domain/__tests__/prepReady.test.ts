/**
 * Paket 1.4: Abend-Blatt und Spieltisch zeigen, was bereitliegt – Personen und Orte des Blatts
 * zählen, „Im Blick“ liest die Personen des Blatts mit, Notfall-Namen werden am Tisch Personen,
 * und Handouts einer Geschichte im Spiel stehen bei ihr. Erfundene Welt.
 */
import { describe, expect, it } from 'vitest';
import { endSession, moveParty, startSession } from '../../data/actions';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { setOnSheet } from '../../features/abend/actions';
import { newStory } from '../../features/faeden/actions';
import { giveHandout, saveHandout } from '../../features/handouts/actions';
import { spareToTable } from '../../features/tisch/commands';
import { inViewFromSheet, inViewIds } from '../../features/tisch/peek';
import { playView, readyHandouts } from '../play';
import { prepHasContent, prepView } from '../prep';
import { createEntity } from '../schema';

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  endSession(db);
  return { db, data: () => db.getSnapshot() };
}

describe('Was auf dem Blatt bereitliegt', () => {
  it('ein Blatt nur mit Personen hat Inhalt, und „Im Blick“ liest sie mit', async () => {
    const { db, data } = await setup();
    const wirt = db.put('entities', createEntity({ kind: 'person', name: 'Odo Kesselbrand' }));
    expect(prepHasContent(data(), prepView(data()).content)).toBe(false);
    setOnSheet(db, 'personIds', wirt.id, true);
    expect(prepHasContent(data(), prepView(data()).content)).toBe(true);
    // Gelesen, nie kopiert: `state.inView` bleibt leer.
    expect(inViewIds(data())).toEqual([wirt.id]);
    expect(data().state.inView).toEqual([]);
    expect(inViewFromSheet(data(), wirt.id)).toBe(true);
    // Vom Blatt genommen, steht sie auch nicht mehr im Blick.
    setOnSheet(db, 'personIds', wirt.id, false);
    expect(inViewIds(data())).toEqual([]);
  });

  it('ein Blatt nur mit Orten hat Inhalt', async () => {
    const { db, data } = await setup();
    const steg = db.put('entities', createEntity({ kind: 'place', name: 'Nebelsteg' }));
    setOnSheet(db, 'placeIds', steg.id, true);
    expect(prepHasContent(data(), prepView(data()).content)).toBe(true);
  });

  it('während des Abends zählt das Blatt des Abends, nicht das offene für den nächsten', async () => {
    const { db, data } = await setup();
    const heute = db.put('entities', createEntity({ kind: 'person', name: 'Ilka Rabenstein' }));
    const morgen = db.put('entities', createEntity({ kind: 'person', name: 'Bero Sandmann' }));
    setOnSheet(db, 'personIds', heute.id, true);
    startSession(db);
    setOnSheet(db, 'personIds', morgen.id, true, 'next');
    expect(inViewIds(data())).toEqual([heute.id]);
  });
});

describe('Namen für den Notfall am Tisch', () => {
  it('wird eine Platzhalter-Person am Ort der Gruppe, im Blick – mit Rückgängig', async () => {
    const { db, data } = await setup();
    const schenke = db.put('entities', createEntity({ kind: 'place', name: 'Zum Krummen Kahn' }));
    moveParty(db, schenke.id);
    const result = spareToTable(db, 'Fenna Moorbach', 'Wirtin')!;
    expect(result.created).toBe(true);
    const fenna = data().entities[result.entity.id]!;
    expect(fenna.kind).toBe('person');
    expect(fenna.stub).toBe(true);
    expect(fenna.tagline).toBe('Wirtin');
    expect(fenna.kind === 'person' && fenna.person.placeId).toBe(schenke.id);
    expect(inViewIds(data())).toContain(fenna.id);
    result.undo();
    expect(data().entities[fenna.id]).toBeUndefined();
    expect(data().state.inView).toEqual([]);
  });

  it('nimmt einen vorhandenen Namen nur in den Blick', async () => {
    const { db, data } = await setup();
    const da = db.put('entities', createEntity({ kind: 'person', name: 'Fenna Moorbach' }));
    const result = spareToTable(db, 'Fenna Moorbach', 'Wirtin')!;
    expect(result.created).toBe(false);
    expect(result.entity.id).toBe(da.id);
    expect(inViewIds(data())).toEqual([da.id]);
    result.undo();
    expect(data().entities[da.id]).toBeDefined();
    expect(data().state.inView).toEqual([]);
  });
});

describe('Handouts einer Geschichte im Spiel', () => {
  it('stehen bei ihr, bis sie übergeben sind', async () => {
    const { db, data } = await setup();
    const story = newStory(db, { title: 'Die Schuld des Fährmanns', inPlay: true });
    const brief = saveHandout(db, { title: 'Brief an den Zöllner', storyId: story.id });
    saveHandout(db, { title: 'Ein fremder Zettel' });
    const card = playView(data()).cards.find((play) => play.card.story?.id === story.id)!;
    expect(card.handouts.map((handout) => handout.id)).toEqual([brief.id]);
    const undo = giveHandout(db, brief.id)!;
    expect(readyHandouts(data(), story.id)).toEqual([]);
    undo();
    expect(readyHandouts(data(), story.id).map((handout) => handout.id)).toEqual([brief.id]);
  });
});
