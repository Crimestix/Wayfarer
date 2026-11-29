/**
 * Wer an einem Ort ist: „Im Blick“ und „Wer hier ist“ mit Suchfeld an großen Orten
 * (`CAST_SEARCH_FROM`, `castSections`). Ein Klick auf einen Namen öffnet den Kurzblick; ↑ ↓
 * blättert in der Reihenfolge, wie die Liste dasteht. Auf der Bühne (`PlacePanel`) und im Fach
 * „Hier“ der rechten Spalte derselbe Baustein.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { Feather, Handshake, MapPin, Search } from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import { openAttitude, openQuickLog } from '../../shell/commands';
import { AttitudeBadge, IconButton, Portrait, SectionTitle, cx, toast } from '../../ui';
import { clearInView } from './commands';
import {
  CAST_SEARCH_FROM,
  castMatches,
  castSections,
  closePeek,
  inViewIds,
  openPeek,
  usePeek,
} from './peek';
import { castRowOf, castView, type CastRow } from './model';

function CastLine({
  row,
  away,
  order,
}: {
  row: CastRow;
  away?: boolean;
  /** Die Reihenfolge, in der der Kurzblick mit ↑ ↓ blättert. */
  order: string[];
}) {
  const { entity } = row;
  const peek = usePeek();
  const line = useRef<HTMLDivElement>(null);
  const open = peek.id === entity.id;
  // Beim Blättern im Kurzblick bleibt die Zeile in der Liste sichtbar.
  useEffect(() => {
    if (open) line.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  return (
    <div
      ref={line}
      className={cx(
        'wf-tisch-cast',
        row.unmet && 'wf-tisch-cast--unmet',
        away && 'wf-tisch-cast--away',
      )}
    >
      <button
        type="button"
        className="wf-tisch-cast__who"
        aria-pressed={open}
        title={[entity.name, row.mates, row.role, row.where, row.tagline, 'Klick: Kurzblick']
          .filter(Boolean)
          .join(' · ')}
        onClick={() => (open ? closePeek() : openPeek(entity.id, order))}
      >
        <Portrait entity={entity} size={38} />
        <span className="wf-tisch-cast__main">
          <span className="wf-tisch-cast__title">
            <span className="wf-tisch-cast__name wf-clamp-1">{entity.name}</span>
            {row.promises.length > 0 && (
              <span
                className="wf-tisch-cast__promise"
                title={[
                  row.promises.length === 1
                    ? 'Offene Abmachung:'
                    : `${row.promises.length} offene Abmachungen:`,
                  ...row.promises,
                ].join('\n')}
              >
                <Handshake aria-label="Offene Abmachungen" />
                {row.promises.length}
              </span>
            )}
          </span>
          <span className="wf-tisch-cast__sub wf-clamp-1">
            {/* „fremd“ steht in der Unterzeile – in der Zeile des Namens nähme es ihm den Platz. */}
            {row.unmet && (
              <span
                className="wf-tisch-cast__tag"
                title="Die Gruppe hat diese Person noch nicht getroffen."
              >
                fremd
              </span>
            )}
            {row.mates && (
              <span
                className="wf-tisch-cast__mates"
                title="Haltung zu einzelnen Gefährten, wo sie von der zur Gruppe abweicht"
              >
                {row.mates}
                {(row.role || row.fate || row.where) && ' · '}
              </span>
            )}
            {row.role}
            {row.fate && (
              <>
                {row.role && ' · '}
                <span className="wf-tisch-cast__fate">{row.fate}</span>
              </>
            )}
            {row.where && (
              <>
                {(row.role || row.fate) && ' · '}
                <MapPin aria-hidden />
                {row.where}
              </>
            )}
          </span>
        </span>
      </button>
      {row.tagline && (
        <span className="wf-tisch-cast__tagline" title={row.tagline}>
          {row.tagline}
        </span>
      )}
      {row.hasAttitude && (
        <button
          type="button"
          className="wf-tisch-cast__attitude"
          aria-label={`Haltung von ${entity.name} zur Gruppe ändern`}
          onClick={() => openAttitude({ fromId: entity.id })}
        >
          {/* Ohne Haltung nur das Zeichen – „Unbekannt“ als Wort kostet den Namen Platz. */}
          <AttitudeBadge value={row.attitude} label={row.attitude !== null} />
        </button>
      )}
      <IconButton
        label={`Zu ${entity.name} etwas festhalten`}
        size="sm"
        variant="ghost"
        onClick={() => openQuickLog({ refs: [entity.id] })}
      >
        <Feather />
      </IconButton>
    </div>
  );
}

function CastGroup({
  title,
  rows,
  away,
  order,
  sections,
}: {
  title?: string;
  rows: CastRow[];
  away?: boolean;
  order: string[];
  /** An großen Orten: Zwischenüberschriften nach den Orten darin. */
  sections?: boolean;
}) {
  if (!rows.length) return null;
  const parts = sections ? castSections(rows) : [{ title: null, rows }];
  return (
    <div className="wf-tisch-castgroup">
      {title && <div className="wf-tisch-subtitle">{title}</div>}
      {parts.map((part) => (
        <div key={part.title ?? ''} className="wf-tisch-castpart">
          {part.title && <div className="wf-tisch-castpart__title">{part.title}</div>}
          <div className="wf-tisch-castlist">
            {part.rows.map((row) => (
              <CastLine key={row.entity.id} row={row} away={away} order={order} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** „Im Blick“: wen der Spielleiter gerade braucht – von überall, über „Wer hier ist“. */
function InView({ order }: { order: string[] }) {
  const db = useDb();
  const data = useData();
  const rows = useMemo(
    () =>
      inViewIds(data)
        .map((id) => castRowOf(data, id))
        .filter((row): row is CastRow => row !== null),
    [data],
  );
  if (!rows.length) return null;
  return (
    <section className="wf-col wf-tisch-inview" aria-label="Im Blick">
      <SectionTitle>
        Im Blick
        <span className="wf-tisch-count">{rows.length}</span>
        <span className="wf-grow" />
        {data.state.inView.length > 0 && (
          <button
            type="button"
            className="wf-tisch-inview__clear"
            title="Alle aus „Im Blick“ nehmen, die du angeheftet hast – etwa, wenn die Szene vorbei ist. Wer auf dem Blatt des Abends steht, bleibt."
            onClick={() => {
              const undo = clearInView(db);
              const left = inViewIds(db.getSnapshot()).length;
              toast({
                title: left ? 'Angeheftete herausgenommen' : '„Im Blick“ ist leer',
                ...(left ? { body: 'Wer auf dem Blatt des Abends steht, bleibt im Blick.' } : {}),
                action: { label: 'Rückgängig', run: undo },
              });
            }}
          >
            leeren
          </button>
        )}
      </SectionTitle>
      <div className="wf-tisch-castlist">
        {rows.map((row) => (
          <CastLine key={row.entity.id} row={row} order={order} />
        ))}
      </div>
    </section>
  );
}

/**
 * „Im Blick“ und „Wer hier ist“ für einen Ort. `inViewOnly`: nur „Im Blick“ (an einem Ort, über
 * den noch nichts eingetragen ist, steht an der Stelle der Liste ein Hinweis).
 */
export function CastList({ placeId, inViewOnly }: { placeId: string; inViewOnly?: boolean }) {
  const data = useData();
  const cast = useMemo(() => castView(data, placeId), [data, placeId]);
  // Wer hier wohnt und von dem nichts anderes bekannt ist, ist vermutlich da – nur wer
  // nachweislich woanders ist (oder wessen Schicksal ungewiss ist), gilt als fort. Tote und
  // Verschollene stehen für sich (`cast.lost`).
  const atHomeAll = cast.away.filter((row) => row.whereId === null && !row.fate);
  const goneAll = cast.away.filter((row) => row.whereId !== null || row.fate);
  // Große Orte (Menzoberranzan …): ein Suchfeld und Abschnitte nach den Orten darin. Die Suche
  // grenzt nur die Ansicht ein – nichts wird weggenommen.
  const crowded = cast.present.length + atHomeAll.length >= CAST_SEARCH_FROM;
  const [query, setQuery] = useState('');
  const q = crowded ? query : '';
  const pick = (rows: CastRow[]) => rows.filter((row) => castMatches(row, q));
  const present = pick(cast.present);
  const atHome = pick(atHomeAll);
  const gone = pick(goneAll);
  const factions = pick(cast.factions);
  const lost = pick(cast.lost);
  const items = pick(cast.items);
  const linked = pick(cast.linked);
  const inView = inViewIds(data);
  // ↑ ↓ im Kurzblick: erst „Im Blick“, dann die Liste, wie sie dasteht.
  const order = [
    ...new Set([
      ...inView,
      ...[...present, ...atHome, ...factions, ...gone, ...lost, ...items, ...linked].map(
        (row) => row.entity.id,
      ),
    ]),
  ];
  const hidden = q.trim()
    ? cast.total -
      (present.length +
        atHome.length +
        factions.length +
        gone.length +
        lost.length +
        items.length +
        linked.length)
    : 0;

  if (inViewOnly) return <InView order={order} />;
  return (
    <>
      <InView order={order} />
      <section className="wf-col" aria-label="Wer hier ist">
        <SectionTitle>
          Wer hier ist
          {cast.present.length + atHomeAll.length > 0 && (
            <span className="wf-tisch-count">{cast.present.length + atHomeAll.length}</span>
          )}
        </SectionTitle>
        {crowded && (
          <div className="wf-tisch-castsearch">
            <Search aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.preventDefault();
                  e.stopPropagation();
                  setQuery('');
                } else if (e.key === 'Enter' && order[0]) {
                  e.preventDefault();
                  openPeek(order.find((id) => !inView.includes(id)) ?? order[0], order);
                }
              }}
              placeholder="Namen, Rolle oder Ort tippen …"
              aria-label="Wer hier ist – suchen"
            />
            {hidden > 0 && <span className="wf-tisch-castsearch__more">{hidden} ausgeblendet</span>}
          </div>
        )}
        {cast.total === 0 ? (
          <p className="wf-tisch-hint">
            Hier ist noch niemand eingetragen. Wer in der Welt diesen Ort als Aufenthalt oder
            Zuhause hat, erscheint hier von selbst. <Link href="/welt">Zur Welt</Link>
          </p>
        ) : (
          <>
            {cast.present.length + atHomeAll.length === 0 && (
              <p className="wf-tisch-hint">
                Gerade hält sich hier niemand auf, den du eingetragen hast.
              </p>
            )}
            <CastGroup rows={present} order={order} sections={crowded} />
            <CastGroup
              title={present.length > 0 ? 'Hier zu Hause' : undefined}
              rows={atHome}
              order={order}
            />
            <CastGroup title="Fraktionen mit Sitz hier" rows={factions} order={order} />
            <CastGroup title="Hier zu Hause, aber fort" rows={gone} away order={order} />
            <CastGroup title="Tot oder verschollen" rows={lost} away order={order} />
            <CastGroup title="Gegenstände hier" rows={items} order={order} />
            <CastGroup title="Mit dem Ort verbunden" rows={linked} order={order} />
            {q.trim() && hidden > 0 && present.length + atHome.length + factions.length === 0 && (
              <p className="wf-tisch-hint">Niemand hier passt zu „{query.trim()}“.</p>
            )}
          </>
        )}
      </section>
    </>
  );
}
