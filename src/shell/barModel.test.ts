import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../data/db';
import { elarisCampaign } from '../data/seed';
import { MemoryStore } from '../data/store';
import { createEntity } from '../domain/schema';
import { dateAside, placeLine } from './barModel';

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const realm = db.put('entities', createEntity({ kind: 'place', name: 'Morgenmark' }));
  const town = db.put(
    'entities',
    createEntity({ kind: 'place', name: 'Hohenfurt', place: { parentId: realm.id } }),
  );
  return { db, realm, town };
}

describe('Kopf: wo die Gruppe steht', () => {
  it('ohne Ort: offen, ein Klick wechselt den Ort', async () => {
    const { db } = await setup();
    const line = placeLine(db.getSnapshot());
    expect(line).toMatchObject({
      place: null,
      between: false,
      name: 'Aufenthaltsort offen',
      sub: 'Ort der Gruppe festlegen',
      lookup: false,
    });
  });

  it('mit Ort: der Name, darunter der Ort darüber; ein Klick schlägt nach', async () => {
    const { db, town, realm } = await setup();
    db.setState({ placeId: town.id });
    expect(placeLine(db.getSnapshot())).toMatchObject({
      name: 'Hohenfurt',
      sub: 'Morgenmark',
      lookup: true,
    });
    db.setState({ placeId: realm.id });
    expect(placeLine(db.getSnapshot()).sub).toBe('Aufenthaltsort der Gruppe');
  });

  it('nennt Wochentag und zweite Zeitrechnung, wenn es eine gibt', async () => {
    const { db } = await setup();
    const data = db.getSnapshot();
    const cal = data.campaign.calendar;
    const aside = dateAside(cal, data.state.now);
    expect(aside.length).toBeGreaterThan(0);
    if (cal.eras[1]) expect(aside).toContain(' · ');
    else expect(aside).not.toContain(' · ');
    expect(dateAside({ ...cal, eras: cal.eras.slice(0, 1) }, data.state.now)).not.toContain(' · ');
  });
});
