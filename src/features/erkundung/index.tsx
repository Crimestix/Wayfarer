/**
 * Erkundung – Hexkarten zwischen zwei Orten: links die Karten, in der Mitte die Karte, rechts das
 * Feld. Zwei Ansichten (Wunsch des Spielleiters, 17. 11.): „Vorbereiten“ ist der Editor –
 * Werkzeuge links der Karte, alles sichtbar, rechts der Feld-Inspektor für ein oder mehrere Felder,
 * Strg+Z/Strg+Y; „Spielen“ zeigt die Reise mit Nebel, Felder nur zum Ansehen.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'wouter';
import { Hexagon, Plus } from 'lucide-react';
import { useData } from '../../data/hooks';
import { byName } from '../../domain/derive';
import { TERRAIN_LABEL } from '../../domain/terrain';
import { useFocus } from '../../shell/focus';
import { Button, EmptyState } from '../../ui';
import { AreaView, type HexTarget, type View } from './AreaView';
import { CreateDialog } from './CreateDialog';
import { latestArea } from './prep';
import './erkundung.css';

const km = (n: number) => `${Math.round(n).toLocaleString('de-DE')} km`;

export default function ErkundungPage() {
  const data = useData();
  const { id } = useParams<{ id?: string }>();
  const [, navigate] = useLocation();
  const [creating, setCreating] = useState(false);
  const areas = useMemo(() => Object.values(data.areas).sort(byName), [data.areas]);
  const area = id ? data.areas[id] : latestArea(areas);
  // Eine offene Karte steht in der Adresse – so stimmen Reiter, Rückweg und Neustart.
  const openId = !id && area ? area.id : null;
  useEffect(() => {
    if (openId) navigate(`/erkundung/${openId}`, { replace: true });
  }, [openId, navigate]);
  /**
   * Die Ansicht, die der Spielleiter hier selbst gewählt hat: Sie gilt auch für die nächste Karte
   * aus der Liste – wer beim Spielen eine andere Karte wählt, bleibt beim Spielen und behält die
   * Liste. Ohne eigene Wahl beginnt eine Karte in der passenden Ansicht (`localWorkView`).
   */
  const [view, setView] = useState<View | null>(null);
  /**
   * Ein Feld, das von anderswo angesprungen wurde (Seite eines Ortes, Bestand, Dungeon): Die Karte
   * öffnet sich auf seiner Ebene, das Feld ist gewählt.
   */
  const [target, setTarget] = useState<HexTarget | null>(null);
  useFocus(['hex'], (focus) => {
    if (!data.areas[focus.areaId]) return;
    setTarget({ areaId: focus.areaId, q: focus.q, r: focus.r, level: focus.level });
    if (focus.areaId !== id) navigate(`/erkundung/${focus.areaId}`);
  });

  return (
    <div className="wf-erk">
      <aside className="wf-erk-side" aria-label="Hexkarten">
        <div className="wf-erk-side__head">
          <span className="wf-erk-side__title">Hexkarten</span>
          <Button size="sm" icon={<Plus />} onClick={() => setCreating(true)}>
            Neu
          </Button>
        </div>
        <div className="wf-erk-side__list">
          {areas.length === 0 && (
            <p className="wf-erk-side__none">Hier stehen später deine Hexkarten.</p>
          )}
          {areas.map((a) => (
            <Link
              key={a.id}
              href={`/erkundung/${a.id}`}
              className="wf-erk-row"
              aria-current={a.id === area?.id ? 'page' : undefined}
            >
              <span className="wf-erk-row__name wf-clamp-1">{a.name}</span>
              <span className="wf-erk-row__sub wf-clamp-1">
                {[
                  a.distanceKm ? km(a.distanceKm) : '',
                  a.biome ? TERRAIN_LABEL[a.biome] : '',
                  `${a.hexes.length} Felder`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </Link>
          ))}
        </div>
      </aside>

      {area ? (
        <AreaView
          key={area.id}
          area={area}
          areas={areas}
          view={view}
          onView={setView}
          onNew={() => setCreating(true)}
          target={target?.areaId === area.id ? target : null}
          onTargetShown={() => setTarget(null)}
        />
      ) : (
        <div className="wf-erk-empty">
          <EmptyState
            icon={<Hexagon />}
            title={id ? 'Diese Karte gibt es nicht mehr' : 'Noch keine Hexkarte'}
            action={
              <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>
                Hexkarte anlegen
              </Button>
            }
          >
            Name, Größe, fertig – dann malst du sie mit dem Pinsel. Oben oder unter der Erde.
          </EmptyState>
        </div>
      )}

      {creating && (
        <CreateDialog
          onClose={() => setCreating(false)}
          onCreated={(areaId) => {
            setCreating(false);
            // Eine neue Karte beginnt beim Vorbereiten – die eigene Wahl von vorher gilt nicht für sie.
            setView(null);
            navigate(`/erkundung/${areaId}`);
          }}
        />
      )}
    </div>
  );
}
