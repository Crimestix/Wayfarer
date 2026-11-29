/**
 * „Neue Hexkarte“: zuerst die freie Karte – oben oder unter der Erde, Name, Größe, fertig. Gibt es
 * zwei Orte, führt ein zweiter Weg zur Karte dazwischen: Den Rest erkennt Wayfarer aus der Welt,
 * Entfernung, Landschaft und Feldgröße lassen sich überschreiben.
 */
import { useMemo, useState } from 'react';
import { Hexagon } from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import { freshSeed } from '../../domain/random';
import { TERRAINS, type Terrain } from '../../domain/schema';
import { TERRAIN_LABEL, formatDays, travelDays } from '../../domain/terrain';
import { Button, Dialog, EntityPicker, Field, Input, Select, toast } from '../../ui';
import { generateArea, groundOf, hexSizeOptions, recognize, suggestHexKm } from './generate';
import {
  DENSITIES,
  DENSITY_LABEL,
  MAP_SIZES,
  MAX_SIDE,
  MILE_KM,
  SCALE_PRESETS,
  blankArea,
  caveArea,
  extentWords,
  scaleWords,
  startsFree,
  type Density,
} from './freeMap';
import { generatorTables } from './tables';
import { proposeDwellers } from './actions';
import { addAreaWithWay } from './wayLink';
import { landscapesOf } from '../../domain/landscape';

/** Landschaften, die als Grundlage einer Karte taugen (eine Siedlung ist keine). */
const BIOMES = TERRAINS.filter((t) => t !== 'urban');
/** Gründe einer Karte oben – unter der Erde wählt man oben im Fenster. */
const SURFACE = TERRAINS.filter((t) => t !== 'underdark');

const parseKm = (text: string): number | null => {
  const n = Number(text.trim().replace(',', '.'));
  return text.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

export function CreateDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (areaId: string) => void;
}) {
  // Es beginnt immer bei der freien Karte – sie ist der einfache Weg (Rückmeldung 22. 11.:
  // „Hexkarten sind fast schon zu kompliziert anzulegen“). Zwischen zwei Orten ist der zweite,
  // sobald es zwei Orte gibt.
  const data = useData();
  const [mode, setMode] = useState<'between' | 'free'>('free');
  if (mode === 'free')
    return (
      <FreeDialog
        onClose={onClose}
        onCreated={onCreated}
        onBetween={startsFree(data.entities) ? null : () => setMode('between')}
      />
    );
  return <BetweenDialog onClose={onClose} onCreated={onCreated} onMode={() => setMode('free')} />;
}

/** Zurück zur freien Karte – oben im Fenster „Zwischen zwei Orten“. */
function BackToFree({ onMode }: { onMode: () => void }) {
  return (
    <div>
      <Button size="sm" variant="ghost" onClick={onMode}>
        ← Freie Karte
      </Button>
    </div>
  );
}

function BetweenDialog({
  onClose,
  onCreated,
  onMode,
}: {
  onClose: () => void;
  onCreated: (areaId: string) => void;
  onMode: () => void;
}) {
  const db = useDb();
  const data = useData();
  const [fromId, setFromId] = useState<string | null>(data.state.placeId);
  const [toId, setToId] = useState<string | null>(null);
  // Eigene Eingaben haben Vorrang vor dem, was Wayfarer erkennt.
  const [distance, setDistance] = useState<string | null>(null);
  const [biome, setBiome] = useState<Terrain | null>(null);
  const [hexKm, setHexKm] = useState<number | null>(null);
  const [name, setName] = useState('');

  const known = useMemo(
    () => (fromId && toId && fromId !== toId ? recognize(data, fromId, toId) : null),
    [data, fromId, toId],
  );
  const km = distance !== null ? parseKm(distance) : (known?.distanceKm ?? null);
  const land = biome ?? known?.biome ?? 'grassland';
  const size = hexKm ?? suggestHexKm(km, land);
  const length = km ? Math.max(1, Math.round(km / size)) : null;
  const problem = !fromId
    ? 'Wähle den Ort, an dem der Weg beginnt.'
    : !toId
      ? 'Wähle den Ort, zu dem es geht.'
      : fromId === toId
        ? 'Start und Ziel sind derselbe Ort.'
        : km === null
          ? 'Trag die Entfernung in Kilometern ein.'
          : km > 5000
            ? 'Mehr als 5000 km passen auf keine Hexkarte – teile den Weg in Abschnitte.'
            : '';

  const create = () => {
    if (problem || !fromId || !toId || km === null) return;
    // Die Karte ist das Gelände des Weges zwischen den beiden Orten (`addAreaWithWay`).
    const { area, way, undo } = addAreaWithWay(
      db,
      generateArea(
        data,
        {
          fromId,
          toId,
          distanceKm: km,
          biome: land,
          hexKm: size,
          seed: freshSeed(),
          direction: known?.direction ?? null,
          between: known?.between ?? [],
          ground: groundOf(data, known?.origin ?? null, size),
          route: known?.route ?? null,
        },
        name,
      ),
    );
    toast({
      title: 'Hexkarte erzeugt',
      body: `${area.name} · ${area.hexes.length} Felder${way?.note ? `. ${way.note}` : ''}`,
      action: { label: 'Rückgängig', run: undo },
    });
    onCreated(area.id);
  };

  const fromName = fromId ? (data.entities[fromId]?.name ?? '') : '';
  const toName = toId ? (data.entities[toId]?.name ?? '') : '';
  return (
    <Dialog
      open
      onClose={onClose}
      title="Hexkarte zwischen zwei Orten"
      width={620}
      footer={
        <>
          <span className="wf-grow wf-erk-form__status" role="status">
            {problem ||
              (length !== null &&
                `${length} ${length === 1 ? 'Feld' : 'Felder'} lang · zu Fuß etwa ${formatDays(travelDays(km!))}`)}
          </span>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" icon={<Hexagon />} onClick={create} disabled={!!problem}>
            Karte erzeugen
          </Button>
        </>
      }
    >
      <div className="wf-col" style={{ gap: 'var(--s-4)' }}>
        <BackToFree onMode={onMode} />
        <div className="wf-form-grid">
          <Field label="Von">
            <EntityPicker
              create={{ onlyKinds: true }}
              value={fromId}
              onChange={setFromId}
              kinds={['place']}
              placeholder="Ort wählen …"
              autoFocus={!fromId}
            />
          </Field>
          <Field label="Nach">
            <EntityPicker
              create={{ onlyKinds: true }}
              value={toId}
              onChange={setToId}
              kinds={['place']}
              exclude={fromId ? [fromId] : undefined}
              placeholder="Ort wählen …"
              autoFocus={!!fromId}
            />
          </Field>
        </div>

        {known ? (
          <>
            <div className="wf-form-grid">
              <Field
                label="Entfernung (km)"
                hint={distance === null ? known.distanceSource : undefined}
              >
                <Input
                  inputMode="decimal"
                  value={distance ?? (known.distanceKm ? String(Math.round(known.distanceKm)) : '')}
                  onChange={(e) => setDistance(e.target.value)}
                  placeholder="z. B. 120"
                />
              </Field>
              <Field
                label="Feldgröße"
                hint={
                  hexKm !== null
                    ? 'Von dir gewählt.'
                    : land === 'underdark'
                      ? 'Unter der Erde: sechs Meilen je Feld.'
                      : undefined
                }
              >
                <Select value={String(size)} onChange={(e) => setHexKm(Number(e.target.value))}>
                  {hexSizeOptions(size).map((s) => (
                    <option key={s} value={String(s)}>
                      {scaleWords(s)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Landschaft"
                className="wf-span-2"
                hint={biome === null ? known.biomeSource : 'Von dir gewählt.'}
              >
                <Select value={land} onChange={(e) => setBiome(e.target.value as Terrain)}>
                  {BIOMES.map((t) => (
                    <option key={t} value={t}>
                      {TERRAIN_LABEL[t]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Name der Karte" className="wf-span-2">
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={`${fromName} → ${toName}`}
                />
              </Field>
            </div>
            <p className="wf-erk-form__known">
              {known.between.length > 0
                ? `Am Weg liegen laut ${known.fromAtlas ? 'Atlas' : 'Karte'}: ${known.between.map((b) => data.entities[b.placeId]?.name).join(', ')}. Sie stehen an der richtigen Stelle.`
                : known.direction
                  ? `Die Richtung stammt ${known.fromAtlas ? 'vom Planeten' : 'von der Karte'}: Norden ist oben.`
                  : 'Die Lage der beiden Orte zueinander kennt Wayfarer noch nicht – das Ziel liegt auf der Karte im Osten.'}
            </p>
            {known.origin && land !== 'underdark' && (
              <p className="wf-erk-form__known">
                Meer, Küsten, Flüsse und Höhen folgen dem Atlas.{' '}
                {known.route
                  ? 'Die Luftlinie führt übers Wasser – die Karte folgt dem Weg über Land, ums Wasser herum.'
                  : known.seaOnly
                    ? 'Zwischen den beiden Orten gibt es keinen Weg über Land: Die Karte zeigt die gerade Strecke übers Meer, und die Gruppe braucht ein Schiff.'
                    : ''}
              </p>
            )}
          </>
        ) : (
          <p className="wf-erk-form__known">
            Wähle zwei Orte. Wayfarer erkennt aus deiner Welt, wie weit sie auseinanderliegen, was
            für eine Landschaft dazwischen liegt und welche bekannten Orte am Weg sind – und baut
            daraus die Karte.
          </p>
        )}
      </div>
    </Dialog>
  );
}

/**
 * Eine freie Hexkarte – so schlicht wie möglich: oben oder unter der Erde, ein Name, eine Größe.
 * Feldzahlen, Maßstab und Grund stehen unter „Mehr einstellen“; die Eingabetaste legt an.
 */
function FreeDialog({
  onClose,
  onCreated,
  onBetween,
}: {
  onClose: () => void;
  onCreated: (areaId: string) => void;
  /** Zum Weg zwischen zwei Orten – nur, wenn es zwei Orte gibt. */
  onBetween: (() => void) | null;
}) {
  const db = useDb();
  const data = useData();
  const lands = landscapesOf(data);
  const [below, setBelow] = useState(false);
  // Unter der Erde: gleich mit Gangnetz (Vorgabe) oder nur Fels zum Selbergraben.
  const [network, setNetwork] = useState(true);
  const [density, setDensity] = useState<Density>('sparse');
  const [name, setName] = useState('');
  const [cols, setCols] = useState(String(MAP_SIZES[1]!.cols));
  const [rows, setRows] = useState(String(MAP_SIZES[1]!.rows));
  const [scale, setScale] = useState('0');
  const [own, setOwn] = useState('');
  const [unit, setUnit] = useState<'mi' | 'km' | 'm'>('mi');
  const [ground, setGround] = useState<string>('grassland');
  const ownNumber = parseKm(own);
  const ownKm =
    ownNumber === null
      ? null
      : unit === 'mi'
        ? ownNumber * MILE_KM
        : unit === 'm'
          ? ownNumber / 1000
          : ownNumber;
  const hexKm = scale === 'own' ? ownKm : SCALE_PRESETS[Number(scale)]!.km;
  const c = Number(cols);
  const r = Number(rows);
  const sized = MAP_SIZES.find((size) => size.cols === c && size.rows === r);
  const problem =
    !Number.isInteger(c) || !Number.isInteger(r) || c < 1 || r < 1
      ? 'Breite und Höhe sind ganze Zahlen ab 1.'
      : c > MAX_SIDE || r > MAX_SIDE
        ? `Höchstens ${MAX_SIDE} Felder je Seite.`
        : hexKm === null
          ? 'Trag den Maßstab als Zahl ein.'
          : '';
  const create = () => {
    if (problem || hexKm === null) return;
    const picked =
      !below && ground.startsWith('landscape:') ? data.entities[ground.slice(10)] : undefined;
    const land = picked?.kind === 'landscape' ? picked : null;
    const mapName = name.trim() || (below ? 'Unter der Erde' : '');
    const area = db.put(
      'areas',
      below && network
        ? caveArea({
            name: mapName,
            cols: c,
            rows: r,
            hexKm,
            density,
            seed: freshSeed(),
            tables: generatorTables(data),
          })
        : blankArea({
            name: mapName,
            cols: c,
            rows: r,
            hexKm,
            terrain: below ? 'underdark' : land ? land.landscape.base : (ground as Terrain),
            landscape: land,
          }),
    );
    // Bewohner aus dem eigenen Bestiarium – als Vorschlag, wie alles, was im Gangnetz liegt.
    const dwellers = below && network ? proposeDwellers(db, area.id, density) : null;
    const lairs = dwellers?.added ?? 0;
    toast({
      title: 'Hexkarte angelegt',
      body: `${area.name} · ${area.hexes.length} Felder${lairs ? ` · ${lairs} ${lairs === 1 ? 'Bau' : 'Baue'} als Vorschlag` : ''}`,
    });
    onCreated(area.id);
  };
  const size = hexKm === null ? '' : ` · etwa ${extentWords(c * hexKm, r * hexKm * 0.866)}`;
  const groundName = ground.startsWith('landscape:')
    ? (data.entities[ground.slice(10)]?.name ?? 'Landschaft')
    : TERRAIN_LABEL[ground as Terrain];
  return (
    <Dialog
      open
      onClose={onClose}
      title="Neue Hexkarte"
      width={560}
      footer={
        <>
          <span className="wf-grow wf-erk-form__status" role="status">
            {problem || `${c} × ${r} Felder · ${scaleWords(hexKm!)}${size}`}
          </span>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" icon={<Hexagon />} onClick={create} disabled={!!problem}>
            Karte anlegen
          </Button>
        </>
      }
    >
      <form
        className="wf-col"
        style={{ gap: 'var(--s-4)' }}
        onSubmit={(event) => {
          event.preventDefault();
          create();
        }}
      >
        <div className="wf-btn-group" role="group" aria-label="Wo die Karte liegt">
          <Button aria-pressed={!below} onClick={() => setBelow(false)}>
            Oben
          </Button>
          <Button aria-pressed={below} onClick={() => setBelow(true)}>
            Unter der Erde
          </Button>
        </div>
        <Field label="Name der Karte">
          {/* `data-autofocus`: Das Fenster setzt den Fokus beim Öffnen hierher. */}
          <Input
            data-autofocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={below ? 'Unter der Erde' : 'Neue Hexkarte'}
          />
        </Field>
        <Field label="Größe">
          <div className="wf-btn-group" role="group" aria-label="Größe der Karte">
            {MAP_SIZES.map((option) => (
              <Button
                key={option.label}
                aria-pressed={sized === option}
                onClick={() => {
                  setCols(String(option.cols));
                  setRows(String(option.rows));
                }}
              >
                {option.label}
                <span className="wf-erk-size">
                  {option.cols} × {option.rows}
                </span>
              </Button>
            ))}
          </div>
        </Field>
        {below && (
          <Field label="Womit sie beginnt">
            <div className="wf-btn-group" role="group" aria-label="Womit die Karte beginnt">
              <Button aria-pressed={network} onClick={() => setNetwork(true)}>
                Mit Gangnetz
              </Button>
              <Button aria-pressed={!network} onClick={() => setNetwork(false)}>
                Leer (nur Fels)
              </Button>
            </div>
          </Field>
        )}
        {below && network && (
          <Field label="Was darin liegt">
            <div className="wf-btn-group" role="group" aria-label="Wie viel darin liegt">
              {DENSITIES.map((option) => (
                <Button
                  key={option}
                  aria-pressed={density === option}
                  onClick={() => setDensity(option)}
                >
                  {DENSITY_LABEL[option]}
                </Button>
              ))}
            </div>
          </Field>
        )}
        <p className="wf-erk-form__known">
          {below && network
            ? 'Wayfarer würfelt Gänge und Höhlen. Was in ihnen liegt, steht als Vorschlag da, bis du es annimmst.'
            : below
              ? 'Die Karte beginnt als Fels – danach gräbst du mit dem Pinsel Gänge und Höhlen hinein.'
              : `Die Karte beginnt als ${groundName} – danach malst du mit dem Pinsel Wälder, Berge und Wasser darauf.`}
        </p>
        <details className="wf-erk-more">
          <summary>Mehr einstellen – Felder, Maßstab{below ? '' : ', Grund'}</summary>
          <div className="wf-form-grid">
            <Field label="Breite (Felder)">
              <Input inputMode="numeric" value={cols} onChange={(e) => setCols(e.target.value)} />
            </Field>
            <Field label="Höhe (Felder)">
              <Input inputMode="numeric" value={rows} onChange={(e) => setRows(e.target.value)} />
            </Field>
            <Field label="Maßstab" className={scale === 'own' ? undefined : 'wf-span-2'}>
              <Select value={scale} onChange={(e) => setScale(e.target.value)}>
                {SCALE_PRESETS.map((preset, index) => (
                  <option key={preset.label} value={index}>
                    {preset.label}
                  </option>
                ))}
                <option value="own">Eigener Maßstab …</option>
              </Select>
            </Field>
            {scale === 'own' && (
              <Field label="Ein Feld misst">
                <span className="wf-row" style={{ gap: 'var(--s-2)' }}>
                  <Input
                    inputMode="decimal"
                    value={own}
                    placeholder="z. B. 3"
                    onChange={(e) => setOwn(e.target.value)}
                  />
                  <Select
                    value={unit}
                    aria-label="Einheit"
                    onChange={(e) => setUnit(e.target.value as 'mi' | 'km' | 'm')}
                  >
                    <option value="mi">Meilen</option>
                    <option value="km">km</option>
                    <option value="m">m</option>
                  </Select>
                </span>
              </Field>
            )}
            {!below && (
              <Field label="Grund" className="wf-span-2" hint="Womit die Karte beginnt.">
                <Select value={ground} onChange={(e) => setGround(e.target.value)}>
                  {lands.length > 0 && (
                    <optgroup label="Landschaften deiner Welt">
                      {lands.map((land) => (
                        <option key={land.id} value={`landscape:${land.id}`}>
                          {land.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Gelände">
                    {SURFACE.map((terrain) => (
                      <option key={terrain} value={terrain}>
                        {TERRAIN_LABEL[terrain]}
                      </option>
                    ))}
                  </optgroup>
                </Select>
              </Field>
            )}
          </div>
        </details>
        {/* Die Eingabetaste in einem Feld legt an. */}
        <button type="submit" hidden aria-hidden tabIndex={-1} />
        {onBetween && (
          <p className="wf-erk-form__known">
            Oder für den Weg zwischen zwei Orten: Wayfarer baut das Gelände dazwischen aus deiner
            Welt.{' '}
            <Button size="sm" variant="ghost" onClick={onBetween}>
              Zwischen zwei Orten …
            </Button>
          </p>
        )}
      </form>
    </Dialog>
  );
}
