/**
 * Übersicht links: oben die Suche (auch im Text), darunter die Arten als ruhige Gruppen – die
 * üblichen offen, die seltenen unter „Mehr“ (nie weggefiltert); Orte als Baum. Ein „Neu“ für
 * alles (`NewDialog`). Wechselt man Liste oder Ansicht, bleibt die offene Seite stehen.
 */
import { ownKindFromWord, removeOwnKind, removedOwnKindText } from './ownKinds';
import { isRoom } from '../../domain/rooms';
import {
  REST_GROUP,
  categoryGroups,
  entriesOfOwnKind,
  kindLabelOf,
  ownKindById,
  ownKindCounts,
  ownKindOf,
  ownKindsOfBase,
  ownPlural,
  type OwnKind,
} from '../../domain/ownKind';
import { isDismissed } from '../../domain/dismiss';
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link, useLocation } from 'wouter';
import {
  ArrowLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Footprints,
  Plus,
  Search,
  Users,
  X,
  Trash2,
} from 'lucide-react';
import type { Entity } from '../../domain/schema';
import { showsAttitude } from '../../domain/relations';
import { useData, useDb } from '../../data/hooks';
import { useMediaSrc } from '../../data/media';
import { KIND_LABEL, KIND_LABEL_PLURAL, entitiesOfKind } from '../../domain/derive';
import { isPast, pastLine } from '../../domain/lifespan';
import { itemsByRarity } from '../../domain/magicItem';
import {
  AttitudeBadge,
  Button,
  Checkbox,
  DismissButton,
  EmptyState,
  IconButton,
  Input,
  KindIcon,
  Select,
  StubMark,
  cx,
  toast,
} from '../../ui';
import { MissingNamesHint } from '../import/NameSync';
import { ArticleTree, useArticleHits } from '../wiki';
import { ArticleIcon } from '../wiki/icons';
import { adoptFamilies } from './actions';
import { familyPlanKey, planFamilies } from './dynasty';
import { openNew } from './editor';
import {
  getKindFilter,
  getOwnKindFilter,
  setKindFilter,
  setWorldLayout,
  setWorldView,
  useKindFilter,
  useOwnKindFilter,
  useWorldLayout,
  useWorldView,
} from './overview';
import { NetIndex } from './NetIndex';
import { GapsIndex, useGapCount } from './Gaps';
import { FoldHead } from './parts';
import { scopeChoices, visibleIds } from './scope';
import {
  COMMON_KINDS,
  WORLD_KINDS,
  entitySubline,
  isWorldEntity,
  kindSections,
  listKeyMove,
  nextRowIndex,
  openAncestors,
  partyAttitudes,
  pastPlaceIds,
  placeTreeRows,
  searchWorld,
  splitPast,
  textsWithoutEntry,
  treeIndent,
  worldCounts,
  type PlaceRow,
  type WorldEntity,
  type WorldKind,
} from './model';
import { useTool } from '../../shell/tools';

/** Merkt sich Suche, aufgeklappte Orte und zugeklappte Gruppen, solange die App läuft. */
const memory: {
  query: string;
  open: Record<string, boolean>;
  folded: Record<string, boolean>;
  more: boolean;
  /** Aufgeklappte „Vergangenheit“ je Art – zu Beginn zu. */
  past: Record<string, boolean>;
  texts: boolean;
  /** Orte allein: nach Kategorie gegliedert oder als Baum nach ihrer Lage. */
  placeBy: 'category' | 'tree';
} = {
  query: '',
  open: {},
  folded: {},
  more: false,
  past: {},
  texts: false,
  placeBy: 'category',
};

/** Was unter „Vergangenheit“ steht, in einem Wort – solange sie zugeklappt ist. */
const PAST_HINT: Partial<Record<WorldKind, string>> = {
  person: 'Verstorbene',
  place: 'Untergegangene Orte',
  faction: 'Aufgelöste',
  family: 'Erloschene und Aufgelöste',
  item: 'Zerstörtes',
};

const EMPTY_HINT: Record<WorldKind, string> = {
  place: 'Regionen, Städte, Gebäude, Wildnis – alles, wo die Gruppe sein kann.',
  person: 'Alle Figuren der Welt, die nicht von Spielern geführt werden.',
  faction: 'Häuser, Gilden, Orden und Kulte mit eigenen Zielen.',
  item: 'Artefakte, Schriftstücke und andere Dinge von Bedeutung.',
  topic: 'Legenden, Prophezeiungen, Glaube und Wissen der Welt.',
  deity: 'Göttinnen, Götter und alte Mächte.',
  realm: 'Königreiche, Fürstentümer und Stadtstaaten.',
  happening: 'Was in der Geschichte der Welt geschah.',
  landscape: 'Wald, Moor, Höhlen – wie die Welt draußen aussieht und wer dort lebt.',
  celestial: 'Planeten, Monde und Sterne.',
  dimension: 'Ebenen des Daseins – worin Himmelskörper und Orte liegen.',
  family: 'Häuser, Sippen und Dynastien – wer zu wem gehört.',
  species: 'Die Völker und Wesen der Welt.',
  language: 'Was in der Welt gesprochen wird.',
  script: 'Wie in der Welt geschrieben wird.',
  ability: 'Gaben, Flüche und besondere Fähigkeiten.',
  plant: 'Alles, was wächst – Kräuter, Bäume, Pilze und Moose.',
  animal: 'Alles, was lebt und keinen eigenen Namen trägt.',
  mineral: 'Was aus dem Boden kommt – Erze, Edelsteine, Gesteine, Salze.',
  profession: 'Handwerke, Gewerbe und Ämter, die man ausübt.',
};

export function Sidebar({
  selected,
  articleId,
}: {
  selected: WorldEntity | undefined;
  /** Der offene Artikel, wenn er zu keinem Eintrag gehört. */
  articleId?: string;
}) {
  const data = useData();
  const dbRef = useDb();
  const [, navigate] = useLocation();
  const filter = useKindFilter();
  /** Nur eine eigene Kategorie („Städte“) – eine Gruppe innerhalb von `filter`. */
  const ownFilter = useOwnKindFilter();
  const own = ownKindById(data, ownFilter);
  const src = useMediaSrc();
  const [query, setQuery] = useState(memory.query);
  const [open, setOpen] = useState(memory.open);
  /** Zugeklappte Gruppen der Arten; die seltenen stehen unter „Mehr“. */
  const [folded, setFolded] = useState(memory.folded);
  const [moreOpen, setMoreOpen] = useState(memory.more);
  const [pastOpen, setPastOpen] = useState(memory.past);
  const [textsOpen, setTextsOpen] = useState(memory.texts);
  const [placeBy, setPlaceByState] = useState(memory.placeBy);
  const setPlaceBy = (next: 'category' | 'tree') => {
    memory.placeBy = next;
    setPlaceByState(next);
  };
  // Vier Blicke auf dieselbe Welt: nach Art, in den Ordnern, in denen geschrieben wird, als Netz der
  // Fraktionen – oder was im Wiki noch zu schreiben ist (beides steht groß rechts auf der Bühne).
  const layout = useWorldLayout();
  const netOn = useTool('netz');
  const setLayout = setWorldLayout;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const gapsCount = useGapCount();
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    memory.query = query;
    memory.open = open;
    memory.folded = folded;
    memory.more = moreOpen;
    memory.past = pastOpen;
    memory.texts = textsOpen;
  }, [query, open, folded, moreOpen, pastOpen, textsOpen]);
  // Ein Artikel ohne Eintrag steht nur in den Ordnern – außer man kommt aus „Noch zu schreiben“.
  useEffect(() => {
    if (articleId && layoutRef.current !== 'gaps') setLayout('tree');
  }, [articleId]);

  // Der gewählte Eintrag soll in der Übersicht zu sehen sein.
  const selectedId = selected?.id;
  const selectedKind = selected?.kind;
  useEffect(() => {
    if (!selectedId || !selectedKind) return;
    const ownNow = getOwnKindFilter();
    if (
      getKindFilter() !== selectedKind ||
      (ownNow && dataRef.current.entities[selectedId]?.ownKindId !== ownNow)
    )
      setKindFilter('all');
    if (selectedKind === 'place') setOpen((o) => openAncestors(dataRef.current, selectedId, o));
    // Steht er unter „Vergangenheit“, klappt sie auf.
    const chosen = dataRef.current.entities[selectedId];
    if (chosen && isPast(dataRef.current, chosen))
      setPastOpen((p) => (p[selectedKind] ? p : { ...p, [selectedKind]: true }));
    // Die Gruppe des gewählten Eintrags klappt auf – bei einer seltenen Art auch „Mehr“.
    setFolded((f) => (f[selectedKind] ? { ...f, [selectedKind]: false } : f));
    if (!(COMMON_KINDS as readonly string[]).includes(selectedKind)) setMoreOpen(true);
  }, [selectedId, selectedKind]);
  // Eine neue Suche oder ein anderer Filter beginnt oben.
  useEffect(() => {
    list.current?.scrollTo(0, 0);
  }, [query, filter]);
  // Erst rollen, wenn die Zeile nach dem Aufklappen wirklich da ist – und nur nach einer neuen Auswahl.
  const scrollPending = useRef(true);
  useEffect(() => {
    scrollPending.current = true;
  }, [selectedId]);
  useEffect(() => {
    if (!scrollPending.current) return;
    const row = list.current?.querySelector('[aria-current="page"]');
    if (!row) return;
    scrollPending.current = false;
    row.scrollIntoView({ block: 'nearest' });
  });

  // Eingrenzung: ein Bereich (Ort mit allem, was dazugehört) und nur, was die Gruppe kennt.
  const view = useWorldView();
  const visible = useMemo(() => visibleIds(data, view), [data, view]);
  const choices = useMemo(() => scopeChoices(data, view.scopeId), [data, view.scopeId]);
  const scopePlace = view.scopeId ? data.entities[view.scopeId] : undefined;
  const narrowed = visible !== null;
  const shown = <E extends Entity>(entities: E[]): E[] =>
    visible ? entities.filter((entity) => visible.has(entity.id)) : entities;

  const counts = useMemo(() => worldCounts(data, visible), [data, visible]);
  const total = WORLD_KINDS.reduce((sum, kind) => sum + counts[kind], 0);
  const attitudes = useMemo(() => partyAttitudes(data), [data]);
  const searching = query.trim() !== '';
  const hits = useMemo(
    () => (searching ? searchWorld(data, query, filter, visible) : []),
    [data, query, filter, searching, visible],
  );
  // Orte, die mit allem darin vergangen sind, stehen unter „Vergangenheit“ – als eigener Baum.
  const pastPlaces = useMemo(() => pastPlaceIds(data), [data]);
  const treeShown = useMemo(
    () =>
      pastPlaces.size === 0
        ? visible
        : new Set(
            entitiesOfKind(data, 'place')
              .map((place) => place.id)
              .filter((id) => !pastPlaces.has(id) && (!visible || visible.has(id))),
          ),
    [data, visible, pastPlaces],
  );
  const pastShown = useMemo(
    () => new Set([...pastPlaces].filter((id) => !visible || visible.has(id))),
    [pastPlaces, visible],
  );
  // „Nach Lage“ zeigt auch Etagen und Räume – unter ihrem Ort, wo man sie sucht.
  const tree = useMemo(() => placeTreeRows(data, open, treeShown, true), [data, open, treeShown]);
  const pastTree = useMemo(
    () => (pastShown.size ? placeTreeRows(data, open, pastShown, true) : []),
    [data, open, pastShown],
  );
  const texts = useMemo(() => textsWithoutEntry(data), [data]);
  /**
   * Zeigt die Liste nur eine Kategorie, steht sie nach dem gegliedert, was die Einträge genauer
   * sind: eigene Kategorien, dann gemeinsame Wörter („Planet“, „Region“), der Rest unter
   * „Weitere“ (`categoryGroups`). null = nichts zu gliedern, die Liste bleibt flach.
   */
  const catSplit = useMemo(() => {
    if (filter === 'all' || ownFilter) return null;
    const all = (entitiesOfKind(data, filter) as WorldEntity[]).filter(
      // Räume stehen bei ihrem Ort – hier nur, wenn sie eine Unterkategorie haben („Dungeonraum“).
      (entity) =>
        (!isRoom(data, entity) || !!ownKindOf(data, entity)) &&
        (!visible || visible.has(entity.id)),
    );
    const { present, past } = splitPast(data, all);
    const split = categoryGroups(data, present);
    return split ? { ...split, past } : null;
  }, [data, filter, ownFilter, visible]);
  // Die Gruppe des gewählten Eintrags klappt auf.
  useEffect(() => {
    if (!catSplit || !selectedId) return;
    const key =
      catSplit.groups.find((group) => group.entities.some((entity) => entity.id === selectedId))
        ?.key ?? (catSplit.rest.some((entity) => entity.id === selectedId) ? REST_GROUP : null);
    if (key) setFolded((f) => (f[key] === false ? f : { ...f, [key]: false }));
    // Nur eine neue Auswahl klappt auf – nicht jede Änderung der Welt.
  }, [selectedId, catSplit === null]);
  // Die Suche findet auch Wörter mitten im Text – Artikel, deren Eintrag schon oben steht, nicht doppelt.
  const articleHits = useArticleHits(query);
  const listed = new Set(hits.map((entity) => entity.lk?.resourceId));
  const textHits = (articleHits ?? []).filter((hit) => !listed.has(hit.article.id)).slice(0, 40);
  /** Der Artikel des gewählten Eintrags – für die Markierung im Ordnerbaum. */
  const currentArticle =
    articleId ??
    (selected?.lk && data.articles[selected.lk.resourceId] ? selected.lk.resourceId : undefined);
  // Personen, deren Nachname auf eine Familie schließen lässt, die es noch nicht gibt oder der sie
  // noch nicht angehören. Nur gerechnet, solange die Familien zu sehen sind.
  const familyPlan = useMemo(
    () => (filter === 'family' ? planFamilies(data) : null),
    [data, filter],
  );
  // Weggeklickt bleibt der Vorschlag weg, bis neue Nachnamen dazukommen.
  const familyKey = familyPlan ? familyPlanKey(familyPlan) : '';
  const familyDismissed = familyKey !== '' && isDismissed(data, familyKey);
  const pendingFamilies = familyPlan ? familyPlan.create.length : 0;
  const pendingJoins = familyPlan ? familyPlan.join.length : 0;
  const familyHint =
    pendingFamilies + pendingJoins === 0
      ? ''
      : [
          pendingFamilies
            ? `${pendingFamilies === 1 ? 'Eine Familie' : `${pendingFamilies} Familien`} aus Nachnamen anlegen`
            : '',
          pendingJoins
            ? `${pendingJoins === 1 ? 'eine Person' : `${pendingJoins} Personen`} zuordnen`
            : '',
        ]
          .filter(Boolean)
          .join(' und ');
  const deriveFamilies = () => {
    const adopted = adoptFamilies(dbRef);
    if (adopted)
      toast({
        title: 'Familien aus Nachnamen',
        body: adopted.text,
        action: { label: 'Rückgängig', run: adopted.undo },
      });
  };
  /** Das eine „Neu“: Art aus der gezeigten Liste, sonst Person. */
  const create = (name?: string) =>
    openNew({ kind: filter === 'all' ? 'person' : filter, ...(name ? { name } : {}) });

  /** Pfeiltasten wandern durch die Übersicht; links und rechts klappen Orte zu und auf. */
  const rowLinks = () =>
    Array.from(list.current?.querySelectorAll<HTMLAnchorElement>('a.wf-welt-row') ?? []);
  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const link = (e.target as HTMLElement).closest<HTMLAnchorElement>('a.wf-welt-row');
    if (!link) return;
    const move = listKeyMove(e.key);
    if (move !== null) {
      e.preventDefault();
      const links = rowLinks();
      const index = links.indexOf(link);
      if (move === 'up' && index === 0) search.current?.focus();
      else links[nextRowIndex(index, links.length, move)]?.focus();
      return;
    }
    const placeId = link.dataset.place;
    const branch = link.dataset.open;
    if (!placeId || branch === undefined) return;
    if (
      (e.key === 'ArrowRight' && branch === 'false') ||
      (e.key === 'ArrowLeft' && branch === 'true')
    ) {
      e.preventDefault();
      setOpen((o) => ({ ...o, [placeId]: branch === 'false' }));
    }
  };

  const row = (entity: WorldEntity, withKind: boolean, past = false): ReactNode => (
    <Link
      key={entity.id}
      href={`/welt/${entity.id}`}
      className="wf-welt-row"
      aria-current={entity.id === selectedId ? 'page' : undefined}
      title={entity.name}
    >
      <span className="wf-welt-row__icon">
        {entity.image ? (
          <img src={src(entity.image)} alt="" loading="lazy" decoding="async" />
        ) : (
          <KindIcon kind={entity.kind} />
        )}
      </span>
      <span className="wf-welt-row__main">
        <span className="wf-welt-row__name wf-clamp-1">{entity.name}</span>
        <span className="wf-welt-row__sub wf-clamp-1">
          <StubMark entity={entity} />{' '}
          {[
            withKind ? kindLabelOf(data, entity) : ownKindOf(data, entity)?.name,
            entitySubline(data, entity),
            past && pastLine(data, entity),
          ]
            .filter(Boolean)
            .join(' · ') || entity.tagline}
        </span>
      </span>
      {showsAttitude(entity.kind, attitudes.get(entity.id) ?? null) && (
        <AttitudeBadge value={attitudes.get(entity.id) ?? null} label={false} />
      )}
    </Link>
  );

  const placeTree = (rows: PlaceRow[]): ReactNode => (
    <div className="wf-welt-tree">
      {rows.map(({ place, depth, childCount, open: isOpen, partyHere, partyBelow }) => (
        <div
          key={place.id}
          className="wf-welt-tree__row"
          style={{ paddingLeft: treeIndent(depth) }}
        >
          {childCount > 0 ? (
            <button
              type="button"
              className="wf-welt-twist"
              aria-expanded={isOpen}
              aria-label={isOpen ? `${place.name} zuklappen` : `${place.name} aufklappen`}
              onClick={() => setOpen((o) => ({ ...o, [place.id]: !isOpen }))}
            >
              <ChevronRight />
            </button>
          ) : (
            <span className="wf-welt-twist wf-welt-twist--leaf" />
          )}
          <Link
            href={`/welt/${place.id}`}
            className="wf-welt-row wf-welt-row--place"
            aria-current={place.id === selectedId ? 'page' : undefined}
            title={place.name}
            data-place={place.id}
            data-open={childCount > 0 ? isOpen : undefined}
          >
            <span className="wf-welt-row__name wf-clamp-1">{place.name}</span>
            <span className="wf-welt-row__sub wf-clamp-1">
              <StubMark entity={place} />{' '}
              {[
                place.place.category ||
                  (isRoom(data, place) && (place.place.floor ? 'Etage' : 'Raum')),
                isPast(data, place) && pastLine(data, place),
              ]
                .filter(Boolean)
                .join(' · ')}
              {!isOpen && childCount > 0 && ` · ${childCount}`}
            </span>
            {(partyHere || (partyBelow && !isOpen)) && (
              <span
                className={cx('wf-welt-row__party', !partyHere && 'wf-welt-row__party--below')}
                title={partyHere ? 'Die Gruppe ist hier' : 'Die Gruppe ist in einem Ort darunter'}
              >
                <Footprints />
              </span>
            )}
          </Link>
        </div>
      ))}
    </div>
  );

  const kinds = filter === 'all' ? WORLD_KINDS.filter((kind) => counts[kind] > 0) : [filter];
  const sections = kindSections(counts);
  const rareTotal = sections.rare.reduce((sum, kind) => sum + counts[kind], 0);
  /** „Vergangenheit“ unter einer Art: zugeklappt, nie weggefiltert. */
  const pastFold = (kind: WorldKind, count: number, content: () => ReactNode): ReactNode =>
    count > 0 && (
      <div className="wf-welt-past">
        <FoldHead
          open={!!pastOpen[kind]}
          onToggle={() => setPastOpen((p) => ({ ...p, [kind]: !p[kind] }))}
          label="Vergangenheit"
          count={count}
          hint={pastOpen[kind] ? undefined : (PAST_HINT[kind] ?? 'Vergangenes')}
        />
        {pastOpen[kind] && content()}
      </div>
    );
  const ownCounts = ownKindCounts(data);
  /** Die Einträge einer eigenen Kategorie, flach nach Namen – auch Orte (der Baum steht bei „Orte“). */
  const ownEntries = (kind: OwnKind): ReactNode => {
    const members = shown(entriesOfOwnKind(data, kind.id).filter(isWorldEntity)).sort((a, b) =>
      a.name.localeCompare(b.name, 'de'),
    );
    const { present, past } = splitPast(data, members);
    if (!members.length)
      return <p className="wf-welt-own__none">Noch nichts – „Neu“ legt den ersten Eintrag an.</p>;
    return (
      <>
        {present.map((entity) => row(entity, false))}
        {pastFold(kind.base as WorldKind, past.length, () =>
          past.map((entity) => row(entity, false, true)),
        )}
      </>
    );
  };
  /** Ein eigenes Wort als eigene Kategorie führen – aus der Überschrift seiner Gruppe heraus. */
  const makeOwnKind = (kind: WorldKind, word: string, entityIds: string[]) => {
    const made = ownKindFromWord(dbRef, { base: kind, word, entityIds });
    if (!made) return;
    toast({
      title: `Unterkategorie „${made.own.name}“ von ${KIND_LABEL[kind]}`,
      body: `${entityIds.length} ${KIND_LABEL_PLURAL[kind]} gehören dazu. Sie hat jetzt eigene Kacheln und steht bei „Neu“.`,
      duration: 12000,
      action: { label: 'Rückgängig', run: made.undo },
    });
  };
  /** Eine Unterkategorie entfernen – ihre Einträge bleiben. */
  const dropOwnKind = (kind: WorldKind, kindOwn: OwnKind) => {
    const count = ownCounts.get(kindOwn.id) ?? 0;
    const undo = removeOwnKind(dbRef, kindOwn.id);
    if (!undo) return;
    if (ownFilter === kindOwn.id) setKindFilter(kind);
    toast({
      ...removedOwnKindText(kindOwn.name, count, KIND_LABEL_PLURAL[kind]),
      duration: 12000,
      action: { label: 'Rückgängig', run: undo },
    });
  };
  const ownAside = (kind: WorldKind, kindOwn: OwnKind): ReactNode => (
    <>
      <button
        type="button"
        className="wf-welt-fold__only"
        title={`Nur ${ownPlural(kindOwn)} zeigen – mit eigenen Kacheln`}
        onClick={() => setKindFilter(kind, kindOwn.id)}
      >
        nur diese
      </button>
      <button
        type="button"
        className="wf-welt-fold__only wf-welt-fold__drop"
        aria-label={`Unterkategorie ${kindOwn.name} entfernen`}
        title="Unterkategorie entfernen – die Einträge bleiben"
        onClick={() => dropOwnKind(kind, kindOwn)}
      >
        <Trash2 aria-hidden />
      </button>
    </>
  );
  /** Die Liste einer Kategorie, gegliedert – zu Beginn zugeklappt: Man sieht zuerst die Kategorien. */
  const groupedEntries = (kind: WorldKind): ReactNode => {
    if (!catSplit) return null;
    const restOpen = folded[REST_GROUP] === false;
    return (
      <>
        {catSplit.groups.map((group) => {
          const open = folded[group.key] === false;
          return (
            <div key={group.key}>
              <FoldHead
                open={open}
                onToggle={() => setFolded((f) => ({ ...f, [group.key]: open }))}
                label={group.label}
                count={group.entities.length}
                aside={
                  group.own ? (
                    ownAside(kind, group.own)
                  ) : (
                    <button
                      type="button"
                      className="wf-welt-fold__only"
                      title={`„${group.word}“ als Unterkategorie von ${KIND_LABEL[kind]} führen: eigene Kacheln, bei „Neu“ wählbar, im Kopf der Seite`}
                      onClick={() =>
                        makeOwnKind(
                          kind,
                          group.word,
                          group.entities.map((entity) => entity.id),
                        )
                      }
                    >
                      als Unterkategorie
                    </button>
                  )
                }
              />
              {open && group.entities.map((entity) => row(entity, false))}
            </div>
          );
        })}
        {catSplit.rest.length > 0 && (
          <div key={REST_GROUP}>
            <FoldHead
              open={restOpen}
              onToggle={() => setFolded((f) => ({ ...f, [REST_GROUP]: restOpen }))}
              label="Weitere"
              count={catSplit.rest.length}
              hint={restOpen ? undefined : 'ohne Kategorie oder mit einem Wort für sich'}
            />
            {restOpen && catSplit.rest.map((entity) => row(entity, false))}
          </div>
        )}
        {pastFold(kind, catSplit.past.length, () =>
          catSplit.past.map((entity) => row(entity, false, true)),
        )}
      </>
    );
  };
  const entriesOf = (kind: WorldKind): ReactNode => {
    if (own && filter === kind) return ownEntries(own);
    if (filter === kind && catSplit && (kind !== 'place' || placeBy === 'category'))
      return groupedEntries(kind);
    if (kind === 'place')
      return (
        <>
          {placeTree(tree)}
          {pastFold('place', pastShown.size, () => placeTree(pastTree))}
        </>
      );
    const { present, past } = splitPast(data, shown(entitiesOfKind(data, kind)));
    const pastRows = () => past.map((entity) => row(entity, false, true));
    if (kind === 'item' && filter === 'item')
      // Gegenstände nach Seltenheit – zum Finden; jeder steht in genau einer Gruppe.
      return (
        <>
          {itemsByRarity(splitPast(data, shown(entitiesOfKind(data, 'item'))).present).map(
            (group) => (
              <Fragment key={group.label || 'alle'}>
                {group.label && (
                  <div className="wf-welt-group">
                    {group.label} <span>{group.items.length}</span>
                  </div>
                )}
                {group.items.map((entity) => row(entity, false))}
              </Fragment>
            ),
          )}
          {pastFold('item', past.length, pastRows)}
        </>
      );
    return (
      <>
        {present.map((entity) => row(entity, false))}
        {pastFold(kind, past.length, pastRows)}
      </>
    );
  };
  /** Alles auf einmal zeigen – oder wieder nur die Gruppen. */
  const unfoldAll = (show: boolean) => {
    setFolded({
      ...(show ? {} : Object.fromEntries(WORLD_KINDS.map((kind) => [kind, true]))),
      ...Object.fromEntries(
        [...(catSplit?.groups.map((group) => group.key) ?? []), REST_GROUP].map((key) => [
          key,
          !show,
        ]),
      ),
    });
    setMoreOpen(show);
    setPastOpen(show ? Object.fromEntries(WORLD_KINDS.map((kind) => [kind, true])) : {});
    setTextsOpen(show);
    setOpen(Object.fromEntries(entitiesOfKind(data, 'place').map((place) => [place.id, show])));
  };
  /** Texte ohne Eintrag (Ordnerseiten, Übersichten …) – damit „Nach Art“ alles zeigt. */
  const textsGroup = texts.length > 0 && !narrowed && (
    <div className="wf-welt-more">
      <FoldHead
        open={textsOpen}
        onToggle={() => setTextsOpen((o) => !o)}
        label="Texte ohne Eintrag"
        count={texts.length}
        hint={textsOpen ? undefined : 'Ordner, Übersichten und Abhandlungen'}
      />
      {textsOpen &&
        texts.map((article) => (
          <Link
            key={article.id}
            href={`/wiki/${article.id}`}
            className="wf-wiki-hit"
            data-current={article.id === currentArticle}
          >
            <span className="wf-wiki-hit__title">
              <ArticleIcon icon={article.icon} />
              {article.title}
            </span>
          </Link>
        ))}
    </div>
  );
  /** Eine Art als ruhige Gruppe: zuklappbar, „nur diese“ zeigt sie allein (mit ihrer Bühne). */
  const kindGroup = (kind: WorldKind): ReactNode => (
    <div key={kind}>
      <FoldHead
        open={!folded[kind]}
        onToggle={() => setFolded((f) => ({ ...f, [kind]: !f[kind] }))}
        label={KIND_LABEL_PLURAL[kind]}
        count={counts[kind]}
        aside={
          <button
            type="button"
            className="wf-welt-fold__only"
            title={`Nur ${KIND_LABEL_PLURAL[kind]} zeigen`}
            onClick={() => setKindFilter(kind)}
          >
            nur diese
          </button>
        }
      />
      {!folded[kind] && entriesOf(kind)}
      {ownKindsOfBase(data, kind).map((kindOwn) => {
        const key = `own:${kindOwn.id}`;
        // Eigene Kategorien sind Gruppen innerhalb ihrer Kategorie – zu Beginn zugeklappt.
        const open = folded[key] === false;
        return (
          <div key={key} className="wf-welt-own">
            <FoldHead
              open={open}
              onToggle={() => setFolded((f) => ({ ...f, [key]: open }))}
              label={ownPlural(kindOwn)}
              count={ownCounts.get(kindOwn.id) ?? 0}
              aside={ownAside(kind, kindOwn)}
            />
            {open && ownEntries(kindOwn)}
          </div>
        );
      })}
    </div>
  );
  /** Liste oder Ansicht wechseln, ohne die offene Seite zu verlassen; groß gibt es sie auf Klick. */
  const bigView = (label: string) =>
    (selected || articleId) && (
      <button type="button" className="wf-welt-bigview" onClick={() => navigate('/welt')}>
        {label}
      </button>
    );

  return (
    <aside className="wf-welt-side" aria-label="Übersicht der Welt">
      <div className="wf-welt-side__head">
        <div className="wf-spread">
          <Link href="/welt" className="wf-welt-side__title">
            Welt
          </Link>
          <Button
            size="sm"
            icon={<Plus />}
            title="Etwas Neues anlegen – Name und Art, auf Wunsch gleich mit Text"
            onClick={() => create()}
          >
            Neu
          </Button>
        </div>
        <div className="wf-welt-search">
          <Search />
          <Input
            ref={search}
            value={query}
            placeholder="Suchen – auch im Text …"
            aria-label="In der Welt suchen"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && hits[0]) navigate(`/welt/${hits[0].id}`);
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                rowLinks()[0]?.focus();
              } else if (e.key === 'Escape' && query) {
                e.preventDefault();
                setQuery('');
              }
            }}
          />
          {query && (
            <IconButton label="Suche leeren" size="sm" variant="ghost" onClick={() => setQuery('')}>
              <X />
            </IconButton>
          )}
        </div>
        <div className="wf-welt-layout" role="tablist" aria-label="Ansicht der Übersicht">
          <div className="wf-welt-layout__seg">
            <button
              type="button"
              role="tab"
              aria-selected={layout === 'kinds'}
              title="Orte, Personen, Fraktionen … nach Art geordnet"
              onClick={() => setLayout('kinds')}
            >
              Nach Art
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={layout === 'tree'}
              title="Alle Artikel in ihren Ordnern – so, wie sie geschrieben sind"
              onClick={() => setLayout('tree')}
            >
              Ordner
            </button>
            {netOn && (
              <button
                type="button"
                role="tab"
                aria-selected={layout === 'net'}
                title="Fraktionen, Familien und ihre Leute als Netz – wer mit wem verbündet oder verfeindet ist"
                onClick={() => setLayout('net')}
              >
                Netz
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={layout === 'history'}
              title="Was war: Verstorbene, untergegangene Orte, Ereignisse – nach Zeitaltern"
              onClick={() => {
                setLayout('history');
                navigate('/welt');
              }}
            >
              Geschichte
            </button>
          </div>
          <button
            type="button"
            role="tab"
            className="wf-welt-layout__row"
            aria-selected={layout === 'gaps'}
            title="Was im Wiki erwähnt wird, aber noch fehlt – und was noch kurz ist"
            onClick={() => setLayout('gaps')}
          >
            Noch zu schreiben
            {gapsCount > 0 && <span>{gapsCount}</span>}
          </button>
          {(texts.length > 0 || layout === 'unsorted') && (
            <button
              type="button"
              role="tab"
              className="wf-welt-layout__row"
              aria-selected={layout === 'unsorted'}
              title="Artikel, die noch zu keinem Eintrag der Welt gehören – einordnen oder löschen"
              onClick={() => {
                setLayout('unsorted');
                navigate('/welt');
              }}
            >
              Ohne Kategorie
              <span>{texts.length}</span>
            </button>
          )}
        </div>
        {layout === 'kinds' && filter !== 'all' && (
          <div className="wf-welt-onlykind">
            <button
              type="button"
              className="wf-welt-linkish"
              onClick={() => setKindFilter('all')}
              title="Wieder alle Arten zeigen"
            >
              <ArrowLeft aria-hidden /> Alle Arten
            </button>
            <span className="wf-welt-onlykind__what">
              {own ? ownPlural(own) : KIND_LABEL_PLURAL[filter]}{' '}
              <span>{own ? (ownCounts.get(own.id) ?? 0) : counts[filter]}</span>
            </span>
          </div>
        )}
        {layout === 'kinds' && filter === 'place' && !own && !searching && catSplit && (
          <div className="wf-btn-group wf-welt-placeby" role="group" aria-label="Orte ordnen">
            <button
              type="button"
              className="wf-btn wf-btn--sm"
              aria-pressed={placeBy === 'category'}
              title="Die Orte nach dem, was sie sind: Planet, Region, Stadt …"
              onClick={() => setPlaceBy('category')}
            >
              Nach Kategorie
            </button>
            <button
              type="button"
              className="wf-btn wf-btn--sm"
              aria-pressed={placeBy === 'tree'}
              title="Die Orte als Baum: was worin liegt"
              onClick={() => setPlaceBy('tree')}
            >
              Nach Lage
            </button>
          </div>
        )}
        {layout === 'kinds' && !searching && total > 0 && (
          <div className="wf-welt-unfold">
            <button
              type="button"
              className="wf-welt-linkish"
              title="Alle Gruppen, die Orte darin, „Mehr“ und „Vergangenheit“ aufklappen"
              onClick={() => unfoldAll(true)}
            >
              <ChevronsUpDown aria-hidden /> Alles aufklappen
            </button>
            <button
              type="button"
              className="wf-welt-linkish"
              title="Nur noch die Gruppen zeigen"
              onClick={() => unfoldAll(false)}
            >
              <ChevronsDownUp aria-hidden /> Alles zuklappen
            </button>
          </div>
        )}
        {layout === 'kinds' && (choices.length > 0 || narrowed) && (
          <div className="wf-welt-scope">
            {choices.length > 0 && (
              <Select
                value={scopePlace ? scopePlace.id : ''}
                aria-label="Bereich eingrenzen"
                title="Nur zeigen, was zu diesem Ort gehört: Orte darunter, wer dort lebt, Fraktionen mit Sitz dort"
                onChange={(e) => setWorldView({ scopeId: e.target.value || null })}
              >
                <option value="">Ganze Welt</option>
                {choices.map((place, index) => (
                  <option key={place.id} value={place.id}>
                    {index === 0 && place.id === data.state.placeId ? 'Hier: ' : 'In: '}
                    {place.name}
                  </option>
                ))}
              </Select>
            )}
            <Checkbox
              checked={view.knownOnly}
              onChange={(knownOnly) => setWorldView({ knownOnly })}
            >
              <span title="Nur Personen, die die Gruppe getroffen hat, und Orte, an denen sie war">
                Nur Bekanntes
              </span>
            </Checkbox>
          </div>
        )}
      </div>

      <MissingNamesHint />
      {layout !== 'net' && filter === 'family' && familyHint && !familyDismissed && (
        <div className="wf-welt-derive-row">
          <button type="button" className="wf-welt-derive" onClick={deriveFamilies}>
            <Users />
            <span>{familyHint}</span>
          </button>
          <DismissButton suggestionKey={familyKey} what="Familien aus Nachnamen" />
        </div>
      )}
      <div className="wf-welt-side__list" ref={list} onKeyDown={onListKey}>
        {layout === 'net' ? (
          <>
            {bigView('Das Netz groß ansehen')}
            <NetIndex query={query} selectedId={selectedId} />
          </>
        ) : layout === 'gaps' && !searching ? (
          <>
            {bigView('Alles mit den Stellen ansehen')}
            <GapsIndex selectedId={selectedId} articleId={currentArticle} />
          </>
        ) : searching ? (
          hits.length + textHits.length ? (
            <>
              {hits.length > 0 && (
                <div className="wf-welt-group">
                  {hits.length === 1 ? 'Ein Eintrag' : `${hits.length} Einträge`}
                  <span className="wf-welt-group__hint">Eingabe öffnet den ersten</span>
                </div>
              )}
              {hits.map((entity) => row(entity, filter === 'all'))}
              {textHits.length > 0 && (
                <div className="wf-welt-group">
                  {textHits.length === 1 ? 'Ein Artikel' : `${textHits.length} Artikel`}
                  <span className="wf-welt-group__hint">Titel oder Text</span>
                </div>
              )}
              {textHits.map((hit) => (
                <Link
                  key={hit.article.id}
                  href={`/wiki/${hit.article.id}`}
                  className="wf-wiki-hit"
                  data-current={hit.article.id === currentArticle}
                >
                  <span className="wf-wiki-hit__title">
                    <ArticleIcon icon={hit.article.icon} />
                    {hit.article.title}
                  </span>
                  {hit.where === 'names' && (
                    <span className="wf-wiki-hit__sub">
                      {[...hit.article.aliases, ...hit.article.tags].join(' · ')}
                    </span>
                  )}
                  {hit.snippet && <span className="wf-wiki-hit__sub">{hit.snippet}</span>}
                </Link>
              ))}
            </>
          ) : (
            <EmptyState
              icon={<Search />}
              title="Nichts gefunden"
              action={
                <Button size="sm" icon={<Plus />} onClick={() => create(query.trim())}>
                  „{query.trim()}“ anlegen
                </Button>
              }
            >
              Kein Eintrag und kein Artikel passt zu dieser Suche
              {filter === 'all' ? '' : ` unter ${KIND_LABEL_PLURAL[filter]}`}.
            </EmptyState>
          )
        ) : layout === 'tree' ? (
          Object.keys(data.articles).length ? (
            <ArticleTree current={currentArticle} />
          ) : (
            <EmptyState
              title="Noch keine Artikel"
              action={
                <Button
                  size="sm"
                  icon={<Plus />}
                  onClick={() => openNew({ kind: null, withText: true })}
                >
                  Ersten Text schreiben
                </Button>
              }
            >
              In den Ordnern stehen die Artikel über deine Welt – geschrieben in Wayfarer oder aus
              LegendKeeper übernommen.
            </EmptyState>
          )
        ) : narrowed && (total === 0 || (filter !== 'all' && counts[filter] === 0)) ? (
          <EmptyState
            icon={<Search />}
            title="Hier passt nichts"
            action={
              <Button size="sm" onClick={() => setWorldView({ scopeId: null, knownOnly: false })}>
                Ganze Welt zeigen
              </Button>
            }
          >
            {scopePlace
              ? `Zu „${scopePlace.name}“ gehört nichts${view.knownOnly ? ', das die Gruppe schon kennt' : ''}.`
              : 'Die Gruppe kennt noch nichts davon. Getroffene Personen und besuchte Orte erscheinen hier.'}
          </EmptyState>
        ) : total === 0 ? (
          // Leer sagt die Liste nur, was hier erscheinen wird – angefangen wird rechts.
          <p className="wf-welt-quiet wf-welt-side-empty">
            Hier erscheint alles, was du schreibst und anlegst.
          </p>
        ) : kinds.length === 1 && counts[kinds[0]!] === 0 ? (
          <EmptyState
            icon={<KindIcon kind={kinds[0]!} />}
            title={`Noch keine ${KIND_LABEL_PLURAL[kinds[0]!]}`}
            action={
              <Button size="sm" icon={<Plus />} onClick={() => create()}>
                {KIND_LABEL[kinds[0]!]} anlegen
              </Button>
            }
          >
            {EMPTY_HINT[kinds[0]!]}
          </EmptyState>
        ) : filter !== 'all' ? (
          <div>{entriesOf(filter)}</div>
        ) : (
          <>
            {sections.common.map(kindGroup)}
            {sections.rare.length > 0 && (
              <div className="wf-welt-more">
                <FoldHead
                  open={moreOpen}
                  onToggle={() => setMoreOpen((o) => !o)}
                  label="Mehr"
                  count={rareTotal}
                  hint={
                    moreOpen
                      ? undefined
                      : sections.rare.map((kind) => KIND_LABEL_PLURAL[kind]).join(', ')
                  }
                />
                {moreOpen && sections.rare.map(kindGroup)}
              </div>
            )}
            {textsGroup}
          </>
        )}
      </div>
    </aside>
  );
}
