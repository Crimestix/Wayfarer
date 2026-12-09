/**
 * Die kleine Wahl vor einer neuen Seite im Baum: „Leere Seite“ oder eine Vorlage des
 * Spielleiters. Steht an Ort und Stelle im Baum, wo die Seite entstehen wird; Tippen filtert die
 * Vorlagen, Pfeile wählen, die Eingabetaste nimmt die markierte Zeile, Escape bricht ab. Was zur
 * Wahl steht, sagt `templateChoices` (`wiki/templates.ts`).
 */
import { useMemo, useRef, useState } from 'react';
import { File } from 'lucide-react';
import { useData } from '../../data/hooks';
import { ArticleIcon } from '../wiki/icons';
import { templateChoices } from '../wiki/templates';

/** Zuletzt benutzte Vorlagen – nur bis zum Neustart. */
export const recentTemplates = { ids: [] as string[] };

export function TemplatePick({
  depth,
  onPick,
}: {
  depth: number;
  /**
   * Die Vorlage, null = leere Seite; `undefined` = abgebrochen. `title`: Was getippt war und zu
   * keiner Vorlage passt, ist der Titel der leeren Seite – so geht nichts verloren.
   */
  onPick: (from: string | null | undefined, title?: string) => void;
}) {
  const articles = useData().articles;
  const [query, setQuery] = useState('');
  const choices = useMemo(
    () => templateChoices(articles, query, recentTemplates.ids),
    [articles, query],
  );
  // 0 = „Leere Seite“; beim Tippen steht die Markierung auf dem ersten Treffer.
  const [marked, setMarked] = useState(0);
  const at = Math.min(marked, choices.length);
  const done = useRef(false);
  const finish = (from: string | null | undefined, title?: string) => {
    if (done.current) return;
    done.current = true;
    onPick(from, title);
  };
  // Passt nichts, war das Getippte wohl schon der Titel der neuen Seite.
  const typed = choices.length === 0 ? query.replace(/\s+/g, ' ').trim() : '';
  const take = (index: number) =>
    index === 0 ? finish(null, typed || undefined) : finish(choices[index - 1]?.id ?? null);
  const keep = (e: { preventDefault: () => void }) => e.preventDefault();
  return (
    <div
      className="wf-vorbereiten-pick"
      style={{ marginLeft: 22 + depth * 14 }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) finish(undefined);
      }}
    >
      <input
        className="wf-vorbereiten-tree__input"
        aria-label="Vorlage für die neue Seite"
        placeholder="Leere Seite oder Vorlage …"
        autoFocus
        value={query}
        role="combobox"
        aria-expanded
        aria-controls="wf-vorbereiten-pick-list"
        aria-activedescendant={`wf-vorbereiten-pick-${at}`}
        onChange={(e) => {
          setQuery(e.target.value);
          setMarked(e.target.value.trim() ? 1 : 0);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setMarked(Math.min(at + 1, choices.length));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setMarked(Math.max(at - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            take(at);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            finish(undefined);
          }
        }}
      />
      <div
        className="wf-vorbereiten-pick__list"
        role="listbox"
        id="wf-vorbereiten-pick-list"
        onMouseDown={keep}
      >
        <div
          id="wf-vorbereiten-pick-0"
          role="option"
          aria-selected={at === 0}
          className="wf-vorbereiten-pick__item"
          data-marked={at === 0 || undefined}
          onMouseDown={keep}
          onClick={() => take(0)}
        >
          <File aria-hidden />
          <span>{typed ? `Leere Seite „${typed}“` : 'Leere Seite'}</span>
        </div>
        {choices.length > 0 && <div className="wf-vorbereiten-pick__label">Aus einer Vorlage</div>}
        {choices.map((article, i) => (
          <div
            key={article.id}
            id={`wf-vorbereiten-pick-${i + 1}`}
            role="option"
            aria-selected={at === i + 1}
            className="wf-vorbereiten-pick__item"
            data-marked={at === i + 1 || undefined}
            ref={(el) => {
              if (el && at === i + 1) el.scrollIntoView({ block: 'nearest' });
            }}
            onMouseDown={keep}
            onClick={() => take(i + 1)}
          >
            <ArticleIcon icon={article.icon} />
            <span>{article.title}</span>
          </div>
        ))}
        {typed && <div className="wf-vorbereiten-pick__label">Keine Vorlage mit diesem Namen.</div>}
      </div>
    </div>
  );
}
