/**
 * Der Baum der Seiten in Vorbereiten – die Ordnerstruktur wie in LegendKeeper: Jede Seite kann
 * Unterseiten haben. Neue Seite an Ort und Stelle („+“ an der Zeile, Rechtsklick), umbenennen
 * (Doppelklick, F2), ziehen (davor, danach, hinein), Tastatur. Gerechnet wird in `tree.ts` und
 * `wiki/treeOrder.ts`, geschrieben über `wiki/actions.ts`.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import {
  ChevronRight,
  EyeOff,
  FilePlus2,
  FolderPlus,
  LayoutTemplate,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { useData, useDb } from '../../data/hooks';
import { KIND_LABEL } from '../../domain/derive';
import { MenuItem, Popover, cx, toast, useHoldDraft } from '../../ui';
import { openForWriting } from '../wiki';
import {
  createArticleAt,
  createTemplateAt,
  deleteArticle,
  placeArticle,
  renameArticle,
} from '../wiki/actions';
import { flushEdits } from '../wiki/editing';
import { entryForTitle } from '../wiki/facts';
import { ArticleIcon } from '../wiki/icons';
import { articlePath, articleTree } from '../wiki/model';
import { noteRecent, templateTree } from '../wiki/templates';
import type { Placement } from '../wiki/treeOrder';
import { TemplatePick, recentTemplates } from './TemplatePick';
import {
  draftSlot,
  dropPlacement,
  dropZone,
  filteredNodes,
  parentIds,
  placeBeside,
  rollStep,
  treeKeyAction,
  visibleRows,
  type DropZone,
  type TreeRow,
} from './tree';

/** Aufgeklappt (auch der Bereich „Vorlagen“) – nur bis zum Neustart, nie im Spielstand. */
const openMemory = { ids: new Set<string>(), templates: false };

/** Wie lange eine zugeklappte Seite beim Ziehen gehalten werden muss, bis sie aufklappt. */
const UNFOLD_MS = 650;

export interface TreeHit {
  article: { id: string };
  snippet?: string | undefined;
}

/** Eine neue Seite oder Vorlage, die gerade entsteht. */
interface Draft {
  place: Placement;
  title: string;
  /** Im Bereich „Vorlagen“ (eine neue Vorlage) oder bei den gewöhnlichen Seiten. */
  template: boolean;
  /** Die Vorlage bzw. (bei einer neuen Vorlage) die Seite, deren Text mitkommt. */
  from: string | null;
  /** Erst „Leere Seite“ oder eine Vorlage wählen, dann den Titel tippen. */
  picking: boolean;
}

interface Drag {
  id: string;
  title: string;
  x: number;
  y: number;
  over: { id: string; zone: DropZone } | null;
  place: Placement | null;
}

/** Ein Feld zum Tippen im Baum: neuer Titel oder Umbenennen. */
function TitleInput({
  initial,
  depth,
  label,
  placeholder = 'Titel der Seite',
  onDone,
}: {
  initial: string;
  depth: number;
  label: string;
  placeholder?: string;
  /** `null` = verworfen (Escape). Verlassen des Felds übernimmt, was getippt ist. */
  onDone: (title: string | null) => void;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (title: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(title);
  };
  return (
    <div
      className="wf-wiki-row wf-vorbereiten-tree__typing"
      style={{ paddingLeft: 28 + depth * 14 }}
    >
      <input
        className="wf-vorbereiten-tree__input"
        aria-label={label}
        placeholder={placeholder}
        autoFocus
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            finish(value);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            finish(null);
          }
        }}
        onBlur={() => finish(value)}
      />
    </div>
  );
}

export function PrepTree({
  current,
  hits,
  newAtTop,
  onNewHandled,
}: {
  current: string | undefined;
  /** Treffer des Filters oben; null ohne Filter. */
  hits: readonly TreeHit[] | null;
  /** „+ Neue Seite“ oben wurde gedrückt – mit diesem Titel vorbelegt. */
  newAtTop: { title: string } | null;
  onNewHandled: () => void;
}) {
  const db = useDb();
  const data = useData();
  const articles = data.articles;
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(() => new Set(openMemory.ids));
  const [focusId, setFocusId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(openMemory.templates);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const menuAnchor = useRef<HTMLSpanElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const keyboardFocus = useRef(false);
  const [focusTick, setFocusTick] = useState(0);
  /** Die Zeile bekommt den Fokus (Tastatur, nach dem Umbenennen). */
  const focusRow = useCallback((id: string | null) => {
    keyboardFocus.current = true;
    setFocusId(id);
    setFocusTick((tick) => tick + 1);
  }, []);
  const justDragged = useRef(false);
  useHoldDraft(renaming !== null || draft !== null, 'baum-der-seiten');

  useEffect(() => {
    openMemory.ids = open;
  }, [open]);
  useEffect(() => {
    openMemory.templates = templatesOpen;
  }, [templatesOpen]);

  const hitIds = useMemo(() => (hits ? new Set(hits.map((hit) => hit.article.id)) : null), [hits]);
  const snippets = useMemo(
    () => new Map((hits ?? []).map((hit) => [hit.article.id, hit.snippet ?? ''])),
    [hits],
  );
  // Hier steht jede Seite im Baum, auch die Räume eines Ortes: Vorbereiten zeigt sie nirgends sonst,
  // und so hängt jede Unterseite an ihrem echten Platz.
  const tree = useMemo(() => articleTree(articles), [articles]);
  // Die Vorlagen stehen unten in ihrem eigenen Bereich, mit allem, was der Baum kann.
  const templateRoots = useMemo(() => templateTree(articles), [articles]);
  const hasTemplates = templateRoots.length > 0;
  const nodes = useMemo(
    () => (hitIds ? filteredNodes(tree.roots, hitIds) : tree.roots),
    [tree, hitIds],
  );
  const templateNodes = useMemo(
    () => (hitIds ? filteredNodes(templateRoots, hitIds) : templateRoots),
    [templateRoots, hitIds],
  );
  const shownOpen = useMemo(
    () => (hitIds ? parentIds([...nodes, ...templateNodes]) : open),
    [hitIds, nodes, templateNodes, open],
  );
  const showTemplates = hitIds ? templateNodes.length > 0 : templatesOpen;
  const pageRows = useMemo(() => visibleRows(nodes, shownOpen), [nodes, shownOpen]);
  const templateRows = useMemo(
    () => (showTemplates ? visibleRows(templateNodes, shownOpen) : []),
    [showTemplates, templateNodes, shownOpen],
  );
  const rows = useMemo(() => [...pageRows, ...templateRows], [pageRows, templateRows]);
  /** Die Zeilen des Bereichs, in dem eine Seite steht. */
  const areaRows = useCallback(
    (id: string) => (articles[id]?.template ? templateRows : pageRows),
    [articles, templateRows, pageRows],
  );

  const setExpanded = useCallback((id: string, show: boolean) => {
    setOpen((before) => {
      if (before.has(id) === show) return before;
      const next = new Set(before);
      if (show) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  // Die offene Seite steht immer aufgeklappt im Baum.
  const place = current
    ? articlePath(articles, current)
        .map((step) => step.id)
        .join('/')
    : '';
  useEffect(() => {
    if (!place) return;
    const path = place.split('/');
    setOpen((before) => {
      if (path.every((step) => before.has(step))) return before;
      const next = new Set(before);
      for (const step of path) next.add(step);
      return next;
    });
  }, [current, place]);
  // Eine offene Vorlage steht im aufgeklappten Bereich „Vorlagen“.
  const currentIsTemplate = current ? articles[current]?.template === true : false;
  useEffect(() => {
    if (currentIsTemplate) setTemplatesOpen(true);
  }, [current, currentIsTemplate]);

  // „+ Neue Seite“ oben: ganz oben am Ende – erst die Wahl „Leere Seite“ oder Vorlage.
  useEffect(() => {
    if (!newAtTop) return;
    setRenaming(null);
    setDraft({
      place: { parentId: null, beforeId: null },
      title: newAtTop.title,
      template: false,
      from: null,
      picking: hasTemplates,
    });
    onNewHandled();
  }, [newAtTop, onNewHandled, hasTemplates]);

  // Mit der Tastatur gewählt: die Zeile bekommt den Fokus.
  useEffect(() => {
    if (!keyboardFocus.current || !focusId) return;
    keyboardFocus.current = false;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-tree-id="${focusId}"]`);
    row?.focus();
    row?.scrollIntoView({ block: 'nearest' });
  }, [focusId, focusTick, rows]);

  const title = (id: string) => articles[id]?.title ?? '';

  /** Eine neue Seite (`template`: Vorlage) an dieser Stelle; Seiten fragen erst nach der Vorlage. */
  const startNew = (where: Placement, template = false) => {
    if (where.parentId) setExpanded(where.parentId, true);
    if (template) setTemplatesOpen(true);
    setRenaming(null);
    setDraft({ place: where, title: '', template, from: null, picking: !template && hasTemplates });
  };

  /** „Als Vorlage merken“: eine Kopie der Seite als neue Vorlage, unten im Bereich. */
  const startRemember = (id: string) => {
    setTemplatesOpen(true);
    setRenaming(null);
    setDraft({
      place: { parentId: null, beforeId: null },
      title: title(id),
      template: true,
      from: id,
      picking: false,
    });
  };

  const finishPick = (from: string | null | undefined, typed?: string) => {
    if (from === undefined) {
      setDraft(null);
      return;
    }
    if (from) recentTemplates.ids = noteRecent(recentTemplates.ids, from);
    setDraft(
      (before) => before && { ...before, from, picking: false, title: typed ?? before.title },
    );
  };

  const finishTemplate = (wanted: Draft, clean: string) => {
    flushEdits();
    const source = wanted.from ? articles[wanted.from] : undefined;
    const created = createTemplateAt(
      db,
      clean,
      wanted.place,
      wanted.from ? { from: wanted.from } : {},
    );
    if (!created) return;
    setTemplatesOpen(true);
    openForWriting();
    navigate(`/wiki/${created.article.id}`);
    toast({
      title: `Vorlage „${created.article.title}“ angelegt`,
      body: source
        ? `Kopie von „${source.title}“: Die Felder des Steckbriefs stehen leer da, der Text bleibt zum Kürzen.`
        : 'Was hier steht, bekommt jede neue Seite aus dieser Vorlage.',
      slot: 'baum',
      action: { label: 'Rückgängig', run: created.undo },
    });
  };

  const finishNew = (typed: string | null) => {
    const wanted = draft;
    setDraft(null);
    const clean = (typed ?? '').replace(/\s+/g, ' ').trim();
    if (!wanted || !clean) return;
    if (wanted.template) {
      finishTemplate(wanted, clean);
      return;
    }
    flushEdits();
    const named = entryForTitle(db.getSnapshot(), clean);
    const source = wanted.from ? articles[wanted.from] : undefined;
    const created = createArticleAt(db, clean, wanted.place, source ? { from: source.id } : {});
    if (!created) return;
    openForWriting();
    navigate(`/wiki/${created.article.id}`);
    if (source && !named)
      toast({
        title: `„${created.article.title}“ angelegt`,
        body: `Aus der Vorlage „${source.title}“.`,
        slot: 'baum',
        action: { label: 'Rückgängig', run: created.undo },
      });
    if (named)
      toast({
        title: `„${created.article.title}“ angelegt`,
        body:
          'free' in named
            ? `Die Seite ist jetzt der Text des Eintrags „${named.free.name}“ (${KIND_LABEL[named.free.kind]}).`
            : `„${named.taken.name}“ steht schon in der Welt (${KIND_LABEL[named.taken.kind]}) – die Seite wird kein zweiter Eintrag.`,
        slot: 'baum',
        action: { label: 'Rückgängig', run: created.undo },
      });
  };

  const finishRename = (id: string, typed: string | null) => {
    setRenaming(null);
    focusRow(id);
    if (typed === null) return;
    flushEdits();
    const before = title(id);
    const result = renameArticle(db, id, typed);
    if (result === 'empty')
      toast({
        title: 'Ohne Titel geht es nicht',
        body: 'Der bisherige Titel bleibt.',
        slot: 'baum',
      });
    else if (result !== 'missing') {
      const now = db.getSnapshot().articles[id]?.title ?? '';
      if (!now || now === before) return;
      toast({
        title: `Umbenannt in „${now}“`,
        ...(result.relinked > 0 && {
          body:
            result.relinked === 1
              ? 'Die Verweise in einer Seite sind mitgezogen.'
              : `Die Verweise in ${result.relinked} Seiten sind mitgezogen.`,
        }),
        slot: 'baum',
        action: {
          label: 'Rückgängig',
          run: () => {
            flushEdits();
            if (db.getSnapshot().articles[id]?.title === now) renameArticle(db, id, before);
          },
        },
      });
    }
  };

  const trash = (id: string) => {
    const article = articles[id];
    if (!article) return;
    flushEdits();
    const back = article.parentId;
    const wasOpen = current === id;
    const kids = Object.values(articles).filter(
      (a) => a.parentId === id && a.template === article.template,
    ).length;
    const undo = deleteArticle(db, id);
    if (wasOpen) navigate(back ? `/wiki/${back}` : '/wiki');
    if (undo)
      toast({
        title: 'In den Papierkorb gelegt',
        body:
          kids === 0
            ? article.title
            : kids === 1
              ? `${article.title} – ihre Unterseite steht jetzt an ihrer Stelle.`
              : `${article.title} – ihre ${kids} Unterseiten stehen jetzt an ihrer Stelle.`,
        slot: 'baum',
        action: {
          label: 'Rückgängig',
          run: () => {
            undo();
            if (wasOpen) navigate(`/wiki/${id}`);
          },
        },
      });
  };

  const move = (id: string, where: Placement) => {
    flushEdits();
    const undo = placeArticle(db, id, where);
    if (!undo) return;
    if (where.parentId) setExpanded(where.parentId, true);
    const parent = where.parentId ? title(where.parentId) : null;
    toast({
      title: `„${title(id)}“ verschoben`,
      body: parent ? `Jetzt unter „${parent}“.` : 'Jetzt auf der obersten Ebene.',
      slot: 'baum',
      action: { label: 'Rückgängig', run: undo },
    });
  };

  // ── Ziehen (mit der Maus, ohne Ziehen des Browsers) ─────────────────────
  const moveRef = useRef(move);
  moveRef.current = move;
  const press = useRef<{ id: string; x: number; y: number } | null>(null);
  const unfold = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const rowsRef = useRef(areaRows);
  rowsRef.current = areaRows;

  useEffect(() => {
    const clearUnfold = () => {
      if (unfold.current) clearTimeout(unfold.current.timer);
      unfold.current = null;
    };
    // Am oberen oder unteren Rand der Liste rollt sie beim Ziehen von selbst.
    let pointerY = 0;
    let roll: ReturnType<typeof setInterval> | null = null;
    const stopRoll = () => {
      if (roll) clearInterval(roll);
      roll = null;
    };
    const startRoll = () => {
      if (roll) return;
      roll = setInterval(() => {
        const list = listRef.current;
        const scroller =
          list?.closest<HTMLElement>('.wf-vorbereiten-tree__list') ?? list?.parentElement;
        if (!scroller || !dragRef.current) return;
        const box = scroller.getBoundingClientRect();
        const step = rollStep(pointerY, box.top, box.bottom);
        if (step) scroller.scrollTop += step;
      }, 16);
    };
    const onMove = (e: PointerEvent) => {
      const start = press.current;
      if (!start) return;
      pointerY = e.clientY;
      startRoll();
      const current = dragRef.current;
      if (!current) {
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
        setRenaming(null);
        setMenu(null);
      }
      const element = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>('[data-tree-id]');
      const overId = element?.dataset.treeId ?? null;
      let over: Drag['over'] = null;
      let where: Placement | null = null;
      if (element && overId) {
        const box = element.getBoundingClientRect();
        const zone = dropZone((e.clientY - box.top) / Math.max(1, box.height));
        const target = dropPlacement(
          db.getSnapshot().articles,
          rowsRef.current(start.id),
          start.id,
          overId,
          zone,
        );
        if (target) {
          over = { id: overId, zone };
          where = target;
        }
      }
      // Über einer zugeklappten Seite kurz halten: sie klappt auf.
      const row = rowsRef.current(start.id).find((r) => r.id === over?.id);
      if (over?.zone === 'inside' && row?.hasChildren && !row.expanded) {
        if (unfold.current?.id !== over.id) {
          clearUnfold();
          const id = over.id;
          unfold.current = { id, timer: setTimeout(() => setExpanded(id, true), UNFOLD_MS) };
        }
      } else clearUnfold();
      setDrag({
        id: start.id,
        title: db.getSnapshot().articles[start.id]?.title ?? '',
        x: e.clientX,
        y: e.clientY,
        over,
        place: where,
      });
    };
    const onUp = () => {
      const finished = dragRef.current;
      press.current = null;
      clearUnfold();
      stopRoll();
      if (!finished) return;
      justDragged.current = true;
      setTimeout(() => (justDragged.current = false), 0);
      setDrag(null);
      if (finished.place) moveRef.current(finished.id, finished.place);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !dragRef.current) return;
      press.current = null;
      clearUnfold();
      stopRoll();
      setDrag(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey);
      clearUnfold();
      stopRoll();
    };
  }, [db, setExpanded]);

  // ── Tastatur ──────────────────────────────────────────────────────────
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    // Nie aus einem Textfeld heraus; ein Klick lässt den Fokus auch auf dem Verweis der Zeile.
    if (target.closest('input, textarea, [contenteditable="true"]')) return;
    const id = target.closest<HTMLElement>('[data-tree-id]')?.dataset.treeId;
    if (!id || e.ctrlKey || e.altKey) return;
    // Am Mac heißt die Löschtaste „Backspace“ (auch mit ⌘ wie im Finder).
    if (e.metaKey && e.key !== 'Backspace') return;
    const action = treeKeyAction(rows, id, e.key);
    if (!action) return;
    e.preventDefault();
    switch (action.type) {
      case 'focus':
        focusRow(action.id);
        break;
      case 'expand':
        setExpanded(action.id, action.open);
        break;
      case 'open':
        navigate(`/wiki/${action.id}`);
        break;
      case 'rename':
        if (!hitIds) setRenaming(action.id);
        break;
      case 'delete': {
        const at = rows.findIndex((row) => row.id === action.id);
        const next = rows[at + 1]?.id ?? rows[at - 1]?.id ?? null;
        trash(action.id);
        focusRow(next);
        break;
      }
    }
  };

  const slot = draft ? draftSlot(draft.template ? templateRows : pageRows, draft.place) : null;
  const focusable =
    focusId && rows.some((row) => row.id === focusId) ? focusId : (current ?? rows[0]?.id);

  const renderRow = (row: TreeRow): ReactNode => {
    const article = articles[row.id];
    if (!article) return null;
    if (renaming === row.id)
      return (
        <TitleInput
          key={row.id}
          initial={article.title}
          depth={row.depth}
          label="Neuer Titel"
          onDone={(typed) => finishRename(row.id, typed)}
        />
      );
    const isHit = !hitIds || hitIds.has(row.id);
    const snippet = hitIds && isHit ? snippets.get(row.id) : '';
    const dropping = drag?.over?.id === row.id ? drag.over.zone : undefined;
    return (
      <div
        key={row.id}
        role="treeitem"
        aria-level={row.depth + 1}
        aria-expanded={row.hasChildren ? row.expanded : undefined}
        aria-selected={row.id === current}
        tabIndex={row.id === focusable ? 0 : -1}
        data-tree-id={row.id}
        className="wf-wiki-row wf-vorbereiten-tree__row"
        data-current={row.id === current}
        data-drop={dropping}
        data-dragging={drag?.id === row.id || undefined}
        data-faint={!isHit || undefined}
        style={{ paddingLeft: 8 + row.depth * 14 }}
        onFocus={() => setFocusId(row.id)}
        onPointerDown={(e) => {
          // Beim Filtern fehlen Geschwister im Bild – dort wird nicht gezogen (wie nicht umbenannt).
          if (hitIds || e.button !== 0 || (e.target as HTMLElement).closest('button, input'))
            return;
          press.current = { id: row.id, x: e.clientX, y: e.clientY };
        }}
        onClickCapture={(e) => {
          if (justDragged.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setFocusId(row.id);
          setMenu({ id: row.id, x: e.clientX, y: e.clientY });
        }}
      >
        {row.hasChildren ? (
          <button
            type="button"
            tabIndex={-1}
            className={cx('wf-wiki-row__toggle', row.expanded && 'wf-wiki-row__toggle--open')}
            aria-label={row.expanded ? 'Zuklappen' : 'Aufklappen'}
            onClick={() => setExpanded(row.id, !row.expanded)}
          >
            <ChevronRight />
          </button>
        ) : (
          <span className="wf-wiki-row__toggle" aria-hidden />
        )}
        <Link
          href={`/wiki/${row.id}`}
          tabIndex={-1}
          draggable={false}
          className="wf-wiki-row__link"
          onDoubleClick={(e) => {
            if (hitIds) return;
            e.preventDefault();
            setRenaming(row.id);
          }}
        >
          <ArticleIcon icon={article.icon} />
          <span className="wf-vorbereiten-tree__name">
            <span className="wf-wiki-row__title">{article.title}</span>
            {snippet && <span className="wf-vorbereiten-tree__snippet">{snippet}</span>}
          </span>
          {article.hidden && <EyeOff className="wf-wiki-row__hidden" aria-label="verborgen" />}
        </Link>
        {!hitIds && (
          <button
            type="button"
            tabIndex={-1}
            className="wf-vorbereiten-tree__add"
            title={article.template ? 'Neue Vorlage darin' : 'Neue Seite darin'}
            aria-label={`${article.template ? 'Neue Vorlage' : 'Neue Seite'} in „${article.title}“`}
            onClick={() => startNew({ parentId: row.id, beforeId: null }, article.template)}
          >
            <Plus />
          </button>
        )}
      </div>
    );
  };

  const items: ReactNode[] = pageRows.map(renderRow);
  const templateItems: ReactNode[] = templateRows.map(renderRow);
  if (draft && slot)
    (draft.template ? templateItems : items).splice(
      slot.index,
      0,
      draft.picking ? (
        <TemplatePick key="neue-seite" depth={slot.depth} onPick={finishPick} />
      ) : (
        <TitleInput
          key="neue-seite"
          initial={draft.title}
          depth={slot.depth}
          label={draft.template ? 'Titel der neuen Vorlage' : 'Titel der neuen Seite'}
          placeholder={draft.template ? 'Titel der Vorlage' : 'Titel der Seite'}
          onDone={finishNew}
        />
      ),
    );
  const templateCount = Object.values(articles).filter((a) => a.template).length;

  const menuRow = menu ? rows.find((row) => row.id === menu.id) : undefined;
  const menuTemplate = menu ? articles[menu.id]?.template === true : false;
  return (
    <div
      ref={listRef}
      role="tree"
      aria-label="Seiten"
      className="wf-vorbereiten-tree__rows"
      data-dragging={drag ? '' : undefined}
      onKeyDown={onKeyDown}
    >
      {items}
      {hitIds && !rows.length && <p className="wf-vorbereiten-tree__none">Keine Seite gefunden.</p>}
      {(!hitIds || templateRows.length > 0) && (
        <div className="wf-vorbereiten-tree__section">
          <button
            type="button"
            className="wf-vorbereiten-tree__section-head"
            aria-expanded={showTemplates}
            disabled={hitIds !== null}
            onClick={() => setTemplatesOpen((shown) => !shown)}
          >
            <ChevronRight
              className={cx('wf-wiki-row__chevron', showTemplates && 'wf-wiki-row__chevron--open')}
              aria-hidden
            />
            <span>Vorlagen</span>
            {templateCount > 0 && (
              <span className="wf-vorbereiten-tree__count">{templateCount}</span>
            )}
          </button>
          {!hitIds && (
            <button
              type="button"
              className="wf-vorbereiten-tree__add wf-vorbereiten-tree__section-add"
              title="Neue Vorlage"
              aria-label="Neue Vorlage"
              onClick={() => startNew({ parentId: null, beforeId: null }, true)}
            >
              <Plus />
            </button>
          )}
        </div>
      )}
      {showTemplates && (
        <div role="group" aria-label="Vorlagen">
          {templateItems}
          {!hitIds && !templateRows.length && !(draft?.template && slot) && (
            <p className="wf-vorbereiten-tree__none">
              Noch keine Vorlage. Eine Vorlage ist eine Seite, deren Text jede neue Seite aus ihr
              mitbekommt – „+“ legt eine an, oder „Als Vorlage merken“ im Rechtsklick einer Seite.
            </p>
          )}
        </div>
      )}
      {drag && (
        <div className="wf-vorbereiten-tree__ghost" style={{ left: drag.x + 12, top: drag.y + 8 }}>
          {drag.title}
        </div>
      )}
      <span
        ref={menuAnchor}
        className="wf-vorbereiten-tree__anchor"
        style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }}
      />
      <Popover open={menu !== null} onClose={() => setMenu(null)} anchor={menuAnchor} width={220}>
        {menu && menuRow && (
          <div role="menu">
            <MenuItem
              icon={<FolderPlus />}
              onClick={() => {
                setMenu(null);
                startNew({ parentId: menu.id, beforeId: null }, menuTemplate);
              }}
            >
              {menuTemplate ? 'Neue Vorlage darin' : 'Neue Seite darin'}
            </MenuItem>
            <MenuItem
              icon={<FilePlus2 />}
              onClick={() => {
                setMenu(null);
                startNew(
                  placeBeside(areaRows(menu.id), menu.id) ?? { parentId: null, beforeId: null },
                  menuTemplate,
                );
              }}
            >
              {menuTemplate ? 'Neue Vorlage daneben' : 'Neue Seite daneben'}
            </MenuItem>
            {!menuTemplate && (
              <MenuItem
                icon={<LayoutTemplate />}
                // Beim Filtern ist der Bereich der Vorlagen nicht zu sehen – wie beim Umbenennen.
                disabled={hitIds !== null}
                onClick={() => {
                  setMenu(null);
                  startRemember(menu.id);
                }}
              >
                Als Vorlage merken
              </MenuItem>
            )}
            <MenuItem
              icon={<Pencil />}
              disabled={hitIds !== null}
              onClick={() => {
                setMenu(null);
                setRenaming(menu.id);
              }}
            >
              Umbenennen
            </MenuItem>
            <MenuItem
              icon={<Trash2 />}
              onClick={() => {
                setMenu(null);
                trash(menu.id);
              }}
            >
              In den Papierkorb
            </MenuItem>
          </div>
        )}
      </Popover>
    </div>
  );
}
