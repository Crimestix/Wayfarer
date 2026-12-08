/**
 * Vorbereiten (schlank) – die eigene Hülle der App, wenn das Gesicht „Vorbereiten“ gilt
 * (`shell/face.ts`, `docs/VORBEREITEN-SCHLANK.md`). Oben der große Umschalter, links der Baum der
 * Seiten mit Suche und „+ Neue Seite“, rechts die Seite. Keine Leiste mit Bereichen, kein Kopf
 * mit Zeit, Ort und Session, keine Fenster des Spieltischs. Abgleich, Speichern und Schließen
 * laufen in `App.tsx` für beide Gesichter gleich.
 */
import { useEffect, useMemo, useState } from 'react';
import { FilePlus2, Search, Settings } from 'lucide-react';
import { Link, Route, Switch, useLocation } from 'wouter';
import { useData, useSaveStatus } from '../../data/hooks';
import { useTestMode } from '../../data/testMode';
import { ConfirmHost, Dialog, IconButton, Input, MenuItem, Toaster, Button } from '../../ui';
import { ConflictDialog } from '../abgleich/ConflictDialog';
import { ClosingPanel, SyncSign } from '../abgleich/SyncSign';
import { LkNameSync } from '../import/NameSync';
import { TwinSync } from '../wiki/TwinSync';
import { ArticleTree, openForWriting, useArticleHits } from '../wiki';
import { NewArticleDialog } from '../wiki/ArticleTools';
import { ArticleIcon } from '../wiki/icons';
import { ErrorBoundary } from '../../shell/ErrorBoundary';
import { FaceToggle } from '../../shell/FaceToggle';
import { SearchField } from '../../shell/SearchField';
import { TestModeSign } from '../../shell/TestModeSign';
import { setFace } from '../../shell/face';
import { noteResumeLocation, resumeOffer } from '../../shell/resume';
import { shortcutOwner } from '../../shell/shortcuts';
import {
  closeShellRequest,
  openSearch,
  shortcutMayOpen,
  useShellRequest,
} from '../../shell/commands';
import emblem from '../../ui/assets/emblem.webp';
import { isPrepRoute, prepRouteOf } from './model';
import { PrepArticleRoute, PrepEntityRoute, PrepStart } from './PrepPage';
import './vorbereiten.css';

const SAVE_LABEL: Record<string, string> = {
  saved: 'Gespeichert',
  saving: 'Speichert …',
};

/** Die Seite, die gerade offen ist (für Baum und „+ Neue Seite“). */
function currentArticleId(location: string, data: ReturnType<typeof useData>): string | undefined {
  const [, area, id] = location.split('/');
  if (!id) return undefined;
  if (area === 'wiki') return data.articles[id] ? id : undefined;
  if (area === 'welt') {
    const resourceId = data.entities[id]?.lk?.resourceId;
    return resourceId && data.articles[resourceId] ? resourceId : undefined;
  }
  return undefined;
}

/**
 * Tastenkürzel in Vorbereiten: nur Strg+K (Suche nach Seiten) und Strg+E, das der offene Artikel
 * beansprucht (Lesen ↔ Schreiben). Ohne Besitzer tut Strg+E nichts – nie Festhalten. Alt+Ziffer
 * wirkt hier nicht.
 */
function usePrepShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        if (shortcutMayOpen()) openSearch();
      } else if (key === 'e') {
        e.preventDefault();
        if (shortcutMayOpen()) shortcutOwner('e')?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Die Suche in Vorbereiten findet nur Seiten – Titel, Zweitnamen und Text. */
function PageSearchDialog() {
  const [, navigate] = useLocation();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const hits = useArticleHits(query) ?? [];
  useEffect(() => setIndex(0), [query]);
  const go = (id: string | undefined) => {
    if (!id) return;
    closeShellRequest();
    navigate(`/wiki/${id}`);
  };
  return (
    <Dialog
      open
      onClose={closeShellRequest}
      title={
        <span className="wf-row">
          <Search width={20} height={20} /> Seite suchen
        </span>
      }
      width={640}
      guard={false}
    >
      <div style={{ margin: 'calc(var(--s-5) * -1)' }}>
        <Input
          className="wf-search__input"
          autoFocus
          placeholder="Titel oder ein Wort aus dem Text …"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIndex((i) => Math.min(i + 1, hits.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter') go(hits[index]?.article.id);
          }}
        />
        <div className="wf-search__list">
          {hits.map((hit, i) => (
            <MenuItem
              key={hit.article.id}
              icon={<ArticleIcon icon={hit.article.icon} />}
              active={i === index}
              onClick={() => go(hit.article.id)}
            >
              {hit.article.title}
              {hit.snippet && <span className="wf-mute"> · {hit.snippet}</span>}
            </MenuItem>
          ))}
          {query.trim() && !hits.length && (
            <div className="wf-picker__empty">Keine Seite gefunden.</div>
          )}
        </div>
      </div>
    </Dialog>
  );
}

/**
 * Fenster, die eine Seite über `commands.ts` anfordert: In Vorbereiten gibt es nur die Suche
 * nach Seiten; alles andere (Festhalten, Ort wechseln …) gehört zu Leiten und schließt still.
 */
function PrepRequests() {
  const request = useShellRequest();
  const other = request !== null && request.type !== 'search';
  useEffect(() => {
    if (other) closeShellRequest();
  }, [other]);
  return request?.type === 'search' ? <PageSearchDialog /> : null;
}

/** Links: Suche, „+ Neue Seite“ und der Baum der Seiten. */
function PageTree({ current }: { current: string | undefined }) {
  const data = useData();
  const [, navigate] = useLocation();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const hits = useArticleHits(query);
  const parent = current ? (data.articles[current] ?? null) : null;
  // Die offene Seite ganz ins Bild holen – nach dem Aufklappen des Baums (`ArticleTree`): Steht sie
  // am Rand oder halb darüber hinaus, rückt sie in die Mitte.
  const searching = hits !== null;
  useEffect(() => {
    if (!current || searching) return;
    const timer = setTimeout(() => {
      const row = document.querySelector<HTMLElement>(
        '.wf-vorbereiten-tree .wf-wiki-row[data-current="true"]',
      );
      const list = row?.closest<HTMLElement>('.wf-vorbereiten-tree__list');
      if (!row || !list) return;
      const box = row.getBoundingClientRect();
      const view = list.getBoundingClientRect();
      const margin = box.height * 2;
      if (box.top < view.top + margin || box.bottom > view.bottom - margin)
        row.scrollIntoView({ block: 'center' });
    }, 120);
    return () => clearTimeout(timer);
  }, [current, searching]);
  return (
    <nav className="wf-vorbereiten-tree" aria-label="Seiten">
      <div className="wf-vorbereiten-tree__head">
        <Input
          type="search"
          value={query}
          placeholder="Baum filtern …"
          aria-label="Seiten im Baum filtern"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQuery('');
            if (e.key === 'Enter' && hits?.[0]) navigate(`/wiki/${hits[0].article.id}`);
          }}
        />
        <Button
          variant="ghost"
          className="wf-vorbereiten-tree__new"
          icon={<FilePlus2 />}
          onClick={() => setCreating(true)}
        >
          Neue Seite
        </Button>
      </div>
      <div className="wf-vorbereiten-tree__list">
        {hits ? (
          hits.length ? (
            hits.slice(0, 60).map((hit) => (
              <Link
                key={hit.article.id}
                href={`/wiki/${hit.article.id}`}
                className="wf-wiki-hit"
                data-current={hit.article.id === current}
              >
                <span className="wf-wiki-hit__title">
                  <ArticleIcon icon={hit.article.icon} />
                  {hit.article.title}
                </span>
                {hit.snippet && <span className="wf-wiki-hit__sub">{hit.snippet}</span>}
              </Link>
            ))
          ) : (
            <p className="wf-vorbereiten-tree__none">Keine Seite gefunden.</p>
          )
        ) : (
          <ArticleTree current={current} />
        )}
      </div>
      {creating && (
        <NewArticleDialog
          parent={parent?.template ? null : parent}
          initialTitle={hits && !hits.length ? query.trim() : ''}
          askKind={false}
          onClose={() => setCreating(false)}
          onCreated={(article) => {
            setCreating(false);
            setQuery('');
            openForWriting();
            navigate(`/wiki/${article.id}`);
          }}
        />
      )}
    </nav>
  );
}

const toLead = () => setFace('lead');

export function PrepShell() {
  usePrepShortcuts();
  const data = useData();
  const testing = useTestMode();
  const [location, navigate] = useLocation();
  const { status, error } = useSaveStatus();
  const saveLabel = SAVE_LABEL[status] ?? 'Speichern fehlgeschlagen';
  // Eine Adresse, die Vorbereiten nicht zeigt (etwa nach dem Start): zur zuletzt offenen Seite,
  // sonst zum Start – nie in eine Seite von Leiten.
  const shown = isPrepRoute(location);
  useEffect(() => {
    if (shown) return;
    const resume = resumeOffer();
    navigate(prepRouteOf(resume && isPrepRoute(resume) ? resume : location, data), {
      replace: true,
    });
  }, [shown, location, navigate, data]);
  // Weiterarbeiten nach dem Neustart: die offene Seite merken.
  useEffect(() => {
    if (shown) noteResumeLocation(location);
  }, [shown, location]);
  const current = useMemo(() => currentArticleId(location, data), [location, data]);

  return (
    <div className="wf-vorbereiten" data-testmode={testing ? '' : undefined}>
      <header className="wf-vorbereiten-bar">
        <div className="wf-vorbereiten-bar__brand" title={data.campaign.name}>
          <img src={emblem} alt="" draggable={false} />
          <span>Wayfarer</span>
        </div>
        <FaceToggle />
        <div className="wf-vorbereiten-bar__end">
          <SearchField label="Suchen …" />
          <IconButton
            variant="ghost"
            label="Einstellungen (wechselt nach Leiten)"
            onClick={() => {
              setFace('lead');
              navigate('/einstellungen');
            }}
          >
            <Settings />
          </IconButton>
        </div>
      </header>
      <div className="wf-vorbereiten-body">
        <div className="wf-vorbereiten-side">
          <PageTree current={current} />
          {/* Ruhig wie in der Leiste: gespeichert, Abgleich, Testmodus. Nur ein Klick, der zu den
              Einstellungen führt, wechselt nach Leiten; Abgleichen und Entscheiden bleiben hier. */}
          <div className="wf-vorbereiten-foot">
            <div className="wf-save" data-status={status} title={error || undefined}>
              <i />
              {saveLabel}
            </div>
            <div className="wf-vorbereiten-foot__signs">
              <SyncSign compact toSettings={toLead} />
              <TestModeSign compact toSettings={toLead} />
            </div>
          </div>
        </div>
        <main className="wf-vorbereiten-page">
          <ErrorBoundary
            resetKey={location}
            homeKey="/wiki"
            leaveLabel="Zu den Seiten"
            onLeave={() => navigate('/wiki')}
          >
            <Switch>
              <Route path="/wiki/:id" component={PrepArticleRoute} />
              <Route path="/welt/:id" component={PrepEntityRoute} />
              <Route component={PrepStart} />
            </Switch>
          </ErrorBoundary>
        </main>
      </div>
      <PrepRequests />
      <LkNameSync />
      <TwinSync />
      <ConflictDialog />
      <ClosingPanel />
      <ConfirmHost />
      <Toaster />
    </div>
  );
}
