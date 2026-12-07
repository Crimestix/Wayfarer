/**
 * Die Mappe (F05): Material, das zur Arbeit an einem Text oder einer Geschichte gehört – Einträge,
 * andere Texte, Geschichten, Wegenetze, Hexkarten, Dungeons. Angeheftet wird nur ein Verweis; was
 * angeheftet ist, öffnet man mit einem Klick, und auf dem Material steht der Rückweg („Liegt in der
 * Mappe von …“). Text, Brett und Karte bleiben gleichberechtigt: Jede Art kann jede andere tragen.
 */
import type { CampaignDb } from '../../data/db';
import { nameKey } from '../../domain/pick';
import type { CampaignData, MaterialRef } from '../../domain/schema';
import { newDungeon, removeDungeon } from '../dungeons/actions';
import { removeArea } from '../erkundung/actions';
import { removeHandout, saveHandout } from '../handouts/actions';
import { recentWork } from './model';

/** Wem eine Mappe gehört: ein Text oder eine Geschichte. */
export type MaterialOwner = { type: 'article' | 'story'; id: string };

export interface MaterialItem {
  ref: MaterialRef;
  title: string;
  /** Was es ist, in einem Wort: „Text“, „Geschichte“, „Hexkarte“ … oder die Kategorie. */
  label: string;
  href: string;
}

const TYPE_OF_LABEL: Record<string, MaterialRef['type']> = {
  Text: 'article',
  Geschichte: 'story',
  Wegenetz: 'net',
  Hexkarte: 'area',
  Dungeon: 'dungeon',
};

export function sameRef(a: MaterialRef, b: MaterialRef): boolean {
  return a.type === b.type && a.id === b.id;
}

/**
 * Alles, was sich anheften lässt, zuletzt Bearbeitetes zuerst – dieselbe Liste wie
 * „Weiterarbeiten“ (`recentWork`). Ein Text, der einem Eintrag gehört, steht als dieser Eintrag da.
 */
export function materialChoices(
  data: CampaignData,
  /** Nur Adressen, die gerade zu sehen sind (Werkzeuge: `pathAllowed`). */
  shown: (href: string) => boolean = () => true,
): MaterialItem[] {
  // Abend-Blatt und Handouts stehen unter „Weiterarbeiten“, angeheftet werden sie nicht.
  return recentWork(data, Number.MAX_SAFE_INTEGER, shown)
    .filter((work) => work.entity || work.label in TYPE_OF_LABEL)
    .map((work) => ({
      ref: {
        type: work.entity ? 'entity' : (TYPE_OF_LABEL[work.label] ?? 'article'),
        id: work.key,
      },
      title: work.title,
      label: work.label,
      href: work.href,
    }));
}

/**
 * Was die Eingabetaste in der Auswahl der Mappe anheftet – nach der Regel von `domain/pick.ts`:
 * die mit den Pfeiltasten markierte Zeile, sonst das eine Stück, das genau so heißt (ohne
 * Groß/Klein und doppelte Leerzeichen). Nur ähnlich, mehrdeutig oder leer: nichts.
 */
export function materialEnter(
  shown: readonly MaterialItem[],
  marked: number | null,
  query: string,
  candidates: readonly MaterialItem[] = shown,
): MaterialRef | null {
  if (marked !== null) return shown[marked]?.ref ?? null;
  const key = nameKey(query);
  if (!key) return null;
  const exact = candidates.filter((item) => nameKey(item.title) === key);
  return exact.length === 1 ? exact[0]!.ref : null;
}

/** Ein Verweis in Worten und mit Adresse; null, wenn es ihn nicht mehr gibt. */
export function materialItem(data: CampaignData, ref: MaterialRef): MaterialItem | null {
  return materialChoices(data).find((item) => sameRef(item.ref, ref)) ?? null;
}

/** Ein Text, der einem Eintrag gehört, zählt als der Eintrag – so gibt es keine Doppel. */
export function normalRef(data: CampaignData, ref: MaterialRef): MaterialRef {
  return normalizer(data)(ref);
}

/** Wie `normalRef`, aber mit einmal gebautem Verzeichnis – für viele Verweise auf einmal. */
function normalizer(data: CampaignData): (ref: MaterialRef) => MaterialRef {
  const ownerOf = new Map<string, string>();
  for (const entity of Object.values(data.entities))
    if (entity.lk?.resourceId) ownerOf.set(entity.lk.resourceId, entity.id);
  return (ref) => {
    if (ref.type !== 'article') return ref;
    const owner = ownerOf.get(ref.id);
    return owner ? { type: 'entity', id: owner } : ref;
  };
}

function listOf(data: CampaignData, owner: MaterialOwner): MaterialRef[] {
  return owner.type === 'article'
    ? (data.articles[owner.id]?.material ?? [])
    : (data.stories[owner.id]?.material ?? []);
}

/** Die Mappe eines Textes oder einer Geschichte, in ihrer Reihenfolge; Verschwundenes fällt weg. */
export function materialOf(
  data: CampaignData,
  owner: MaterialOwner,
  shown: (href: string) => boolean = () => true,
): MaterialItem[] {
  const choices = materialChoices(data, shown);
  return listOf(data, owner)
    .map((ref) => choices.find((item) => sameRef(item.ref, ref)))
    .filter((item): item is MaterialItem => !!item);
}

/** Der Verweis auf den Besitzer einer Mappe selbst (um sich nicht selbst anzuheften). */
export function ownerRef(data: CampaignData, owner: MaterialOwner): MaterialRef {
  return normalRef(data, { type: owner.type, id: owner.id });
}

/** In wessen Mappen etwas liegt – für den Rückweg auf dem Material. */
export function pinnedIn(
  data: CampaignData,
  ref: MaterialRef,
  shown: (href: string) => boolean = () => true,
): MaterialItem[] {
  const normal = normalizer(data);
  const target = normal(ref);
  const owners: MaterialOwner[] = [
    ...Object.values(data.articles)
      .filter((a) => a.material.some((r) => sameRef(normal(r), target)))
      .map((a) => ({ type: 'article' as const, id: a.id })),
    ...Object.values(data.stories)
      .filter((s) => s.material.some((r) => sameRef(normal(r), target)))
      .map((s) => ({ type: 'story' as const, id: s.id })),
  ];
  if (!owners.length) return [];
  const choices = materialChoices(data, shown);
  return owners
    .map((owner) => choices.find((item) => sameRef(item.ref, normal(owner))))
    .filter((item): item is MaterialItem => !!item);
}

/** Heftet an (nie doppelt, nie sich selbst). Gibt `undo` zurück, sonst null. */
export function pinMaterial(
  db: CampaignDb,
  owner: MaterialOwner,
  ref: MaterialRef,
): (() => void) | null {
  const data = db.getSnapshot();
  const target = normalRef(data, ref);
  const list = listOf(data, owner);
  if (sameRef(target, ownerRef(data, owner))) return null;
  if (list.some((r) => sameRef(normalRef(data, r), target))) return null;
  write(db, owner, [...list, target]);
  return () => unpinMaterial(db, owner, target);
}

/** Nimmt aus der Mappe – das Material selbst bleibt. Gibt `undo` zurück. */
export function unpinMaterial(db: CampaignDb, owner: MaterialOwner, ref: MaterialRef): () => void {
  const data = db.getSnapshot();
  const list = listOf(data, owner);
  const index = list.findIndex((r) => sameRef(r, ref));
  if (index < 0) return () => {};
  write(
    db,
    owner,
    list.filter((_, i) => i !== index),
  );
  return () => {
    const now = listOf(db.getSnapshot(), owner);
    if (now.some((r) => sameRef(r, ref))) return;
    write(db, owner, [...now.slice(0, index), ref, ...now.slice(index)]);
  };
}

function write(db: CampaignDb, owner: MaterialOwner, material: MaterialRef[]): void {
  if (owner.type === 'article') db.patch('articles', owner.id, { material });
  else db.patch('stories', owner.id, { material });
}

// ── Neues Material aus der Mappe (Vision 1.5) ───────────────────────────────

/** Was aus der Mappe neu entstanden ist: wohin es führt und wie es wieder verschwindet. */
export interface MadeMaterial {
  id: string;
  href: string;
  /** Nimmt das Stück aus der Mappe und löscht es wieder. */
  undo: () => void;
}

/**
 * Die Handouts einer Geschichte stehen in ihrer Mappe – über `handout.storyId`, ohne eigenen
 * Verweis (ein Handout gehört einer Geschichte, wie auf dem Abend-Blatt und am Spieltisch).
 */
export function materialHandouts(
  data: CampaignData,
  owner: MaterialOwner,
): { id: string; title: string }[] {
  if (owner.type !== 'story') return [];
  return Object.values(data.handouts)
    .filter((handout) => handout.storyId === owner.id)
    .sort((a, b) => a.created.localeCompare(b.created))
    .map((handout) => ({ id: handout.id, title: handout.title.trim() || 'Handout ohne Titel' }));
}

/** Ein Handout gehört danach keiner Geschichte mehr – es selbst bleibt. Gibt `undo` zurück. */
export function unpinHandout(db: CampaignDb, id: string): () => void {
  const before = db.getSnapshot().handouts[id]?.storyId ?? null;
  if (!before) return () => {};
  db.patch('handouts', id, { storyId: null });
  return () => {
    if (db.getSnapshot().handouts[id]) db.patch('handouts', id, { storyId: before });
  };
}

/** Ein neues Handout aus der Mappe einer Geschichte: gehört ihr gleich (`storyId`). */
export function newHandoutIn(
  db: CampaignDb,
  owner: MaterialOwner,
  title: string,
): MadeMaterial | null {
  if (owner.type !== 'story' || !db.getSnapshot().stories[owner.id]) return null;
  const handout = saveHandout(db, { title: title.replace(/\s+/g, ' ').trim(), storyId: owner.id });
  return { id: handout.id, href: '/handouts', undo: () => removeHandout(db, handout.id) };
}

/** Ein neuer Dungeon aus der Mappe: angelegt (ohne Namen „Neuer Dungeon“) und gleich angeheftet. */
export function newDungeonIn(
  db: CampaignDb,
  owner: MaterialOwner,
  name: string,
): MadeMaterial | null {
  return db.batch(() => {
    const dungeon = newDungeon(db, name.trim() || 'Neuer Dungeon');
    if (!dungeon) return null;
    const unpin = pinMaterial(db, owner, { type: 'dungeon', id: dungeon.id });
    return {
      id: dungeon.id,
      href: `/dungeons/${dungeon.id}`,
      undo: () =>
        db.batch(() => {
          unpin?.();
          removeDungeon(db, dungeon.id);
        }),
    };
  });
}

/** Eine eben im Fenster „Neue Hexkarte“ angelegte Karte kommt in die Mappe. */
export function pinNewArea(
  db: CampaignDb,
  owner: MaterialOwner,
  areaId: string,
): MadeMaterial | null {
  if (!db.getSnapshot().areas[areaId]) return null;
  const unpin = pinMaterial(db, owner, { type: 'area', id: areaId });
  return {
    id: areaId,
    href: `/erkundung/${areaId}`,
    undo: () =>
      db.batch(() => {
        unpin?.();
        removeArea(db, areaId);
      }),
  };
}
