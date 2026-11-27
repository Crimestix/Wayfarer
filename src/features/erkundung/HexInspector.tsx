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
import { Check, ChevronDown, ChevronRight, Dices, Eraser, Eye, EyeOff, Focus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useData, useDb } from '../../data/hooks';
import { entityName } from '../../domain/derive';
import { hexKey, sameHex, type HexCoord } from '../../domain/hex';
import { SOLID_ROCK, WIDE_CAVE_KINDS, hexKind } from '../../domain/hexKinds';
import { freshSeed } from '../../domain/random';
import { natureOnHex } from '../../domain/nature';
import { PASSAGE_LABEL, exitsOf, isRock } from '../../domain/passages';
import { ROAD_KINDS, type Area, type Hex, type Landscape } from '../../domain/schema';
import { dungeonsOfPlace } from '../../domain/hexSpots';
import { isLairProposal } from '../../domain/stock';
import { Link } from 'wouter';
import { dungeonOnHex } from '../dungeons/actions';
import { fieldTables } from './travel';
import { KIND_GROUP_LABEL, kindKeyOf, kindsByGroup } from '../../domain/hexKinds';
import {
  Button,
  Checkbox,
  EntityLink,
  EntityPicker,
  Field,
  Input,
  Panel,
  Select,
  Written,
  toast,
  useHoldDraft,
} from '../../ui';
import { NatureFold } from '../welt/NatureList';
import {
  acceptLair,
  addLairByHand,
  declineLair,
  lairToPlace,
  populateArea,
  proposeDwellers,
  setAllDiscovered,
  settleProposals,
} from './actions';
import {
  caveDwellers,
  caveLairSpot,
  dwellersOf,
  lairPlan,
  lairsOnArea,
  landscapeOfHex,
} from '../../domain/landscape';
import { KindSwatch, type HexEditor } from './HexEditor';
import {
  CAVE_STATE_NOTE,
  caveState,
  freeUndergroundPlaces,
  paintCells,
  paintRefusal,
  placeOnHex,
  textToWrite,
} from './inspect';
import {
  acceptAll,
  acceptPart,
  declineAll,
  declinePart,
  hasAnyProposal,
  hasProposal,
  hasValid,
  mapProposals,
  partLabel,
  proposeFor,
  roleOfHex,
  roleWords,
  writeField,
  type ProposalPart,
} from './proposals';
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
    db.patch('areas', area.id, { hexes: after });
    // Ein Schritt für Rückgängig; liegt danach ein vorgeschlagener Bau im Fels, räumt er ihn weg.
    editor.commit(before);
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
    apply: (coords, fn) => {
      const keys = new Set(coords.map((coord) => hexKey(coord)));
      return rewrite((before) => before.map((hex) => (keys.has(hexKey(hex)) ? fn(hex) : hex)));
    },
    created: editor.noteCreated,
    step: editor.recordAction,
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
  /** Jedes gewählte Feld neu über eine reine Funktion (Vorschläge); false, wenn sich nichts ändert. */
  apply: (coords: readonly HexCoord[], fn: (hex: Hex) => Hex) => boolean;
  /** Ein Eintrag entsteht hier an Ort und Stelle – „Rückgängig“ holt den Stand davor zurück. */
  created: (entity: { id: string }) => void;
  /** Ein Schritt, der Baue ändert, kommt mit seinem eigenen Rückgängig in den Verlauf (Strg+Z). */
  step: (undo: () => void) => void;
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
  if (caves) return <CaveOne area={area} hex={hex} change={change} onSelect={onSelect} />;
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
          <EncountersHere area={area} hex={hex} />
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
          <HexLairs area={area} hex={hex} change={change} />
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
 * Ein Feld unter der Erde: ein Klick zeigt alles – was das Feld ist (Gelände als Kacheln, gegraben
 * wie mit dem Pinsel), was hier ist (Fundstelle und Verborgenes mit Vorschlag, Annehmen und „ד),
 * Bewohner, „Ort hierher“ und die Notiz. Seltenes steht unter „Mehr“.
 */
function CaveOne({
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
  const role = roleOfHex(hex);
  const levels = area.hexes.some((other) => other.level > 0);
  const exits = exitsOf(hex)
    .map((exit) => `${DIR_SHORT[exit.dir]} (${PASSAGE_LABEL[exit.kind]})`)
    .join(', ');
  const write = (field: TextField) => (value: string) =>
    change.apply([hex], (before) => writeField(before, field, value));
  const moreFilled = !!(
    hex.regionId ||
    hex.hazard ||
    hex.sign.trim() ||
    hex.prepared.trim() ||
    hex.discovered ||
    hex.searched
  );
  return (
    <Panel
      title={hex.placeId ? entityName(data, hex.placeId) : hex.feature || roleTitle(role)}
      actions={
        <Button size="sm" variant="ghost" onClick={() => onSelect([])}>
          Zur Übersicht
        </Button>
      }
    >
      <div className="wf-erk-inspect">
        {!hex.manual && (hex.feature || hex.hidden || hex.sign) && (
          <p className="wf-erk-detail__where">
            Von Wayfarer erzeugt – aus den Würfeltabellen der Einstellungen. Was du hier änderst,
            bleibt beim Neu würfeln.
          </p>
        )}
        <ZoomButton area={area} hex={hex} />
        <section className="wf-erk-inspect__part">
          <h4 className="wf-caps">Was das Feld ist</h4>
          <p className="wf-erk-detail__where" title={exits ? `Ausgänge: ${exits}` : undefined}>
            {roleWords(hex)}
            {levels ? ` · Ebene ${hex.level + 1}` : ''}
          </p>
          <CaveKindTiles hex={hex} onPick={(kind) => change.paint([hex], kind)} />
        </section>

        <section className="wf-erk-inspect__part">
          <h4 className="wf-caps">Was hier ist</h4>
          {role === 'rock' ? (
            <p className="wf-erk-detail__where">
              Im Fels liegt nichts. Mach das Feld oben zu einem Gang oder einer Höhle – dann lässt
              sich hier etwas finden.
            </p>
          ) : (
            <>
              <ProposalRow
                key={`${key},site`}
                part="site"
                hex={hex}
                area={area}
                change={change}
                onWrite={write('feature')}
              />
              <ProposalRow
                key={`${key},hidden`}
                part="hidden"
                hex={hex}
                area={area}
                change={change}
                onWrite={write('hidden')}
              />
            </>
          )}
          <HexLairs area={area} hex={hex} change={change} below />
        </section>

        <section className="wf-erk-inspect__part">
          <h4 className="wf-caps">{hex.placeId ? 'Ort' : 'Ort hierher'}</h4>
          <PlaceHere area={area} hex={hex} change={change} />
        </section>

        <section className="wf-erk-inspect__part">
          <h4 className="wf-caps">Nur für dich</h4>
          <Field label="Notiz">
            <HexText key={`${key},n`} label="Notiz" value={hex.note} onSave={write('note')} multi />
          </Field>
        </section>

        <More key={`${key},mehr`} open={moreFilled}>
          <Field label="Gegend" hint="Ihre Begegnungen und Tabellen gelten hier.">
            <EntityPicker
              value={hex.regionId}
              onChange={(regionId) => edit([hex], { regionId })}
              kinds={['place']}
              create={{ onlyKinds: true, onCreated: change.created }}
              onRevert={KEEP_FIELDS}
              placeholder="Keine Gegend – suchen oder neu anlegen"
            />
          </Field>
          <EncountersHere area={area} hex={hex} />
          <Field
            label="Woran man es von nebenan merkt"
            hint="Steht bei der Gruppe, wenn sie im Gang nebenan steht – etwa „Schwefelgeruch“."
          >
            <HexText
              key={`${key},s`}
              label="Woran man es von nebenan merkt"
              value={hex.sign}
              onSave={write('sign')}
            />
          </Field>
          <Field
            label="Gefahr beim Betreten"
            hint="Abbruch, Geröll, Eis: Die Reise hält hier mit SG und Sturzschaden nach den Regeln."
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
              onSave={write('prepared')}
              multi
            />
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
        </More>
        <NatureFold spot={`feld:${area.id}`} hits={natureOnHex(data, area, hex)} />
      </div>
    </Panel>
  );
}

const roleTitle = (role: ReturnType<typeof roleOfHex>): string =>
  role === 'rock'
    ? 'Fels'
    : role === 'cave'
      ? 'Höhle'
      : role === 'deadend'
        ? 'Sackgasse'
        : role === 'junction'
          ? 'Kreuzung'
          : 'Gang';

/** Die Kacheln für Gelände unter der Erde: Fels, Ganggeflecht, die Höhlen, Bergwerk. */
const CAVE_TILES: readonly string[] = [SOLID_ROCK, 'underdark', ...WIDE_CAVE_KINDS, 'mine'];

/** Gelände unter der Erde als Kacheln – ein Klick gräbt wie der Pinsel. */
function CaveKindTiles({
  hex,
  onPick,
  mixed = false,
}: {
  hex?: Hex;
  onPick: (kind: string) => void;
  /** Mehrere Felder verschiedener Art: keine Kachel gedrückt. */
  mixed?: boolean;
}) {
  const current = hex && !mixed ? (caveState(hex) === 'rock' ? SOLID_ROCK : kindKeyOf(hex)) : null;
  return (
    <div className="wf-erk-palette__kinds" role="group" aria-label="Gelände">
      {CAVE_TILES.map((key) => {
        const kind = hexKind(key);
        if (!kind) return null;
        return (
          <button
            key={key}
            type="button"
            className="wf-erk-kind"
            aria-pressed={current === key}
            title={
              key === SOLID_ROCK
                ? 'Massivfels – schüttet den Gang zu'
                : WIDE_CAVE_KINDS.has(key)
                  ? `${kind.label} – eine Höhle, die das Feld weit ausfüllt`
                  : `${kind.label} – ein Gang durch den Fels`
            }
            onClick={() => onPick(key)}
          >
            <KindSwatch kind={key} />
            <span>{kind.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Eine Zeile unter „Was hier ist“: die Fundstelle oder das Verborgene. Ohne Inhalt: ein Feld zum
 * Schreiben und „Vorschlag“; mit Vorschlag: der Text gedämpft, „Annehmen“ und „ד; mit gültigem
 * Text: das Feld und „Neu würfeln“. Jeder Schritt geht in Rückgängig ein.
 */
function ProposalRow({
  part,
  hex,
  area,
  change,
  onWrite,
}: {
  part: ProposalPart;
  hex: Hex;
  area: Area;
  change: Change;
  onWrite: (text: string) => void;
}) {
  const data = useData();
  const key = `${hex.q},${hex.r},${hex.level},${part}`;
  const proposed = hasProposal(hex, part);
  const valid = hasValid(hex, part);
  /** „Ändern“: Der Vorschlag gilt mit seinem Wortlaut, danach steht die Schreibmarke im Feld. */
  const [focusNext, setFocusNext] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusNext || proposed) return;
    box.current?.querySelector<HTMLElement>('textarea, input')?.focus();
    setFocusNext(false);
  }, [focusNext, proposed]);
  const roll = (replace: boolean) => {
    const changed = change.apply([hex], (before) =>
      proposeFor(data, area, before, part, freshSeed(), { replace }),
    );
    if (!changed)
      toast({
        slot: 'hexkarte',
        ...(proposed || valid
          ? {
              title: 'Wieder derselbe',
              body: 'Die Würfeltabelle hat hier wenig zur Auswahl. Schreib mehr Zeilen hinein (Einstellungen → Würfeltabellen) – oder schreib selbst.',
            }
          : {
              title: 'Kein Vorschlag',
              body: 'Die Würfeltabelle hat dafür nichts. Du findest sie unter Einstellungen → Würfeltabellen – oder schreib selbst.',
            }),
      });
  };
  const label = partLabel(hex, part);
  const hint =
    part === 'site'
      ? 'Was die Gruppe hier vorfindet – aus deinen Würfeltabellen oder selbst geschrieben.'
      : 'Was sie nur beim Durchsuchen findet. Nicht jedes Feld braucht etwas.';
  if (proposed) {
    const p = hex.proposal!;
    return (
      <Field label={label} hint={hint}>
        <div className="wf-erk-proposal">
          <span className="wf-erk-proposal__mark wf-caps">Vorschlag</span>
          <p className="wf-erk-proposal__text">
            {part === 'site' ? p.feature || p.sign || p.afar : p.hidden}
            {part === 'site' && p.feature && (p.sign || p.afar) && (
              <span className="wf-erk-proposal__more"> · von nebenan: {p.sign || p.afar}</span>
            )}
          </p>
          <div className="wf-erk-proposal__acts">
            <Button
              size="sm"
              icon={<Check />}
              onClick={() => change.apply([hex], (before) => acceptPart(before, part))}
            >
              Annehmen
            </Button>
            <Button
              size="sm"
              variant="ghost"
              title="Nimmt den Vorschlag an und lässt dich ihn gleich umschreiben"
              onClick={() => {
                if (change.apply([hex], (before) => acceptPart(before, part))) setFocusNext(true);
              }}
            >
              Ändern
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<Dices />}
              title="Noch einmal aus deinen Würfeltabellen würfeln"
              onClick={() => roll(false)}
            >
              Anderer Vorschlag
            </Button>
            <button
              type="button"
              className="wf-dismiss"
              title="Passt nicht – verwerfen. „Karte füllen“ schlägt hier nichts mehr vor."
              aria-label={`${label}: Vorschlag verwerfen`}
              onClick={() => change.apply([hex], (before) => declinePart(before, part))}
            >
              <X aria-hidden />
            </button>
          </div>
        </div>
      </Field>
    );
  }
  return (
    <Field label={label} hint={hint}>
      <div className="wf-erk-proposal__write" ref={box}>
        <HexText
          key={key}
          label={label}
          value={part === 'site' ? hex.feature : hex.hidden}
          onSave={onWrite}
          multi={part === 'hidden'}
        />
        {valid ? (
          <Button
            size="sm"
            variant="ghost"
            icon={<Dices />}
            title="Ersetzt den Text durch einen neuen Wurf – Strg+Z holt ihn zurück"
            onClick={() => roll(true)}
          >
            Neu würfeln
          </Button>
        ) : (
          <Button
            size="sm"
            icon={<Dices />}
            title="Wayfarer würfelt aus deinen Würfeltabellen – es gilt erst, wenn du es annimmst"
            onClick={() => roll(false)}
          >
            Vorschlag
          </Button>
        )}
      </div>
    </Field>
  );
}

/**
 * „Ort hierher“: Steht ein Ort auf dem Feld, führt sein Name zu seiner Seite. Sonst stehen die Orte
 * unter der Erde zur Wahl, die noch auf keinem Feld dieser Karte stehen – die Auswahl daneben findet
 * jeden Ort und legt einen neuen an Ort und Stelle an.
 */
function PlaceHere({ area, hex, change }: { area: Area; hex: Hex; change: Change }) {
  const data = useData();
  const free = useMemo(() => freeUndergroundPlaces(data, area), [data, area]);
  const dungeons = useMemo(() => dungeonsOfPlace(data, hex.placeId), [data, hex.placeId]);
  if (hex.placeId)
    return (
      <>
        <div className="wf-erk-placehere">
          <EntityLink id={hex.placeId} />
          <Button size="sm" variant="ghost" onClick={() => change.place(hex, null)}>
            Vom Feld nehmen
          </Button>
        </div>
        {dungeons.map((dungeon) => (
          <div key={dungeon.id} className="wf-erk-placehere">
            <Link href={`/dungeons/${dungeon.id}`}>Dungeon öffnen: {dungeon.name}</Link>
          </div>
        ))}
      </>
    );
  return (
    <>
      {free.length > 0 && (
        <>
          <p className="wf-erk-detail__where">
            Deine Orte unter der Erde, die noch auf keinem Feld stehen – ein Klick setzt einen hierher:
          </p>
          <div className="wf-erk-placehere__free" aria-label="Orte unter der Erde ohne Feld">
            {free.map((place) => (
              <Button
                key={place.id}
                size="sm"
                variant="ghost"
                title={`„${place.name}“ auf dieses Feld setzen`}
                onClick={() => change.place(hex, place.id)}
              >
                {place.name}
              </Button>
            ))}
          </div>
        </>
      )}
      <EntityPicker
        value={null}
        onChange={(placeId) => change.place(hex, placeId)}
        kinds={['place']}
        create={{ onlyKinds: true, onCreated: change.created }}
        onRevert={KEEP_FIELDS}
        placeholder={free.length ? 'Anderen Ort suchen oder neu anlegen' : 'Ort suchen oder neu anlegen'}
      />
      <DungeonHere area={area} hex={hex} />
    </>
  );
}

/**
 * „Dungeon hierher …“ auf einem Feld ohne Ort: Der Dungeon kommt über seinen Ort aufs Feld – hat er
 * keinen, entsteht ein Platzhalter mit seinem Namen (oder der Ort dieses Namens wird genommen).
 */
function DungeonHere({ area, hex }: { area: Area; hex: Hex }) {
  const db = useDb();
  const data = useData();
  const dungeons = useMemo(
    () => Object.values(data.dungeons).sort((a, b) => a.name.localeCompare(b.name, 'de')),
    [data.dungeons],
  );
  if (!dungeons.length) return null;
  return (
    <Select
      value=""
      aria-label="Dungeon hierher"
      onChange={(event) => {
        const id = event.target.value;
        if (!id) return;
        const done = dungeonOnHex(db, area.id, hex, id);
        if (!done) return;
        if ('problem' in done) {
          toast({ slot: 'hexkarte', title: 'Dungeon bleibt, wo er ist', body: done.problem });
          return;
        }
        toast({
          slot: 'hexkarte',
          title: `${done.placeName} steht jetzt auf diesem Feld`,
          body: done.created
            ? 'Als Platzhalter in der Welt angelegt – der Dungeon gehört zu diesem Ort.'
            : 'Der Dungeon gehört zu diesem Ort.',
          action: { label: 'Rückgängig', run: done.undo },
        });
      }}
    >
      <option value="">Dungeon hierher …</option>
      {dungeons.map((dungeon) => (
        <option key={dungeon.id} value={dungeon.id}>
          {dungeon.name}
        </option>
      ))}
    </Select>
  );
}

/**
 * „Begegnungen hier“: welche Tabelle auf diesem Feld gewürfelt wird (`fieldTables`) – vom Feld, von
 * der Karte oder von der Gegend; bei der Gegend mit Verweis auf ihre Seite, wo die Tabelle steht.
 */
function EncountersHere({ area, hex }: { area: Area; hex: Hex }) {
  const data = useData();
  const found = fieldTables(data, area, hex);
  if (!found) return null;
  const names = found.tables.map((table) => table.name || 'Begegnungen').join(', ');
  const owner = found.from === 'region' ? found.tables[0]!.placeId : null;
  return (
    <p className="wf-erk-detail__where">
      Begegnungen hier: {names}
      {owner ? (
        <>
          {' '}
          (aus <EntityLink id={owner} />)
        </>
      ) : found.from === 'area' ? (
        ' (der Karte)'
      ) : (
        ' (am Feld)'
      )}
    </p>
  );
}

/** „Mehr“: Seltenes am Feld, eingeklappt – offen, wenn dort schon etwas steht. Nur Ansicht. */
function More({ open, children }: { open: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  return (
    <section className="wf-erk-inspect__part">
      <button
        type="button"
        className="wf-erk-palette__fold wf-caps"
        aria-expanded={shown}
        onClick={() => setShown((before) => !before)}
      >
        {shown ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />} Mehr
      </button>
      {shown && children}
    </section>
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
  const offered = hexes.filter(hasAnyProposal).length;
  const allCaves = hexes.every((hex) => hex.exits !== null);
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
        {offered > 0 && (
          <div className="wf-erk-proposal">
            <span className="wf-erk-proposal__mark wf-caps">Vorschlag</span>
            <p className="wf-erk-proposal__text">
              {offered === 1 ? 'Ein Feld trägt' : `${offered} Felder tragen`} Vorschläge von Wayfarer.
            </p>
            <div className="wf-erk-proposal__acts">
              <Button
                size="sm"
                icon={<Check />}
                onClick={() => change.apply(hexes, acceptAll)}
              >
                Vorschläge annehmen
              </Button>
              <Button size="sm" variant="ghost" icon={<X />} onClick={() => change.apply(hexes, declineAll)}>
                Vorschläge verwerfen
              </Button>
            </div>
          </div>
        )}
        {allCaves && (
          <Field label="Gelände">
            <CaveKindTiles
              {...(kind !== '' ? { hex: hexes[0]! } : {})}
              mixed={kind === ''}
              onPick={(key) => change.paint(hexes, key)}
            />
          </Field>
        )}
        <div className="wf-erk-inspect__row">
          {!allCaves && (
            <Field label="Gelände">
              <KindSelect
                value={kind}
                mixed={kind === ''}
                onChange={(key) => change.paint(hexes, key)}
              />
            </Field>
          )}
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
        <MapProposals area={area} onSelect={onSelect} editor={editor} />
        {area.hexes.some((hex) => hex.exits !== null) ? (
          <section className="wf-erk-inspect__part">
            <h4 className="wf-caps">Bewohner</h4>
            <p className="wf-erk-detail__where">
              Unter der Erde schlägt „Karte füllen“ (oben) Bewohner vor – aus der Begegnungstabelle
              der Gegend, sonst aus den Wesen deines Bestiariums mit dem Lebensraum „Unterreich“
              oder „Höhlen“. Am Feld lässt sich jeder auch einzeln vorschlagen oder von Hand
              eintragen.
            </p>
          </section>
        ) : (
          <Populate area={area} />
        )}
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

/**
 * Ohne Auswahl: wie viele Vorschläge auf der Karte stehen – alle annehmen, alle verwerfen (ein
 * Schritt, mit Rückgängig) oder die Felder zeigen. Ohne Vorschlag steht nichts da.
 */
function MapProposals({
  area,
  onSelect,
  editor,
}: {
  area: Area;
  onSelect: (coords: HexCoord[]) => void;
  editor: HexEditor;
}) {
  const db = useDb();
  const data = useData();
  const { fields, lairs } = useMemo(() => mapProposals(data, area), [data, area]);
  const count = fields.length + lairs.length;
  if (!count) return null;
  const settle = (how: 'accept' | 'decline') => {
    const done = settleProposals(db, area.id, how);
    if (!done) return;
    // Ein Schritt: Strg+Z nimmt Felder und Baue zusammen zurück.
    editor.recordAction(done.undo);
    toast({
      slot: 'hexkarte',
      title: how === 'accept' ? 'Alle Vorschläge angenommen' : 'Alle Vorschläge verworfen',
      body:
        how === 'accept'
          ? 'Sie zählen jetzt am Tisch.'
          : '„Karte füllen“ schlägt dort nichts mehr vor.',
      action: { label: 'Rückgängig', run: done.undo },
    });
  };
  const words = [
    fields.length && `${fields.length} ${fields.length === 1 ? 'Feld' : 'Felder'}`,
    lairs.length && `${lairs.length} ${lairs.length === 1 ? 'Bau' : 'Baue'}`,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <section className="wf-erk-inspect__part">
      <h4 className="wf-caps">Vorschläge</h4>
      <p className="wf-erk-detail__where">
        {count} {count === 1 ? 'Vorschlag' : 'Vorschläge'} auf der Karte ({words}). Sie gelten erst, wenn du sie annimmst.
      </p>
      <div className="wf-row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <Button size="sm" icon={<Check />} onClick={() => settle('accept')}>
          Alle annehmen
        </Button>
        <Button size="sm" variant="ghost" icon={<X />} onClick={() => settle('decline')}>
          Alle verwerfen
        </Button>
        {fields.length > 0 && (
          <Button size="sm" variant="ghost" icon={<Focus />} onClick={() => onSelect(fields)}>
            Zeigen
          </Button>
        )}
      </div>
    </section>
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

/**
 * Die Baue auf einem Feld: wer dort haust (der Name führt ins Bestiarium), „Als Ort anlegen“,
 * wegnehmen. Unter der Erde (`below`) auch Bewohner als Vorschlag: ein vorgeschlagener Bau trägt
 * die Marke und „Annehmen“ / „ד; ohne Bau würfelt „Vorschlag“ einen aus dem eigenen Bestiarium
 * (`caveDwellers`). Der Weg von Hand bleibt immer offen („Von Hand eintragen“).
 */
function HexLairs({
  area,
  hex,
  change,
  below = false,
}: {
  area: Area;
  hex: Hex;
  change: Change;
  below?: boolean;
}) {
  const db = useDb();
  const data = useData();
  const lairs = lairsOnArea(data, area.id).filter((stock) => sameHex(stock.at!, hex));
  const canHouse = below && caveLairSpot(hex);
  const dwellers = useMemo(
    () => (canHouse && !lairs.length ? caveDwellers(data, area, hex) : []),
    [canHouse, lairs.length, data, area, hex],
  );
  const [handOpen, setHandOpen] = useState(false);
  if (!lairs.length && !canHouse) return null;
  /** Meldung und Schritt im Verlauf: Rückgängig in der Meldung und Strg+Z tun dasselbe. */
  const done = (title: string, undo: () => void, body?: string) => {
    change.step(undo);
    toast({
      slot: 'hexkarte',
      title,
      ...(body ? { body } : {}),
      action: { label: 'Rückgängig', run: undo },
    });
  };
  const propose = () => {
    const made = proposeDwellers(db, area.id, 'sparse', { at: hex, nonce: freshSeed() });
    if (made?.added) done('Bewohner vorgeschlagen', made.undo, 'Er gilt erst, wenn du ihn annimmst.');
  };
  return (
    <div className="wf-erk-lairs">
      {below && <h5 className="wf-caps wf-erk-lairs__title">Bewohner</h5>}
      {lairs.length > 0 && isRock(hex) && (
        <p className="wf-erk-detail__where">
          Dieses Feld ist Fels – der Bau darauf ist von keinem Gang aus zu erreichen. Grab einen Gang
          hierher oder nimm ihn weg.
        </p>
      )}
      {lairs.map((stock) => (
        <div key={stock.id} className="wf-erk-lair" data-proposed={isLairProposal(stock) || undefined}>
          <b>
            {isLairProposal(stock) && (
              <span className="wf-erk-proposal__mark wf-caps">Vorschlag</span>
            )}{' '}
            {stock.placeId ? (
              <EntityLink id={stock.placeId} />
            ) : (
              <Link href={`/bestaende/${stock.id}`} title="Den Bestand öffnen">
                {stock.name}
              </Link>
            )}
          </b>
          <span className="wf-mute">
            {stock.groups.map((group, index) => {
              const left = group.count - group.lost;
              const creature = data.creatures[group.creatureId];
              return (
                <span key={group.id}>
                  {index > 0 && ', '}
                  {creature ? (
                    <Link href={`/bestiarium/${creature.id}`} title="Im Bestiarium öffnen">
                      {creature.name}
                    </Link>
                  ) : (
                    'Wesen'
                  )}{' '}
                  ({left})
                </span>
              );
            })}
            {stock.generated && !isLairProposal(stock) ? ' · von Wayfarer gesetzt' : ''}
          </span>
          <span className="wf-row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {isLairProposal(stock) && (
              <>
                <Button
                  size="sm"
                  icon={<Check />}
                  onClick={() => {
                    const undo = acceptLair(db, stock.id);
                    if (undo)
                      done(
                        'Bau angenommen',
                        undo,
                        'Er zählt jetzt am Tisch – bei Begegnungen und im Bestand.',
                      );
                  }}
                >
                  Annehmen
                </Button>
                <button
                  type="button"
                  className="wf-dismiss"
                  title="Passt nicht – verwerfen. „Karte füllen“ schlägt hier keine Bewohner mehr vor."
                  aria-label="Bau: Vorschlag verwerfen"
                  onClick={() => {
                    const undo = declineLair(db, stock.id);
                    if (undo) done('Vorschlag verworfen', undo);
                  }}
                >
                  <X aria-hidden />
                </button>
              </>
            )}
            {!stock.placeId && (
              <Button
                size="sm"
                onClick={() => {
                  const made = lairToPlace(db, stock.id);
                  if (made)
                    done(
                      'Als Ort angelegt',
                      made.undo,
                      'Ein Platzhalter in der Welt – er steht auf diesem Feld.',
                    );
                }}
              >
                Als Ort anlegen
              </Button>
            )}
            {!isLairProposal(stock) && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const before = db.getSnapshot().stocks[stock.id];
                  db.remove('stocks', stock.id);
                  if (before)
                    done('Bau weggenommen', () => {
                      if (!db.getSnapshot().stocks[before.id]) db.put('stocks', before);
                    });
                }}
              >
                Wegnehmen
              </Button>
            )}
          </span>
        </div>
      ))}
      {canHouse && !lairs.length && (
        <>
          {dwellers.length ? (
            <p className="wf-erk-detail__where">
              Hier könnten hausen: {dwellers.map((dweller) => dweller.name).join(', ')}.
            </p>
          ) : (
            <p className="wf-erk-detail__where">
              Kein Wesen deines Bestiariums lebt unter der Erde. Trag beim Wesen den Lebensraum
              „Unterreich“ ein oder gib der Gegend eine Begegnungstabelle.
            </p>
          )}
          <span className="wf-row" style={{ gap: 6 }}>
            {dwellers.length > 0 && (
              <Button
                size="sm"
                icon={<Dices />}
                title="Wayfarer wählt ein Wesen, das hier hausen kann – es gilt erst, wenn du es annimmst"
                onClick={propose}
              >
                Vorschlag
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={handOpen}
              title="Wähle selbst, wer hier haust – aus deinem Bestiarium"
              onClick={() => setHandOpen((open) => !open)}
            >
              Von Hand eintragen
            </Button>
          </span>
          {handOpen && (
            <LairByHand
              area={area}
              hex={hex}
              first={dwellers.map((dweller) => dweller.creatureId)}
              onDone={(made, name) => {
                setHandOpen(false);
                done(`Bau eingetragen: ${name}`, made.undo, 'Er zählt gleich – kein Vorschlag.');
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * „Von Hand eintragen“ an Ort und Stelle: wer haust (aus dem eigenen Bestiarium – die, die hier
 * hausen könnten, zuerst) und wie viele. Erst „Eintragen“ legt den Bestand an; die Karte bleibt offen.
 */
function LairByHand({
  area,
  hex,
  first,
  onDone,
}: {
  area: Area;
  hex: Hex;
  first: readonly string[];
  onDone: (made: { stockId: string; undo: () => void }, name: string) => void;
}) {
  const db = useDb();
  const data = useData();
  const creatures = useMemo(() => {
    const all = Object.values(data.creatures).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const fits = new Set(first);
    return [...all.filter((c) => fits.has(c.id)), ...all.filter((c) => !fits.has(c.id))];
  }, [data.creatures, first]);
  const [creatureId, setCreatureId] = useState(creatures[0]?.id ?? '');
  const [count, setCount] = useState('1');
  if (!creatures.length)
    return (
      <p className="wf-erk-detail__where">
        Dein Bestiarium ist noch leer. Leg dort ein Wesen an – dann lässt es sich hier eintragen.
      </p>
    );
  const add = () => {
    const made = addLairByHand(db, area.id, hex, creatureId, Number(count) || 1);
    if (made) onDone(made, data.creatures[creatureId]?.name ?? 'Wesen');
  };
  return (
    <div className="wf-erk-inspect__row">
      <Field label="Wer haust hier">
        <Select value={creatureId} onChange={(event) => setCreatureId(event.target.value)}>
          {creatures.map((creature) => (
            <option key={creature.id} value={creature.id}>
              {creature.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Wie viele">
        <Input
          type="number"
          min={1}
          value={count}
          onChange={(event) => setCount(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') add();
          }}
        />
      </Field>
      <Button size="sm" icon={<Check />} disabled={!creatureId} onClick={add}>
        Eintragen
      </Button>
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
