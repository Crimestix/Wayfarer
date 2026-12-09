/**
 * Der Baum der Seiten in Vorbereiten: sichtbare Zeilen, Ziel beim Ziehen, Tastatur, Filter.
 * Reine Funktionen – die Komponente (`PrepTree.tsx`) rechnet nicht selbst. Die Reihenfolge und
 * was beim Ablegen geschrieben wird, steht in `wiki/treeOrder.ts`.
 */
import type { CampaignData } from '../../domain/schema';
import type { TreeNode } from '../wiki/model';
import { isInside, type Placement } from '../wiki/treeOrder';

type Articles = CampaignData['articles'];

/** Eine Zeile, wie sie im Baum steht. */
export interface TreeRow {
  id: string;
  depth: number;
  parentId: string | null;
  hasChildren: boolean;
  expanded: boolean;
}

/** Die Zeilen, die man sieht – zugeklappte Unterseiten fehlen. */
export function visibleRows(
  nodes: readonly TreeNode[],
  open: ReadonlySet<string>,
  depth = 0,
  parentId: string | null = null,
): TreeRow[] {
  const rows: TreeRow[] = [];
  for (const node of nodes) {
    const id = node.article.id;
    const hasChildren = node.children.length > 0;
    const expanded = hasChildren && open.has(id);
    rows.push({ id, depth, parentId, hasChildren, expanded });
    if (expanded) rows.push(...visibleRows(node.children, open, depth + 1, id));
  }
  return rows;
}

/** Wo über einer Zeile abgelegt wird: davor, hinein oder danach. */
export type DropZone = 'before' | 'inside' | 'after';

/** Das obere und untere Viertel einer Zeile legen davor bzw. danach ab, die Mitte hinein. */
export function dropZone(fraction: number): DropZone {
  if (fraction < 0.28) return 'before';
  if (fraction > 0.72) return 'after';
  return 'inside';
}

/**
 * Wohin `draggedId` kommt, wenn sie über `overId` in `zone` losgelassen wird. Null, wenn das nicht
 * geht – auf sich selbst, in den eigenen Unterbaum, zwischen Vorlagen und gewöhnlichen Seiten.
 * „Danach“ unter einer aufgeklappten Seite meint ihre erste Unterseite (dort steht die Linie);
 * „hinein“ legt ans Ende. `rows` sind die Zeilen des Bereichs, in dem gezogen wird.
 */
export function dropPlacement(
  articles: Articles,
  rows: readonly TreeRow[],
  draggedId: string,
  overId: string,
  zone: DropZone,
): Placement | null {
  if (overId === draggedId) return null;
  const at = rows.findIndex((row) => row.id === overId);
  const row = rows[at];
  const dragged = articles[draggedId];
  if (!row || !dragged) return null;
  // Vorlagen und gewöhnliche Seiten bleiben je in ihrem Bereich – zur Vorlage wird eine Seite nur
  // über „Als Vorlage merken“.
  if (articles[overId]?.template !== dragged.template) return null;
  let place: Placement;
  if (zone === 'inside') place = { parentId: overId, beforeId: null };
  else if (zone === 'before') place = { parentId: row.parentId, beforeId: overId };
  else if (row.expanded) place = { parentId: overId, beforeId: rows[at + 1]?.id ?? null };
  else place = placeBeside(rows, overId) ?? { parentId: row.parentId, beforeId: null };
  if (place.parentId !== null && isInside(articles, place.parentId, draggedId)) return null;
  if (place.beforeId === draggedId) return null;
  return place;
}

/** Gleich hinter einer Zeile, auf ihrer Ebene („Neue Seite daneben“). */
export function placeBeside(rows: readonly TreeRow[], id: string): Placement | null {
  const at = rows.findIndex((row) => row.id === id);
  const row = rows[at];
  if (!row) return null;
  for (let i = at + 1; i < rows.length; i += 1) {
    const candidate = rows[i]!;
    if (candidate.depth < row.depth) break;
    if (candidate.depth === row.depth) return { parentId: row.parentId, beforeId: candidate.id };
  }
  return { parentId: row.parentId, beforeId: null };
}

/**
 * Wo die Zeile zum Tippen einer neuen Seite steht: vor `beforeId`, sonst hinter der letzten
 * sichtbaren Unterseite von `parentId` (ganz oben: am Ende).
 */
export function draftSlot(
  rows: readonly TreeRow[],
  place: Placement,
): { index: number; depth: number } {
  if (place.beforeId) {
    const at = rows.findIndex((row) => row.id === place.beforeId);
    if (at >= 0) return { index: at, depth: rows[at]!.depth };
  }
  const parent = place.parentId ? rows.findIndex((row) => row.id === place.parentId) : -1;
  if (parent < 0) return { index: rows.length, depth: 0 };
  const depth = rows[parent]!.depth;
  let end = parent + 1;
  while (end < rows.length && rows[end]!.depth > depth) end += 1;
  return { index: end, depth: depth + 1 };
}

/** Was eine Taste im Baum tut. */
export type TreeKeyAction =
  | { type: 'focus'; id: string }
  | { type: 'expand'; id: string; open: boolean }
  | { type: 'open'; id: string }
  | { type: 'rename'; id: string }
  | { type: 'delete'; id: string };

/** Pfeile wandern über die sichtbaren Zeilen, rechts/links klappen auf und zu. */
export function treeKeyAction(
  rows: readonly TreeRow[],
  focusId: string | null,
  key: string,
): TreeKeyAction | null {
  if (!rows.length) return null;
  const at = focusId ? rows.findIndex((row) => row.id === focusId) : -1;
  const row = rows[at];
  const focus = (index: number): TreeKeyAction | null => {
    const target = rows[Math.max(0, Math.min(rows.length - 1, index))];
    return target ? { type: 'focus', id: target.id } : null;
  };
  if (!row) {
    if (key === 'ArrowDown' || key === 'Home') return focus(0);
    if (key === 'ArrowUp' || key === 'End') return focus(rows.length - 1);
    return null;
  }
  switch (key) {
    case 'ArrowDown':
      return focus(at + 1);
    case 'ArrowUp':
      return focus(at - 1);
    case 'Home':
      return focus(0);
    case 'End':
      return focus(rows.length - 1);
    case 'ArrowRight':
      if (row.hasChildren && !row.expanded) return { type: 'expand', id: row.id, open: true };
      if (row.expanded) return focus(at + 1);
      return null;
    case 'ArrowLeft':
      if (row.expanded) return { type: 'expand', id: row.id, open: false };
      return row.parentId ? { type: 'focus', id: row.parentId } : null;
    case 'Enter':
      return { type: 'open', id: row.id };
    case 'F2':
      return { type: 'rename', id: row.id };
    case 'Delete':
    case 'Backspace': // die Löschtaste am Mac
      return { type: 'delete', id: row.id };
    default:
      return null;
  }
}

/**
 * Der Baum beim Filtern: nur Treffer und die Seiten darüber (der Weg zu ihnen bleibt sichtbar).
 * Unter einem Treffer steht nur, was selbst trifft.
 */
export function filteredNodes(nodes: readonly TreeNode[], hits: ReadonlySet<string>): TreeNode[] {
  const kept: TreeNode[] = [];
  for (const node of nodes) {
    const children = filteredNodes(node.children, hits);
    if (hits.has(node.article.id) || children.length)
      kept.push({ ...node, children, size: children.length });
  }
  return kept;
}

/** Alle Seiten mit Unterseiten – beim Filtern ist alles aufgeklappt. */
export function parentIds(nodes: readonly TreeNode[]): Set<string> {
  const ids = new Set<string>();
  const walk = (list: readonly TreeNode[]) => {
    for (const node of list)
      if (node.children.length) {
        ids.add(node.article.id);
        walk(node.children);
      }
  };
  walk(nodes);
  return ids;
}

/** Wie weit die Liste beim Ziehen am Rand rollt (je Takt): näher am Rand schneller, sonst 0. */
export function rollStep(y: number, top: number, bottom: number, edge = 36, max = 14): number {
  if (bottom - top < edge * 3) return 0;
  if (y < top + edge) return -Math.ceil(max * Math.min(1, (top + edge - y) / edge));
  if (y > bottom - edge) return Math.ceil(max * Math.min(1, (y - (bottom - edge)) / edge));
  return 0;
}
