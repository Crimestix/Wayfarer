/**
 * Befehle zu Konfliktkopien (Plan Cloud-Ordner, Schritt C6): „Diese Fassung nehmen“ und „Kopie
 * verwerfen“. Beides löscht nie: Die Kopie wandert in den Ordner „Verworfene Kopien“
 * (`DISCARD_FOLDER`), die geltende Fassung ändert sich nur über die Befehle der Datenbank – und
 * beides lässt sich zurücknehmen.
 */
import type { CampaignDb } from '../../data/db';
import { copyTarget, discardPath, parsedCopy } from '../../domain/conflictCopy';
import type { CampaignMeta, CollectionName, CollectionTypes, PlayState } from '../../domain/schema';

/** Wie oft „Kopie verwerfen“ einen freien Namen bei den verworfenen Kopien sucht. */
const FREE_TRIES = 50;

type Undo = () => Promise<void>;

/** Ein freier Platz bei den verworfenen Kopien – nie über eine Datei, die dort schon liegt. */
async function freeDiscardPath(db: CampaignDb, path: string): Promise<string> {
  for (let round = 1; round <= FREE_TRIES; round++) {
    const candidate = discardPath(path, round);
    if ((await db.store.read(candidate)) === null) return candidate;
  }
  throw new Error('Bei den verworfenen Kopien ist kein freier Name mehr – bitte dort aufräumen.');
}

/** Legt die Kopie zu den verworfenen Kopien. Gibt zurück, wie sie zurückkommt. */
export async function discardCopy(db: CampaignDb, path: string): Promise<Undo> {
  const to = await freeDiscardPath(db, path);
  await db.setAside(path, to);
  return () => db.setAside(to, path);
}

/** Alle Angaben einer ganzen Datei als Änderung – auch die, die in der Kopie fehlen. */
function wholeChange<T extends object>(current: T, next: T, skip: readonly string[]) {
  const change: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(current), ...Object.keys(next)]))
    if (!skip.includes(key)) change[key] = (next as Record<string, unknown>)[key];
  return change;
}

/**
 * „Diese Fassung nehmen“: Der Inhalt der Kopie wird die geltende Fassung (über `put`, `setState`
 * oder `setCampaign`), die Kopie wandert zu den verworfenen. Gibt zurück, wie beides
 * zurückkommt. Wirft, wenn sich die Kopie nicht übernehmen lässt.
 */
export async function takeCopy(db: CampaignDb, path: string): Promise<Undo> {
  const content = await db.store.read(path);
  const target = copyTarget(path, content);
  const doc = target ? parsedCopy(target, content) : null;
  if (!target || doc === null)
    throw new Error(
      'Diese Kopie lässt sich nicht übernehmen – sie ist unvollständig oder von anderer Form.',
    );
  const data = db.getSnapshot();
  let restore: () => void;
  if (target.kind === 'campaign') {
    const before = data.campaign;
    db.setCampaign(wholeChange(before, doc as CampaignMeta, ['id', 'schema', 'rev', 'updated']));
    restore = () =>
      db.setCampaign(
        wholeChange(db.getSnapshot().campaign, before, ['id', 'schema', 'rev', 'updated']),
      );
  } else if (target.kind === 'state') {
    const before = data.state;
    db.setState(wholeChange(before, doc as PlayState, ['id', 'rev', 'updated']));
    restore = () =>
      db.setState(wholeChange(db.getSnapshot().state, before, ['id', 'rev', 'updated']));
  } else {
    const kind: CollectionName = target.kind;
    const id = target.id!;
    const before = (data[kind] as Record<string, CollectionTypes[CollectionName]>)[id];
    const next = doc as CollectionTypes[CollectionName];
    db.put(kind, { ...next, rev: Math.max(next.rev, before?.rev ?? 0) });
    restore = () => {
      const now = (db.getSnapshot()[kind] as Record<string, CollectionTypes[CollectionName]>)[id];
      if (before) db.put(kind, { ...before, rev: Math.max(before.rev, now?.rev ?? 0) });
      else db.remove(kind, id);
    };
  }
  let putBack: Undo;
  try {
    putBack = await discardCopy(db, path);
  } catch (error) {
    // Die Kopie ließ sich nicht beiseitelegen: Dann gilt auch die alte Fassung wieder.
    restore();
    throw error;
  }
  return async () => {
    restore();
    await putBack();
  };
}
