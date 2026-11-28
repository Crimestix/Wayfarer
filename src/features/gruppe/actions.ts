/** Befehle des Bereichs „Gefährten“. Alles, was mehrere Dokumente ändert, läuft hierüber. */
import { logEntry, placeMember, setAttitude } from '../../data/actions';
import { switchPlan } from '../../domain/body';
import { awayPlaceOf, frontOf, groupOf, isSplit, settleGroups, syncedGroups } from '../../domain/party';
import type { CampaignDb } from '../../data/db';
import type { AttitudeMode } from '../../domain/attitudeSetting';
import { findRelation } from '../../domain/derive';
import {
  createEntity,
  createRelation,
  type Character,
  type PlayState,
  type Relation,
} from '../../domain/schema';
import type { WorldTime } from '../../domain/time/calendar';
import {
  addCustomCondition,
  adjustHp,
  clickExhaustionMark,
  toggleCondition,
  type DraftResult,
} from './model';

type Details = Character['character'];

function getCharacter(db: CampaignDb, id: string): Character | null {
  const entity = db.getSnapshot().entities[id];
  return entity?.kind === 'character' ? entity : null;
}

/** Ändert einzelne Spielwerte eines Gefährten. */
export function patchCharacter(db: CampaignDb, id: string, change: Partial<Details>): void {
  const current = getCharacter(db, id);
  if (!current) return;
  db.put('entities', { ...current, character: { ...current.character, ...change } });
}

// ── Zwei Gefährten, ein Körper (`domain/body.ts`) ─────────────────────────

/**
 * Wechselt, wer den Körper kontrolliert: Schaden, Zustände, Erschöpfung, Platz in Teilgruppe und
 * Marschordnung und Wirkungen am Körper gehen mit. Keine Nachfrage, nichts in der Chronik. Gibt
 * „Rückgängig“ zurück (ein zweiter Wechsel); null, wenn es keinen Partner gibt.
 */
export function switchBody(db: CampaignDb, characterId: string): (() => void) | null {
  const plan = switchPlan(db.getSnapshot(), characterId);
  if (!plan) return null;
  db.batch(() => {
    patchCharacter(db, plan.fromId, plan.from);
    patchCharacter(db, plan.toId, plan.to);
    db.setState(plan.state);
    for (const timer of plan.timers)
      db.patch('timers', timer.id, { refs: timer.refs, participants: timer.participants });
  });
  return () => {
    switchBody(db, plan.toId);
  };
}

/**
 * Fällt beim Neuordnen der Teilgruppen die vorderste weg, ginge die Weltzeit zurück – was bis
 * dahin eingetreten war, stünde in der Zukunft. Dann rückt die Teilgruppe dessen, der die
 * Kontrolle hat, auf die alte vorderste Uhr nach (eingetreten ist bis dahin schon alles).
 */
export function keepFront(
  next: Pick<PlayState, 'groups' | 'leadId' | 'now' | 'placeId'>,
  front: WorldTime,
  memberId: string,
): Pick<PlayState, 'groups' | 'leadId' | 'now' | 'placeId'> {
  if (Math.max(next.now, ...next.groups.map((group) => group.now)) >= front) return next;
  if (!next.groups.length) return { ...next, now: front };
  const home = next.groups.find((group) => group.memberIds.includes(memberId)) ?? next.groups[0]!;
  return {
    ...next,
    now: home.id === next.leadId ? front : next.now,
    groups: next.groups.map((group) => (group.id === home.id ? { ...group, now: front } : group)),
  };
}

/**
 * Verbindet zwei Gefährten zu einem Körper; `controlId` hat die Kontrolle (Vorgabe: der erste).
 * Bestehende Verbindungen beider werden gelöst. Gibt „Rückgängig“ zurück.
 */
export function linkBody(db: CampaignDb, a: string, b: string, controlId = a): (() => void) | null {
  const first = getCharacter(db, a);
  const second = getCharacter(db, b);
  if (!first || !second || a === b) return null;
  const before = [first, second];
  const state = db.getSnapshot().state;
  const party = {
    groups: state.groups,
    leadId: state.leadId,
    now: state.now,
    placeId: state.placeId,
  };
  db.batch(() => {
    for (const id of [a, b]) unlinkBody(db, id);
    patchCharacter(db, a, { bodyWith: b, resting: controlId !== a });
    patchCharacter(db, b, { bodyWith: a, resting: controlId !== b });
    // Getrennte Wege: Der Körper steht dort, wo der steht, der die Kontrolle hat.
    const restingId = controlId === a ? b : a;
    const data = db.getSnapshot();
    if (isSplit(data))
      db.setState(
        keepFront(
          settleGroups(
            syncedGroups(data.state).map((group) => ({
              ...group,
              memberIds: group.memberIds.filter((id) => id !== restingId),
            })),
            data.state.leadId,
            data.state,
          ),
          frontOf(data),
          controlId,
        ),
      );
  });
  return () =>
    db.batch(() => {
      for (const entity of before) db.put('entities', entity);
      if (party.groups.length) db.setState(party);
    });
}

/**
 * Löst die Verbindung: Beide sind danach eigene Gefährten, keiner ruht mehr. Getrennte Wege: Wer
 * geruht hat, steht danach in der Teilgruppe dessen, der die Kontrolle hatte.
 */
export function unlinkBody(db: CampaignDb, characterId: string): void {
  const self = getCharacter(db, characterId);
  const otherId = self?.character.bodyWith;
  if (!self || !otherId) return;
  const data = db.getSnapshot();
  const [controlId, restingId] = self.character.resting
    ? [otherId, characterId]
    : [characterId, otherId];
  const home = isSplit(data) ? groupOf(data, controlId) : null;
  db.batch(() => {
    patchCharacter(db, characterId, { bodyWith: null, resting: false });
    const other = getCharacter(db, otherId);
    if (other?.character.bodyWith === characterId)
      patchCharacter(db, otherId, { bodyWith: null, resting: false });
    if (home)
      db.setState({
        groups: db.getSnapshot().state.groups.map((group) => ({
          ...group,
          memberIds:
            group.id === home.id
              ? [...new Set([...group.memberIds, restingId])]
              : group.memberIds.filter((id) => id !== restingId),
        })),
      });
  });
}

/** Klick auf eine Erschöpfungsmarke. */
export function clickExhaustion(db: CampaignDb, id: string, mark: number): void {
  const current = getCharacter(db, id);
  if (!current) return;
  patchCharacter(db, id, { exhaustion: clickExhaustionMark(current.character.exhaustion, mark) });
}

export function toggleCharacterCondition(db: CampaignDb, id: string, name: string): void {
  const current = getCharacter(db, id);
  if (!current) return;
  patchCharacter(db, id, { conditions: toggleCondition(current.character.conditions, name) });
}

/** Schaden (negativ) oder Heilung (positiv). Beginnt bei den maximalen Trefferpunkten, wenn noch nichts mitgeführt wird. */
export function changeHp(db: CampaignDb, id: string, delta: number): void {
  const current = getCharacter(db, id);
  if (!current) return;
  const { hp, hpMax } = current.character;
  patchCharacter(db, id, { hp: adjustHp(hp, hpMax, delta) });
}

/** Legt einen eigenen Zustand für die Kampagne an (falls neu) und setzt ihn beim Gefährten. */
export function addOwnCondition(db: CampaignDb, id: string | null, name: string, rule = ''): void {
  const campaign = db.getSnapshot().campaign;
  const next = addCustomCondition(campaign.customConditions, name, rule);
  db.batch(() => {
    if (next.length !== campaign.customConditions.length)
      db.setCampaign({ customConditions: next });
    const current = id ? getCharacter(db, id) : null;
    const clean = name.trim().replace(/\s+/g, ' ');
    if (current && clean && !current.character.conditions.some((c) => c === clean))
      patchCharacter(db, current.id, {
        conditions: toggleCondition(
          current.character.conditions.filter((c) => c !== clean),
          clean,
        ),
      });
  });
}

/** Entfernt einen eigenen Zustand aus der Liste der Kampagne. Wer ihn gerade hat, behält ihn. */
export function removeOwnCondition(db: CampaignDb, name: string): void {
  const campaign = db.getSnapshot().campaign;
  db.setCampaign({ customConditions: campaign.customConditions.filter((c) => c.name !== name) });
}

/** Satz für die Chronik, wenn ein Gefährte mit altem Aufenthalt zur Gruppe zurückkehrt. */
function placeChangeText(name: string): string {
  return `${name} ist wieder bei der Gruppe.`;
}

export interface PlaceChangeResult {
  /** Stellt den vorigen Aufenthaltsort wieder her und nimmt die Chroniknotiz zurück. */
  undo: () => void;
  text: string;
}

/**
 * Ein Gefährte trennt sich von der Gruppe (placeId) oder stößt wieder zu ihr (null). Wo er ist,
 * sagt nur seine Teilgruppe (`placeMember`): eine Teilgruppe aus einer Person mit eigener Uhr,
 * zurück führt sie mit der geleiteten zusammen. Ein Aufenthalt aus einem früheren Stand
 * (`character.placeId`, bei einem, der nicht dabei ist) wird nur noch geleert, nie gesetzt.
 * null, wenn sich nichts ändert; `problem`, wenn es nicht geht.
 */
export function moveCharacter(
  db: CampaignDb,
  id: string,
  placeId: string | null,
): PlaceChangeResult | { problem: string } | null {
  const current = getCharacter(db, id);
  if (!current) return null;
  const before = current.character.placeId;
  if (before !== null && placeId === null) {
    const text = placeChangeText(current.name);
    const data = db.getSnapshot();
    const entry = db.batch(() => {
      patchCharacter(db, id, { placeId: null });
      return logEntry(db, { text, refs: [id, before], placeId: data.state.placeId });
    });
    return {
      text,
      undo: () =>
        db.batch(() => {
          patchCharacter(db, id, { placeId: before });
          db.remove('chronicle', entry.id);
        }),
    };
  }
  const moved = placeMember(db, id, placeId);
  if (!moved || 'problem' in moved) return moved;
  return { text: moved.text, undo: moved.undo };
}

/** Was beim Speichern des Dialogs mit dem Aufenthaltsort geschah (für eine Meldung). */
export type PlaceOutcome = PlaceChangeResult | { problem: string } | null;

/**
 * Legt einen Gefährten an (id = null) oder speichert die Eingaben des Dialogs. Gibt die ID zurück.
 * Der Aufenthaltsort des Dialogs (`character.placeId` der Eingabe) wird nie am Gefährten
 * gespeichert, sondern geht über `moveCharacter` – was dabei geschah, erfährt `onPlace`.
 */
export function saveCharacter(
  db: CampaignDb,
  id: string | null,
  value: NonNullable<DraftResult['value']>,
  onPlace?: (outcome: PlaceOutcome) => void,
): string {
  const current = id ? getCharacter(db, id) : null;
  const wanted = value.character.placeId;
  if (current) {
    const shown = awayPlaceOf(db.getSnapshot(), current.id);
    db.batch(() => {
      db.put('entities', {
        ...current,
        name: value.name,
        tagline: value.tagline,
        image: value.image,
        character: {
          ...value.character,
          placeId: current.character.placeId,
          bodyWith: current.character.bodyWith,
          resting: current.character.resting,
        },
      });
      // Trennen und Zurückkehren steht immer in der Chronik – auch wenn es im Dialog geschieht.
      if (wanted !== shown) {
        const outcome = moveCharacter(db, current.id, wanted);
        onPlace?.(outcome);
      }
    });
    return current.id;
  }
  const made = db.put(
    'entities',
    createEntity({
      kind: 'character',
      name: value.name,
      tagline: value.tagline,
      image: value.image,
      character: { ...value.character, placeId: null },
    }),
  ).id;
  if (wanted !== null) {
    const outcome = moveCharacter(db, made, wanted);
    onPlace?.(outcome);
  }
  return made;
}

export interface BondInput {
  /** Von wem die Beziehung ausgeht (Person, Fraktion …). */
  fromId: string;
  /** Der Gefährte, auf den sie sich richtet. */
  characterId: string;
  type: string;
  label: string;
  attitude: number | null;
  note: string;
  secret: boolean;
  ended: boolean;
  /** „War schon so“: die Haltung ohne Eintrag in der Chronik (`setAttitude`). */
  mode?: AttitudeMode;
}

/**
 * Legt die Beziehung eines Eintrags zu einem Gefährten an oder ändert sie. Eine neue oder
 * geänderte Haltung steht – wie überall – in der Chronik.
 */
export function saveBond(db: CampaignDb, input: BondInput): Relation {
  const existing = findRelation(db.getSnapshot(), input.fromId, input.characterId);
  const fields = {
    type: input.type,
    label: input.type === 'custom' ? input.label.trim() : '',
    note: input.note.trim(),
    secret: input.secret,
    ended: input.ended,
  };
  return db.batch(() => {
    if ((existing?.attitude ?? null) !== input.attitude) {
      const relation = setAttitude(
        db,
        input.fromId,
        input.characterId,
        input.attitude,
        '',
        input.mode,
      );
      return db.patch('relations', relation.id, fields);
    }
    if (existing) return db.patch('relations', existing.id, fields);
    return db.put(
      'relations',
      createRelation({
        from: input.fromId,
        to: input.characterId,
        attitude: input.attitude,
        ...fields,
      }),
    );
  });
}

export function removeBond(db: CampaignDb, relationId: string): void {
  db.remove('relations', relationId);
}
