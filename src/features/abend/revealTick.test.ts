import { describe, expect, it } from 'vitest';
import { endSession, startSession } from '../../data/actions';
import { CampaignDb } from '../../data/db';
import { recordEntry, removeRecorded } from '../../data/record';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { playerBook } from '../../domain/playerBook';
import { prepView, sceneOfText, secretOfText } from '../../domain/prep';
import { recap, recapEntries } from '../../domain/recap';
import { patchPrep, setSceneDone, setSecretRevealed } from './actions';

async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  endSession(db);
  const data = () => db.getSnapshot();
  const reveals = () => Object.values(data().chronicle).filter((entry) => entry.kind === 'reveal');
  const revealed = (id: string) =>
    !!prepView(data()).content.secrets.find((secret) => secret.id === id)?.revealed;
  return { db, data, reveals, revealed };
}

describe('Der Haken „aufgedeckt“ am Blatt', () => {
  it('schreibt dieselbe Zeile wie „Festhalten → Aufgedeckt“ – Chronik, Spielerbuch, Rückblick', async () => {
    const { db, data, reveals, revealed } = await setup();
    const told = secretOfText('Der Zöllner hat das Geld selbst genommen');
    patchPrep(db, { secrets: [told] });
    const session = startSession(db);

    setSecretRevealed(db, told.id, true);
    expect(revealed(told.id)).toBe(true);
    const lines = reveals();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      text: 'Der Zöllner hat das Geld selbst genommen',
      sessionId: session.id,
      reveal: { prepSecretId: told.id, applied: true },
    });
    expect(
      prepView(data()).content.secrets.find((secret) => secret.id === told.id)?.revealedAt,
    ).toBe(lines[0]!.at);
    // Das Spielerbuch und „Letztes Mal“ lesen die Chronik.
    const book = playerBook(data());
    expect(JSON.stringify(book)).toContain('Der Zöllner hat das Geld selbst genommen');
    expect(recapEntries(data(), session.id).entries.map((entry) => entry.id)).toContain(
      lines[0]!.id,
    );

    // Noch einmal abgehakt: keine zweite Zeile.
    setSecretRevealed(db, told.id, true);
    expect(reveals()).toHaveLength(1);

    // Zurück: genau diese Zeile geht, das Blatt steht wie vorher.
    setSecretRevealed(db, told.id, false);
    expect(reveals()).toHaveLength(0);
    expect(revealed(told.id)).toBe(false);
  });

  it('schreibt keine zweite Zeile, wenn das Festhalten es schon aufgedeckt hat', async () => {
    const { db, reveals, revealed } = await setup();
    const told = secretOfText('Das Boot gehört Mira');
    patchPrep(db, { secrets: [told] });
    startSession(db);
    const result = recordEntry(db, {
      kind: 'reveal',
      text: 'Mira gibt zu, dass das Boot ihr gehört.',
      reveal: { prepSecretId: told.id },
    });
    expect('entry' in result).toBe(true);
    expect(revealed(told.id)).toBe(true);
    setSecretRevealed(db, told.id, true);
    expect(reveals()).toHaveLength(1);

    // Den eigenen Wortlaut des Spielleiters nimmt der Haken nicht weg – nur das Blatt.
    setSecretRevealed(db, told.id, false);
    expect(revealed(told.id)).toBe(false);
    expect(reveals()).toHaveLength(1);
    // Wieder abgehakt: Die Zeile gilt wieder, statt einer zweiten.
    setSecretRevealed(db, told.id, true);
    expect(revealed(told.id)).toBe(true);
    expect(reveals()).toHaveLength(1);
  });

  it('Löschen der Zeile in der Chronik nimmt auch den Haken zurück', async () => {
    const { db, reveals, revealed } = await setup();
    const told = secretOfText('Der Turm steht auf einer Gruft');
    patchPrep(db, { secrets: [told] });
    startSession(db);
    setSecretRevealed(db, told.id, true);
    removeRecorded(db, reveals()[0]!.id);
    expect(revealed(told.id)).toBe(false);
  });

  it('wirkt auch beim Vorbereiten, ohne laufenden Abend', async () => {
    const { db, reveals, revealed } = await setup();
    const told = secretOfText('Die Glocke läutet nur für Tote');
    patchPrep(db, { secrets: [told] });
    setSecretRevealed(db, told.id, true);
    expect(revealed(told.id)).toBe(true);
    expect(reveals()).toHaveLength(1);
    setSecretRevealed(db, told.id, false);
    expect(revealed(told.id)).toBe(false);
    expect(reveals()).toHaveLength(0);
  });
});

describe('Der Haken an Übriggebliebenem', () => {
  it('hakt ein Geheimnis vom letzten Abend auf dem nächsten Blatt ab – eine Zeile, zurück ohne Rest', async () => {
    const { db, reveals, revealed } = await setup();
    const told = secretOfText('Der Abt kennt den Weg unter dem Kloster');
    patchPrep(db, { secrets: [told] });
    startSession(db);
    endSession(db);
    // Nicht aufgedeckt: Es liegt als Übriges auf dem nächsten Blatt.
    expect(revealed(told.id)).toBe(false);
    setSecretRevealed(db, told.id, true);
    expect(revealed(told.id)).toBe(true);
    expect(reveals()).toHaveLength(1);
    setSecretRevealed(db, told.id, true);
    expect(reveals()).toHaveLength(1);
    setSecretRevealed(db, told.id, false);
    expect(revealed(told.id)).toBe(false);
    expect(reveals()).toHaveLength(0);
  });
});

describe('„Letztes Mal“ nennt gespielte Szenen', () => {
  it('liest die abgehakten Szenen vom Blatt des Abends', async () => {
    const { db, data } = await setup();
    const played = sceneOfText('Der Fährmann verlangt Salz');
    const waiting = sceneOfText('Die Krähen legen an');
    patchPrep(db, { scenes: [played, waiting] });
    startSession(db);
    setSceneDone(db, played.id, true);
    endSession(db);
    expect(recap(data())?.played).toEqual(['Der Fährmann verlangt Salz']);

    // Der nächste Abend: Die übrig gebliebene Szene wird dort gespielt – der Rückblick auf ihn
    // nennt nur sie, nicht die vom Abend davor.
    startSession(db);
    setSceneDone(db, waiting.id, true);
    endSession(db);
    expect(recap(data())?.played).toEqual(['Die Krähen legen an']);
  });
});
