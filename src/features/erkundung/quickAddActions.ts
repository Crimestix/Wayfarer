/**
 * Was „Was ist hier?“ (`quickAdd.ts`) am Feld schreibt – ein Handgriff je Zeile, mit Rückgängig.
 * Angelegt wird ein Ort nur über `addFromWriting` (Platzhalter, liegt im Gebiet des Feldes), ein
 * Dungeon über `newDungeon`/`dungeonOnHex`, ein Bau über `addLairByHand`; ein unbekanntes Wesen
 * entsteht nur mit seinem Namen (`hasStatBlock`: „Werte fehlen noch“).
 *
 * Dazu „Namen eintragen“ (`enterNames`) und das Ablegen eines gezogenen Ortspunkts (`placeDrop`).
 */
import type { CampaignDb } from '../../data/db';
import { NO_STATS_LABEL, hasStatBlock } from '../../domain/creature';
import { sameHex, type HexCoord } from '../../domain/hex';
import { createCreature, type Hex } from '../../domain/schema';
import { dungeonOnHex, newDungeon, setDungeonPlace } from '../dungeons/actions';
import { addFromWriting } from '../welt/writing';
import { addLairByHand, restoreHexes } from './actions';
import { caveState, placeOnHex } from './inspect';
import { PLACE_PROBLEM_TEXT, placeProblem } from './press';
import { writeField, writeSiteText } from './proposals';
import { dropOutcome, dropPlace, fieldBelow, namesFromLines, type HexAddRow } from './quickAdd';
import { nameKey } from '../../domain/pick';
import { isUnderground } from '../../domain/underground';
import { setPlaceClimate } from '../wetter/actions';

/** Ein erledigter Handgriff: die eine Meldung und wie er in den Verlauf kommt. */
export interface HexAddDone {
  title: string;
  body?: string;
  /**
   * Nur Felder haben sich geändert: Der Verlauf merkt den Stand davor (`editor.commit`), so geht
   * auch Wiederholen. Sonst kommt `undo` als eigener Schritt (`editor.recordAction`).
   */
  before: Hex[];
  hexesOnly: boolean;
  undo: () => void;
}

export type HexAddResult = HexAddDone | { problem: string; title: string } | null;

const name = (db: CampaignDb, id: string | null): string =>
  (id && db.getSnapshot().entities[id]?.name) || 'Der Ort';

/** Unter der Erde: ein Satz, wenn noch kein Gang zum Feld führt. */
function caveNote(hex: Hex): string {
  const state = caveState(hex);
  return state === 'rock'
    ? ' Hier ist noch Fels – zieh einen Gang hierher.'
    : state === 'closed'
      ? ' Noch führt kein Gang in diese Höhle – zieh einen hierher.'
      : '';
}

const UNDO = 'Strg+Z nimmt es zurück.';

/**
 * Ein Ort, der eben unter der Erde entstanden ist, bekommt das Klima „Unter der Erde“ – wie es die
 * Orte dort schon haben (`isUnderground`). So bleibt er unten, auch wenn er später vom Feld kommt.
 * Liegt er schon in einem Ort unter der Erde, gilt dessen Klima und es bleibt, wie es ist.
 */
function settleBelow(db: CampaignDb, placeId: string): void {
  const place = db.getSnapshot().entities[placeId];
  if (place?.kind !== 'place' || place.place.climateId) return;
  const parent = place.place.parentId;
  if (parent && isUnderground(db.getSnapshot(), parent)) return;
  setPlaceClimate(db, placeId, 'underground');
}

/**
 * Führt eine Zeile von „Was ist hier?“ am Feld `at` aus. `parentId`: wo ein neuer Ort liegt (die
 * Zeile schlägt `newPlaceParent` vor, der Spielleiter kann es ändern). null, wenn Karte oder Feld
 * fehlen; `problem`, wenn es nicht geht (Start und Ziel bleiben auf ihrem Feld).
 */
export function applyHexAdd(
  db: CampaignDb,
  areaId: string,
  at: HexCoord,
  row: HexAddRow,
  options: { parentId?: string | null } = {},
): HexAddResult {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  const hex = area?.hexes.find((entry) => sameHex(entry, at));
  if (!area || !hex) return null;
  const before = area.hexes;
  const restore = () => restoreHexes(db, areaId, before);
  const blocked = (placeId: string | null) => {
    const problem = placeProblem(area, at, placeId);
    return problem
      ? {
          title: problem === 'start' ? 'Hier steht der Start' : 'Hier steht das Ziel',
          problem: PLACE_PROBLEM_TEXT[problem],
        }
      : null;
  };
  const replaced = hex.placeId ? name(db, hex.placeId) : null;

  switch (row.type) {
    case 'place': {
      const stop = blocked(row.place.id);
      if (stop) return stop;
      const movedFrom = before.some((entry) => entry.placeId === row.place.id);
      db.patch('areas', areaId, { hexes: placeOnHex(before, at, row.place.id) });
      return {
        title: replaced ? `„${row.place.name}“ ersetzt „${replaced}“` : `„${row.place.name}“ steht jetzt hier`,
        body: `${movedFrom ? 'Er stand vorher auf einem anderen Feld dieser Karte. ' : ''}${replaced ? `„${replaced}“ bleibt in der Welt. ` : ''}${caveNote(hex)} ${UNDO}`.trim(),
        before,
        hexesOnly: true,
        undo: restore,
      };
    }
    case 'newPlace': {
      const stop = blocked(null);
      if (stop) return stop;
      const made = db.batch(() => {
        const result = addFromWriting(db, {
          name: row.name,
          kind: 'place',
          parentId: options.parentId ?? null,
        });
        if (!result || result.entity.kind !== 'place') return result;
        if (result.created && fieldBelow(hex)) settleBelow(db, result.entity.id);
        db.patch('areas', areaId, { hexes: placeOnHex(before, at, result.entity.id) });
        return result;
      });
      if (!made) return null;
      if (made.entity.kind !== 'place')
        return {
          title: 'Den Namen gibt es schon',
          problem: `„${made.entity.name}“ steht schon in der Welt – nicht als Ort.`,
        };
      const parent = made.entity.place.parentId;
      return {
        title: made.created ? `„${made.entity.name}“ neu als Ort` : `„${made.entity.name}“ steht jetzt hier`,
        body: `${made.created ? `Als Platzhalter in der Welt${parent ? `, liegt in „${name(db, parent)}“` : ''}. ` : ''}${replaced ? `Ersetzt „${replaced}“ auf diesem Feld. ` : ''}${caveNote(hex)} ${UNDO}`.trim(),
        before,
        hexesOnly: !made.created,
        undo: () =>
          db.batch(() => {
            restore();
            made.undo();
          }),
      };
    }
    case 'dungeon':
    case 'newDungeon': {
      const dungeon =
        row.type === 'dungeon'
          ? row.dungeon
          : (() => {
              const existing = Object.values(data.dungeons).find(
                (entry) => nameKey(entry.name) === nameKey(row.name),
              );
              return existing ?? null;
            })();
      return db.batch((): HexAddResult => {
        const fresh = dungeon ?? newDungeon(db, row.type === 'newDungeon' ? row.name : '');
        if (!fresh) return null;
        const dropFresh = () => {
          if (!dungeon && db.getSnapshot().dungeons[fresh.id]) db.remove('dungeons', fresh.id);
        };
        // Ein Feld mit Ort: Ein Dungeon ohne eigenen Ort gehört danach zu diesem Ort.
        if (hex.placeId && (!fresh.placeId || fresh.placeId === hex.placeId)) {
          if (fresh.placeId === hex.placeId)
            return {
              title: `„${fresh.name}“ gehört schon hierher`,
              before,
              hexesOnly: true,
              undo: () => {},
            };
          const undo = setDungeonPlace(db, fresh.id, hex.placeId);
          return {
            title: dungeon ? `„${fresh.name}“ gehört jetzt zu „${replaced}“` : `„${fresh.name}“ neu als Dungeon`,
            body: `${dungeon ? '' : `Er gehört zu „${replaced}“ auf diesem Feld. `}„Öffnen“ führt zum Dungeon. ${UNDO}`,
            before,
            hexesOnly: false,
            undo: () =>
              db.batch(() => {
                undo?.();
                dropFresh();
              }),
          };
        }
        const stop = blocked(fresh.placeId ?? null);
        if (stop) {
          dropFresh();
          return stop;
        }
        const done = dungeonOnHex(db, areaId, at, fresh.id, options.parentId ?? null);
        if (!done || 'problem' in done) {
          dropFresh();
          return done ? { title: 'Dungeon bleibt, wo er ist', problem: done.problem } : null;
        }
        return {
          title: dungeon ? `„${fresh.name}“ steht jetzt hier` : `„${fresh.name}“ neu als Dungeon`,
          body: `${done.created ? `Sein Ort „${done.placeName}“ ist als Platzhalter angelegt. ` : ''}${replaced && replaced !== done.placeName ? `Ersetzt „${replaced}“ auf diesem Feld. ` : ''}${caveNote(hex)} ${UNDO}`.trim(),
          before,
          hexesOnly: false,
          undo: () =>
            db.batch(() => {
              done.undo();
              dropFresh();
            }),
        };
      });
    }
    case 'lair':
    case 'newCreature': {
      return db.batch((): HexAddResult => {
        const creature =
          row.type === 'lair' ? row.creature : db.put('creatures', createCreature({ name: row.name }));
        const made = addLairByHand(db, areaId, at, creature.id, row.count);
        if (!made) {
          if (row.type === 'newCreature') db.remove('creatures', creature.id);
          return null;
        }
        const noStats = !hasStatBlock(db.getSnapshot().creatures, creature.id);
        return {
          title: made.joined
            ? `${Math.max(1, Math.round(row.count))} ${creature.name} mehr im Bau`
            : `Bau: ${creature.name} (${Math.max(1, Math.round(row.count))})`,
          body: `${made.joined ? 'Hier lag schon ein Bau dieses Wesens – die Bewohner zählen dort mit. ' : ''}${row.type === 'newCreature' ? 'Das Wesen steht nur mit seinem Namen im Bestiarium. ' : ''}${noStats ? `${NO_STATS_LABEL} – gewürfelt und gezählt wird es erst mit Werten. ` : ''}${UNDO}`,
          before,
          hexesOnly: false,
          undo: () =>
            db.batch(() => {
              made.undo();
              if (row.type === 'newCreature' && db.getSnapshot().creatures[creature.id])
                db.remove('creatures', creature.id);
            }),
        };
      });
    }
    case 'text': {
      const old = hex[row.field].trim();
      const text = old ? `${old}${row.field === 'feature' ? '; ' : '\n'}${row.text}` : row.text;
      db.patch('areas', areaId, {
        // „Köhlerlager (von fern: Rauchsäule)“ füllt auch „von fern“ bzw. „von nebenan“.
        hexes: before.map((entry) =>
          !sameHex(entry, at)
            ? entry
            : row.field === 'feature'
              ? writeSiteText(entry, text)
              : writeField(entry, row.field, text),
        ),
      });
      const label = row.field === 'feature' ? 'Fundstelle' : row.field === 'hidden' ? 'Verborgenes' : 'Notiz';
      return {
        title: `${label}: ${row.text}`,
        body: `${old ? 'An das Vorhandene angehängt. ' : ''}${UNDO}`,
        before,
        hexesOnly: true,
        undo: restore,
      };
    }
    case 'taken':
      return null;
  }
}

/**
 * „Namen eintragen“: ein Name je Zeile. Was es schon gibt, wird genommen (`addFromWriting` – nie ein
 * zweiter Eintrag), alles andere entsteht als Platzhalter-Ort im Ort der Karte. Auf die Karte kommt
 * dabei nichts – die Namen stehen danach unter „Noch nicht auf der Karte“ zum Ziehen. Gibt die
 * Orte (vorhanden und neu) und `undo` zurück; null ohne Namen.
 */
export function enterNames(
  db: CampaignDb,
  text: string,
  parentId: string | null,
  /** Die Karte liegt unter der Erde: Neue Orte bekommen das Klima „Unter der Erde“. */
  below = false,
): { ids: string[]; created: number; taken: number; other: string[]; undo: () => void } | null {
  const names = namesFromLines(text);
  if (!names.length) return null;
  return db.batch(() => {
    const ids: string[] = [];
    const undos: (() => void)[] = [];
    const other: string[] = [];
    let created = 0;
    for (const entry of names) {
      const made = addFromWriting(db, { name: entry, kind: 'place', parentId });
      if (!made) continue;
      if (made.entity.kind !== 'place') {
        other.push(made.entity.name);
        continue;
      }
      ids.push(made.entity.id);
      if (made.created) {
        if (below) settleBelow(db, made.entity.id);
        created++;
        undos.push(made.undo);
      }
    }
    return {
      ids,
      created,
      taken: ids.length - created,
      other,
      undo: () => db.batch(() => undos.reverse().forEach((undo) => undo())),
    };
  });
}

/**
 * Legt einen gezogenen Ort auf ein Feld (`dropPlace`): frei – er zieht hin; `replace` – der Ort dort
 * kommt vom Feld; `swap` – er zieht auf das Feld, von dem der gezogene kam. Gibt den Stand davor
 * zurück (für den Verlauf) oder null, wenn sich nichts ändert.
 */
export function placeDrop(
  db: CampaignDb,
  areaId: string,
  placeId: string,
  to: HexCoord,
  mode: 'replace' | 'swap' = 'replace',
): Hex[] | null {
  const area = db.getSnapshot().areas[areaId];
  if (!area) return null;
  const before = area.hexes;
  const after = dropPlace(before, placeId, to, mode);
  if (after.every((hex, index) => hex === before[index])) return null;
  db.patch('areas', areaId, { hexes: after });
  return before;
}

/** Was das Ablegen eines gezogenen Ortes ergab – für die eine Meldung und den Verlauf. */
export type PlaceDropResult =
  /** Nichts geändert (derselbe Ort, kein Feld). */
  | { type: 'none' }
  /** Start oder Ziel bleiben auf ihrem Feld. */
  | { type: 'problem'; title: string; body: string }
  /** Auf dem Feld steht schon ein Ort – das Feld fragt: Tauschen oder Ersetzen. */
  | { type: 'ask'; otherId: string; canSwap: boolean }
  /** Abgelegt: `before` kommt in den Verlauf (`editor.commit`). */
  | { type: 'done'; before: Hex[]; title: string; body: string };

/**
 * Legt einen gezogenen Ort auf das Feld `to`. Ohne `mode` auf einem besetzten Feld: nur die Frage
 * (`ask`) – nie still ersetzen. Mit `mode` (die Antwort des Spielleiters) wird getauscht oder ersetzt;
 * der ersetzte Ort bleibt in der Welt und steht wieder unter „Noch nicht auf der Karte“.
 */
export function dropPlaceOnField(
  db: CampaignDb,
  areaId: string,
  placeId: string,
  to: HexCoord,
  mode?: 'replace' | 'swap',
): PlaceDropResult {
  const area = db.getSnapshot().areas[areaId];
  if (!area) return { type: 'none' };
  const outcome = dropOutcome(area, placeId, to);
  if (outcome.type === 'none') return outcome;
  if (outcome.type === 'problem')
    return {
      type: 'problem',
      title: outcome.problem === 'start' ? 'Der Start bleibt auf seinem Feld' : 'Das Ziel bleibt auf seinem Feld',
      body: PLACE_PROBLEM_TEXT[outcome.problem],
    };
  if (outcome.type === 'ask' && !mode)
    return { type: 'ask', otherId: outcome.otherId, canSwap: outcome.canSwap };
  const swap = outcome.type === 'ask' && mode === 'swap' && outcome.canSwap;
  const moved = area.hexes.some((hex) => hex.placeId === placeId);
  const before = placeDrop(db, areaId, placeId, to, swap ? 'swap' : 'replace');
  if (!before) return { type: 'none' };
  const other = outcome.type === 'ask' ? name(db, outcome.otherId) : null;
  const self = name(db, placeId);
  return {
    type: 'done',
    before,
    title: other
      ? swap
        ? `„${self}“ und „${other}“ getauscht`
        : `„${self}“ ersetzt „${other}“`
      : moved
        ? `„${self}“ zieht hierher`
        : `„${self}“ steht jetzt hier`,
    body: `${other && !swap ? `„${other}“ bleibt in der Welt. ` : ''}${UNDO}`,
  };
}
