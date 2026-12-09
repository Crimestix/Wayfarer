/** Befehle des Bereichs „Wiki“. */
import { templateKey, templateOfText, wordKey } from '../../domain/pageTemplate';
import type { CampaignDb } from '../../data/db';
import { kinInSentence } from '../../domain/kin';
import { pruneVersions, shouldKeepVersion } from '../../domain/versions';
import {
  ArticleSchema,
  createEntity,
  createRelation,
  createVersion,
  newId,
  nowIso,
  type Article,
  type ArticleDoc,
  type CampaignData,
  type Entity,
  type EntityKind,
  type PersonStatus,
} from '../../domain/schema';
import { recordEntry } from '../../data/record';
import type { ImportSections } from '../import/v157';
import { adoptFamilies, relate, type FamilyAdoption } from '../welt/actions';
import { setKin } from '../welt/kin';
import { planLkImport, type LkImportCounts, type LkImportPlan } from './apply';
import { articleFacts, entryForTitle, planFacts, statedKind, twins, type Drift } from './facts';
import { addBlankFactLines, linkNameInFact } from './factLines';
import { scaffoldOf, scaffoldText, withScaffold, type ScaffoldKind } from './scaffold';
import { SYMMETRIC, type RelationHint } from './sentences';
import { activeRelation, findRelation } from '../../domain/derive';
import {
  articleAsText,
  linkIndex,
  pageText,
  relinked,
  relinkedText,
  titleKey,
  withFirstWords,
} from './text';
import { flushEdits, requestFocusEnd } from './editing';
import { byOrder } from './model';
import { copiedPages } from './templates';
import { placePlan, siblingsOf, treeParentOf, type Placement } from './treeOrder';

export interface AppliedLkImport {
  at: string;
  fileName: string;
  sections: ImportSections;
  /** Was wirklich übernommen wurde – aus dem angewandten Plan, auch wenn neu gerechnet wurde. */
  counts: LkImportCounts;
  /** Der Stand vor der Übernahme – zum Zurücknehmen. */
  before: CampaignData;
  /** Der Stand direkt danach. Solange er unverändert ist, lässt sich die Übernahme zurücknehmen. */
  after: CampaignData;
  /** Was die Steckbriefe der Artikel gleich mit in die Welt gebracht haben. */
  facts: { created: number; changed: number };
}

// Bewusst nur im Arbeitsspeicher: gilt, bis Wayfarer geschlossen wird.
let last: AppliedLkImport | null = null;

export const lastLkImport = (): AppliedLkImport | null => last;

/**
 * Schreibt eine geplante Übernahme in den Spielstand und legt Familien aus gemeinsamen Nachnamen
 * an. Ein offener Editor speichert vorher; steht danach nicht mehr der Stand da, gegen den der
 * Plan gerechnet wurde, wird gegen den jetzigen neu gerechnet – so geht nichts verloren, was
 * seither geschrieben oder übernommen wurde. Wirft, wenn der Stand nicht geschrieben werden darf.
 */
export function applyLkImport(
  db: CampaignDb,
  planned: LkImportPlan,
  fileName: string,
  options: { facts?: boolean } = {},
): FamilyAdoption | null {
  flushEdits();
  const before = db.getSnapshot();
  const plan =
    before === planned.base ? planned : planLkImport(before, planned.conversion, planned.options);
  db.replaceAll(plan.data);
  // Bei so vielen neuen Personen entsteht eine Familie erst ab zwei Trägern des Nachnamens.
  const families = plan.personIds.length ? adoptFamilies(db, undefined, 2) : null;
  // Wer schon in der Welt stand und jetzt einen Artikel gleichen Namens bekommt, gehört zu ihm.
  linkTwins(db);
  // Die Steckbriefe gleich auswerten: Beruf, Aufenthaltsort, Zugehörigkeit … stehen dann schon
  // in der Welt, ohne dass jemand einen Knopf drücken muss.
  const sync = options.facts ? syncFacts(db) : null;
  last = {
    at: nowIso(),
    fileName,
    sections: plan.sections,
    counts: plan.counts,
    before,
    after: db.getSnapshot(),
    facts: { created: sync?.created.length ?? 0, changed: sync?.changed.length ?? 0 },
  };
  return families;
}

/** Lässt sich die letzte Übernahme noch zurücknehmen? Nur, solange seither nichts geändert wurde. */
export const canUndoLkImport = (db: CampaignDb): boolean =>
  last !== null && db.getSnapshot() === last.after;

/** Stellt den Stand vor der letzten Übernahme wieder her. */
export function undoLkImport(db: CampaignDb): boolean {
  if (!last || !canUndoLkImport(db)) return false;
  db.replaceAll(last.before);
  last = null;
  return true;
}

/**
 * Verbindet Artikel und Einträge gleichen Namens, die noch nichts voneinander wissen (`twins`):
 * Der Eintrag bekommt den Artikel als seinen Text. Das folgt eindeutig und geschieht deshalb
 * still. Gibt die verbundenen Einträge zurück, wie sie vorher waren.
 */
export function linkTwins(db: CampaignDb): Entity[] {
  const found = twins(db.getSnapshot());
  if (!found.length) return [];
  db.batch(() => {
    for (const { article, entity } of found)
      db.put('entities', { ...entity, lk: { resourceId: article.id, title: article.title } });
  });
  return found.map((twin) => twin.entity);
}

/** Was ein neuer Eintrag gleich mitbekommt – etwa den einen Satz und „Platzhalter“. */
export type EntityExtras = Partial<Pick<Entity, 'tagline' | 'stub' | 'fromStoryId'>>;

/** Nimmt einen Artikel von Hand als Eintrag in die Welt auf. */
export function adoptArticle(
  db: CampaignDb,
  article: Article,
  kind: EntityKind,
  more: EntityExtras = {},
): Entity {
  return db.put(
    'entities',
    createEntity({
      ...more,
      kind,
      name: article.title,
      aliases: article.aliases,
      lk: { resourceId: article.id, title: article.title },
    }),
  );
}

export interface ArticleTaken {
  /** Der Eintrag, dem der Artikel jetzt gehört – oder dem der Name schon gehört. */
  entity: Entity;
  /** Neu angelegt. */
  created: boolean;
  /** Ein vorhandener Eintrag gleichen Namens ohne Artikel hat ihn bekommen. */
  linked: boolean;
}

/**
 * Nimmt einen Artikel als Eintrag in die Welt auf – nie als zweiten Eintrag eines Namens
 * (`entryForTitle`): Gehört der Titel einem Eintrag ohne Artikel, wird dieser Artikel sein Text;
 * gehört er schon einem anderen, entsteht nichts (`created` und `linked` sind dann falsch). Mit
 * `strict` (von selbst, etwa beim Lesen der Steckbriefe) wird nur verbunden, was eindeutig ist:
 * dieselbe Art und kein zweiter Artikel ohne Eintrag gleichen Titels. Null, wenn nichts geschah,
 * weil es nicht eindeutig war.
 */
export function takeArticle(
  db: CampaignDb,
  article: Article,
  kind: EntityKind,
  options: { strict?: boolean; more?: EntityExtras } = {},
): ArticleTaken | null {
  const data = db.getSnapshot();
  const named = entryForTitle(data, article.title);
  if (!named)
    return { entity: adoptArticle(db, article, kind, options.more), created: true, linked: false };
  if ('taken' in named) return { entity: named.taken, created: false, linked: false };
  if (options.strict) {
    const sameKind = (named.free.kind === 'character' ? 'person' : named.free.kind) === kind;
    const owned = new Set(
      Object.values(data.entities).flatMap((entity) => (entity.lk ? [entity.lk.resourceId] : [])),
    );
    const key = titleKey(article.title);
    const others = Object.values(data.articles).some(
      (other) =>
        other.id !== article.id &&
        !other.template &&
        !owned.has(other.id) &&
        titleKey(other.title) === key,
    );
    if (!sameKind || others) return null;
  }
  const entity = db.put('entities', {
    ...named.free,
    lk: { resourceId: article.id, title: article.title },
  });
  return { entity, created: false, linked: true };
}

// ── Schreiben ──────────────────────────────────────────────────────────────

type Articles = CampaignData['articles'];

/**
 * Bringt einen Artikel in die Textform, falls er noch in der alten liegt, und macht ihn zu einem
 * Artikel von Wayfarer: Was hier geschrieben wurde, überschreibt ein späterer Import nicht mehr.
 */
function owned(articles: Articles, article: Article): Article {
  const legacy =
    article.sidebar.length > 0 || article.docs.some((doc) => doc.nodes.length > 0 && !doc.text);
  const base = legacy ? articleAsText(articles, article).article : article;
  return base.source === 'wayfarer' ? base : { ...base, source: 'wayfarer' };
}

/**
 * Schreibt die Artikel, deren Verweise nach einer Änderung der Titel nachgezogen wurden – und die
 * Regeln des Tisches, die dieselben Verweise tragen. Gibt die Zahl der geänderten Artikel zurück.
 */
function putRelinked(db: CampaignDb, before: Articles): number {
  const now = db.getSnapshot();
  const changed = relinked(before, now.articles);
  for (const article of changed) db.put('articles', article);
  const rules = now.campaign.tableRules;
  const nextRules = relinkedText(before, now.articles, rules);
  if (nextRules !== rules) db.setCampaign({ tableRules: nextRules });
  return changed.length;
}

/**
 * Legt den bisherigen Wortlaut einer Seite als frühere Fassung ab, wenn es an der Zeit ist
 * (`shouldKeepVersion`), und dünnt die Fassungen des Artikels danach aus (`pruneVersions`).
 */
function keepVersion(
  db: CampaignDb,
  article: Article,
  docId: string,
  previousText: string,
  force: boolean,
  reason: 'edit' | 'restore' = force ? 'restore' : 'edit',
): void {
  const mine = Object.values(db.getSnapshot().versions).filter((v) => v.articleId === article.id);
  const now = nowIso();
  if (!shouldKeepVersion(mine, { docId, previousText, now, force })) return;
  const version = db.put(
    'versions',
    createVersion({
      articleId: article.id,
      docId,
      title: article.title,
      text: previousText,
      savedAt: now,
      reason,
    }),
  );
  for (const id of pruneVersions([...mine, version])) db.remove('versions', id);
}

/**
 * Legt vor dem Ersetzen eines ganzen Artikels (etwa durch eine Konfliktkopie) den bisherigen
 * Wortlaut jeder Seite, die sich ändert oder wegfällt, als frühere Fassung ab – in jedem Fall, wie
 * beim Zurückholen. Danach darf der neue Artikel geschrieben werden.
 */
export function keepPagesBefore(db: CampaignDb, current: Article, next: Article): void {
  for (const doc of current.docs) {
    if (doc.kind !== 'page' || !doc.text) continue;
    const after = next.docs.find((d) => d.id === doc.id);
    if (after?.text === doc.text) continue;
    keepVersion(db, current, doc.id, doc.text, true);
  }
}

/**
 * Speichert den Text einer Seite. Ohne Änderung geschieht nichts. Der bisherige Wortlaut bleibt
 * als frühere Fassung erhalten – höchstens eine je Seite und zehn Minuten; `restoring` (vor dem
 * Zurückholen einer älteren Fassung) legt sie in jedem Fall ab.
 */
export function savePageText(
  db: CampaignDb,
  articleId: string,
  docId: string,
  text: string,
  options: { restoring?: boolean } = {},
): void {
  const articles = db.getSnapshot().articles;
  const current = articles[articleId];
  if (!current) return;
  const article = owned(articles, current);
  const doc = article.docs.find((d) => d.id === docId);
  if (!doc || doc.kind !== 'page') return;
  if (doc.text === text && article === current) return;
  db.batch(() => {
    if (doc.text !== text) keepVersion(db, article, docId, doc.text, options.restoring === true);
    db.put('articles', {
      ...article,
      docs: article.docs.map((d) => (d.id === docId ? { ...d, text, nodes: [] } : d)),
    });
  });
}

/** Sortierschlüssel hinter dem letzten Geschwister-Artikel. */
function orderAfterLast(articles: Articles, parentId: string | null, exceptId?: string): string {
  const last = Object.values(articles)
    .filter((a) => a.parentId === parentId && a.id !== exceptId && !a.template)
    .map((a) => a.order)
    .sort()
    .pop();
  return last ? `${last}V` : 'V';
}

const emptyPage = (title = ''): ArticleDoc => ({
  id: newId(),
  title,
  kind: 'page',
  hidden: false,
  text: '',
  nodes: [],
  mapId: null,
});

/**
 * Legt einen neuen Artikel an – ganz oben oder unter einem anderen. Heißt schon ein Artikel so,
 * bleiben die bisherigen Verweise bei ihm.
 */
export function createArticle(
  db: CampaignDb,
  input: {
    title: string;
    parentId?: string | null;
    text?: string;
    /** Die Textseiten fertig (aus einer Vorlage, `templates.ts`) – statt `text`. */
    docs?: ArticleDoc[];
    icon?: string;
  },
): Article | null {
  const title = input.title.replace(/\s+/g, ' ').trim();
  if (!title) return null;
  const before = db.getSnapshot().articles;
  const parentId = input.parentId && before[input.parentId] ? input.parentId : null;
  const stamp = nowIso();
  return db.batch(() => {
    const article = db.put(
      'articles',
      ArticleSchema.parse({
        id: newId(),
        created: stamp,
        updated: stamp,
        title,
        parentId,
        order: orderAfterLast(before, parentId),
        docs: input.docs?.length ? input.docs : [{ ...emptyPage(), text: input.text ?? '' }],
        ...(input.icon ? { icon: input.icon } : {}),
        source: 'wayfarer',
      }),
    );
    putRelinked(db, before);
    // Steht ein Eintrag dieses Namens schon in der Welt, ist das sein Artikel.
    linkTwins(db);
    return article;
  });
}

/**
 * Legt einen Artikel einer Art an: auf Wunsch mit dem Steckbrief-Gerüst dieser Art (leere Felder,
 * `scaffold.ts`) und als Eintrag dieser Art in der Welt. Steht dort schon ein Eintrag dieses Namens
 * ohne Artikel, wird er verbunden statt ein zweiter angelegt; gehört der Name schon einem Eintrag
 * mit Artikel, bleibt es beim Artikel (`entryForTitle`). Ohne Art ist es ein gewöhnlicher Artikel.
 * Gibt den Artikel und seinen Eintrag zurück.
 */
export function createArticleOfKind(
  db: CampaignDb,
  input: {
    title: string;
    parentId?: string | null;
    kind: EntityKind | null;
    scaffold: boolean;
    /** Der Eintrag, dessen Artikel das wird (er hat noch keinen). */
    entityId?: string;
    /** Die eigene Vorlage des Spielleiters (`domain/pageTemplate.ts`) – statt des Gerüsts. */
    template?: string;
    /** Die Textseiten einer Vorlage-Seite (`templates.ts`) – statt Gerüst und Text. */
    docs?: ArticleDoc[];
    icon?: string;
  },
): { article: Article; entity: Entity | null } | null {
  const { kind } = input;
  const labels = kind && input.scaffold ? scaffoldOf(db.getSnapshot().campaign, kind) : [];
  const before = db.getSnapshot().entities;
  return db.batch(() => {
    const article = createArticle(db, {
      title: input.title,
      parentId: input.parentId ?? null,
      text: input.template?.trim() ? `${input.template.trim()}\n` : scaffoldText(labels),
      ...(input.docs ? { docs: input.docs } : {}),
      ...(input.icon ? { icon: input.icon } : {}),
    });
    if (!article) return null;
    const data = db.getSnapshot();
    const owner = Object.values(data.entities).find(
      (entity) => entity.lk?.resourceId === article.id,
    );
    const meant = input.entityId ? data.entities[input.entityId] : undefined;
    if (meant && meant.id !== owner?.id && !(meant.lk && data.articles[meant.lk.resourceId])) {
      // Der genannte Eintrag geht vor – auch wenn ein gleichnamiger von selbst verbunden wurde.
      if (owner && before[owner.id]) db.put('entities', before[owner.id]!);
      const linked = db.put('entities', {
        ...meant,
        lk: { resourceId: article.id, title: article.title },
      });
      return { article, entity: linked };
    }
    if (owner) return { article, entity: owner };
    // Gehört der Name schon einem Eintrag, entsteht kein zweiter: Ein freier wird verbunden.
    const named = entryForTitle(data, article.title);
    if (named && 'free' in named)
      return {
        article,
        entity: db.put('entities', {
          ...named.free,
          lk: { resourceId: article.id, title: article.title },
        }),
      };
    if (named || !kind || kind === 'character') return { article, entity: null };
    return { article, entity: adoptArticle(db, article, kind) };
  });
}

/**
 * Setzt das Steckbrief-Gerüst einer Art (Einstellungen). `null` oder die Vorgabe selbst stellt die
 * Vorgabe wieder her; eine leere Liste heißt: diese Art bekommt kein Gerüst.
 */
export function setFactScaffold(
  db: CampaignDb,
  kind: ScaffoldKind,
  labels: readonly string[] | null,
): void {
  const current = db.getSnapshot().campaign.factScaffolds;
  const next = withScaffold(current, kind, labels);
  const same =
    Object.keys(next).length === Object.keys(current).length &&
    Object.entries(next).every(
      ([key, list]) =>
        current[key]?.length === list.length &&
        list.every((label, i) => current[key]![i] === label),
    );
  if (!same) db.setCampaign({ factScaffolds: next });
}

/**
 * Fügt dem Steckbrief der ersten Textseite leere Felder hinzu (fehlt er, entsteht er oben). Der
 * übrige Text bleibt. Gibt `undo` zurück – es nimmt die Zeilen zurück, solange niemand weiterschrieb.
 */
export function addScaffoldFields(
  db: CampaignDb,
  articleId: string,
  labels: readonly string[],
): (() => void) | null {
  const articles = db.getSnapshot().articles;
  const article = articles[articleId];
  const doc = article?.docs.find((d) => d.kind === 'page');
  if (!article || !doc) return null;
  const before = pageText(articles, article, doc);
  const after = addBlankFactLines(before, labels);
  if (after === before) return null;
  savePageText(db, articleId, doc.id, after);
  return () => {
    const now = db.getSnapshot().articles[articleId];
    const page = now?.docs.find((d) => d.id === doc.id);
    if (page?.text === after) savePageText(db, articleId, doc.id, before);
  };
}

export type RenameProblem = 'empty' | 'missing';

/**
 * Benennt einen Artikel um. Alle Verweise auf ihn ziehen mit; Einträge der Welt, die zu ihm
 * gehören, merken sich den neuen Titel. Gibt zurück, in wie vielen Artikeln Verweise angepasst
 * wurden.
 */
export function renameArticle(
  db: CampaignDb,
  articleId: string,
  newTitle: string,
): { relinked: number } | RenameProblem {
  const title = newTitle.replace(/\s+/g, ' ').trim();
  if (!title) return 'empty';
  const before = db.getSnapshot().articles;
  const current = before[articleId];
  if (!current) return 'missing';
  if (current.title === title) return { relinked: 0 };
  return db.batch(() => {
    db.put('articles', { ...owned(before, current), title });
    const count = putRelinked(db, before);
    for (const entity of Object.values(db.getSnapshot().entities))
      if (entity.lk?.resourceId === articleId && entity.lk.title !== title)
        db.put('entities', { ...entity, lk: { ...entity.lk, title } });
    return { relinked: count };
  });
}

/** Liegt `candidate` unter `ancestorId` (oder ist es derselbe Artikel)? */
export function isWithin(
  articles: Articles,
  candidate: string | null,
  ancestorId: string,
): boolean {
  const seen = new Set<string>();
  let current = candidate;
  while (current && !seen.has(current)) {
    if (current === ancestorId) return true;
    seen.add(current);
    current = articles[current]?.parentId ?? null;
  }
  return false;
}

/** Hängt einen Artikel unter einen anderen (oder mit `null` ganz nach oben), ans Ende der Reihe. */
export function moveArticle(db: CampaignDb, articleId: string, parentId: string | null): boolean {
  const articles = db.getSnapshot().articles;
  const article = articles[articleId];
  if (!article || article.parentId === parentId) return false;
  if (parentId !== null && (!articles[parentId] || isWithin(articles, parentId, articleId)))
    return false;
  db.put('articles', {
    ...article,
    parentId,
    order: orderAfterLast(articles, parentId, articleId),
  });
  return true;
}

/**
 * Setzt eine Seite im Baum an eine Stelle – unter eine andere, davor oder dahinter (Ziehen im Baum,
 * `treeOrder.ts`). Ein Schritt; gibt `undo` zurück, das nur zurücknimmt, was seither niemand
 * verschoben hat. Null, wenn es nicht geht oder sie schon dort steht.
 */
export function placeArticle(
  db: CampaignDb,
  articleId: string,
  place: Placement,
): (() => void) | null {
  const articles = db.getSnapshot().articles;
  const plan = placePlan(articles, articleId, place);
  if (!plan?.length) return null;
  const before = plan.map((w) => articles[w.id]!);
  db.batch(() => {
    for (const w of plan) {
      const current = db.getSnapshot().articles[w.id];
      if (current) db.put('articles', { ...current, parentId: w.parentId, order: w.order });
    }
  });
  return () =>
    db.batch(() => {
      const now = db.getSnapshot().articles;
      plan.forEach((w, i) => {
        const current = now[w.id];
        const was = before[i]!;
        if (current && current.parentId === w.parentId && current.order === w.order)
          db.put('articles', { ...current, parentId: was.parentId, order: was.order });
      });
    });
}

/**
 * Legt eine neue Seite an einer Stelle des Baums an (Vorbereiten: „+“ an der Zeile, „Neue Seite
 * daneben“). Gehört der Titel schon einem Eintrag der Welt, wird er verbunden, nie ein zweiter
 * angelegt (`createArticleOfKind`). Mit `from` (eine Vorlage, `article.template`) bekommt sie
 * deren Textseiten und Symbol (`copiedPages`) – nie die Eigenschaft „Vorlage“ und nie einen
 * Eintrag der Vorlage. Gibt die Seite und `undo` zurück (löscht sie ganz, solange niemand darin
 * schrieb; sonst in den Papierkorb).
 */
export function createArticleAt(
  db: CampaignDb,
  title: string,
  place: Placement,
  options: { from?: string } = {},
): { article: Article; undo: () => void } | null {
  const data = db.getSnapshot();
  const linkedBefore = new Map(
    Object.values(data.entities).map((entity) => [entity.id, entity.lk]),
  );
  const source = options.from ? data.articles[options.from] : undefined;
  const fromTemplate = source?.template ? source : undefined;
  const created = db.batch(() => {
    const made = createArticleOfKind(db, {
      title,
      parentId: place.parentId,
      kind: null,
      scaffold: false,
      ...(fromTemplate && {
        docs: copiedPages(data.articles, fromTemplate),
        icon: fromTemplate.icon,
      }),
    });
    if (!made) return null;
    if (place.beforeId) placeArticle(db, made.article.id, place);
    return made;
  });
  if (!created) return null;
  const article = db.getSnapshot().articles[created.article.id] ?? created.article;
  return { article, undo: undoCreated(db, article, linkedBefore) };
}

/**
 * Nimmt eine eben angelegte Seite zurück: ganz, solange ihr Text noch so dasteht wie beim Anlegen
 * (Verknüpfungen der Welt wie vorher, Unterseiten rücken hoch); hat jemand darin geschrieben, in
 * den Papierkorb (`deleteArticle`).
 */
function undoCreated(
  db: CampaignDb,
  created: Article,
  linkedBefore: ReadonlyMap<string, Entity['lk']> = new Map(),
): () => void {
  const id = created.id;
  const textOf = (article: Article) => article.docs.map((doc) => doc.text);
  const initial = JSON.stringify(textOf(created));
  return () =>
    db.batch(() => {
      const now = db.getSnapshot();
      const article = now.articles[id];
      if (!article) return;
      if (JSON.stringify(textOf(article)) !== initial) {
        deleteArticle(db, id);
        return;
      }
      for (const entity of Object.values(now.entities))
        if (entity.lk?.resourceId === id && linkedBefore.has(entity.id))
          db.put('entities', { ...entity, lk: linkedBefore.get(entity.id) ?? null });
      for (const child of Object.values(now.articles))
        if (child.parentId === id) db.put('articles', { ...child, parentId: article.parentId });
      db.remove('articles', id);
    });
}

/**
 * Legt eine Vorlage im Bereich „Vorlagen“ an – leer oder als Kopie einer Seite („Als Vorlage
 * merken“, `from`): deren Textseiten und Symbol, die Werte des Steckbriefs leer, die Felder
 * bleiben; der Text bleibt, gekürzt wird in der Vorlage. Eine Vorlage wird nie ein Eintrag der
 * Welt und zieht keine Verweise um. Ist `place.parentId` keine Vorlage, kommt sie ganz oben hin.
 */
export function createTemplateAt(
  db: CampaignDb,
  title: string,
  place: Placement,
  options: { from?: string } = {},
): { article: Article; undo: () => void } | null {
  const clean = title.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  const data = db.getSnapshot();
  const parent = place.parentId ? data.articles[place.parentId] : undefined;
  const parentId = parent?.template ? parent.id : null;
  const source = options.from ? data.articles[options.from] : undefined;
  const stamp = nowIso();
  const article = db.batch(() => {
    const made = db.put(
      'articles',
      ArticleSchema.parse({
        id: newId(),
        created: stamp,
        updated: stamp,
        title: clean,
        parentId,
        template: true,
        order: '',
        icon: source?.icon ?? '',
        docs: source
          ? copiedPages(data.articles, source, { blankFacts: !source.template })
          : [{ ...emptyPage(), text: '' }],
        source: 'wayfarer',
      }),
    );
    const plan = placePlan(db.getSnapshot().articles, made.id, {
      parentId,
      beforeId: parentId === place.parentId ? place.beforeId : null,
    });
    for (const w of plan ?? []) {
      const current = db.getSnapshot().articles[w.id];
      if (current) db.put('articles', { ...current, parentId: w.parentId, order: w.order });
    }
    return db.getSnapshot().articles[made.id] ?? made;
  });
  return { article, undo: undoCreated(db, article) };
}

/**
 * Löscht einen Artikel. Unterartikel rücken eine Ebene nach oben, an seine Stelle (in ihrer
 * Reihenfolge, `placePlan`) – nie irgendwohin zwischen die Seiten darüber; Einträge der Welt bleiben,
 * verlieren aber die Verknüpfung. Verweise auf den Artikel bleiben als Name stehen. `undo`
 * stellt alles wieder her, was seither niemand angefasst hat.
 */
export function deleteArticle(db: CampaignDb, articleId: string): (() => void) | null {
  const data = db.getSnapshot();
  const article = data.articles[articleId];
  if (!article) return null;
  const children = Object.values(data.articles)
    .filter((a) => a.parentId === articleId)
    .sort(byOrder);
  // Die Seite, vor der die Unterseiten stehen sollen: die nächste neben der gelöschten.
  // Vorlagen rücken innerhalb der Vorlagen nach, gewöhnliche Seiten innerhalb der Seiten.
  const above = treeParentOf(data.articles, article);
  const row = siblingsOf(data.articles, above, article.template);
  const next = row[row.findIndex((a) => a.id === articleId) + 1];
  const owners = Object.values(data.entities).filter((e) => e.lk?.resourceId === articleId);
  const firstPage = article.docs.find((d) => d.kind === 'page');
  const trash = db.batch(() => {
    for (const owner of owners) db.put('entities', { ...owner, lk: null });
    db.remove('articles', articleId);
    // Von hinten nach vorn, jede vor die zuletzt gesetzte: So bleiben sie beisammen und in ihrer
    // Reihenfolge, auch solange die übrigen noch auf die gelöschte Seite zeigen.
    let before = next?.id ?? null;
    for (const child of [...children].reverse()) {
      const plan = placePlan(db.getSnapshot().articles, child.id, {
        parentId: above,
        beforeId: before,
      });
      if (child.template === article.template) before = child.id;
      if (plan?.length)
        for (const w of plan) {
          const current = db.getSnapshot().articles[w.id];
          if (current) db.put('articles', { ...current, parentId: w.parentId, order: w.order });
        }
      else {
        const current = db.getSnapshot().articles[child.id];
        if (current) db.put('articles', { ...current, parentId: article.parentId });
      }
    }
    // Der Artikel bleibt im Papierkorb, bis er wiederhergestellt oder endgültig entfernt wird.
    return db.put(
      'versions',
      createVersion({
        articleId,
        title: article.title,
        text: firstPage ? pageText(data.articles, article, firstPage) : '',
        reason: 'delete',
        article,
        entityIds: owners.map((owner) => owner.id),
        childIds: children.map((child) => child.id),
      }),
    );
  });
  return () =>
    db.batch(() => {
      const now = db.getSnapshot();
      if (now.versions[trash.id]) db.remove('versions', trash.id);
      if (!now.articles[articleId]) db.put('articles', { ...article, rev: 0 });
      for (const child of children) {
        const current = now.articles[child.id];
        if (current && (current.parentId === above || current.parentId === article.parentId))
          db.put('articles', { ...current, parentId: articleId, order: child.order });
      }
      for (const owner of owners) {
        const current = now.entities[owner.id];
        if (current && current.lk === null) db.put('entities', { ...current, lk: owner.lk });
      }
    });
}

// ── Frühere Fassungen und Papierkorb ───────────────────────────────────────

/**
 * Holt eine frühere Fassung einer Seite zurück. Der heutige Wortlaut wird vorher selbst zu einer
 * Fassung („vor dem Zurückholen“), geht also nie verloren. `undo` stellt den Text von vorhin wieder
 * her, solange seither niemand weiterschrieb. Gibt es die Seite nicht mehr (gelöscht), kommt sie
 * mit diesem Wortlaut als neue Seite zurück. Gibt `null` zurück, wenn es den Artikel nicht mehr
 * gibt oder die Seite schon so lautet.
 */
export function restoreVersion(db: CampaignDb, versionId: string): { undo: () => void } | null {
  const data = db.getSnapshot();
  const version = data.versions[versionId];
  if (!version || version.reason === 'delete' || !version.docId) return null;
  const article = data.articles[version.articleId];
  if (!article) return null;
  const docId = version.docId;
  if (!article.docs.some((d) => d.id === docId)) {
    const own = owned(data.articles, article);
    const page: ArticleDoc = { ...emptyPage(), id: docId, text: version.text };
    const at = own.docs.filter((d) => d.kind === 'page' || d.kind === 'map').length;
    db.put('articles', { ...own, docs: [...own.docs.slice(0, at), page, ...own.docs.slice(at)] });
    return {
      undo: () => {
        const now = db.getSnapshot().articles[article.id];
        const back = now?.docs.find((d) => d.id === docId);
        if (now && back?.text === version.text)
          db.put('articles', { ...now, docs: now.docs.filter((d) => d.id !== docId) });
      },
    };
  }
  const doc = article.docs.find((d) => d.id === docId && d.kind === 'page');
  if (!doc) return null;
  const before = pageText(data.articles, article, doc);
  if (before === version.text) return null;
  savePageText(db, article.id, doc.id, version.text, { restoring: true });
  return {
    undo: () => {
      const now = db.getSnapshot().articles[article.id];
      const page = now?.docs.find((d) => d.id === doc.id);
      if (page?.text === version.text) savePageText(db, article.id, doc.id, before);
    },
  };
}

export type RestoreProblem = 'missing' | 'empty';

/**
 * Stellt einen gelöschten Artikel aus dem Papierkorb wieder her – mit seiner Kennung, damit seine
 * früheren Fassungen wieder zu ihm gehören, unter seinem alten Platz (gibt es den nicht mehr: ganz
 * oben). Mit `title` kommt er unter einem anderen Titel zurück; heißt inzwischen ein anderer
 * Artikel so, ist das nur ein Hinweis der Oberfläche (`titleTaken`) – wie beim Anlegen bleiben die
 * bisherigen Verweise dann bei dem anderen. Unterartikel, die beim Löschen nach oben rückten und
 * seither dort stehen, kommen wieder unter ihn. Einträge der Welt, deren Text er war und die
 * seither keinen anderen haben, gehören wieder zu ihm; gleichnamige verbindet `linkTwins`. `undo`
 * legt ihn zurück in den Papierkorb.
 */
export function restoreArticle(
  db: CampaignDb,
  versionId: string,
  title?: string,
): { article: Article; undo: () => void } | RestoreProblem {
  const data = db.getSnapshot();
  const version = data.versions[versionId];
  const old = version?.reason === 'delete' ? version.article : null;
  if (!version || !old || data.articles[version.articleId]) return 'missing';
  const name = (title ?? old.title).replace(/\s+/g, ' ').trim();
  if (!name) return 'empty';
  const before = data.articles;
  const parentId = old.parentId && before[old.parentId] ? old.parentId : null;
  const article = db.batch(() => {
    const restored = db.put('articles', {
      ...old,
      title: name,
      parentId,
      order: parentId === old.parentId ? old.order : orderAfterLast(before, parentId),
      rev: 0,
    });
    db.remove('versions', version.id);
    for (const childId of version.childIds) {
      const child = db.getSnapshot().articles[childId];
      if (child && child.parentId === old.parentId)
        db.put('articles', { ...child, parentId: restored.id });
    }
    putRelinked(db, before);
    const now = db.getSnapshot();
    for (const entityId of version.entityIds) {
      const entity = now.entities[entityId];
      if (entity && !entity.lk)
        db.put('entities', { ...entity, lk: { resourceId: restored.id, title: restored.title } });
    }
    linkTwins(db);
    return restored;
  });
  return {
    article,
    undo: () => {
      if (db.getSnapshot().articles[article.id]) deleteArticle(db, article.id);
    },
  };
}

/**
 * Entfernt einen gelöschten Artikel endgültig: seinen Platz im Papierkorb und alle seine früheren
 * Fassungen. Nur, solange es den Artikel nicht wieder gibt. Gibt zurück, wie viele Fassungen
 * entfernt wurden.
 */
export function purgeArticle(db: CampaignDb, versionId: string): number {
  const data = db.getSnapshot();
  const version = data.versions[versionId];
  if (!version || version.reason !== 'delete' || data.articles[version.articleId]) return 0;
  const gone = Object.values(data.versions).filter((v) => v.articleId === version.articleId);
  db.batch(() => {
    for (const v of gone) db.remove('versions', v.id);
  });
  return gone.length;
}

/** Fügt einem Artikel eine weitere Textseite hinzu und gibt ihre Kennung zurück. */
export function addPage(db: CampaignDb, articleId: string, title = ''): string | null {
  const articles = db.getSnapshot().articles;
  const current = articles[articleId];
  if (!current) return null;
  const article = owned(articles, current);
  const page = emptyPage(title.trim());
  // Vor den Seiten, die Wayfarer nicht zeigt (Zeitleiste, Zeichenfläche), aber nach Text und Karten.
  const at = article.docs.filter((d) => d.kind === 'page' || d.kind === 'map').length;
  db.put('articles', {
    ...article,
    docs: [...article.docs.slice(0, at), page, ...article.docs.slice(at)],
  });
  return page.id;
}

/** Benennt eine Seite eines Artikels um. */
export function renamePage(db: CampaignDb, articleId: string, docId: string, title: string): void {
  const articles = db.getSnapshot().articles;
  const current = articles[articleId];
  const doc = current?.docs.find((d) => d.id === docId);
  if (!current || !doc || doc.title === title.trim()) return;
  const article = owned(articles, current);
  db.put('articles', {
    ...article,
    docs: article.docs.map((d) => (d.id === docId ? { ...d, title: title.trim() } : d)),
  });
}

/**
 * Entfernt eine Seite eines Artikels; `undo` holt sie an ihre Stelle zurück. Ihr Wortlaut bleibt
 * als frühere Fassung erhalten – von dort lässt sie sich auch später noch zurückholen.
 */
export function removePage(db: CampaignDb, articleId: string, docId: string): (() => void) | null {
  const articles = db.getSnapshot().articles;
  const current = articles[articleId];
  if (!current || !current.docs.some((d) => d.id === docId)) return null;
  const article = owned(articles, current);
  const index = article.docs.findIndex((d) => d.id === docId);
  const removed = article.docs[index]!;
  db.batch(() => {
    if (removed.kind === 'page')
      keepVersion(db, article, docId, pageText(articles, article, removed), true, 'edit');
    db.put('articles', { ...article, docs: article.docs.filter((d) => d.id !== docId) });
  });
  return () => {
    const now = db.getSnapshot().articles[articleId];
    if (!now || now.docs.some((d) => d.id === docId)) return;
    db.put('articles', {
      ...now,
      docs: [...now.docs.slice(0, index), removed, ...now.docs.slice(index)],
    });
  };
}

/** Ändert Schlagworte, Zweitnamen oder das Symbol eines Artikels. */
export function setArticleMeta(
  db: CampaignDb,
  articleId: string,
  change: Partial<Pick<Article, 'tags' | 'aliases' | 'icon' | 'hidden' | 'autoLink'>>,
): void {
  const before = db.getSnapshot().articles;
  const current = before[articleId];
  if (!current) return;
  /** Ohne Leeres und ohne Doppeltes; bei gleicher Schreibweise bleibt die erste. */
  const clean = (values: string[]) => {
    const seen = new Map<string, string>();
    for (const value of values.map((v) => v.trim()).filter(Boolean))
      if (!seen.has(titleKey(value))) seen.set(titleKey(value), value);
    return [...seen.values()];
  };
  db.batch(() => {
    db.put('articles', {
      ...owned(before, current),
      ...change,
      ...(change.tags ? { tags: clean(change.tags) } : {}),
      ...(change.aliases ? { aliases: clean(change.aliases) } : {}),
    });
    // Ein neuer Zweitname kann Verweise auflösen oder verschieben.
    if (change.aliases) putRelinked(db, before);
  });
}

// ── Steckbrief speist die Welt ─────────────────────────────────────────────

export interface FactsSync {
  /** Einträge, die neu entstanden sind, weil der Steckbrief ihre Art nennt. */
  created: Entity[];
  /** Je geändertem Eintrag, was sich geändert hat. */
  changed: { entity: Entity; changes: string[] }[];
}

/**
 * Liest die Steckbriefe der genannten Artikel (ohne Angabe: aller) und trägt in die Welt ein, was
 * dort steht: Beruf, Zustand, Aufenthaltsort, Zuhause, Zugehörigkeit, Lage, Sitz, Führung … Ein
 * Artikel ohne Eintrag bekommt einen, wenn sein Steckbrief die Art nennt („Art: Dorf“). Gibt
 * zurück, was sich geändert hat, und `undo`, das genau diese Änderungen zurücknimmt.
 */
export function syncFacts(
  db: CampaignDb,
  articleIds?: readonly string[],
): FactsSync & { undo: () => void } {
  const before = db.getSnapshot();
  const ids = articleIds ?? Object.keys(before.articles);
  const out: FactsSync = { created: [], changed: [] };
  const touchedEntities = new Set<string>();
  const addedRelations: string[] = [];
  const removedRelations = new Set<string>();
  const patchedRelations = new Set<string>();

  db.batch(() => {
    // Was es unter diesem Namen schon gibt, wird verbunden – nie ein zweites Mal angelegt.
    for (const entity of linkTwins(db)) touchedEntities.add(entity.id);
    // Erst fehlende Einträge anlegen, damit sich die Steckbriefe gegenseitig finden.
    for (const id of ids) {
      const article = db.getSnapshot().articles[id];
      if (!article || article.template) continue;
      const data = db.getSnapshot();
      if (Object.values(data.entities).some((e) => e.lk?.resourceId === id)) continue;
      const stated = statedKind(articleFacts(data.articles, article));
      if (!stated) continue;
      // Gibt es den Namen schon, entsteht kein zweiter Eintrag (`takeArticle`).
      const taken = takeArticle(db, article, stated.kind, { strict: true });
      if (!taken || (!taken.created && !taken.linked)) continue;
      touchedEntities.add(taken.entity.id);
      if (taken.created) out.created.push(taken.entity);
    }
    for (const id of ids) {
      const article = db.getSnapshot().articles[id];
      if (!article || article.template) continue;
      const owners = Object.values(db.getSnapshot().entities).filter(
        (e) => e.lk?.resourceId === id,
      );
      for (const owner of owners) {
        const plan = planFacts(db.getSnapshot(), article, owner);
        if (plan.entity !== owner) {
          touchedEntities.add(owner.id);
          db.put('entities', plan.entity);
        }
        for (const relationId of plan.removeRelations) {
          removedRelations.add(relationId);
          db.remove('relations', relationId);
        }
        // Angelegt wird über `relate`: je Richtung höchstens eine Beziehung. Danach gehört sie
        // diesem Artikel – bis der Spielleiter ihre Art von Hand ändert. Eine Beziehung, die er
        // von Hand angelegt hat, bleibt, wie sie ist; eine beendete bleibt Geschichte, die neue
        // entsteht daneben.
        for (const wish of plan.addRelations) {
          const now = db.getSnapshot();
          const active = activeRelation(now, wish.from, wish.to);
          if (active && !active.articleId) continue;
          const ended = active ? undefined : findRelation(now, wish.from, wish.to);
          if (ended) {
            // Die Haltung ist keine Sache der Beziehungsart: Sie geht auf die neue über.
            const fresh = db.put(
              'relations',
              createRelation({ ...wish, attitude: ended.attitude, articleId: article.id }),
            );
            addedRelations.push(fresh.id);
            continue;
          }
          const result = relate(db, { from: wish.from, to: wish.to, type: wish.type });
          if (!result?.relation) continue;
          const id = result.relation.id;
          if (result.created) addedRelations.push(id);
          else if (!patchedRelations.has(id) && before.relations[id]) patchedRelations.add(id);
          db.patch('relations', id, { articleId: article.id });
        }
        if (plan.changes.length)
          out.changed.push({
            entity: db.getSnapshot().entities[owner.id] ?? plan.entity,
            changes: plan.changes,
          });
      }
    }
  });

  const undo = () =>
    db.batch(() => {
      const now = db.getSnapshot();
      for (const id of addedRelations) if (now.relations[id]) db.remove('relations', id);
      for (const id of patchedRelations) {
        const relation = before.relations[id];
        if (relation && now.relations[id]) db.put('relations', relation);
      }
      for (const id of removedRelations) {
        const relation = before.relations[id];
        if (relation && !now.relations[id]) db.put('relations', relation);
      }
      for (const id of touchedEntities) {
        const old = before.entities[id];
        if (old) db.put('entities', old);
        else if (now.entities[id]) db.remove('entities', id);
      }
    });
  return { ...out, undo };
}

export interface NamedEntity {
  /** Der neue Eintrag – oder der, dem der Name schon gehört. */
  entity: Entity;
  /** Neu angelegt. */
  created: boolean;
  /** Der Name gehört schon einem Eintrag anderer Art – angelegt wurde nichts (`anyway` legt an). */
  otherKind: Entity | null;
  undo: () => void;
}

/**
 * Legt zu einem Namen aus einem Steckbrief den fehlenden Eintrag an und liest die Steckbriefe, die
 * ihn nennen, gleich neu – damit sie auf ihn zeigen. Gibt es einen Artikel dieses Titels, der noch
 * keinen Eintrag hat, wird er der Artikel des neuen Eintrags. `more` – was der Eintrag gleich
 * mitbekommt (der eine Satz, „Platzhalter“).
 *
 * Vorher fragt es `entryForTitle`: Gehört der Name schon einem Eintrag derselben Art, entsteht kein
 * zweiter – es bleibt bei ihm. Gehört er einem Eintrag anderer Art („Silberhand“ ist ein Ort),
 * entsteht nichts, und `otherKind` nennt ihn – die Oberfläche fragt, ob trotzdem; mit `anyway`
 * entsteht der neue Eintrag daneben.
 */
export function createNamedEntity(
  db: CampaignDb,
  name: string,
  kind: EntityKind,
  articleIds: readonly string[],
  more: EntityExtras = {},
  options: { anyway?: boolean } = {},
): NamedEntity {
  const clean = name.replace(/\s+/g, ' ').trim();
  const owner = entryForTitle(db.getSnapshot(), clean);
  if (owner) {
    const existing = 'free' in owner ? owner.free : owner.taken;
    const same = (existing.kind === 'character' ? 'person' : existing.kind) === kind;
    if (same || !options.anyway)
      return {
        entity: existing,
        created: false,
        otherKind: same ? null : existing,
        undo: () => {},
      };
  }
  let created: Entity | null = null;
  let sync: ReturnType<typeof syncFacts> | null = null;
  db.batch(() => {
    const data = db.getSnapshot();
    const found = linkIndex(data.articles).resolve(clean);
    const article = found ? data.articles[found.id] : undefined;
    const free =
      article &&
      !article.template &&
      !Object.values(data.entities).some((e) => e.lk?.resourceId === article.id);
    created = free
      ? adoptArticle(db, article, kind, more)
      : db.put('entities', createEntity({ ...more, kind, name: clean }));
    sync = syncFacts(db, free ? [...articleIds, article.id] : articleIds);
  });
  const entity = created!;
  return {
    entity,
    created: true,
    otherKind: null,
    undo: () =>
      db.batch(() => {
        sync?.undo();
        if (db.getSnapshot().entities[entity.id]) db.remove('entities', entity.id);
      }),
  };
}

/**
 * Der Spielleiter sagt, wen ein mehrdeutiger Name im Steckbrief meint („Liegt in: Elaris“): Der
 * Name wird in dieser Zeile zum Verweis auf den Artikel des Gewählten (`[[Elaris~kennung]]`, über
 * `linkIndex.linkTo`), danach wird der Steckbrief neu gelesen. Hat der Gewählte noch keinen
 * Artikel, bekommt er einen leeren – ein Verweis braucht ein Ziel. Gibt `undo` zurück; null, wenn
 * der Name in keiner Zeile dieser Bezeichnung steht.
 */
export function chooseMeant(
  db: CampaignDb,
  input: { articleId: string; label: string; name: string; entityId: string },
): { undo: () => void } | null {
  const start = db.getSnapshot();
  const article = start.articles[input.articleId];
  const meant = start.entities[input.entityId];
  if (!article || !meant) return null;
  const page = article.docs
    .filter((doc) => doc.kind === 'page')
    .map((doc) => {
      const text = pageText(start.articles, article, doc);
      return { doc, text, probe: linkNameInFact(text, input.label, input.name, () => '[[?]]') };
    })
    .find((p) => p.probe !== p.text);
  if (!page) return null;
  let madeArticle: Article | null = null;
  let after = page.text;
  let sync: ReturnType<typeof syncFacts> | null = null;
  db.batch(() => {
    let targetId = meant.lk && start.articles[meant.lk.resourceId] ? meant.lk.resourceId : null;
    if (!targetId) {
      const made = createArticleOfKind(db, {
        title: meant.name,
        kind: meant.kind,
        scaffold: false,
        entityId: meant.id,
      });
      if (!made) return;
      madeArticle = made.article;
      targetId = made.article.id;
    }
    const index = linkIndex(db.getSnapshot().articles);
    after = linkNameInFact(page.text, input.label, input.name, (found) =>
      index.linkTo(targetId!, found),
    );
    savePageText(db, article.id, page.doc.id, after);
    sync = syncFacts(db, [article.id]);
  });
  return {
    undo: () =>
      db.batch(() => {
        (sync as ReturnType<typeof syncFacts> | null)?.undo();
        const now = db.getSnapshot().articles[article.id];
        const doc = now?.docs.find((d) => d.id === page.doc.id);
        if (doc?.text === after) savePageText(db, article.id, page.doc.id, page.text);
        const made = madeArticle as Article | null;
        if (made && db.getSnapshot().articles[made.id]) {
          db.remove('articles', made.id);
          const before = start.entities[meant.id];
          if (before) db.put('entities', before);
        }
      }),
  };
}

// ── Vorschläge aus Sätzen ──────────────────────────────────────────────────

/** Trägt eine Beziehung ein, die Wayfarer in einem Satz gelesen hat. Gibt `undo` zurück. */
export function acceptHint(db: CampaignDb, hint: RelationHint): () => void {
  const data = db.getSnapshot();
  if (hint.type === 'home') {
    const person = data.entities[hint.from.id];
    if (person?.kind !== 'person') return () => {};
    const before = person.person.homeId;
    db.put('entities', { ...person, person: { ...person.person, homeId: hint.to.id } });
    return () => {
      const now = db.getSnapshot().entities[person.id];
      if (now?.kind === 'person' && now.person.homeId === hint.to.id)
        db.put('entities', { ...now, person: { ...now.person, homeId: before } });
    };
  }
  // Über `relate`: Steht zwischen beiden schon eine Beziehung („kennt“), bekommt sie die neue
  // Art – es entsteht keine zweite. Bei Verwandtschaft sagt das Wort, welche („Schwester von“).
  const between = (now: CampaignData) =>
    Object.values(now.relations).filter(
      (r) =>
        (r.from === hint.from.id && r.to === hint.to.id) ||
        (r.from === hint.to.id && r.to === hint.from.id),
    );
  const was = new Map(between(data).map((r) => [r.id, r]));
  // Beendete Beziehungen sind Geschichte: Sie werden nie umgeschrieben, die neue entsteht daneben.
  const reverse =
    SYMMETRIC.has(hint.type) &&
    !activeRelation(data, hint.from.id, hint.to.id) &&
    activeRelation(data, hint.to.id, hint.from.id);
  const [from, to] = reverse ? [hint.to.id, hint.from.id] : [hint.from.id, hint.to.id];
  const onlyEnded = !activeRelation(data, from, to) && findRelation(data, from, to);
  db.batch(() => {
    const label = hint.type === 'custom' ? (hint.label ?? '').trim() : '';
    const relation = onlyEnded
      ? db.put(
          'relations',
          createRelation({ from, to, type: hint.type, label, attitude: onlyEnded.attitude }),
        )
      : relate(db, { from, to, type: hint.type, label: hint.label ?? '' })?.relation;
    if (!relation || hint.type !== 'family') return;
    const kin = kinInSentence(hint.sentence)?.kin;
    if (kin) setKin(db, hint.from.id, hint.to.id, kin);
  });
  return () =>
    db.batch(() => {
      for (const relation of between(db.getSnapshot())) {
        const old = was.get(relation.id);
        if (!old) db.remove('relations', relation.id);
        else if (old !== relation) db.put('relations', old);
      }
    });
}

/** Merkt sich, dass ein Vorschlag aus diesem Artikel nicht stimmt – er kommt nicht wieder. */
export function dismissHint(db: CampaignDb, articleId: string, key: string): () => void {
  const article = db.getSnapshot().articles[articleId];
  if (!article || article.dismissedHints.includes(key)) return () => {};
  db.put('articles', { ...article, dismissedHints: [...article.dismissedHints, key] });
  return () => {
    const now = db.getSnapshot().articles[articleId];
    if (now)
      db.put('articles', {
        ...now,
        dismissedHints: now.dismissedHints.filter((entry) => entry !== key),
      });
  };
}

// ── Vorlagen durch Merken ──────────────────────────────────────────────────

/**
 * „Als Vorlage für <Wort> merken“: Die Form dieser Seite (`templateOfText`) wird die eigene
 * Vorlage für Kategorie und Wort; eine frühere für dasselbe Wort wird ersetzt. Gibt `undo`
 * zurück – null, wenn es kein Wort oder keine Form gibt.
 */
export function rememberPageTemplate(
  db: CampaignDb,
  kind: EntityKind,
  word: string,
  text: string,
): (() => void) | null {
  const form = templateOfText(text);
  const clean = word.replace(/\s+/g, ' ').trim();
  if (!form || !wordKey(clean)) return null;
  const before = db.getSnapshot().campaign.pageTemplates;
  db.setCampaign({
    pageTemplates: { ...before, [templateKey(kind, clean)]: { kind, word: clean, text: form } },
  });
  return () => db.setCampaign({ pageTemplates: before });
}

/** Vergisst eine eigene Vorlage. Gibt `undo` zurück. */
export function forgetPageTemplate(db: CampaignDb, key: string): (() => void) | null {
  const before = db.getSnapshot().campaign.pageTemplates;
  if (!before[key]) return null;
  const { [key]: _gone, ...rest } = before;
  db.setCampaign({ pageTemplates: rest });
  return () => db.setCampaign({ pageTemplates: before });
}

/**
 * Auf einer leeren Seite angefangen (Text eines Dings oder freier Text): das Getippte in den Text
 * des Artikels, und der Editor, der sich gleich öffnet, schreibt am Ende weiter.
 */
export function continueWriting(db: CampaignDb, articleId: string, typed: string): void {
  if (!db.getSnapshot().articles[articleId]) return;
  // Ein Artikel ganz ohne Textseite (etwa eine übernommene, leere Vorlage) bekommt hier seine erste.
  if (!db.getSnapshot().articles[articleId]?.docs.some((d) => d.kind === 'page'))
    addPage(db, articleId);
  const article = db.getSnapshot().articles[articleId];
  const doc = article?.docs.find((d) => d.kind === 'page');
  if (!article || !doc) return;
  if (typed) {
    const current = pageText(db.getSnapshot().articles, article, doc);
    savePageText(db, article.id, doc.id, withFirstWords(current, typed));
  }
  requestFocusEnd();
}

/**
 * Nimmt bei einer Abweichung zwischen Steckbrief und Welt (`boxDrift`) den Wert des Steckbriefs.
 * Schicksal und Aufenthalt nach Beginn der Mitschrift (`drift.history`) werden festgehalten – mit
 * `given` („War schon so“) nur eingetragen, ohne Zeile in der Chronik. Gibt „Rückgängig“ zurück;
 * null, wenn es nichts zu tun gibt.
 */
export function takeDrift(
  db: CampaignDb,
  entityId: string,
  drift: Drift,
  options: { given?: boolean } = {},
): (() => void) | { problem: string } | null {
  const before = db.getSnapshot().entities[entityId];
  if (!before) return null;
  if (drift.history && !options.given && before.kind === 'person') {
    const result =
      drift.key === 'status'
        ? recordEntry(db, {
            kind: 'fate',
            refs: [entityId],
            fate: { entityId, status: drift.value as PersonStatus },
          })
        : recordEntry(db, {
            kind: 'whereabouts',
            refs: [entityId],
            whereabouts: { entityId, placeId: (drift.value as string | null) ?? null },
          });
    return 'problem' in result ? result : result.undo;
  }
  const details = (before as unknown as Record<string, Record<string, unknown>>)[before.kind];
  if (!details) return null;
  const next = { ...before, [before.kind]: { ...details, [drift.key]: drift.value } } as Entity;
  db.put('entities', next);
  return () => {
    const now = db.getSnapshot().entities[entityId];
    if (!now || now.kind !== before.kind) return;
    const current = (now as unknown as Record<string, Record<string, unknown>>)[now.kind]!;
    db.put('entities', {
      ...now,
      [now.kind]: { ...current, [drift.key]: details[drift.key] },
    } as Entity);
  };
}
