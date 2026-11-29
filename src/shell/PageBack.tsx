/**
 * Der Rückweg auf einer Seite ohne eigenes Blatt – Hexkarte, Dungeon, Handouts, Begegnung,
 * Bestand, Wesen: „Zurück: …“
 * führt dorthin, woher man kam (die Geschichte, deren Mappe sie öffnete). Kam man aus demselben
 * Bereich oder von nirgends, steht nichts da.
 */
import { ArrowLeft } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { useData } from '../data/hooks';
import { pageBackLink } from './trail';

export function PageBack({ className }: { className?: string }) {
  const data = useData();
  const [location] = useLocation();
  const back = pageBackLink(data, location);
  if (!back) return null;
  return (
    <Link
      href={back.href}
      className={className ? `wf-sheet__back ${className}` : 'wf-sheet__back'}
      title="Dorthin, woher du kamst"
    >
      <ArrowLeft aria-hidden /> <span className="wf-clamp-1">Zurück: {back.label}</span>
    </Link>
  );
}
