/**
 * Der Feld-Inspektor der Ansicht „Vorbereiten“: rechts neben der Karte steht alles, was an den
 * gewählten Feldern ist – knapp, damit Malen und Füllen ohne Wechsel gehen (ein Klick mit dem
 * Pinsel malt und öffnet das Feld, `press.ts`): erst was hier ist (Ort, Baue, die Karte
 * „Fundstelle“ – oben wie unten, mit Vorschlägen), Seltenes als leise Zeile „Hinzufügen: …“, dann
 * das Gelände. „Nächster Vorschlag“ (N) führt von Vorschlag zu Vorschlag. Mehrere Felder lassen
 * sich zugleich ändern; ohne Auswahl steht da, was auf der Karte schon vorbereitet ist. Jeder
 * Schritt geht in Rückgängig ein (`editor.record`).
 *
 * Gelände ändert sich wie mit dem Pinsel – unter der Erde gräbt es (`paintCells`); ein Ort steht
 * auf einem Feld (`placeOnHex`). Die Textfelder folgen dem gespeicherten Stand (auch nach
 * Rückgängig) und schreiben vor dem Schließen der App, was noch darin steht (`Written`).
 */
import { Check, ChevronRight, Dices, Eraser, Eye, EyeOff, Focus, Plus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useData, useDb } from '../../data/hooks';
import { entityName } from '../../domain/derive';
import { NO_STATS_LABEL, hasStatBlock } from '../../domain/creature';
import { hexKey, sameHex, type HexCoord } from '../../domain/hex';
import { SOLID_ROCK, WIDE_CAVE_KINDS, hexKind } from '../../domain/hexKinds';
import { freshSeed } from '../../domain/random';
import { natureOnHex } from '../../domain/nature';
import { PASSAGE_LABEL, exitsOf, isRock } from '../../domain/passages';
import { ROAD_KINDS, type Area, type Hex, type Landscape } from '../../domain/schema';
import { dungeonsOfPlace } from '../../domain/hexSpots';
import { isLairProposal } from '../../domain/stock';
import { Link } from 'wouter';
import { fieldTables } from './travel';
import { KIND_GROUP_LABEL, kindKeyOf, kindsByGroup } from '../../domain/hexKinds';
import {
  Button,
  Checkbox,
  EntityLink,
  EntityPicker,
  Field,
  FrequencySelect,
  Input,
  NewLine,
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
  lairPlaceName,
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
  handLairSpot,
  lairPlan,
  lairsOnArea,
  landscapeOfHex,
} from '../../domain/landscape';
import { tablesAt } from '../../domain/journey';
import { WHEN_LABEL, type When } from '../../domain/roaming';
import { regionRows, regionTable, saveRegionRows, type RegionRow } from '../reise/actions';
import { addDwellerByName, dwellerHome, dwellerRows, setDweller } from './dwellers';
import { newPlaceParent } from './quickAdd';
import { KindSwatch, type HexEditor } from './HexEditor';
import {
  caveState,
  paintCells,
  paintRefusal,
  placeOnHex,
  textToWrite,
} from './inspect';
import {
  acceptAll,
  declineAll,
  hasAnyProposal,
  hasProposal,
  hasValid,
  mapProposals,
  proposeFor,
  roleOfHex,
  roleWords,
  rollSlot,
  writeField,
  writeSiteText,
  type ProposalPart,
} from './proposals';
import { generatorTables } from './tables';
import { addGeneratorRow } from './tableActions';
import { KEEP_FIELDS } from './created';
import { CLEAR_CONTENT, hexesUnchanged, patchMany, prepOverview, type ManyChange } from './prep';
import { ZoomButton } from './ZoomButton';
import { regionCoords, regionsOnMap } from './mapLabels';
import { HexAddLine } from './HexAddLine';
import { UnplacedPlaces } from './UnplacedPlaces';
import { PLACE_PROBLEM_TEXT, placeProblem, type PlaceProblem } from './press';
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
  onNextProposal,
}: {
  area: Area;
  selection: readonly HexCoord[];
  editor: HexEditor;
  onSelect: (coords: HexCoord[]) => void;
  /** „Nächster Vorschlag“ (N): das nächste Feld mit Vorschlag öffnen und in die Mitte rücken. */
  onNextProposal?: () => void;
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
    place: (at, placeId) => {
      // Start und Ziel bleiben auf ihrem Feld – ein Hinweis statt eines stillen Überschreibens.
      const now = db.getSnapshot().areas[area.id] ?? area;
      const problem = placeProblem(now, at, placeId);
      if (problem) {
        toast({
          slot: 'hexkarte',
          title: problem === 'start' ? 'Der Start bleibt auf seinem Feld' : 'Das Ziel bleibt auf seinem Feld',
          body: PLACE_PROBLEM_TEXT[problem],
        });
        return;
      }
      rewrite((before) => placeOnHex(before, at, placeId));
    },
    apply: (coords, fn) => {
      const keys = new Set(coords.map((coord) => hexKey(coord)));
      return rewrite((before) => before.map((hex) => (keys.has(hexKey(hex)) ? fn(hex) : hex)));
    },
    created: editor.noteCreated,
    step: editor.recordAction,
    region: editor.assignRegion,
  };
  if (hexes.length === 0)
    return (
      <Overview area={area} onSelect={onSelect} editor={editor} onNext={onNextProposal} />
    );
  if (hexes.length > 1)
    return <Many area={area} hexes={hexes} change={change} onSelect={onSelect} />;
  // Je Feld ein eigener Stand: geöffnete Zeilen und die Fundstelle gelten nur für dieses Feld.
  return (
    <One
      key={hexKey(hexes[0]!)}
      area={area}
      hex={hexes[0]!}
      change={change}
      onSelect={onSelect}
      editor={editor}
      onNext={onNextProposal}
    />
  );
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
  /** Den Feldern ein Gebiet geben (ein Ort der Welt) oder es lösen – ein Schritt, eine Meldung. */
  region: (coords: readonly HexCoord[], regionId: string | null) => void;
}

type TextField = 'afar' | 'sign' | 'feature' | 'prepared' | 'hidden' | 'note' | 'river';

/**
 * Ein Feld – oben wie unter der Erde dieselbe Form aus Karten, in derselben Reihenfolge (Entwurf
 * 28. 11.): „Was ist hier?“ · Ort und Dungeon · Fundstelle · Bau und Bewohner (wer in der
 * Landschaft oder im Gebiet lebt, die Begegnungen des Gebiets) · „Hinzufügen: …“ · unten Gelände,
 * Straße und Fluss bzw. was das Feld unter der Erde ist (Gang, Höhle, Ausgänge, Ebene).
 */
function One({
  area,
  hex,
  change,
  onSelect,
  editor,
  onNext,
}: {
  area: Area;
  hex: Hex;
  change: Change;
  onSelect: (coords: HexCoord[]) => void;
  editor: HexEditor;
  onNext?: (() => void) | undefined;
}) {
  const data = useData();
  const { edit } = change;
  const key = `${hex.q},${hex.r},${hex.level}`;
  const below = hex.exits !== null;
  const role = roleOfHex(hex);
  const rock = below && role === 'rock';
  /** Schreibt ein Textfeld (`HexText` ruft es nur, wenn sich etwas geändert hat). */
  const write = (field: TextField) => (value: string) =>
    change.apply([hex], (before) => writeField(before, field, value));
  /** Start oder Ziel der Karte auf diesem Feld (`placeProblem` beim Wegnehmen). */
  const ends = placeProblem(area, hex, null);
  const [siteOpen, setSiteOpen] = useState(false);
  const [focusFar, setFocusFar] = useState(0);
  const lairs = lairsOnArea(data, area.id).filter((stock) => sameHex(stock.at!, hex));
  /**
   * Unter der Erde steht die Witterung in der Karte „Fundstelle“ („von nebenan“) – als Feld oder,
   * solange die Fundstelle ein Vorschlag ist, darin (Ändern macht sie schreibbar).
   */
  const farShown =
    siteOpen || hasValid(hex, 'site') || hasValid(hex, 'hidden') || hasProposal(hex, 'site');
  const levels = area.hexes.some((other) => other.level > 0);
  const exits = exitsOf(hex)
    .map((exit) => `${DIR_SHORT[exit.dir]} (${PASSAGE_LABEL[exit.kind]})`)
    .join(', ');
  const generated = !hex.manual && !!(hex.feature || hex.afar || hex.hidden || hex.sign);
  /** Ein Bau von Hand: oben eine Zeile zum Hinzufügen, unten steht die Karte „Bewohner“ ohnehin. */
  const lairItem: AddItem[] =
    !below && !lairs.length && handLairSpot(hex)
      ? [
          {
            key: 'lair',
            label: 'Bau',
            filled: false,
            field: (
              <Field label="Bau von Hand" hint="Wer hier haust – auch auf einem Feld mit Ort.">
                <LairByHand
                  area={area}
                  hex={hex}
                  first={[]}
                  onDone={(made, name) => lairDone(change, made, name)}
                />
              </Field>
            ),
          },
        ]
      : [];
  const signItem: AddItem[] = below
    ? rock
      ? []
      : [
          // „Was man merkt“ öffnet die Karte „Fundstelle“ an ihrem Feld „von nebenan“.
          {
            key: 'sign',
            label: 'Was man merkt',
            filled: farShown,
            onOpen: () => {
              setSiteOpen(true);
              setFocusFar((n) => n + 1);
            },
          },
        ]
    : [
        {
          key: 'sign',
          label: 'Was man merkt',
          filled: !!hex.sign.trim(),
          field: (
            <Field
              label="Woran man es von nebenan merkt"
              hint="Steht bei der Gruppe, wenn sie auf einem Nachbarfeld steht – etwa „Schwefelgeruch“."
            >
              <HexText
                key={`${key},s`}
                label="Woran man es von nebenan merkt"
                value={hex.sign}
                onSave={(sign) => edit([hex], { sign })}
              />
            </Field>
          ),
        },
      ];
  return (
    <Panel
      title={
        hex.placeId
          ? entityName(data, hex.placeId)
          : hex.feature || (below ? roleTitle(role) : 'Feld')
      }
      actions={
        <Button size="sm" variant="ghost" onClick={() => onSelect([])}>
          Zur Übersicht
        </Button>
      }
    >
      <div className="wf-erk-inspect">
        {generated && (
          <p className="wf-erk-detail__where">
            Von Wayfarer erzeugt – aus den Würfeltabellen der Einstellungen. Was du hier änderst,
            bleibt beim Neu würfeln.
          </p>
        )}
        {/* Was ist hier? */}
        <HexAddLine area={area} hex={hex} editor={editor} onClose={() => onSelect([])} />

        <section className="wf-erk-inspect__part">
          <h4 className="wf-caps">Was hier ist</h4>
          {/* Ort und Dungeon */}
          {(hex.placeId || ends) && (
            <Field label="Ort">
              <PlaceHere area={area} hex={hex} change={change} />
            </Field>
          )}
          {/* Fundstelle */}
          {rock ? (
            <p className="wf-erk-detail__where">
              Im Fels liegt nichts. Mach das Feld unten zu einem Gang oder einer Höhle – dann lässt
              sich hier etwas finden.
            </p>
          ) : (
            <SiteCard
              area={area}
              hex={hex}
              change={change}
              open={siteOpen}
              onOpen={() => setSiteOpen(true)}
              focusFar={focusFar}
            />
          )}
          {/* Bau und Bewohner */}
          <HexLairs area={area} hex={hex} change={change} below={below} />
          <DwellersCard area={area} hex={hex} change={change} />
          <RegionEncounters hex={hex} change={change} />
        </section>

        {/* Hinzufügen */}
        <AddFields
          items={[
            ...lairItem,
            hazardItem(
              hex,
              (hazard) => edit([hex], { hazard }),
              below
                ? 'Abbruch, Geröll, Eis: Die Reise hält hier mit SG und Sturzschaden nach den Regeln.'
                : undefined,
            ),
            ...signItem,
            preparedItem(key, hex, write('prepared')),
            noteItem(key, hex, write('note')),
          ]}
        />

        {/* Gelände, Straße, Fluss – unter der Erde: was das Feld ist */}
        <section className="wf-erk-inspect__part">
          <h4 className="wf-caps">{below ? 'Was das Feld ist' : 'Gelände'}</h4>
          {below ? (
            <>
              <p className="wf-erk-detail__where">
                {roleWords(hex)}
                {levels ? ` · Ebene ${hex.level + 1}` : ''}
                {exits ? ` · Ausgänge: ${exits}` : ''}
              </p>
              <CaveKindTiles hex={hex} onPick={(kind) => change.paint([hex], kind)} />
            </>
          ) : (
            <div className="wf-erk-inspect__row">
              <Field label="Gelände">
                <KindSelect
                  value={kindKeyOf(hex) ?? ''}
                  onChange={(kind) => change.paint([hex], kind)}
                />
              </Field>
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
              <Field label="Fluss">
                <HexText
                  key={`${key},w`}
                  label="Fluss"
                  value={hex.river}
                  placeholder="kein Fluss"
                  trim
                  onSave={(river) => edit([hex], { river })}
                />
              </Field>
            </div>
          )}
          {landscapeOfHex(data, hex) && (
            <p className="wf-erk-detail__where">
              Landschaft: <EntityLink id={hex.landscapeId} />
            </p>
          )}
          <RegionField hex={hex} change={change} />
          <EncountersHere area={area} hex={hex} />
        </section>
        <ZoomButton area={area} hex={hex} />
        <SeenRow hex={hex} change={change} />
        <NextProposal area={area} onNext={onNext} />
        <NatureFold spot={`feld:${area.id}`} hits={natureOnHex(data, area, hex)} />
      </div>
    </Panel>
  );
}

/** Ein Bau von Hand ist eingetragen: ein Schritt im Verlauf und eine Meldung mit Rückgängig. */
function lairDone(change: Change, made: { joined: boolean; undo: () => void }, name: string) {
  change.step(made.undo);
  toast({
    slot: 'hexkarte',
    title: made.joined ? `Mehr Bewohner im Bau: ${name}` : `Bau eingetragen: ${name}`,
    body: made.joined
      ? 'Hier lag schon ein Bau dieses Wesens – die neuen zählen dort mit.'
      : 'Er zählt gleich – kein Vorschlag.',
    action: { label: 'Rückgängig', run: made.undo },
  });
}

/** Das Gebiet eines Feldes: sein Gelände, Tempo und seine Begegnungen gelten hier. */
function RegionField({ hex, change }: { hex: Hex; change: Change }) {
  return (
    <Field label="Gebiet" hint="Sein Gelände, Tempo und seine Begegnungen gelten hier.">
      <EntityPicker
        value={hex.regionId}
        onChange={(regionId) => change.region([hex], regionId)}
        kinds={['place']}
        create={{ onlyKinds: true, onCreated: change.created }}
        onRevert={KEEP_FIELDS}
        placeholder="Kein Gebiet – suchen oder neu anlegen"
      />
    </Field>
  );
}

/** Entdeckt und Durchsucht – zwei Häkchen am Ende des Feldes. */
function SeenRow({ hex, change }: { hex: Hex; change: Change }) {
  return (
    <div className="wf-erk-inspect__row">
      <Checkbox
        checked={hex.discovered}
        onChange={(discovered) => change.edit([hex], { discovered })}
      >
        Entdeckt
      </Checkbox>
      <Checkbox checked={hex.searched} onChange={(searched) => change.edit([hex], { searched })}>
        Durchsucht
      </Checkbox>
    </div>
  );
}

/** „Gefahr beim Betreten“ als Zeile zum Hinzufügen – für ein Feld oder mehrere. */
function hazardItem(
  hex: Pick<Hex, 'hazard'> | null,
  onChange: (hazard: Hex['hazard']) => void,
  hint = 'Abhang, Geröll, Eis: Die Reise hält hier mit SG und Sturzschaden nach den Regeln.',
): AddItem {
  return {
    key: 'hazard',
    label: 'Gefahr',
    filled: !!hex?.hazard,
    field: (
      <Field label="Gefahr beim Betreten" hint={hint}>
        <WritesOnClose>
          <HazardFields value={hex?.hazard ?? null} onChange={onChange} />
        </WritesOnClose>
      </Field>
    ),
  };
}

/** „Was hier wartet“ als Zeile zum Hinzufügen. */
function preparedItem(key: string, hex: Hex, onSave: (text: string) => void): AddItem {
  return {
    key: 'prepared',
    label: 'Was hier wartet',
    filled: !!hex.prepared.trim(),
    field: (
      <Field label="Was hier wartet" hint="Für den Moment, in dem die Gruppe das Feld betritt.">
        <HexText
          key={`${key},p`}
          label="Was hier wartet"
          value={hex.prepared}
          onSave={onSave}
          multi
        />
      </Field>
    ),
  };
}

/** Die Notiz als Zeile zum Hinzufügen – nur für den Spielleiter. */
function noteItem(key: string, hex: Hex, onSave: (text: string) => void): AddItem {
  return {
    key: 'note',
    label: 'Notiz',
    filled: !!hex.note.trim(),
    field: (
      <Field label="Notiz" hint="Nur für dich.">
        <HexText key={`${key},n`} label="Notiz" value={hex.note} onSave={onSave} multi />
      </Field>
    ),
  };
}

/**
 * Start oder Ziel der Karte stehen auf diesem Feld: ihr Name und ein Hinweis statt der Auswahl –
 * ein anderer Ort würde sie sonst still überschreiben.
 */
function EndsHere({ hex, role }: { hex: Hex; role: PlaceProblem }) {
  return (
    <div className="wf-col" style={{ gap: 'var(--s-1)' }}>
      <span className="wf-erk-placehere">
        {hex.placeId && <EntityLink id={hex.placeId} />}
        <span className="wf-mute">{role === 'start' ? '· Start' : '· Ziel'}</span>
      </span>
      <p className="wf-erk-detail__where">{PLACE_PROBLEM_TEXT[role]}</p>
    </div>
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
 * Die Karte „Fundstelle“ (Entwurf 28. 11., oben wie unten): was die Gruppe hier findet, was man
 * von fern sieht (unter der Erde: von nebenan merkt) und was verborgen liegt. Leer ist sie eine
 * Zeile mit „Vorschlag würfeln“ und „Selbst schreiben“; ein Vorschlag steht gestrichelt da mit
 * Annehmen, Ändern, Anderer Vorschlag und „ד – er gilt erst angenommen. „Köhlerlager (von fern:
 * Rauchsäule)“ füllt beide Teile (`writeSiteText`). Gibt die Würfeltabelle nichts Neues her, lässt
 * sich gleich hier eine Zeile dazuschreiben (`addGeneratorRow`). Jeder Schritt mit Rückgängig.
 */
function SiteCard({
  area,
  hex,
  change,
  open,
  onOpen,
  focusFar = 0,
}: {
  area: Area;
  hex: Hex;
  change: Change;
  /** Die Felder stehen da, auch wenn noch nichts darin steht. */
  open: boolean;
  onOpen: () => void;
  /** Zählt hoch, wenn die Schreibmarke ins Feld „von fern“/„von nebenan“ soll. */
  focusFar?: number;
}) {
  const db = useDb();
  const data = useData();
  const key = `${hex.q},${hex.r},${hex.level}`;
  const below = hex.exits !== null;
  const far: 'afar' | 'sign' = below ? 'sign' : 'afar';
  const farLabel = below ? 'Von nebenan' : 'Von fern';
  const siteProposed = hasProposal(hex, 'site');
  const hiddenProposed = hasProposal(hex, 'hidden');
  const proposed = siteProposed || hiddenProposed;
  const siteValid = hasValid(hex, 'site');
  const hiddenValid = hasValid(hex, 'hidden');
  const writing = open || siteValid || hiddenValid;
  /** Die Tabelle, die gerade nichts Neues hergab – dann steht „Zeile dazuschreiben“ da. */
  const [dry, setDry] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  /** Nach „Ändern“ und „Selbst schreiben“: die Schreibmarke ins erste Feld. */
  const [focusFirst, setFocusFirst] = useState(false);
  useEffect(() => {
    if (!focusFirst) return;
    box.current?.querySelector<HTMLElement>('[data-site-field] :is(textarea, input)')?.focus();
    setFocusFirst(false);
  }, [focusFirst]);
  useEffect(() => {
    if (!focusFar) return;
    box.current?.querySelector<HTMLElement>('[data-site-field="far"] :is(textarea, input)')?.focus();
  }, [focusFar]);

  const roll = (part: ProposalPart, replace = false) => {
    const slot = part === 'site' ? rollSlot(data, hex) : 'hidden';
    const changed = change.apply([hex], (before) =>
      proposeFor(data, area, before, part, freshSeed(), { replace }),
    );
    setDry(changed || !slot ? null : slot);
  };
  const tableName = dry
    ? (generatorTables(data).all.find((entry) => entry.slot === dry)?.table.name ?? 'Würfeltabelle')
    : '';
  const p = hex.proposal;

  return (
    <div className="wf-erk-site" ref={box} data-proposed={proposed || undefined}>
      <div className="wf-erk-site__head">
        <h5 className="wf-caps wf-erk-lairs__title">Fundstelle</h5>
        {!siteProposed && !writing && (
          <span className="wf-row" style={{ gap: 6 }}>
            <Button
              size="sm"
              icon={<Dices />}
              title="Wayfarer würfelt aus deinen Würfeltabellen – es gilt erst, wenn du es annimmst"
              onClick={() => roll('site')}
            >
              Vorschlag würfeln
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                onOpen();
                setFocusFirst(true);
              }}
            >
              Selbst schreiben
            </Button>
          </span>
        )}
      </div>

      {proposed && p && (
        <div className="wf-erk-proposal">
          <span className="wf-erk-proposal__mark wf-caps">Vorschlag</span>
          {siteProposed && (
            <p className="wf-erk-proposal__text">
              {p.feature || '–'}
              {(p.afar || p.sign) && (
                <span className="wf-erk-proposal__more">
                  {' '}
                  · {farLabel.toLowerCase()}: {p.afar || p.sign}
                </span>
              )}
            </p>
          )}
          {hiddenProposed && (
            <p className="wf-erk-proposal__text">
              <span className="wf-erk-proposal__more">verborgen: </span>
              {p.hidden}
            </p>
          )}
          <div className="wf-erk-proposal__acts">
            <Button
              size="sm"
              icon={<Check />}
              data-accept-proposal
              title="Nimmt den Vorschlag an – er gilt dann am Tisch"
              onClick={() => {
                change.apply([hex], acceptAll);
                setDry(null);
              }}
            >
              Annehmen
            </Button>
            <Button
              size="sm"
              variant="ghost"
              title="Nimmt den Vorschlag an und lässt dich ihn gleich umschreiben"
              onClick={() => {
                if (change.apply([hex], acceptAll)) {
                  onOpen();
                  setFocusFirst(true);
                }
              }}
            >
              Ändern
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<Dices />}
              title="Noch einmal aus deinen Würfeltabellen würfeln"
              onClick={() => roll(siteProposed ? 'site' : 'hidden')}
            >
              Anderer Vorschlag
            </Button>
            <button
              type="button"
              className="wf-dismiss"
              title="Passt nicht – verwerfen. „Karte füllen“ schlägt hier nichts mehr vor."
              aria-label="Fundstelle: Vorschlag verwerfen"
              onClick={() => {
                change.apply([hex], declineAll);
                setDry(null);
              }}
            >
              <X aria-hidden />
            </button>
          </div>
        </div>
      )}

      {writing && (
        <div className="wf-col" style={{ gap: 'var(--s-1)' }}>
          {!siteProposed && (
            <>
              <div data-site-field="here">
                <Field
                  label="Was man findet"
                  hint={`„Köhlerlager (${farLabel.toLowerCase()}: Rauchsäule)“ füllt beide Felder.`}
                >
                  <div className="wf-erk-proposal__write">
                    <HexText
                      key={`${key},f`}
                      label="Was man findet"
                      value={hex.feature}
                      placeholder="was die Gruppe hier vorfindet"
                      onSave={(text) => change.apply([hex], (before) => writeSiteText(before, text))}
                    />
                    {siteValid ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Dices />}
                        title="Ersetzt den Text durch einen neuen Wurf – Strg+Z holt ihn zurück"
                        onClick={() => roll('site', true)}
                      >
                        Neu würfeln
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Dices />}
                        title="Wayfarer würfelt aus deinen Würfeltabellen – es gilt erst, wenn du es annimmst"
                        onClick={() => roll('site')}
                      >
                        Vorschlag würfeln
                      </Button>
                    )}
                  </div>
                </Field>
              </div>
              <div data-site-field="far">
                <Field label={farLabel}>
                  <HexText
                    key={`${key},${far}`}
                    label={farLabel}
                    value={hex[far]}
                    placeholder={
                      below
                        ? 'woran man es im Gang nebenan merkt'
                        : 'was man aus mehreren Feldern sieht – die Reise hält dafür'
                    }
                    onSave={(text) => change.apply([hex], (before) => writeField(before, far, text))}
                  />
                </Field>
              </div>
            </>
          )}
          {!hiddenProposed && (
            <div data-site-field="hidden">
              <Field label="Verborgen">
                <div className="wf-erk-proposal__write">
                  <HexText
                    key={`${key},h`}
                    label="Verborgen"
                    value={hex.hidden}
                    placeholder="nur beim Durchsuchen"
                    multi
                    onSave={(text) => change.apply([hex], (before) => writeField(before, 'hidden', text))}
                  />
                  {!hiddenValid && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Dices />}
                      title="Wayfarer würfelt Verborgenes aus deinen Würfeltabellen – es gilt erst, wenn du es annimmst"
                      onClick={() => roll('hidden')}
                    >
                      Würfeln
                    </Button>
                  )}
                </div>
              </Field>
            </div>
          )}
        </div>
      )}

      {dry && (
        <div className="wf-erk-site__dry">
          <p className="wf-erk-detail__where">
            „{tableName}“ hat hier nichts Neues. Schreib eine Zeile dazu – sie gilt auf allen Karten
            – oder schreib selbst.
          </p>
          <NewLine
            label={`${tableName}: Zeile dazuschreiben`}
            placeholder="Zeile dazuschreiben …"
            onAdd={(text) => {
              const undo = addGeneratorRow(db, dry, text);
              if (!undo) return;
              change.step(undo);
              toast({
                slot: 'hexkarte',
                title: 'Zeile dazugeschrieben',
                body: `In „${tableName}“ – würfel noch einmal.`,
                action: { label: 'Rückgängig', run: undo },
              });
            }}
          />
        </div>
      )}
    </div>
  );
}

/** Eine Zeile zum Hinzufügen: steht als Feld da, sobald etwas darin steht oder sie geöffnet ist. */
interface AddItem {
  key: string;
  label: string;
  filled: boolean;
  /** Das Feld. Ohne Feld öffnet `onOpen` etwas anderes (die Witterung in der Fundstelle). */
  field?: ReactNode;
  onOpen?: () => void;
}

/**
 * Seltenes am Feld als eine leise Zeile „Hinzufügen: Gefahr · Was man merkt · …“ statt leerer
 * Felder. Ein Klick stellt das Feld an seinen Platz und setzt die Schreibmarke hinein; was schon
 * etwas trägt, steht von selbst da. Nur Ansicht – geschrieben wird im Feld.
 */
function AddFields({ items }: { items: AddItem[] }) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusKey) return;
    box.current
      ?.querySelector<HTMLElement>(`[data-add="${focusKey}"] :is(textarea, input, select)`)
      ?.focus();
    setFocusKey(null);
  }, [focusKey]);
  const isShown = (item: AddItem) => item.filled || opened.has(item.key);
  const shown = items.filter((item) => item.field && isShown(item));
  const rest = items.filter((item) => !isShown(item));
  if (!shown.length && !rest.length) return null;
  return (
    <div className="wf-erk-inspect__part" ref={box}>
      {shown.map((item) => (
        <div key={item.key} data-add={item.key}>
          {item.field}
        </div>
      ))}
      {rest.length > 0 && (
        <div className="wf-erk-addrow">
          <span className="wf-erk-addrow__label">Hinzufügen</span>
          {rest.map((item) => (
            <button
              key={item.key}
              type="button"
              className="wf-erk-addrow__item"
              onClick={() => {
                if (item.onOpen) return item.onOpen();
                setOpened((before) => new Set([...before, item.key]));
                setFocusKey(item.key);
              }}
            >
              <Plus aria-hidden />
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * „Nächster Vorschlag ›“ (Taste N): steht da, solange auf der Karte noch etwas Vorschlag ist – die
 * Karte rückt das Feld in die Mitte, die Eingabetaste nimmt dort an.
 */
function NextProposal({ area, onNext }: { area: Area; onNext?: (() => void) | undefined }) {
  const data = useData();
  const { fields, lairs } = useMemo(() => mapProposals(data, area), [data, area]);
  const count = fields.length + lairs.length;
  if (!onNext || !count) return null;
  return (
    <div className="wf-erk-next">
      <span className="wf-mute">
        {count === 1 ? 'Ein Vorschlag' : `${count} Vorschläge`} offen
      </span>
      <Button size="sm" variant="ghost" title="Zum nächsten Feld mit Vorschlag (N)" onClick={onNext}>
        Nächster Vorschlag <ChevronRight aria-hidden /> <kbd>N</kbd>
      </Button>
    </div>
  );
}

/**
 * Der Ort auf dem Feld: sein Name führt zu seiner Seite, „Vom Feld nehmen“ (oder Entf) nimmt ihn
 * herunter – er bleibt in der Welt. Dazu die Dungeons dieses Ortes zum Öffnen. Start und Ziel nur
 * mit einem Hinweis. Auf ein leeres Feld kommt ein Ort über „Was ist hier?“ oder durch Ziehen.
 */
function PlaceHere({ area, hex, change }: { area: Area; hex: Hex; change: Change }) {
  const data = useData();
  const dungeons = useMemo(() => dungeonsOfPlace(data, hex.placeId), [data, hex.placeId]);
  const role = placeProblem(area, hex, null);
  if (role) return <EndsHere hex={hex} role={role} />;
  if (!hex.placeId) return null;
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

/**
 * Mehrere Felder: was sich an allen zugleich ändern lässt – Vorschläge, Fundstelle, dieselbe Zeile
 * „Hinzufügen: …“ wie an einem Feld (Gefahr, Was man merkt, Was hier wartet, Notiz), Gelände und
 * Gebiet. Stehen an den Feldern verschiedene Texte, sagt das Feld „verschieden“; was man schreibt,
 * gilt für alle.
 */
function Many({
  area,
  hexes,
  change,
  onSelect,
}: {
  area: Area;
  hexes: Hex[];
  change: Change;
  onSelect: (coords: HexCoord[]) => void;
}) {
  const { edit } = change;
  const data = useData();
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
  /** Felder, auf denen ein Vorschlag für die Fundstelle entstehen kann. */
  const open = hexes.filter(
    (hex) => roleOfHex(hex) !== 'rock' && !hasValid(hex, 'site') && !hasProposal(hex, 'site'),
  );
  const hazard = same((hex) => JSON.stringify(hex.hazard ?? null));
  const texts = (field: 'feature' | 'sign' | 'prepared' | 'note', label: string, multi = false) => {
    const value = same((hex) => hex[field]);
    return (
      <HexText
        key={`${field},${hexes.map(hexKey).join(';')},${value}`}
        label={label}
        value={value}
        multi={multi}
        {...(value === '' && hexes.some((hex) => hex[field].trim())
          ? { placeholder: 'verschieden – gilt dann für alle' }
          : {})}
        onSave={(text) =>
          change.apply(hexes, (hex) =>
            field === 'feature' ? writeSiteText(hex, text) : writeField(hex, field, text),
          )
        }
      />
    );
  };
  const anyText = (field: 'feature' | 'sign' | 'prepared' | 'note') =>
    hexes.some((hex) => hex[field].trim());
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
          Was du hier wählst, gilt für alle {hexes.length} Felder. Umschalt + Ziehen auf der Karte
          nimmt Felder dazu – auf einem gewählten Feld begonnen, heraus.
        </p>
        {offered > 0 && (
          <div className="wf-erk-proposal">
            <span className="wf-erk-proposal__mark wf-caps">Vorschlag</span>
            <p className="wf-erk-proposal__text">
              {offered === 1 ? 'Ein Feld trägt' : `${offered} Felder tragen`} Vorschläge von Wayfarer.
            </p>
            <div className="wf-erk-proposal__acts">
              <Button size="sm" icon={<Check />} onClick={() => change.apply(hexes, acceptAll)}>
                Vorschläge annehmen
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<X />}
                onClick={() => change.apply(hexes, declineAll)}
              >
                Vorschläge verwerfen
              </Button>
            </div>
          </div>
        )}
        {open.length > 0 && (
          <div className="wf-erk-site">
            <div className="wf-erk-site__head">
              <h5 className="wf-caps wf-erk-lairs__title">Fundstelle</h5>
              <Button
                size="sm"
                icon={<Dices />}
                title="Würfelt für jedes gewählte Feld ohne Fundstelle einen Vorschlag – er gilt erst, wenn du ihn annimmst"
                onClick={() => {
                  const nonce = freshSeed();
                  const keys = new Set(open.map(hexKey));
                  if (
                    !change.apply(hexes, (hex) =>
                      keys.has(hexKey(hex)) ? proposeFor(data, area, hex, 'site', nonce) : hex,
                    )
                  )
                    toast({
                      slot: 'hexkarte',
                      title: 'Kein Vorschlag',
                      body: 'Die Würfeltabellen haben für diese Felder nichts. Öffne ein Feld, um eine Zeile dazuzuschreiben – oder schreib selbst.',
                    });
                }}
              >
                {open.length === 1 ? 'Vorschlag würfeln' : `Für ${open.length} Felder würfeln`}
              </Button>
            </div>
          </div>
        )}
        <AddFields
          items={[
            {
              key: 'feature',
              label: 'Fundstelle',
              filled: anyText('feature'),
              field: <Field label="Was man findet">{texts('feature', 'Was man findet')}</Field>,
            },
            hazardItem(
              hazard === '' ? null : (hexes[0] ?? null),
              (next) => edit(hexes, { hazard: next }),
              hazard === ''
                ? 'An den Feldern stehen verschiedene Gefahren – was du einträgst, gilt für alle.'
                : undefined,
            ),
            {
              key: 'sign',
              label: 'Was man merkt',
              filled: anyText('sign'),
              field: (
                <Field label="Woran man es von nebenan merkt">
                  {texts('sign', 'Woran man es von nebenan merkt')}
                </Field>
              ),
            },
            {
              key: 'prepared',
              label: 'Was hier wartet',
              filled: anyText('prepared'),
              field: <Field label="Was hier wartet">{texts('prepared', 'Was hier wartet', true)}</Field>,
            },
            {
              key: 'note',
              label: 'Notiz',
              filled: anyText('note'),
              field: (
                <Field label="Notiz" hint="Nur für dich.">
                  {texts('note', 'Notiz', true)}
                </Field>
              ),
            },
          ]}
        />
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
        <Field
          label="Gebiet"
          hint={
            regionId === ''
              ? `Bisher: ${[...new Set(hexes.map((hex) => (hex.regionId ? entityName(data, hex.regionId) : 'ohne Gebiet')))].join(', ')}. Eine Wahl gilt für alle.`
              : 'Sein Gelände, Tempo und seine Begegnungen gelten auf allen gewählten Feldern.'
          }
        >
          <EntityPicker
            value={regionId === '' ? null : regionId}
            onChange={(id) => change.region(hexes, id)}
            kinds={['place']}
            create={{ onlyKinds: true, onCreated: change.created }}
            onRevert={KEEP_FIELDS}
            placeholder={
              regionId === '' ? 'verschiedene Gebiete' : 'Kein Gebiet – suchen oder neu anlegen'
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
  onNext,
}: {
  area: Area;
  onSelect: (coords: HexCoord[]) => void;
  editor: HexEditor;
  onNext?: (() => void) | undefined;
}) {
  const db = useDb();
  const rows = useMemo(() => prepOverview(area), [area]);
  const discovered = area.hexes.filter((hex) => hex.discovered).length;
  return (
    <Panel title="Vorbereitet">
      <div className="wf-erk-inspect">
        <p className="wf-erk-detail__where">
          {area.hexes.length} Felder. Ein Klick öffnet ein Feld – oben steht „Was ist hier?“: tippen,
          Eingabe. Umschalt + Ziehen wählt mehrere – rechts bekommen sie dann ein Gebiet. „Zeigen“
          wählt alle Felder einer Sorte.
        </p>
        <UnplacedPlaces area={area} editor={editor} />
        <RegionsOnMap area={area} onSelect={onSelect} />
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
        <MapProposals area={area} onSelect={onSelect} editor={editor} onNext={onNext} />
        {area.hexes.some((hex) => hex.exits !== null) ? (
          <section className="wf-erk-inspect__part">
            <h4 className="wf-caps">Bewohner</h4>
            <p className="wf-erk-detail__where">
              Unter der Erde schlägt „Karte füllen“ (oben) Bewohner vor – aus der Begegnungstabelle
              des Gebiets, sonst aus den Wesen deines Bestiariums mit dem Lebensraum „Unterreich“
              oder „Höhlen“. Am Feld lässt sich jeder auch einzeln vorschlagen oder von Hand
              eintragen.
            </p>
          </section>
        ) : (
          <Populate area={area} editor={editor} />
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
 * Ohne Auswahl: die Gebiete dieser Karte (`regionsOnMap`) – ein Klick wählt alle ihre Felder, wie
 * ein Klick auf ihren Namen auf der Karte. Ohne Gebiet steht nichts da.
 */
function RegionsOnMap({
  area,
  onSelect,
}: {
  area: Area;
  onSelect: (coords: HexCoord[]) => void;
}) {
  const data = useData();
  const rows = useMemo(() => regionsOnMap(area.hexes), [area.hexes]);
  if (!rows.length) return null;
  return (
    <section className="wf-erk-inspect__part">
      <h4 className="wf-caps">Gebiete auf dieser Karte</h4>
      <ul className="wf-erk-inspect__counts">
        {rows.map((row) => (
          <li key={row.regionId}>
            <span>{entityName(data, row.regionId)}</span>
            <b className="wf-num">{row.count}</b>
            <Button
              size="sm"
              variant="ghost"
              icon={<Focus />}
              title="Alle Felder dieses Gebiets wählen"
              onClick={() => onSelect(regionCoords(area.hexes, row.regionId))}
            >
              Wählen
            </Button>
          </li>
        ))}
      </ul>
    </section>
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
  onNext,
}: {
  area: Area;
  onSelect: (coords: HexCoord[]) => void;
  editor: HexEditor;
  onNext?: (() => void) | undefined;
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
        {onNext && (
          <Button
            size="sm"
            variant="ghost"
            title="Ein Feld nach dem anderen: die Karte rückt es in die Mitte, die Eingabetaste nimmt an (N)"
            onClick={onNext}
          >
            Nächster Vorschlag <ChevronRight aria-hidden /> <kbd>N</kbd>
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
 * Die Baue auf einem Feld – oben wie unter der Erde: wer dort haust (der Name führt ins
 * Bestiarium), „Als Ort anlegen“ (fragt nach dem Namen), wegnehmen. Ein vorgeschlagener Bau (aus
 * „Beleben“ oder „Karte füllen“) trägt die Marke und „Annehmen“ / „ד. Unter der Erde (`below`)
 * würfelt „Vorschlag“ ohne Bau einen aus dem eigenen Bestiarium (`caveDwellers`); der Weg von Hand
 * bleibt immer offen („Von Hand eintragen“). Oben steht ein Bau von Hand als Zeile „Hinzufügen“.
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
  const canPropose = below && caveLairSpot(hex);
  const canHand = handLairSpot(hex);
  const dwellers = useMemo(
    () => (canPropose && !lairs.length ? caveDwellers(data, area, hex) : []),
    [canPropose, lairs.length, data, area, hex],
  );
  const [handOpen, setHandOpen] = useState(false);
  /** Der Bau, für den gerade ein Name als Ort geschrieben wird. */
  const [naming, setNaming] = useState<string | null>(null);
  // Oben ohne Bau steht nichts – der Bau von Hand ist dann eine Zeile „Hinzufügen“.
  if (!lairs.length && !(below && canHand)) return null;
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
      <h5 className="wf-caps wf-erk-lairs__title">{lairs.length > 1 ? 'Baue' : below ? 'Bewohner' : 'Bau'}</h5>
      {lairs.length > 0 && below && isRock(hex) && (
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
            <Link href={`/bestaende/${stock.id}`} title="Den Bestand öffnen">
              {stock.name}
            </Link>
            {stock.placeId && (
              <span className="wf-mute">
                {' '}
                · <EntityLink id={stock.placeId} />
              </span>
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
                  {creature && !hasStatBlock(data.creatures, creature.id) && ` · ${NO_STATS_LABEL}`}
                </span>
              );
            })}
            {stock.generated && !isLairProposal(stock) ? ' · von Wayfarer gesetzt' : ''}
          </span>
          {naming === stock.id ? (
            <LairPlaceForm
              area={area}
              hex={hex}
              stockId={stock.id}
              onCancel={() => setNaming(null)}
              onDone={(undo, name) => {
                setNaming(null);
                done(`Als Ort angelegt: ${name}`, undo, 'Er steht auf diesem Feld.');
              }}
            />
          ) : (
            <span className="wf-row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {isLairProposal(stock) && (
                <>
                  <Button
                    size="sm"
                    icon={<Check />}
                    data-accept-proposal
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
                    title="Passt nicht – verwerfen. Hier werden keine Bewohner mehr vorgeschlagen."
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
                <Button size="sm" variant="ghost" onClick={() => setNaming(stock.id)}>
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
          )}
        </div>
      ))}
      {below && canHand && !lairs.length && (
        <>
          {canPropose &&
            (dwellers.length ? (
              <p className="wf-erk-detail__where">
                Hier könnten hausen: {dwellers.map((dweller) => dweller.name).join(', ')}.
              </p>
            ) : (
              <p className="wf-erk-detail__where">
                Kein Wesen deines Bestiariums lebt unter der Erde. Trag beim Wesen den Lebensraum
                „Unterreich“ ein – oder gib dem Feld ein Gebiet und kreuz an, wer dort lebt.
              </p>
            ))}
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
                lairDone(change, made, name);
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * „Als Ort anlegen“ an Ort und Stelle: der Name ist vorgeschlagen („Aschwolf-Bau“) und gleich zum
 * Überschreiben markiert; Eingabe legt an, Escape bricht ab. Der neue Ort liegt im Gebiet des
 * Feldes (`newPlaceParent`); gibt es den Namen schon, wird der vorhandene Ort genommen.
 */
function LairPlaceForm({
  area,
  hex,
  stockId,
  onCancel,
  onDone,
}: {
  area: Area;
  hex: Hex;
  stockId: string;
  onCancel: () => void;
  onDone: (undo: () => void, name: string) => void;
}) {
  const db = useDb();
  const data = useData();
  const stock = data.stocks[stockId];
  const [name, setName] = useState(() => (stock ? lairPlaceName(stock) : ''));
  const input = useRef<HTMLInputElement>(null);
  useHoldDraft(true, `hexkarte-bau-als-ort-${stockId}`);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const parentId = newPlaceParent(data, area, hex);
  const make = () => {
    const word = name.replace(/\s+/g, ' ').trim();
    if (!word) return;
    const made = lairToPlace(db, stockId, { name: word, parentId });
    if (made) onDone(made.undo, word);
  };
  return (
    <div className="wf-col" style={{ gap: 'var(--s-1)' }}>
      <div className="wf-erk-inspect__row">
        <Field label="Name des Ortes">
          <Input
            ref={input}
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                make();
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                onCancel();
              }
            }}
          />
        </Field>
        <Button size="sm" icon={<Check />} disabled={!name.trim()} onClick={make}>
          Anlegen
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Abbrechen
        </Button>
      </div>
      {parentId && (
        <p className="wf-erk-detail__where">
          Liegt dann in <EntityLink id={parentId} />.
        </p>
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
  onDone: (made: { stockId: string; joined: boolean; undo: () => void }, name: string) => void;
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
        Dein Bestiarium ist noch leer. Schreib oben bei „Was ist hier?“ etwa „3 Wölfe“ – das Wesen
        entsteht dann mit seinem Namen.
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
 * „Wer lebt in <Landschaft/Gebiet>?“ (Entwurf 28. 11., Fall l): Kästchen für alle, die hier
 * eingetragen sind oder hier vorkommen (`dwellerRows`), und „+ Wesen“ – eines aus dem Bestiarium
 * oder ein neues Platzhalter-Wesen nur mit Namen. Geschrieben wird an die Landschaft
 * (`dwellerIds`) bzw. in die Begegnungstabelle des Gebiets. Jeder Schritt mit Rückgängig.
 */
function DwellersCard({ area, hex, change }: { area: Area; hex: Hex; change: Change }) {
  const db = useDb();
  const data = useData();
  const home = dwellerHome(data, hex);
  const rows = useMemo(
    () => (home ? dwellerRows(data, area, hex, home) : []),
    [data, area, hex, home?.type, home?.id],
  );
  if (!home || (hex.exits !== null && isRock(hex))) return null;
  const step = (title: string, undo: () => void, body?: string) => {
    change.step(undo);
    toast({
      slot: 'hexkarte',
      title,
      ...(body ? { body } : {}),
      action: { label: 'Rückgängig', run: undo },
    });
  };
  const where = home.type === 'landscape' ? 'an der Landschaft' : 'in der Begegnungstabelle des Gebiets';
  return (
    <div className="wf-erk-lairs">
      <h5 className="wf-caps wf-erk-lairs__title">Wer lebt in {home.name}?</h5>
      {rows.length === 0 && (
        <p className="wf-erk-detail__where">
          Noch niemand eingetragen. Schreib ein Wesen dazu – es steht dann {where}
          {home.type === 'landscape' ? ', und „Beleben“ schlägt seine Baue vor' : ''}.
        </p>
      )}
      {rows.map((row) => (
        <div key={row.id} className="wf-row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {row.fixed ? (
            <span
              className="wf-erk-dweller--fixed"
              title="Das Tier nennt die Landschaft selbst als Lebensraum – ändern auf seiner Seite"
            >
              <Check aria-hidden /> {row.name}
            </span>
          ) : (
            <Checkbox
              checked={row.checked}
              onChange={(on) => {
                const undo = setDweller(db, home, row.id, on);
                if (undo)
                  step(
                    on ? `${row.name} lebt in ${home.name}` : `${row.name} nicht mehr in ${home.name}`,
                    undo,
                  );
              }}
            >
              {row.name}
            </Checkbox>
          )}
          {(row.note || row.noStats) && (
            <span className="wf-mute">
              {[row.note, row.noStats ? NO_STATS_LABEL : ''].filter(Boolean).join(' · ')}
            </span>
          )}
        </div>
      ))}
      <NewLine
        label={`Wer lebt in ${home.name}: Wesen dazuschreiben`}
        placeholder="+ Wesen – Name aus dem Bestiarium oder neu"
        onAdd={(text) => {
          const made = addDwellerByName(db, home, text);
          if (!made) {
            toast({ slot: 'hexkarte', title: `${text.trim()} ist schon dabei` });
            return;
          }
          step(
            `${made.name} lebt in ${home.name}`,
            made.undo,
            made.created
              ? `Neu im Bestiarium, nur mit Namen – ${NO_STATS_LABEL.toLowerCase()}.`
              : undefined,
          );
        }}
      />
    </div>
  );
}

/**
 * „Begegnungen in <Gebiet>“: die Begegnungstabelle des Gebiets des Feldes als kleine Tabelle – Was,
 * Häufigkeit, oben auch Wann (`regionRows`/`saveRegionRows`, wie auf der Seite des Gebiets). Ohne
 * Tabelle: „Begegnungen anlegen“. Jeder Schritt mit Rückgängig.
 */
function RegionEncounters({ hex, change }: { hex: Hex; change: Change }) {
  const db = useDb();
  const data = useData();
  const region = hex.regionId ? data.entities[hex.regionId] : undefined;
  const [opened, setOpened] = useState(false);
  if (region?.kind !== 'place') return null;
  const table = regionTable(data, region.id, 'encounter');
  const rows = regionRows(table);
  const dc = table?.dc ?? null;
  const below = hex.exits !== null || hex.terrain === 'underdark';
  const save = (next: RegionRow[], title: string) => {
    const undo = saveRegionRows(db, region.id, 'encounter', next, dc);
    change.step(undo);
    toast({ slot: 'hexkarte', title, action: { label: 'Rückgängig', run: undo } });
  };
  const edit = (index: number, patch: Partial<RegionRow>) =>
    save(
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
      'Begegnung geändert',
    );
  const label = `Begegnungen in ${region.name}`;
  if (!table && !opened)
    return (
      <div className="wf-erk-lairs">
        <h5 className="wf-caps wf-erk-lairs__title">{label}</h5>
        <p className="wf-erk-detail__where">
          {tablesAt(data, region.id, 'encounter').length
            ? 'Noch keine eigene Tabelle – bisher gilt die eines Ortes darüber.'
            : 'Noch keine Begegnungstabelle.'}
        </p>
        <span className="wf-row">
          <Button size="sm" variant="ghost" icon={<Plus />} onClick={() => setOpened(true)}>
            Begegnungen anlegen
          </Button>
        </span>
      </div>
    );
  return (
    <div className="wf-erk-lairs">
      <h5 className="wf-caps wf-erk-lairs__title">{label}</h5>
      {rows.map((row, index) => {
        const creature = row.creatureId ? data.creatures[row.creatureId] : undefined;
        return (
          <div key={index} className="wf-erk-encrow">
            <Written
              wrap
              value={row.text}
              label={`${label}, Zeile ${index + 1}`}
              onSave={(text) => {
                if (text.trim() && text.trim() !== row.text) edit(index, { text: text.trim() });
              }}
            />
            <FrequencySelect
              weight={row.weight}
              label={`${label}, Zeile ${index + 1}: Häufigkeit`}
              onChange={(weight) => edit(index, { weight })}
            />
            {!below && (
              <Select
                value={row.when ?? ''}
                aria-label={`${label}, Zeile ${index + 1}: wann`}
                onChange={(event) =>
                  edit(index, { when: (event.target.value || null) as When | null })
                }
              >
                <option value="">{WHEN_LABEL.always}</option>
                <option value="day">{WHEN_LABEL.day}</option>
                <option value="night">{WHEN_LABEL.night}</option>
              </Select>
            )}
            <button
              type="button"
              className="wf-dismiss"
              title="Zeile entfernen"
              aria-label={`${label}, Zeile ${index + 1} entfernen`}
              onClick={() => save(rows.filter((_, i) => i !== index), 'Zeile entfernt')}
            >
              <X aria-hidden />
            </button>
            {creature && (
              <span className="wf-mute wf-erk-encrow__from">
                aus dem Bestiarium
                {!hasStatBlock(data.creatures, creature.id) ? ` · ${NO_STATS_LABEL}` : ''}
              </span>
            )}
          </div>
        );
      })}
      <NewLine
        label={`${label}: neue Zeile`}
        placeholder="Was hier unterwegs ist – ein Wesen aus dem Bestiarium oder ein paar Worte …"
        onAdd={(text) =>
          save(
            [...rows, { text: text.trim(), creatureId: null, weight: 2, when: null }],
            table ? 'Zeile dazugeschrieben' : 'Begegnungen angelegt',
          )
        }
      />
    </div>
  );
}

/**
 * „Beleben“: welche Landschaften gemalt sind, wer in ihnen lebt – und ein Knopf, der ihre Baue
 * setzt. Fehlt etwas, sagt ein Satz, woran es liegt (keine Landschaft gemalt, niemand lebt dort).
 */
function Populate({ area, editor }: { area: Area; editor: HexEditor }) {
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
          – dann schlägt „Beleben“ die Baue derer vor, die dort leben.
        </p>
      ) : !dwellers.length ? (
        <p className="wf-erk-detail__where">
          In {painted.map((land) => `„${land.name}“`).join(', ')} lebt noch niemand mit Werten im
          Bestiarium. Öffne ein Feld der Landschaft und kreuz an, wer dort lebt.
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
              ? `Schlägt ${plan.length} ${plan.length === 1 ? 'Bau' : 'Baue'} vor – so viele, wie ihre Reviere Platz haben; sie gelten erst, wenn du sie annimmst`
              : 'Alle Reviere sind besetzt'
          }
          onClick={() => {
            const done = populateArea(db, area.id);
            // Ein Schritt im Verlauf: Strg+Z nimmt die vorgeschlagenen Baue zusammen zurück.
            if (done?.added) editor.recordAction(done.undo);
            if (done)
              toast({
                slot: 'hexkarte',
                title: done.added
                  ? `${done.added} ${done.added === 1 ? 'Bau' : 'Baue'} vorgeschlagen`
                  : 'Nichts mehr vorzuschlagen',
                body: done.added
                  ? 'Gestrichelt an ihren Feldern – sie gelten erst, wenn du sie annimmst („Alle annehmen“ oder am Feld).'
                  : 'Alle Reviere sind besetzt.',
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
