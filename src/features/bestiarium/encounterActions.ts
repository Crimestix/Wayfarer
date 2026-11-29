/**
 * Befehle für Begegnungen: anlegen, Wesen hinzufügen (jedes Exemplar mit eigenen Trefferpunkten),
 * Schaden und Heilung führen, zurücksetzen, löschen.
 */
import type { CampaignDb } from '../../data/db';
import { recordEntry } from '../../data/record';
import { hasStatBlock, nextFoeName, resolveCreature, statsOf } from '../../domain/creature';
import {
  createEncounter,
  newId,
  type CampaignData,
  type Encounter,
  type EncounterFoe,
  type FightOutcome,
} from '../../domain/schema';
import { setCreatureHp } from './actions';
import { encounterStoryId } from './model';
import { bookLosses, fieldFromStock } from './stockActions';

export function newEncounter(db: CampaignDb, name = ''): Encounter {
  const count = Object.keys(db.getSnapshot().encounters).length;
  return db.put(
    'encounters',
    createEncounter({
      name: name.trim() || `Begegnung ${count + 1}`,
      placeId: db.getSnapshot().state.placeId,
    }),
  );
}

export function updateEncounter(
  db: CampaignDb,
  id: string,
  patch: Partial<Pick<Encounter, 'name' | 'placeId' | 'notes'>>,
): void {
  if (db.getSnapshot().encounters[id]) db.patch('encounters', id, patch);
}

/**
 * Wo ein Einzelner schon steht – in anderen Begegnungen als `exceptId`. Ein Hinweis, nie ein
 * Verbot: Er kann trotzdem dazukommen.
 */
export function individualElsewhere(
  data: Pick<CampaignData, 'encounters' | 'creatures'>,
  creatureId: string,
  exceptId: string,
): Encounter[] {
  if (data.creatures[creatureId]?.kind !== 'individual') return [];
  return Object.values(data.encounters).filter(
    (encounter) =>
      encounter.id !== exceptId && encounter.foes.some((foe) => foe.creatureId === creatureId),
  );
}

/**
 * Fügt Exemplare eines Wesens hinzu. Ein Einzelner kommt einmal, mit seinem Namen; seine
 * Trefferpunkte bleiben an ihm (`creature.hpNow`), das Exemplar trägt keine eigenen. Von einer
 * Vorlage oder Variante heißen sie „Grubenschleicher 1“, „… 2“. Gibt einen Hinweis zurück, wenn
 * der Einzelne schon in einer anderen Begegnung steht – er kommt trotzdem dazu.
 */
export function addFoes(
  db: CampaignDb,
  id: string,
  creatureId: string,
  count = 1,
): { hint: string | null } {
  const data = db.getSnapshot();
  const encounter = data.encounters[id];
  const creature = data.creatures[creatureId];
  if (!encounter || !creature) return { hint: null };
  const foes: EncounterFoe[] = [...encounter.foes];
  const single = creature.kind === 'individual';
  for (let index = 0; index < Math.max(1, Math.min(30, Math.round(count))); index++) {
    foes.push({
      id: newId(),
      creatureId,
      name: single ? creature.name : nextFoeName(foes, creature.name),
      hp: null,
      struck: false,
      note: '',
      stockId: null,
      booked: false,
    });
    if (single) break;
  }
  db.patch('encounters', id, { foes });
  return {
    hint: single ? elsewhereHint(creature.name, individualElsewhere(data, creatureId, id)) : null,
  };
}

/** Was eine Zeile einer Würfeltabelle an Gegnern bringt: Wesen, Anzahl und Bau (`meeting.lair`). */
export interface MeetingFoe {
  creatureId: string;
  count: number;
  /** Der Bau, aus dem sie kommen – dann stehen sie über `fieldFromStock` in der Begegnung. */
  stockId: string | null;
}

/**
 * Macht aus einer gewürfelten Zeile eine Begegnung zum Führen (Reise, Lager, Hexkarte): mit Bau
 * über `fieldFromStock` – so zählen die Verluste danach am Bau (`bookLosses`) –, was der Bau nicht
 * mehr hergibt, und ohne Bau über `addFoes`. Ein Platzhalter-Wesen ohne Werte wird keine
 * Begegnung (null). `placeId` ist die Gegend, in der es geschieht.
 */
export function encounterFromMeeting(
  db: CampaignDb,
  name: string,
  foe: MeetingFoe,
  placeId: string | null = null,
): { encounterId: string; fromStock: number; undo: () => void } | null {
  const data = db.getSnapshot();
  if (!data.creatures[foe.creatureId] || !hasStatBlock(data.creatures, foe.creatureId)) return null;
  // Ein Einzelner kommt einmal.
  const single = data.creatures[foe.creatureId]!.kind === 'individual';
  const count = single ? 1 : Math.max(1, Math.round(foe.count));
  return db.batch(() => {
    const made = newEncounter(db, name);
    if (placeId) db.patch('encounters', made.id, { placeId });
    const fromStock = foe.stockId
      ? fieldFromStock(db, made.id, foe.stockId, foe.creatureId, count)
      : 0;
    if (count > fromStock) addFoes(db, made.id, foe.creatureId, count - fromStock);
    return {
      encounterId: made.id,
      fromStock,
      undo: () => {
        if (db.getSnapshot().encounters[made.id]) db.remove('encounters', made.id);
      },
    };
  });
}

/** „Krummzahn steht schon in „Hinterhalt am Kai“.“ – oder null. */
export function elsewhereHint(name: string, elsewhere: readonly Encounter[]): string | null {
  if (!elsewhere.length) return null;
  const names = elsewhere.map((encounter) => `„${encounter.name}“`);
  return elsewhere.length === 1
    ? `${name} steht schon in ${names[0]}.`
    : `${name} steht schon in ${elsewhere.length} Begegnungen: ${names.join(', ')}.`;
}

export function removeFoe(db: CampaignDb, id: string, foeId: string): void {
  const encounter = db.getSnapshot().encounters[id];
  if (encounter)
    db.patch('encounters', id, { foes: encounter.foes.filter((foe) => foe.id !== foeId) });
}

/**
 * Setzt die Trefferpunkte eines Exemplars – zwischen 0 und seinem Höchstwert. Bei einem Einzelnen
 * sind es seine eigenen (`setCreatureHp`), damit er verletzt bleibt, auch in der nächsten Begegnung.
 */
export function setFoeHp(db: CampaignDb, id: string, foeId: string, hp: number): void {
  const data = db.getSnapshot();
  const encounter = data.encounters[id];
  const foe = encounter?.foes.find((entry) => entry.id === foeId);
  const resolved = foe ? resolveCreature(data.creatures, foe.creatureId) : null;
  if (!encounter || !foe || !resolved) return;
  if (data.creatures[foe.creatureId]?.kind === 'individual') {
    db.batch(() => {
      setCreatureHp(db, foe.creatureId, hp);
      // Hier getroffen: Die Begegnung gilt als ausgetragen (`encounterFought`).
      const now = db.getSnapshot().encounters[id];
      if (now)
        db.patch('encounters', id, {
          foes: now.foes.map((entry) => (entry.id === foeId ? { ...entry, struck: true } : entry)),
        });
    });
    return;
  }
  const max = statsOf(resolved.block).hp;
  const next = Math.max(0, Math.min(max, Math.round(hp)));
  db.patch('encounters', id, {
    foes: encounter.foes.map((entry) =>
      entry.id === foeId ? { ...entry, hp: next >= max ? null : next } : entry,
    ),
  });
}

/**
 * Alle wieder unverletzt – die Begegnung beginnt von vorn. Wessen Verlust schon in einem Bestand
 * verbucht ist, bleibt besiegt: Er fehlt dort. Ein Einzelner wird dabei geheilt – seine
 * Trefferpunkte gehören ihm, also gilt das auch außerhalb dieser Begegnung.
 */
export function resetEncounter(db: CampaignDb, id: string): void {
  const data = db.getSnapshot();
  const encounter = data.encounters[id];
  if (!encounter) return;
  const healed = new Set(
    encounter.foes
      .filter((foe) => !foe.booked && data.creatures[foe.creatureId]?.kind === 'individual')
      .map((foe) => foe.creatureId),
  );
  db.batch(() => {
    for (const creatureId of healed) db.patch('creatures', creatureId, { hpNow: null });
    db.patch('encounters', id, {
      foes: encounter.foes.map((foe) => (foe.booked ? foe : { ...foe, hp: null, struck: false })),
    });
    // Ältere Stände führten die Wunden eines Einzelnen auch an Exemplaren anderer Begegnungen:
    // Geheilt ist er überall – dort bleibt nur, dass er getroffen wurde.
    for (const other of Object.values(db.getSnapshot().encounters))
      if (
        other.id !== id &&
        other.foes.some((foe) => healed.has(foe.creatureId) && !foe.booked && foe.hp !== null)
      )
        db.patch('encounters', other.id, {
          foes: other.foes.map((foe) =>
            healed.has(foe.creatureId) && !foe.booked && foe.hp !== null
              ? { ...foe, hp: null, struck: true }
              : foe,
          ),
        });
  });
}

export function removeEncounter(db: CampaignDb, id: string): void {
  const data = db.getSnapshot();
  if (!data.encounters[id]) return;
  db.batch(() => {
    // Ein Kampf zu ihr endet mit (sein Logbuch bleibt) – sonst stünde er für immer vorn.
    for (const fight of Object.values(data.fights))
      if (fight.encounterId === id && fight.status === 'running')
        db.patch('fights', fight.id, { status: 'ended' });
    db.remove('encounters', id);
  });
}

/**
 * „Kampf festhalten“ am Ende einer Begegnung: eine Zeile der Art „Kampf“ mit dieser Begegnung
 * (über `recordEntry`, am Ort der Begegnung, bei ihrer Geschichte), auf Wunsch zugleich die
 * Verluste im Bestand (`bookLosses`). `undo` nimmt beides zurück. Wer die Zeile später in der
 * Chronik löscht, nimmt nur die Zeile – die Verluste bleiben verbucht (die Zeile hat keine
 * Wirkung, die Verluste stehen am Bestand).
 */
export function recordFight(
  db: CampaignDb,
  encounterId: string,
  options: { outcome: FightOutcome; book: boolean; fightId?: string | null },
): { entryId: string; booked: number; undo: () => void } | { problem: string } {
  const data = db.getSnapshot();
  const encounter = data.encounters[encounterId];
  if (!encounter) return { problem: 'Diese Begegnung gibt es nicht mehr.' };
  const placeId =
    encounter.placeId && data.entities[encounter.placeId]?.kind === 'place'
      ? encounter.placeId
      : undefined;
  return db.batch(() => {
    const recorded = recordEntry(db, {
      kind: 'fight',
      text: encounter.name,
      ...(placeId ? { placeId } : {}),
      storyId: encounterStoryId(data, encounterId),
      fight: { outcome: options.outcome, encounterId, fightId: options.fightId ?? null },
    });
    if ('problem' in recorded) return recorded;
    const losses = options.book ? bookLosses(db, encounterId) : null;
    return {
      entryId: recorded.entry.id,
      booked: losses?.count ?? 0,
      undo: () =>
        db.batch(() => {
          losses?.undo();
          if (db.getSnapshot().chronicle[recorded.entry.id]) recorded.undo();
        }),
    };
  });
}

/** Die Zeilen der Chronik, die diese Begegnung als Kampf festhalten – die jüngste zuerst. */
export function fightsOf(
  data: Pick<CampaignData, 'chronicle'>,
  encounterId: string,
): CampaignData['chronicle'][string][] {
  return Object.values(data.chronicle)
    .filter((entry) => entry.kind === 'fight' && entry.fight?.encounterId === encounterId)
    .sort((a, b) => b.at - a.at);
}
