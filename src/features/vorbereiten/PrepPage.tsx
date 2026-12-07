/**
 * Die Seite in Vorbereiten: Pfad, Titel, ein Bild, der Text im vorhandenen Editor und der
 * Steckbrief als kleiner Kasten, wenn einer im Text steht – sonst nichts. Wiederverwendet wird
 * `ArticlePage` in der Stufe `slim`; nichts davon ist doppelt gebaut.
 */
import { useCallback } from 'react';
import { BookOpen } from 'lucide-react';
import { Redirect, useLocation, useParams } from 'wouter';
import { useData, useDb } from '../../data/hooks';
import { BlankPage, EmptyState } from '../../ui';
import { ArticlePage, openForWriting, preloadEditor } from '../wiki';
import { PrepImage } from './PrepImage';
import {
  pageImage,
  prepLinkTarget,
  prepTarget,
  setEntryImage,
  setPageImage,
  startEntityPage,
} from './model';

/** `/wiki/<id>`: eine Seite des Wikis. */
export function PrepArticleRoute() {
  const db = useDb();
  const data = useData();
  const [, navigate] = useLocation();
  const { id } = useParams<{ id?: string }>();
  const article = id ? data.articles[id] : undefined;
  // Ein Verweis auf einen Eintrag ohne Artikel öffnet dessen leere Seite.
  const onMissing = useCallback(
    (title: string) => {
      const target = prepLinkTarget(db.getSnapshot(), title);
      if (target.type !== 'entity') return false;
      navigate(`/welt/${target.id}`);
      return true;
    },
    [db, navigate],
  );
  if (!article) return <PrepStart />;
  return (
    <div className="wf-vorbereiten-sheet">
      <ArticlePage
        key={article.id}
        article={article}
        slim
        onMissing={onMissing}
        pictureShown={!article.template && pageImage(data, article.id) !== null}
        picture={
          article.template ? undefined : (
            <PrepImage
              image={pageImage(data, article.id)}
              name={article.title}
              onChange={(image) => setPageImage(db, article.id, image)}
            />
          )
        }
      />
    </div>
  );
}

/** `/welt/<id>`: ein Eintrag – mit Artikel dessen Seite, ohne eine leere Seite zum Schreiben. */
export function PrepEntityRoute() {
  const db = useDb();
  const data = useData();
  const [, navigate] = useLocation();
  const { id } = useParams<{ id?: string }>();
  const target = id ? prepTarget(data, id) : ({ type: 'missing' } as const);
  if (target.type === 'article') return <Redirect to={`/wiki/${target.id}`} replace />;
  if (target.type === 'missing') return <PrepStart />;
  const { entity } = target;
  return (
    <div className="wf-vorbereiten-sheet">
      <div className="wf-lk wf-wiki-article">
        <article className="wf-lk-article">
          <header className="wf-lk-head">
            <div className="wf-lk-head__main">
              <nav className="wf-lk-path" aria-label="Platz in den Ordnern">
                <span className="wf-lk-path__source">Seiten</span>
              </nav>
              <h2 className="wf-lk-title">{entity.name}</h2>
            </div>
          </header>
          <div className="wf-lk-slim">
            <div className="wf-lk-slim__main wf-lk-main wf-lk-flow">
              <BlankPage
                label={`Text zu ${entity.name}`}
                placeholder="Diese Seite ist noch leer. Einfach lostippen – mit [[ oder @ verweist du auf andere Dinge."
                onFocus={preloadEditor}
                onStart={(typed) => {
                  const articleId = startEntityPage(db, entity.id, typed);
                  if (!articleId) return;
                  openForWriting();
                  navigate(`/wiki/${articleId}`, { replace: true });
                }}
              />
            </div>
            <aside className="wf-lk-slim__aside" aria-label="Bild">
              <PrepImage
                image={entity.image}
                name={entity.name}
                onChange={(image) => setEntryImage(db, entity.id, image)}
              />
            </aside>
          </div>
        </article>
      </div>
    </div>
  );
}

/** Ohne gewählte Seite: ein ruhiger Hinweis, wo es weitergeht. */
export function PrepStart() {
  const data = useData();
  const none = Object.keys(data.articles).length === 0;
  return (
    <div className="wf-vorbereiten-start">
      <EmptyState icon={<BookOpen />} title={none ? 'Noch keine Seiten' : 'Eine Seite wählen'}>
        {none
          ? 'Mit „+ Neue Seite“ links beginnst du – Text und ein Bild, mehr braucht es nicht.'
          : 'Links stehen alle Seiten. Die Suche findet auch Wörter mitten im Text; „+ Neue Seite“ legt eine an.'}
      </EmptyState>
    </div>
  );
}
