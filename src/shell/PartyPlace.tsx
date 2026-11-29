/**
 * Der Ort der Gruppe im Kopf: ein Klick schlägt ihn nach (im Seitenblatt, wo es geht), das Zeichen
 * daneben wechselt den Ort. Zwischen zwei Orten steht „Unterwegs“. Weltleiste und Kopf am
 * Spieltisch nutzen denselben Baustein; was dasteht, rechnet `placeLine`.
 */
import { Footprints, MapPin } from 'lucide-react';
import { useLocation } from 'wouter';
import { useData } from '../data/hooks';
import { IconButton, openSheet, sheetOpensAt } from '../ui';
import { placeLine } from './barModel';
import { openMoveParty } from './commands';

export function PartyPlace({
  slim = false,
}: {
  /** Eine Zeile: Name und leise das Ziel oder der Ort darüber, der Rest im Titel. */ slim?: boolean;
}) {
  const data = useData();
  const [location, navigate] = useLocation();
  const line = placeLine(data);
  const { place } = line;
  return (
    <div className="wf-bar__place-wrap" data-slim={slim ? '' : undefined}>
      <button
        type="button"
        className="wf-bar__place"
        onClick={() => {
          // Der Ort zum Nachschlagen (Vision 5.3); ohne Ort oder in der Welt: wechseln.
          if (place && line.lookup && sheetOpensAt(location)) openSheet(place.id);
          else if (place && line.lookup) navigate(`/welt/${place.id}`);
          else openMoveParty();
        }}
        title={
          slim
            ? `${line.name} · ${line.sub}\n${line.lookup ? 'Klick: den Ort nachschlagen' : 'Klick: Ort der Gruppe wechseln'}`
            : line.lookup
              ? 'Den Ort nachschlagen'
              : 'Ort der Gruppe wechseln'
        }
      >
        <MapPin />
        <span style={{ minWidth: 0 }}>
          <span className="wf-bar__place-name wf-clamp-1" style={{ display: 'block' }}>
            {line.name}
            {/* In einer Zeile: wohin die Reise geht oder der Ort darüber, leise dahinter. */}
            {slim && line.aside && <span className="wf-bar__place-aside"> {line.aside}</span>}
          </span>
          {!slim && (
            <span className="wf-bar__sub wf-clamp-1" style={{ display: 'block' }}>
              {line.sub}
            </span>
          )}
        </span>
      </button>
      {line.lookup && (
        <IconButton
          className="wf-bar__place-move"
          label="Ort wechseln"
          onClick={() => openMoveParty()}
        >
          <Footprints />
        </IconButton>
      )}
    </div>
  );
}
