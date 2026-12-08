/**
 * Die Suche im Kopf sieht aus wie ein Feld („Suchen …  Strg K“, Probe `docs/proben/ruhig.html`):
 * ein Klick öffnet das Suchfenster wie zuvor das Zeichen mit der Lupe. Am Mac steht ⌘ statt Strg.
 */
import { Search } from 'lucide-react';
import { openSearch } from './commands';
import { isMacAgent } from './shortcuts';

const ON_MAC = typeof navigator !== 'undefined' && isMacAgent(navigator.userAgent);

export function SearchField({ label = 'Suchen …' }: { label?: string }) {
  return (
    <button
      type="button"
      className="wf-appbar__search"
      onClick={openSearch}
      title={`${label.replace(/\s*…$/, '')} (${ON_MAC ? '⌘+K' : 'Strg+K'})`}
    >
      <Search aria-hidden />
      <span className="wf-appbar__search-text">{label}</span>
      <kbd>{ON_MAC ? '⌘ K' : 'Strg K'}</kbd>
    </button>
  );
}
