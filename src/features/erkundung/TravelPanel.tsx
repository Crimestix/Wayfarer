/**
 * Reise auf der Hexkarte: wo die Gruppe steht, wie weit sie heute gekommen ist, wie das Wetter
 * ist, und der eine Handgriff „weiter Richtung Ziel“. Nach jedem Schritt steht hier, was er
 * gebracht hat – Entdecktes, Vorbereitetes, Würfe auf Tabellen, eingetretene Termine.
 */
import { kindLabelOf } from '../../domain/hexKinds';
import { useMemo, useState } from 'react';
import { Footprints, Flag, MapPin, Swords, TriangleAlert, Undo2 } from 'lucide-react';
import { useData, useDb } from '../../data/hooks';
import { entityName } from '../../domain/derive';
import { marchRule, marchedMinutes } from '../../domain/march';
import { senseLine } from '../../domain/senses';
import { sightingLine } from '../../domain/afar';
import { sameHex } from '../../domain/hex';
import { NO_STATS_LABEL } from '../../domain/creature';
import { figureOwners, isLedFigure } from '../../domain/partyMap';
import { PACES, type Area, type CampaignData, type Hex, type Pace } from '../../domain/schema';
import { PACE_LABEL, TERRAIN_LABEL } from '../../domain/terrain';
import { formatClock, formatDuration } from '../../domain/time/calendar';
import { describeWeather, temperatureLabel } from '../../domain/weather';
import { weatherAt } from '../../domain/weatherZone';
import { openMoveParty } from '../../shell/commands';
import { Button, Panel, Select, toast } from '../../ui';
import { TravelBy } from '../fortbewegung/TravelBy';
import { WeatherIcon } from '../wetter/WeatherChip';
import { useLocation } from 'wouter';
import {
  encounterFromHex,
  journeyOnMap,
  meetingsToField,
  placeParty,
  setLost,
  setTravelPace,
  timeGoesBack,
  type TravelResult,
} from './actions';
import { HEADING_LABEL, hexNavigation } from '../../domain/journey';
import { hazardLine } from '../../domain/travelRules';
import {
  TRAVEL_HOURS,
  effectivePace,
  forcedMarch,
  hexOfPlace,
  pathMinutes,
  replacedFigureText,
  stepMinutesTo,
  type Route,
} from './travel';
import { StartFightButton } from '../kampf/useStartFight';

/** Wie ein Feld in einem Satz heißt: der Ort, die Besonderheit, sonst die Art des Geländes. */
function spotName(data: CampaignData, hex: Hex | undefined): string {
  if (!hex) return 'das Feld davor';
  if (hex.placeId) return entityName(data, hex.placeId);
  return hex.feature || (hex.terrain ? kindLabelOf(hex) : 'offenes Gelände');
}

function LastStep({ area, last, onUndo }: { area: Area; last: TravelResult; onUndo: () => void }) {
  const db = useDb();
  const data = useData();
  const [, navigate] = useLocation();
  const { step, time } = last;
  // Begegnungen, die aus diesem Schritt angelegt wurden (je Tabelle) – dann steht dort „öffnen“.
  const [made, setMade] = useState<Record<string, string>>({});
  // Seither ist Zeit vergangen (Weltleiste, Rast …): Zurücknehmen stellt dann nur die Gruppe zurück.
  const keepsTime = !timeGoesBack(data, time);
  const undo = () => {
    const current = db.getSnapshot();
    const timeBack = timeGoesBack(current, time);
    const map = current.areas[area.id];
    const there = step.area.party!;
    const partyBack = !!map?.party && sameHex(map.party, there);
    const before = there.trail[there.trail.length - 1];
    const name = spotName(current, before && map?.hexes.find((hex) => sameHex(hex, before)));
    onUndo();
    toast({
      slot: 'hexkarte',
      title: 'Schritt zurückgenommen',
      body: [
        partyBack
          ? `Die Gruppe steht wieder auf dem Feld davor: ${name}.`
          : 'Die Gruppe steht inzwischen woanders und bleibt dort.',
        timeBack
          ? `Die Weltzeit ist um ${formatDuration(step.minutes)} zurückgestellt.`
          : 'Die Weltzeit bleibt, weil seither schon Zeit vergangen ist.',
      ].join(' '),
    });
  };
  const hex = step.target;
  const terrain = hex.terrain ? kindLabelOf(hex) : 'offenes Gelände';
  const lines: { key: string; alert?: boolean; text: string }[] = [];
  if (hex.hazard) lines.push({ key: 'hazard', alert: true, text: hazardLine(hex.hazard) });
  if (hex.prepared)
    lines.push({ key: 'prepared', alert: true, text: `Was hier wartet: ${hex.prepared}` });
  if (hex.feature) lines.push({ key: 'feature', text: `Besonderheit: ${hex.feature}` });
  if (hex.note) lines.push({ key: 'note', text: `Notiz: ${hex.note}` });
  for (const encounter of step.encounters)
    lines.push({
      key: `table-${encounter.table.id}`,
      alert: true,
      text: `${encounter.table.name}: ${encounter.text}${encounter.check !== null ? ` (Prüfung ${encounter.check})` : ''}`,
    });
  for (const occurred of time.occurred)
    lines.push({
      key: `event-${occurred.event.id}-${occurred.at}`,
      text: `Eingetreten: ${occurred.event.title}`,
    });
  for (const timer of time.expired)
    lines.push({ key: `timer-${timer.id}`, text: `Abgelaufen: ${timer.label}` });
  if (step.march) lines.push({ key: 'march', alert: true, text: marchRule(step.march) });
  if (step.veered)
    lines.push({
      key: 'veered',
      alert: true,
      text: `Verirrt: Statt nach ${HEADING_LABEL[step.veered.wanted]} ging es nach ${HEADING_LABEL[step.veered.went]}.`,
    });
  // Witterung: was die Gruppe von den Feldern ringsum bemerkt.
  for (const sense of step.senses)
    lines.push({ key: `sense-${sense.dir}`, text: senseLine(sense) });
  // Was zum ersten Mal in der Ferne auftaucht.
  for (const sight of step.sighted)
    lines.push({
      key: `far-${sight.hex.q},${sight.hex.r}`,
      alert: true,
      text: `In Sicht – ${sightingLine(sight)}`,
    });
  // Nur ein Wesen mit Werten wird gleich eine Begegnung; einem Platzhalter-Wesen fehlen sie noch.
  const meetings = meetingsToField(data.creatures, step.encounters);
  for (const found of meetings.noStats)
    lines.push({
      key: `nostats-${found.table.id}`,
      text: `${data.creatures[found.creatureId!]!.name}: ${NO_STATS_LABEL} – mit Werten im Bestiarium lässt sich daraus eine Begegnung anlegen.`,
    });

  return (
    <div className="wf-erk-last" role="status">
      <div className="wf-erk-last__head">
        <span>
          <strong>{formatDuration(step.minutes)}</strong> durch {terrain}
          {step.slowed && ` – das Gelände lässt nur „${PACE_LABEL[step.pace]}“ zu`}
        </span>
        <Button
          size="sm"
          variant="ghost"
          icon={<Undo2 />}
          onClick={undo}
          title={
            keepsTime
              ? 'Stellt die Gruppe auf das Feld davor; die Weltzeit bleibt, weil seither Zeit vergangen ist'
              : 'Stellt die Gruppe auf das Feld davor und die Weltzeit um die Reisezeit zurück'
          }
        >
          Schritt zurücknehmen
        </Button>
      </div>
      {keepsTime && (
        <div className="wf-erk-last__line">
          Seither ist Zeit vergangen: Zurücknehmen stellt nur die Gruppe zurück, die Weltzeit
          bleibt.
        </div>
      )}
      {step.revealed > 0 && (
        <div className="wf-erk-last__line">
          {step.revealed === 1 ? 'Ein Feld' : `${step.revealed} Felder`} neu entdeckt.
        </div>
      )}
      {lines.map((line) => (
        <div key={line.key} className="wf-erk-last__line" data-alert={line.alert || undefined}>
          {line.alert && <TriangleAlert aria-hidden />}
          <span>{line.text}</span>
        </div>
      ))}
      {meetings.ready.map((found) => {
        const id = made[found.table.id];
        const name = data.creatures[found.creatureId!]!.name;
        return id && data.encounters[id] ? (
          <span key={`meet-${found.table.id}`} className="wf-erk-meet">
            <Button
              size="sm"
              className="wf-erk-wrap"
              icon={<Swords />}
              onClick={() => navigate(`/begegnungen/${id}`)}
            >
              Begegnung öffnen: {name}
            </Button>
            <StartFightButton encounterId={id} />
          </span>
        ) : (
          <Button
            key={`meet-${found.table.id}`}
            size="sm"
            className="wf-erk-wrap"
            icon={<Swords />}
            title="Legt die Begegnung mit Anzahl und eigenen Trefferpunkten an – aus einem Bau gezählt, die Verluste zählen dort"
            onClick={() => {
              const done = encounterFromHex(db, area.id, hex, found);
              if (!done) return;
              setMade((before) => ({ ...before, [found.table.id]: done.encounterId }));
              toast({
                slot: 'hexkarte',
                title: 'Begegnung angelegt',
                body: `${name} – mit Anzahl und eigenen Trefferpunkten. Die Zeile steht nur für dich in der Chronik.`,
                action: { label: 'Rückgängig', run: done.undo },
              });
            }}
          >
            Begegnung anlegen: {name}
          </Button>
        );
      })}
      {step.arrivedAt && data.state.placeId === step.arrivedAt && (
        <div className="wf-erk-last__line">
          Angekommen in {entityName(data, step.arrivedAt)} – der Ortswechsel steht in der Chronik.
        </div>
      )}
      {step.arrivedAt && data.state.placeId !== step.arrivedAt && (
        <Button
          size="sm"
          className="wf-erk-wrap"
          icon={<MapPin />}
          onClick={() => openMoveParty({ placeId: step.arrivedAt! })}
        >
          Ankunft: Gruppe nach {entityName(data, step.arrivedAt)} versetzen
        </Button>
      )}
    </div>
  );
}

export function TravelPanel({
  area,
  route,
  last,
  onMove,
  onUndo,
}: {
  area: Area;
  /** Der schnellste Weg zum Ziel der Karte, wenn es einen gibt. */
  route: Route | null;
  /** Der letzte Schritt, solange er sich zurücknehmen lässt. */
  last: TravelResult | null;
  onMove: (coord: { q: number; r: number }) => void;
  onUndo: () => void;
}) {
  const db = useDb();
  const data = useData();
  const [, navigate] = useLocation();
  const now = data.state.now;
  const party = area.party;
  // Läuft am Spieltisch eine Reise über diese Karte, steht das hier – Schritte bleiben möglich.
  const onJourney = journeyOnMap(data, area.id);
  const start = hexOfPlace(area, area.fromId);
  const goalName = area.toId ? entityName(data, area.toId) : null;
  // Das Wetter der Gegend: gelesen am Start der Karte, sonst am Ziel.
  const weather = useMemo(
    () => weatherAt(data, area.fromId ?? area.toId, now),
    [data, area.fromId, area.toId, now],
  );

  if (!party) {
    // Unter der Erde stellt man die Gruppe in einen Gang oder eine Höhle – Fels nimmt sie nicht.
    const caves = area.hexes.some((hex) => hex.exits !== null);
    const where = caves ? 'einen Gang oder eine Höhle der Karte' : 'ein Feld der Karte';
    return (
      <Panel title="Reise">
        <div className="wf-col" style={{ gap: 'var(--s-3)' }}>
          <p className="wf-erk-detail__where">
            Die Gruppe steht noch nicht auf dieser Karte. Stell sie auf – dann zieht sie Feld für
            Feld, und die Weltzeit läuft mit.
          </p>
          {start && (
            <Button
              variant="primary"
              icon={<Footprints />}
              onClick={() => placeParty(db, area.id, start)}
            >
              Am Start aufstellen{area.fromId ? `: ${entityName(data, area.fromId)}` : ''}
            </Button>
          )}
          <p className="wf-erk-detail__where">
            {start
              ? `Oder klick auf ${where} und wähle darunter „Gruppe hier aufstellen“.`
              : `Klick dazu auf ${where} und wähle darunter „Gruppe hier aufstellen“.`}
          </p>
        </div>
      </Panel>
    );
  }

  // Getrennte Wege: Die Figur gehört einer anderen Teilgruppe – sie steht leise da.
  if (!isLedFigure(data, area)) {
    const owners = figureOwners(data, area).map((id) => entityName(data, id));
    return (
      <Panel
        title="Reise"
        actions={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              const placed = placeParty(db, area.id, null);
              if (placed)
                toast({
                  slot: 'hexkarte',
                  title: 'Von der Karte genommen',
                  body: replacedFigureText(owners),
                  action: { label: 'Rückgängig', run: placed.undo },
                });
            }}
            title="Die andere Teilgruppe ist nicht mehr auf dieser Karte unterwegs – ihre Schritte hier zählen dann nicht mehr"
          >
            Von der Karte nehmen
          </Button>
        }
      >
        <p className="wf-erk-detail__where">
          Hier steht die Figur einer anderen Teilgruppe
          {owners.length ? ` (${owners.join(', ')})` : ''}. Schalte am Spieltisch auf sie um, dann
          zieht sie weiter. „Gruppe hierher setzen“ an einem Feld stellt stattdessen die geleitete
          Teilgruppe auf – die Figur der anderen geht dabei mit ihren Schritten von der Karte (mit
          Rückgängig).
        </p>
      </Panel>
    );
  }

  const here = area.hexes.find((hex) => sameHex(hex, party));
  // Unter der Erde gibt es keinen Himmel – auch auf einer Karte ohne Ort, an dem das Wetter hängt.
  const underground = !!here && (here.exits !== null || here.terrain === 'underdark');
  const today = marchedMinutes(data, now);
  const march = forcedMarch(today);
  const left = TRAVEL_HOURS * 60 - today;
  const next = route?.steps[0];
  // Die Dauer des nächsten Schritts genau so, wie er sie verbraucht (Straße, Gegend, Durchgang).
  const nextMinutes = next ? stepMinutesTo(data, area, next) : null;
  // Die Reisezeit über den gezeigten Weg, Schritt für Schritt so gerechnet wie beim Ziehen.
  const routeMinutes = route ? (pathMinutes(data, area, route.steps) ?? route.minutes) : 0;
  // Reicht die Zeit bis zur Grenze noch, steht die Ankunftszeit da; sonst, wie viele Reisetage es werden.
  const arrival = !route
    ? ''
    : routeMinutes <= Math.max(0, left)
      ? ` · Ankunft gegen ${formatClock(now + routeMinutes)}`
      : routeMinutes <= TRAVEL_HOURS * 60
        ? ' · ohne Nachtruhe nur noch als Gewaltmarsch'
        : ` · ${Math.ceil(routeMinutes / (TRAVEL_HOURS * 60))} Reisetage zu acht Stunden`;
  const limited = here?.terrain && effectivePace(here.terrain, party.pace) !== party.pace;

  return (
    <Panel
      title="Reise"
      actions={
        <Button
          size="sm"
          variant="ghost"
          onClick={() => placeParty(db, area.id, null)}
          title="Die Gruppe ist nicht mehr auf dieser Karte unterwegs"
        >
          Von der Karte nehmen
        </Button>
      }
    >
      <div className="wf-col" style={{ gap: 'var(--s-3)' }}>
        <div className="wf-erk-travel__where">
          <Footprints aria-hidden />
          <span>
            <strong>
              {here?.placeId
                ? entityName(data, here.placeId)
                : here?.feature || (here?.terrain ? TERRAIN_LABEL[here.terrain] : 'Unterwegs')}
            </strong>
            {here?.terrain && (here.placeId || here.feature) && ` · ${TERRAIN_LABEL[here.terrain]}`}
          </span>
        </div>

        {onJourney && (
          <div className="wf-erk-travel__journey" role="note">
            <span>
              Die Gruppe ist am Spieltisch auf der Reise
              {onJourney.toId ? ` nach ${entityName(data, onJourney.toId)}` : ''}. Schritte hier
              gehen trotzdem: Auf dem Weg der Reise geht sie von dem Feld aus weiter. Abseits davon
              bleibt die Reise, wo sie war – „Weiter“ stellt die Figur dann wieder auf ihren Weg.
            </span>
            <Button size="sm" variant="ghost" icon={<Flag />} onClick={() => navigate('/')}>
              Zum Spieltisch
            </Button>
          </div>
        )}

        <div className="wf-erk-travel__grid">
          <span className="wf-erk-travel__label">Tempo</span>
          <Select
            value={party.pace}
            aria-label="Reisetempo"
            onChange={(e) => setTravelPace(db, area.id, e.target.value as Pace)}
          >
            {PACES.map((pace) => (
              <option key={pace} value={pace}>
                {PACE_LABEL[pace]}
              </option>
            ))}
          </Select>

          {Object.keys(data.mounts).length > 0 && (
            <>
              <span className="wf-erk-travel__label">Womit</span>
              <TravelBy />
            </>
          )}

          <span className="wf-erk-travel__label">Seit der Rast</span>
          <span data-alert={march ? true : undefined}>
            {today === 0 ? 'noch nicht gereist' : `${formatDuration(today)} gereist`}
            {march
              ? ' – Gewaltmarsch'
              : today > 0 && ` · noch ${formatDuration(left)} bis zur Grenze von acht Stunden`}
          </span>

          <span className="wf-erk-travel__label">Wetter</span>
          {underground && !weather.today.sheltered ? (
            <span>Unter der Erde – kein Wetter</span>
          ) : (
            <span
              className="wf-erk-travel__weather"
              data-alert={weather.effects.length ? true : undefined}
              title={weather.effects.map((effect) => `${effect.title}: ${effect.rule}`).join('\n')}
            >
              <WeatherIcon weather={weather.now} />
              {weather.today.sheltered
                ? `Unter der Erde · ${temperatureLabel(weather.now.temperature)}`
                : `${temperatureLabel(weather.now.temperature)} · ${describeWeather(weather.now)}`}
            </span>
          )}

          {goalName && (
            <>
              <span className="wf-erk-travel__label">Ziel</span>
              <span>
                {!route
                  ? `Zu ${goalName} führt von hier kein Weg über Land.`
                  : route.steps.length === 0
                    ? `Die Gruppe ist am Ziel: ${goalName}.`
                    : `${route.steps.length === 1 ? 'Noch ein Feld' : `Noch ${route.steps.length} Felder`} bis ${goalName} · ${formatDuration(routeMinutes)} Reisezeit${arrival}`}
              </span>
            </>
          )}
        </div>

        {here && <Orientation area={area} hex={here} />}
        {limited && (
          <p className="wf-erk-detail__where">
            Hier lässt das Gelände höchstens „
            {PACE_LABEL[effectivePace(here!.terrain, party.pace)!]}“ zu.
          </p>
        )}
        {march && <p className="wf-erk-travel__march">{marchRule(march)}</p>}

        {next && goalName && (
          <Button
            variant="primary"
            icon={<Flag />}
            onClick={() => onMove(next)}
            title={`Ein Feld weiter auf dem schnellsten Weg nach ${goalName}`}
          >
            Weiterziehen{nextMinutes !== null && ` · ${formatDuration(nextMinutes)}`}
          </Button>
        )}
        {route?.steps.length === 0 && area.toId && data.state.placeId !== area.toId && (
          <Button
            variant="primary"
            className="wf-erk-wrap"
            icon={<MapPin />}
            onClick={() => openMoveParty({ placeId: area.toId! })}
          >
            Gruppe nach {goalName} versetzen
          </Button>
        )}

        {last && (
          <LastStep
            key={`${last.time.from}-${last.time.to}`}
            area={area}
            last={last}
            onUndo={onUndo}
          />
        )}
      </div>
    </Panel>
  );
}

/**
 * Orientierung auf dem Feld der Gruppe: ob sie sich hier zurechtfinden muss (SG der Gegend, sonst
 * Vorschlag nach Gelände) – und nach der Probe „Verirrt“ oder „Zurechtgefunden“. Verirrt weicht
 * jeder Schritt eine Seite ab, bis die Gruppe sich zurechtfindet.
 */
function Orientation({ area, hex }: { area: Area; hex: Hex }) {
  const db = useDb();
  const data = useData();
  const nav = hexNavigation(data, hex);
  const lost = !!area.party?.lost;
  if (!nav && !lost) return null;
  const toggle = (next: boolean) => {
    const undo = setLost(db, area.id, next);
    if (undo)
      toast({
        slot: 'hexkarte',
        title: next ? 'Verirrt' : 'Zurechtgefunden',
        body: next
          ? 'Jeder Schritt weicht jetzt eine Seite ab – bis die Gruppe sich zurechtfindet.'
          : 'Die Schritte gehen wieder dorthin, wohin die Gruppe will.',
        action: { label: 'Rückgängig', run: undo },
      });
  };
  return (
    <div className="wf-erk-orient" data-lost={lost || undefined}>
      <span>
        {lost
          ? 'Die Gruppe hat sich verirrt.'
          : `Orientierung: Weisheit (Überlebenskunst) SG ${nav!.dc}${nav!.suggested ? ' (Vorschlag nach Gelände)' : ''}`}
      </span>
      <span className="wf-btn-group" role="group" aria-label="Orientierung">
        <Button size="sm" aria-pressed={!lost} onClick={() => lost && toggle(false)}>
          Zurechtgefunden
        </Button>
        <Button size="sm" aria-pressed={lost} onClick={() => !lost && toggle(true)}>
          Verirrt
        </Button>
      </span>
    </div>
  );
}
