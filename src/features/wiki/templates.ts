/**
 * Vorlagen wie in LegendKeeper: Eine Vorlage ist selbst eine Seite (`article.template`) – man
 * schreibt, benennt und ordnet sie wie jede andere, nur steht sie im eigenen Bereich „Vorlagen“
 * und nie in der Welt. Eine neue Seite aus einer Vorlage bekommt deren Text (alle Textseiten,
 * Steckbrief mit leeren Feldern inklusive) und ihr Symbol – nie die Eigenschaft „Vorlage“, nie
 * einen Eintrag der Welt der Vorlage, kein Titelbild. Reine Funktionen.
 *
 * Nicht zu verwechseln mit den „Vorlagen durch Merken“ der Seiten eines Dings in Leiten
 * (`domain/pageTemplate.ts`, `campaign.pageTemplates`): Die bleiben, wie sie sind.
 */
import { newId, type Article, type ArticleDoc, type CampaignData } from '../../domain/schema';
import { setSteckbriefField, steckbriefFields } from './factLines';
import { byOrder, type TreeNode } from './model';
import { pageText } from './text';
import { treeParentOf } from './treeOrder';

type Articles = CampaignData['articles'];

/** Der Baum der Vorlagen – Vorlagen können Unterseiten haben (ebenfalls Vorlagen). */
export function templateTree(articles: Articles): TreeNode[] {
  const all = Object.values(articles).filter((article) => article.template);
  const kids = new Map<string | null, Article[]>();
  for (const article of all) {
    const parent = treeParentOf(articles, article);
    const list = kids.get(parent);
    if (list) list.push(article);
    else kids.set(parent, [article]);
  }
  const seen = new Set<string>();
  const build = (article: Article): TreeNode => {
    seen.add(article.id);
    const children = (kids.get(article.id) ?? [])
      .filter((child) => !seen.has(child.id))
      .sort(byOrder)
      .map(build);
    return { article, children, size: children.reduce((sum, c) => sum + 1 + c.size, 0) };
  };
  const roots = (kids.get(null) ?? []).sort(byOrder).map(build);
  // Was nur über einen Kreis erreichbar wäre, geht nicht verloren.
  for (const article of all.sort(byOrder)) if (!seen.has(article.id)) roots.push(build(article));
  return roots;
}

const fold = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Die Vorlagen zur Wahl bei einer neuen Seite: zuletzt benutzte zuerst (`recent`, die jüngste
 * vorn), dann in der Reihenfolge des Baums der Vorlagen. Mit `query` nur die, deren Titel alle
 * Wörter enthält.
 */
export function templateChoices(
  articles: Articles,
  query = '',
  recent: readonly string[] = [],
): Article[] {
  const ordered: Article[] = [];
  const walk = (nodes: readonly TreeNode[]) => {
    for (const node of nodes) {
      ordered.push(node.article);
      walk(node.children);
    }
  };
  walk(templateTree(articles));
  const words = fold(query).split(' ').filter(Boolean);
  const fits = (article: Article) => {
    const title = fold(article.title);
    return words.every((word) => title.includes(word));
  };
  const first = recent
    .map((id) => articles[id])
    .filter((article): article is Article => !!article?.template);
  const firstIds = new Set(first.map((article) => article.id));
  return [...first, ...ordered.filter((article) => !firstIds.has(article.id))].filter(fits);
}

/** Merkt eine benutzte Vorlage vorn in der Liste (höchstens `max`, ohne Doppel). */
export function noteRecent(recent: readonly string[], id: string, max = 5): string[] {
  return [id, ...recent.filter((other) => other !== id)].slice(0, max);
}

const BOX_HEAD = /^>\s*\[!(?:steckbrief|infobox)\]/i;
/** Ein Bild als ganze Zeile eines Kastens: `> ![Porträt](…)` oder `> ![[Bild]]`. */
const BOX_PICTURE = /^>\s*!\[(?:\[[^\]\n]*\]\]|[^\]\n]*\]\([^)\n]*\))\s*$/;

/**
 * Die Bilder im Steckbrief fallen weg – das Porträt einer Person gehört nicht in die Vorlage, nach
 * der die nächste Person entsteht. Bilder im übrigen Text bleiben.
 */
function withoutBoxPictures(text: string): string {
  const lines = text.split('\n');
  let inBox = false;
  const kept = lines.filter((line) => {
    if (BOX_HEAD.test(line)) inBox = true;
    else if (!line.startsWith('>')) inBox = false;
    return !(inBox && BOX_PICTURE.test(line));
  });
  return kept.length === lines.length ? text : kept.join('\n');
}

/**
 * Der Steckbrief mit leeren Werten: Jedes Feld bleibt als „> Feld: “ stehen, der übrige Text
 * Zeichen für Zeichen (`setSteckbriefField`). Ohne Steckbrief bleibt der Text, wie er ist.
 */
export function withBlankFacts(text: string): string {
  let out = withoutBoxPictures(text);
  for (const field of steckbriefFields(text))
    if (field.value) out = setSteckbriefField(out, field.label, '');
  return out;
}

/**
 * Die Textseiten einer Seite als Kopie für eine neue: neue Kennungen, der Text, wie er dasteht
 * (auch aus der alten Form gelesen, `pageText`). Karten bleiben bei ihrer Seite – eine Kopie
 * würde dieselbe Karte meinen. Mit `blankFacts` werden auf jeder Textseite die Werte des
 * Steckbriefs leer und seine Bilder fallen weg („Als Vorlage merken“). Ohne Textseite eine leere.
 */
export function copiedPages(
  articles: Articles,
  source: Article,
  options: { blankFacts?: boolean; makeId?: () => string } = {},
): ArticleDoc[] {
  const makeId = options.makeId ?? newId;
  const pages = source.docs.filter((doc) => doc.kind === 'page');
  const docs = pages.map((doc) => {
    const text = pageText(articles, source, doc);
    return {
      id: makeId(),
      title: doc.title,
      kind: 'page' as const,
      hidden: doc.hidden,
      text: options.blankFacts ? withBlankFacts(text) : text,
      nodes: [],
      mapId: null,
    };
  });
  return docs.length
    ? docs
    : [{ id: makeId(), title: '', kind: 'page', hidden: false, text: '', nodes: [], mapId: null }];
}
