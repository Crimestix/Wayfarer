/**
 * „Lange Rast“ auf der Seite eines Ortes (Rasten nach Nimble): Der Spielleiter bestimmt, wo die
 * Gruppe sicher genug für eine Lange Rast ist – typisch ein Gasthaus. Ein Raum ohne eigene Angabe
 * gilt wie sein Haus. Klingt der Ort nach einer Unterkunft, steht nur ein Vorschlag da (mit „×“) –
 * gesetzt wird nie von selbst. Gelesen wird über `safeRestAt` (`domain/restPlace.ts`).
 */
import { useData, useDb } from '../../data/hooks';
import { SUGGESTION } from '../../domain/dismiss';
import { lodgingSuggested, safeRestAt, safeRestFrom } from '../../domain/restPlace';
import type { Place } from '../../domain/schema';
import { Button, Checkbox, DismissButton, toast } from '../../ui';
import { setSafeRest } from './actions';
import './reise.css';

export function SafeRestSection({ place }: { place: Place }) {
  const db = useDb();
  const data = useData();
  const own = place.place.safeRest;
  const from = safeRestFrom(data, place);
  const safe = safeRestAt(data, place.id);
  const suggested = lodgingSuggested(data, place);
  const set = (value: boolean | null) => {
    const undo = setSafeRest(db, place.id, value);
    toast({
      title: value ? 'Lange Rast möglich' : value === false ? 'Keine Lange Rast' : 'Wie das Haus',
      body: place.name,
      action: { label: 'Rückgängig', run: undo },
    });
  };
  return (
    <section className="wf-reise-section">
      <h3 className="wf-caps">Lange Rast</h3>
      <Checkbox checked={safe} onChange={(next) => set(next)}>
        Hier ist eine Lange Rast möglich – ein sicherer Ort (Gasthaus, eigenes Haus)
      </Checkbox>
      <p className="wf-mute wf-reise-section__lead">
        {from && own === null
          ? `Gilt wie ${from.name}, in dem dieser Raum liegt.`
          : 'Anderswo rastet die Gruppe kurz oder im Lager über Nacht; eine Lange Rast lässt sich trotzdem jederzeit gewähren.'}
        {own !== null && place.place.room && (
          <>
            {' '}
            <Button size="sm" variant="ghost" onClick={() => set(null)}>
              Wie das Haus
            </Button>
          </>
        )}
      </p>
      {suggested && (
        <p className="wf-reise-section__suggest">
          Klingt nach einer Unterkunft – hier eine Lange Rast erlauben?{' '}
          <Button size="sm" onClick={() => set(true)}>
            Ja, sicherer Ort
          </Button>
          <DismissButton suggestionKey={SUGGESTION.lodging(place.id)} what="Vorschlag zur Rast" />
        </p>
      )}
    </section>
  );
}
