/**
 * Der Feld-Inspektor der Ansicht „Vorbereiten“: rechts neben der Karte steht alles, was an den
 * gewählten Feldern ist – geordnet wie die Gruppe es erlebt: Gelände, was man von fern und von
 * nebenan merkt, was dort ist, was verborgen liegt, was nur für dich ist. Mehrere Felder lassen
 * sich zugleich ändern; ohne Auswahl steht da, was auf der Karte schon vorbereitet ist. Jeder
 * Schritt geht in Rückgängig ein (`editor.record`).
 *
 * Gelände ändert sich wie mit dem Pinsel – unter der Erde gräbt es (`paintCells`); ein Ort steht
 * auf einem Feld (`placeOnHex`). Die Textfelder folgen dem gespeicherten Stand (auch nach
 * Rückgängig) und schreiben vor dem Schließen der App, was noch darin steht (`Written`).
 */
import { Eraser, Eye, EyeOff, Focus } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useData, useDb } from '../../data/hooks';
import { entityName } from '../../domain/derive';
import { sameHex, type HexCoord } from '../../domain/hex';
import { natureOnHex } from '../../domain/nature';
import { PASSAGE_LABEL, exitsOf } from '../../domain/passages';
import { ROAD_KINDS, type Area, type Hex, type Landscape } from '../../domain/schema';
import { KIND_GROUP_LABEL, kindKeyOf, kindsByGroup } from '../../domain/hexKinds';
import {
  Button,
  Checkbox,
  EntityLink,
  EntityPicker,
  Field,
  Panel,
  Select,
  Written,
  toast,
  useHoldDraft,
} from '../../ui';
import { NatureFold } from '../welt/NatureList';
import { lairToPlace, populateArea, setAllDiscovered } from './actions';
import { dwellersOf, lairPlan, lairsOnArea, landscapeOfHex } from '../../domain/landscape';
import type { HexEditor } from './HexEditor';
import {
  CAVE_STATE_NOTE,
  caveState,
  paintCells,
  paintRefusal,
  placeOnHex,
  textToWrite,
} from './inspect';
import { KEEP_FIELDS } from './created';
import { CLEAR_CONTENT, hexesUnchanged, patchMany, prepOverview, type ManyChange } from './prep';
import { ZoomButton } from './ZoomButton';
import { HazardFields } from '../reise/HazardFields';

const ROAD_LABEL: Record<Hex['road'], string> = {
  none: 'Keine',
  road: 'Straße',
  trail: 'Pfad',
};

const DIR_SHORT = ['NO', 'O', 'SO', 'SW', 'W', 'NW', 'hinauf', 'hinab'];

export function HexInspector({
  area,
  selection,
  editor,
  onSelect,
}: {
  area: Area;
  selection: readonly HexCoord[];
  editor: HexEditor;
  onSelect: (coords: HexCoord[]) => void;
}) {
  const db = useDb();
  const hexes = selection
    .map((coord) => area.hexes.find((hex) => sameHex(hex, coord)))
    .filter((hex): hex is Hex => !!hex);
  /**
   * Schreibt die Felder der Karte neu und merkt den Stand davor für Rückgängig – nur, wenn sich
   * etwas geändert hat, das man sieht (`hexesUnchanged`, wie beim Malen).
   */
  const rewrite = (next: (before: Hex[]) => Hex[] | null): boolean => {
    const before = db.getSnapshot().areas[area.id]?.hexes;
    if (!before) return false;
    const after = next(before);
    if (!after || hexesUnchanged(before, after)) return false;
    editor.record(before);
    db.patch('areas', area.id, { hexes: after });
    return true;
  };
  const change: Change = {
    edit: (coords, patch) => rewrite((before) => patchMany(before, coords, patch as ManyChange)),
    paint: (coords, kind) => {
      if (rewrite((before) => paintCells(before, coords, kind))) return;
      // Unter der Erde gräbt die Auswahl wie der Pinsel – und lässt manches bewusst, wie es ist.
      const why = paintRefusal(hexes, kind);
      if (why) toast({ slot: 'hexkarte', title: 'Gelände bleibt', body: why });
    },
    place: (at, placeId) => rewrite((before) => placeOnHex(before, at, placeId)),
    created: editor.noteCreated,
  };
  if (hexes.length === 0) return <Overview area={area} onSelect={onSelect} editor={editor} />;
  if (hexes.length > 1) return <Many hexes={hexes} change={change} onSelect={onSelect} />;
  return <One area={area} hex={hexes[0]!} change={change} onSelect={onSelect} />;
}

/** Was der Inspektor an den Feldern ändert – jeder Schritt mit Rückgängig. */
interface Change {
  /** Felder ändern; sie gelten danach als von Hand gemacht. */
  edit: (coords: readonly HexCoord[], patch: ManyChange | Partial<Hex>) => void;
  /** Geländeart wie mit dem Pinsel – unter der Erde gräbt es. */
  paint: (coords: readonly HexCoord[], kind: string) => void;
  /** Ein Ort auf dieses Feld; stand er woanders, zieht er um. */
  place: (at: HexCoord, placeId: string | null) => void;
  /** Ein Eintrag entsteht hier an Ort und Stelle – „Rückgängig“ holt den Stand davor zurück. */
  created: (entity: { id: string }) => void;
}

type TextField = 'afar' | 'sign' | 'feature' | 'prepared' | 'hidden' | 'note' | 'river';

/** Ein Feld: alles, was daran steht. */
function One({
  area,
  hex,
  change,
  onSelect,
}: {
  area: Area;
  hex: Hex;
  change: Change;
  onSelect: (coords: HexCoord[]) => void;
}) {
  const data = useData();
  const { edit } = change;
  const key = `${hex.q},${hex.r},${hex.level}`;
  const caves = hex.exits !== null;
  const state = caveState(hex);
  /** Schreibt ein Textfeld (`HexText` ruft es nur, wenn sich etwas geändert hat). */
  const text = (field: TextField) => (value: string) => edit([hex], { [field]: value });
  const exits = exitsOf(hex);
  return (
    <Panel
      title={hex.placeId ? entityName(data, hex.placeId) : hex.feature || 'Feld'}
      actions={
        <Button size="sm" variant="ghost" onClick={() => onSelect([])}>
          Zur Übersicht
        </Button>
      }
    >
      <div className="wf-erk-inspect">
        {!hex.manual && (hex.feature || hex.afar || hex.hidden || hex.sign) && (
          <p className="wf-erk-detail__where">
            Von Wayfarer erzeugt – aus den Würfeltabellen der Einstellungen. Was du hier änderst,
            bleibt beim Neu würfeln.
          </p>
        )}

        <ZoomButton area={area} hex={hex} />
        <section className="wf-erk-inspect__part">
          <h4 className="wf-caps">Gelände und Wege</h4>
          {state !== 'open' ? (
            <p className="wf-erk-detail__where">
              {CAVE_STATE_NOTE[state]}
              {state === 'closed' &&
                ' Zieh einen Gang hierher – mit dem Werkzeug „Gang“ oder dem Pinsel „Ganggeflecht“.'}
            </p>
          ) : (
            caves && (
              <p className="wf-erk-detail__where">
                Ausgänge:{' '}
                {exits
                  .map((exit) => `${DIR_SHORT[exit.dir]} (${PASSAGE_LABEL[exit.kind]})`)
                  .join(', ') || 'keine'}
                {area.hexes.some((other) => other.level > 0) ? ` · Ebene ${hex.level + 1}` : ''}
              </p>
            )
          )}
          <div className="wf-erk-inspect__row">
            <Field label="Gelände">
              <KindSelect
                value={kindKeyOf(hex) ?? ''}
                onChange={(kind) => change.paint([hex], kind)}
              />
            </Field>
            {!caves && (
              <Field label="Straße">
                <Select
                  value={hex.road}
                  onChange={(e) => edit([hex], { road: e.target.value as Hex['road'] })}
                >
                  {ROAD_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {ROAD_LABEL[kind]}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
          {landscapeOfHex(data, hex) && (
            <p className="wf-erk-detail__where">
              Landschaft: <EntityLink id={hex.landscapeId} />
            </p>
          )}
          <Field label="Gegend" hint="Ihr Gelände, Tempo und ihre Begegnungen gelten hier.">
            <EntityPicker
              value={hex.regionId}
              onChange={(regionId) => edit([hex], { regionId })}
              kinds={['place']}
              create={{ onlyKinds: true, onCreated: change.created }}
              onRevert={KEEP_FIELDS}
              placeholder="Keine Gegend – suchen oder neu anlegen"
            />
          </Field>
          {!caves && (
            <Field label="Fluss">
              <HexText
                key={`${key},w`}
                label="Fluss"
                value={hex.river}
                placeholder="kein Fluss"
                trim
                onSave={text('river')}
              />
            </Field>
          )}
        </section>

        <section className="wf-erk-inspect__part">
          <h4 className="wf-caps">Was man merkt</h4>
          {!caves && (
            <Field
              label="Von fern zu sehen"
              hint="Aus mehreren Feldern Entfernung – ein Turm, eine Rauchsäule. Die Reise hält, sobald es in Sicht kommt."
            >
              <HexText
                key={`${key},a`}
                label="Von fern zu sehen"
                value={hex.afar}
                onSave={text('afar')}
              />
            </Field>
          )}
          <Field
            label="Woran man es von nebenan merkt"
            hint="Steht bei der Gruppe, wenn sie auf einem Nachbarfeld steht – etwa „Schwefelgeruch“."
          >
            <HexText
              key={`${key},s`}
              label="Woran man es von nebenan merkt"
              value={hex.sign}
              onSave={text('sign')}
            />
          </Field>
        </section>

        <section className="wf-erk-inspect__part">
          <h4 className="wf-caps">Was hier ist</h4>
          <Field
            label="Ort"
            hint="Ein Ort steht auf einem Feld – stand er woanders, zieht er hierher."
          >
            <EntityPicker
              value={hex.placeId}
              onChange={(placeId) => change.place(hex, placeId)}
              kinds={['place']}
              create={{ onlyKinds: true, onCreated: change.created }}
              onRevert={KEEP_FIELDS}
              placeholder="Kein Ort – suchen oder neu anlegen"
            />
          </Field>
          <HexLairs area={area} hex={hex} />
          <Field label="Besonderheit" hint="Was die Landschaft hier auszeichnet.">
            <HexText
              key={`${key},f`}
              label="Besonderheit"
              value={hex.feature}
              onSave={text('feature')}
            />
          </Field>
          <Field
            label="Gefahr beim Betreten"
            hint="Abhang, Geröll, Eis: Die Reise hält hier mit SG und Sturzschaden nach den Regeln."
          >
            <WritesOnClose>
              <HazardFields
                value={hex.hazard ?? null}
                onChange={(hazard) => edit([hex], { hazard })}
              />
            </WritesOnClose>
          </Field>
          <Field label="Was hier wartet" hint="Für den Moment, in dem die Gruppe das Feld betritt.">
            <HexText
              key={`${key},p`}
              label="Was hier wartet"
              value={hex.prepared}
              onSave={text('prepared')}
              multi
            />
          </Field>
        </section>

        <section className="wf-erk-inspect__part">
          <h4 className="wf-caps">Verborgen</h4>
          <Field
            label="Was die Gruppe beim Durchsuchen findet"
            hint="Nur, wenn sie sich die Zeit nimmt. Nicht jedes Feld braucht etwas."
          >
            <HexText
              key={`${key},h`}
              label="Was die Gruppe beim Durchsuchen findet"
              value={hex.hidden}
              onSave={text('hidden')}
              multi
            />
          </Field>
        </section>

        <section className="wf-erk-inspect__part">
          <h4 className="wf-caps">Nur für dich</h4>
          <Field label="Notiz">
            <HexText key={`${key},n`} label="Notiz" value={hex.note} onSave={text('note')} multi />
          </Field>
          <div className="wf-erk-inspect__row">
            <Checkbox
              checked={hex.discovered}
              onChange={(discovered) => edit([hex], { discovered })}
            >
              Entdeckt
            </Checkbox>
            <Checkbox checked={hex.searched} onChange={(searched) => edit([hex], { searched })}>
              Durchsucht
            </Checkbox>
          </div>
        </section>
        <NatureFold spot={`feld:${area.id}`} hits={natureOnHex(data, area, hex)} />
      </div>
    </Panel>
  );
}

/**
 * Ein Textfeld am Feld (`Written`): folgt dem gespeicherten Stand – nach Rückgängig steht dort,
 * was gilt –, schreibt beim Verlassen und vor dem Schließen der App, auch ohne Verlassen.
 * Geschrieben wird der Wortlaut, wie er dasteht (wer mitten im Satz das Fenster wechselt, tippt
 * danach weiter, ohne dass ein Leerzeichen verschwindet). Nur Leerraum gilt als leer; ändert das
 * nichts, steht wieder der gespeicherte Wortlaut da – sonst hielte das Feld einen Entwurf, den
 * niemand mehr schreibt. Ein Name (der Fluss) wird gekürzt verglichen und geschrieben (`trim`).
 */
function HexText({
  value,
  onSave,
  label,
  placeholder,
  multi,
  trim,
}: {
  value: string;
  onSave: (text: string) => void;
  label: string;
  placeholder?: string;
  /** Mehrzeilig, so hoch wie der Inhalt. */
  multi?: boolean;
  /** Ein Name: ohne Leerzeichen am Rand – „Grauwasser “ ist derselbe Fluss wie „Grauwasser“. */
  trim?: boolean;
}) {
  const [round, setRound] = useState(0);
  return (
    <Written
      key={round}
      label={label}
      value={value}
      grow={multi}
      {...(placeholder ? { placeholder } : {})}
      onSave={(text) => {
        const written = textToWrite(text, value, trim);
        if (written !== null) onSave(written);
        else setRound((before) => before + 1);
      }}
    />
  );
}

/**
 * Für Felder, die erst beim Verlassen schreiben (die Gefahr: SG, Sturz, eigene Worte): Steht darin
 * Getipptes, verlässt Wayfarer das Feld vor dem Schließen der App (`useHoldDraft`) – so wird es
 * geschrieben – und setzt die Schreibmarke danach wieder hinein.
 */
function WritesOnClose({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState(false);
  useHoldDraft(typed, 'hexkarte-gefahr', () => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !box.current?.contains(active)) return;
    active.blur();
    if (active.isConnected) active.focus({ preventScroll: true });
  });
  return (
    <div
      ref={box}
      className="wf-erk-keep"
      onInput={() => setTyped(true)}
      onBlur={(event) => {
        if (!box.current?.contains(event.relatedTarget as Node | null)) setTyped(false);
      }}
    >
      {children}
    </div>
  );
}

/** Mehrere Felder: was sich an allen zugleich ändern lässt. */
function Many({
  hexes,
  change,
  onSelect,
}: {
  hexes: Hex[];
  change: Change;
  onSelect: (coords: HexCoord[]) => void;
}) {
  const { edit } = change;
  const caves = hexes.some((hex) => hex.exits !== null);
  const same = <T,>(pick: (hex: Hex) => T): T | '' =>
    hexes.every((hex) => pick(hex) === pick(hexes[0]!)) ? pick(hexes[0]!) : '';
  const kind = same((hex) => kindKeyOf(hex) ?? '');
  const road = same((hex) => hex.road);
  const regionId = same((hex) => hex.regionId);
  const filled = hexes.filter(
    (hex) => hex.feature || hex.afar || hex.sign || hex.hidden || hex.prepared || hex.note,
  ).length;
  return (
    <Panel
      title={`${hexes.length} Felder gewählt`}
      actions={
        <Button size="sm" variant="ghost" onClick={() => onSelect([])}>
          Auswahl aufheben
        </Button>
      }
    >
      <div className="wf-erk-inspect">
        <p className="wf-erk-detail__where">
          Was du hier wählst, gilt für alle {hexes.length} Felder. Umschalt-Klick auf der Karte
          nimmt Felder dazu oder heraus.
        </p>
        <div className="wf-erk-inspect__row">
          <Field label="Gelände">
            <KindSelect
              value={kind}
              mixed={kind === ''}
              onChange={(key) => change.paint(hexes, key)}
            />
          </Field>
          {!caves && (
            <Field label="Straße">
              <Select
                value={road}
                onChange={(e) => {
                  if (e.target.value) edit(hexes, { road: e.target.value as Hex['road'] });
                }}
              >
                {road === '' && <option value="">verschieden</option>}
                {ROAD_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {ROAD_LABEL[kind]}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <Field label="Gegend">
          <EntityPicker
            value={regionId === '' ? null : regionId}
            onChange={(id) => edit(hexes, { regionId: id })}
            kinds={['place']}
            create={{ onlyKinds: true, onCreated: change.created }}
            onRevert={KEEP_FIELDS}
            placeholder={
              regionId === '' ? 'verschiedene Gegenden' : 'Keine Gegend – suchen oder neu anlegen'
            }
          />
        </Field>
        <div className="wf-row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <Button size="sm" icon={<Eye />} onClick={() => edit(hexes, { discovered: true })}>
            Aufdecken
          </Button>
          <Button size="sm" icon={<EyeOff />} onClick={() => edit(hexes, { discovered: false })}>
            Zudecken
          </Button>
          <Button
            size="sm"
            icon={<Eraser />}
            disabled={!filled}
            onClick={() => {
              edit(hexes, CLEAR_CONTENT);
              toast({
                slot: 'hexkarte',
                title: `Inhalt von ${filled === 1 ? 'einem Feld' : `${filled} Feldern`} geleert`,
                body: 'Strg+Z holt ihn zurück.',
              });
            }}
            title="Besonderheit, von fern, von nebenan, Vorbereitetes, Verborgenes und Notiz wegnehmen – Gelände und Orte bleiben"
          >
            Inhalt leeren
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/** Ohne Auswahl: was auf der Karte schon vorbereitet ist, und alles zeigen. */
function Overview({
  area,
  onSelect,
  editor,
}: {
  area: Area;
  onSelect: (coords: HexCoord[]) => void;
  editor: HexEditor;
}) {
  const db = useDb();
  const rows = useMemo(() => prepOverview(area), [area]);
  const discovered = area.hexes.filter((hex) => hex.discovered).length;
  return (
    <Panel title="Vorbereitet">
      <div className="wf-erk-inspect">
        <p className="wf-erk-detail__where">
          {area.hexes.length} Felder. Wähle ein Feld oder mit Umschalt-Klick mehrere – rechts steht
          dann, was dort ist. „Zeigen“ wählt alle Felder einer Sorte.
        </p>
        <ul className="wf-erk-inspect__counts">
          {rows.map((row) => (
            <li key={row.key}>
              <span>{row.label}</span>
              <b className="wf-num">{row.coords.length}</b>
              <Button
                size="sm"
                variant="ghost"
                icon={<Focus />}
                onClick={() => onSelect(row.coords)}
              >
                Zeigen
              </Button>
            </li>
          ))}
        </ul>
        <Populate area={area} />
        <div className="wf-erk-detail__found">
          <span>
            Entdeckt: <b className="wf-num">{discovered}</b> von {area.hexes.length}
          </span>
          <div className="wf-row" style={{ gap: 6 }}>
            <Button
              size="sm"
              icon={<Eye />}
              disabled={discovered === area.hexes.length}
              onClick={() => {
                editor.record(area.hexes);
                setAllDiscovered(db, area.id, true);
              }}
            >
              Alles aufdecken
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<EyeOff />}
              disabled={discovered <= 1}
              onClick={() => {
                editor.record(area.hexes);
                setAllDiscovered(db, area.id, false);
              }}
            >
              Zudecken
            </Button>
          </div>
        </div>
      </div>
    </Panel>
  );
}

/** Auswahl einer Geländeart, nach Gruppen. */
function KindSelect({
  value,
  onChange,
  mixed = false,
}: {
  value: string;
  onChange: (key: string) => void;
  mixed?: boolean;
}) {
  return (
    <Select
      value={value}
      onChange={(e) => {
        if (e.target.value) onChange(e.target.value);
      }}
    >
      {mixed && <option value="">verschieden</option>}
      {kindsByGroup().map(({ group, kinds }) => (
        <optgroup key={group} label={KIND_GROUP_LABEL[group]}>
          {kinds.map((kind) => (
            <option key={kind.key} value={kind.key}>
              {kind.label}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}

/** Die Baue auf einem Feld: wer dort haust, „Als Ort anlegen“, wegnehmen. */
function HexLairs({ area, hex }: { area: Area; hex: Hex }) {
  const db = useDb();
  const data = useData();
  const lairs = lairsOnArea(data, area.id).filter((stock) => sameHex(stock.at!, hex));
  if (!lairs.length) return null;
  return (
    <div className="wf-erk-lairs">
      {lairs.map((stock) => (
        <div key={stock.id} className="wf-erk-lair">
          <b>{stock.placeId ? <EntityLink id={stock.placeId} /> : stock.name}</b>
          <span className="wf-mute">
            {stock.groups
              .map((group) => {
                const left = group.count - group.lost;
                return `${data.creatures[group.creatureId]?.name ?? 'Wesen'} (${left})`;
              })
              .join(', ')}
            {stock.generated ? ' · von „Beleben“' : ''}
          </span>
          <span className="wf-row" style={{ gap: 6 }}>
            {!stock.placeId && (
              <Button
                size="sm"
                onClick={() => {
                  const done = lairToPlace(db, stock.id);
                  if (done)
                    toast({
                      slot: 'hexkarte',
                      title: 'Als Ort angelegt',
                      body: 'Ein Platzhalter in der Welt – er steht auf diesem Feld.',
                      action: { label: 'Rückgängig', run: done.undo },
                    });
                }}
              >
                Als Ort anlegen
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                const before = db.getSnapshot().stocks[stock.id];
                db.remove('stocks', stock.id);
                if (before)
                  toast({
                    slot: 'hexkarte',
                    title: 'Bau weggenommen',
                    action: { label: 'Rückgängig', run: () => db.put('stocks', before) },
                  });
              }}
            >
              Wegnehmen
            </Button>
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * „Beleben“: welche Landschaften gemalt sind, wer in ihnen lebt – und ein Knopf, der ihre Baue
 * setzt. Fehlt etwas, sagt ein Satz, woran es liegt (keine Landschaft gemalt, niemand lebt dort).
 */
function Populate({ area }: { area: Area }) {
  const db = useDb();
  const data = useData();
  const painted = [...new Set(area.hexes.map((hex) => hex.landscapeId).filter(Boolean))]
    .map((id) => data.entities[id!])
    .filter((entity): entity is Landscape => entity?.kind === 'landscape');
  const lairs = lairsOnArea(data, area.id).length;
  const plan = useMemo(() => lairPlan(data, area), [data, area]);
  const dwellers = painted.flatMap((land) =>
    dwellersOf(data, land.id).map((dweller) => `${dweller.name} (${land.name})`),
  );
  return (
    <section className="wf-erk-inspect__part">
      <h4 className="wf-caps">Bewohner</h4>
      {!painted.length ? (
        <p className="wf-erk-detail__where">
          Mal eine Landschaft deiner Welt auf die Karte (Gelände-Pinsel, „Landschaften deiner Welt“)
          – dann setzt „Beleben“ die Baue derer, die dort leben.
        </p>
      ) : !dwellers.length ? (
        <p className="wf-erk-detail__where">
          In {painted.map((land) => `„${land.name}“`).join(', ')} lebt noch niemand mit Werten im
          Bestiarium. Trag es auf der Seite der Landschaft unter „Wer hier lebt“ ein.
        </p>
      ) : (
        <p className="wf-erk-detail__where">
          Hier leben: {dwellers.join(', ')}. Auf der Karte: {lairs} {lairs === 1 ? 'Bau' : 'Baue'}.
        </p>
      )}
      {dwellers.length > 0 && (
        <Button
          size="sm"
          disabled={!plan.length}
          title={
            plan.length
              ? `Setzt ${plan.length} ${plan.length === 1 ? 'Bau' : 'Baue'} – so viele, wie ihre Reviere Platz haben`
              : 'Alle Reviere sind besetzt'
          }
          onClick={() => {
            const done = populateArea(db, area.id);
            if (done)
              toast({
                slot: 'hexkarte',
                title: done.added
                  ? `${done.added} ${done.added === 1 ? 'Bau' : 'Baue'} gesetzt`
                  : 'Nichts mehr zu setzen',
                body: done.added
                  ? 'Sie stehen an ihren Feldern; „Als Ort anlegen“ macht einen zum Ort der Welt.'
                  : undefined,
                ...(done.added ? { action: { label: 'Rückgängig', run: done.undo } } : {}),
              });
          }}
        >
          Beleben
        </Button>
      )}
    </section>
  );
}
