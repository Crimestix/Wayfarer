/**
 * Eine Hexkarte zwischen zwei Orten ist das Gelände eines Weges (`path.areaId`): Wer sie anlegt,
 * bekommt den Weg dazu – oder sie hängt sich an den Weg, den es schon gibt. Die Karte kennt danach
 * ihren Weg (`areaWay`), und wer sie löscht, löst ihn wieder (`unlinkAreaWays`).
 */
import type { CampaignDb } from '../../data/db';
import { partyTravel } from '../../domain/mounts';
import { createPath, type Area, type CampaignData, type TravelPath } from '../../domain/schema';
import { waysFrom } from '../../domain/ways';

/** Was mit dem Weg zwischen Start und Ziel einer Karte geschehen soll. */
export type WayLinkPlan =
  /** Ein Weg hängt schon an dieser Karte. */
  | { kind: 'own'; path: TravelPath }
  /** Ein Weg ohne Hexkarte – er bekommt diese. */
  | { kind: 'link'; path: TravelPath }
  /** Der Weg hat schon eine andere Hexkarte – er bleibt, wie er ist (nur ein Hinweis). */
  | { kind: 'taken'; path: TravelPath; otherId: string }
  /** Es gibt keinen Weg – er entsteht mit der Länge der Karte. */
  | { kind: 'create'; fromId: string; toId: string; km: number | null };

const isPlace = (data: Pick<CampaignData, 'entities'>, id: string | null): id is string =>
  !!id && data.entities[id]?.kind === 'place';

/** Die Wege zwischen zwei Orten, in beiden Richtungen – nach Kennung geordnet (fest). */
function waysBetween(data: Pick<CampaignData, 'paths'>, a: string, b: string): TravelPath[] {
  return Object.values(data.paths)
    .filter(
      (path) => (path.fromId === a && path.toId === b) || (path.fromId === b && path.toId === a),
    )
    .sort((x, y) => x.id.localeCompare(y.id));
}

/**
 * Was eine Karte mit Start und Ziel am Weg dazwischen tut – null ohne zwei Orte. Ein Weg, der auf
 * eine gelöschte Karte zeigt, zählt als frei. Vorrang: schon verbunden, frei, vergeben.
 */
export function wayLinkPlan(
  data: Pick<CampaignData, 'entities' | 'paths' | 'areas'>,
  area: Pick<Area, 'id' | 'fromId' | 'toId' | 'distanceKm'>,
): WayLinkPlan | null {
  const { fromId, toId } = area;
  if (!isPlace(data, fromId) || !isPlace(data, toId) || fromId === toId) return null;
  const ways = waysBetween(data, fromId, toId);
  const own = ways.find((path) => path.areaId === area.id);
  if (own) return { kind: 'own', path: own };
  const free = ways.find((path) => !path.areaId || !data.areas[path.areaId]);
  if (free) return { kind: 'link', path: free };
  const taken = ways[0];
  if (taken?.areaId) return { kind: 'taken', path: taken, otherId: taken.areaId };
  return { kind: 'create', fromId, toId, km: area.distanceKm };
}

export interface WayLinked {
  plan: WayLinkPlan;
  /** Der Weg der Karte – null, wenn er schon einer anderen Karte gehört. */
  path: TravelPath | null;
  /** Ein ruhiger Satz für die Meldung; leer, wenn nichts zu sagen ist. */
  note: string;
  undo: () => void;
}

/**
 * Verbindet eine Karte mit dem Weg zwischen ihrem Start und Ziel (`wayLinkPlan`): setzt
 * `path.areaId` an einem freien Weg oder legt den Weg mit der Länge der Karte an. Ein Weg mit
 * einer anderen Karte bleibt unberührt. null ohne zwei Orte.
 */
export function linkAreaToWay(db: CampaignDb, areaId: string): WayLinked | null {
  const data = db.getSnapshot();
  const area = data.areas[areaId];
  if (!area) return null;
  const plan = wayLinkPlan(data, area);
  if (!plan) return null;
  const names = (path: { fromId: string; toId: string }) =>
    `${data.entities[path.fromId]?.name ?? '?'} – ${data.entities[path.toId]?.name ?? '?'}`;
  if (plan.kind === 'own') return { plan, path: plan.path, note: '', undo: () => {} };
  if (plan.kind === 'taken') {
    const other = data.areas[plan.otherId]?.name ?? 'einer anderen Karte';
    return {
      plan,
      path: null,
      note: `Der Weg ${names(plan.path)} hat schon eine Hexkarte („${other}“) – er bleibt bei ihr.`,
      undo: () => {},
    };
  }
  if (plan.kind === 'link') {
    const before = plan.path.areaId;
    const distanceKm =
      plan.path.distanceKm ?? (area.distanceKm ? Math.round(area.distanceKm) : null);
    const path = db.patch('paths', plan.path.id, { areaId, distanceKm }) ?? plan.path;
    return {
      plan,
      path,
      note: `Sie ist jetzt das Gelände des Weges ${names(path)}.`,
      undo: () => {
        const now = db.getSnapshot().paths[path.id];
        if (now?.areaId === areaId)
          db.patch('paths', path.id, { areaId: before, distanceKm: plan.path.distanceKm });
      },
    };
  }
  const path = db.put(
    'paths',
    createPath({
      fromId: plan.fromId,
      toId: plan.toId,
      distanceKm: plan.km ? Math.round(plan.km) : null,
      areaId,
    }),
  );
  return {
    plan,
    path,
    note: `Dazu ist der Weg ${names(path)} entstanden.`,
    undo: () => {
      if (db.getSnapshot().paths[path.id]) db.remove('paths', path.id);
    },
  };
}

/** Legt eine fertig erzeugte Karte an und verbindet sie mit ihrem Weg – ein Schritt, ein Rückgängig. */
export function addAreaWithWay(
  db: CampaignDb,
  area: Area,
): { area: Area; way: WayLinked | null; undo: () => void } {
  return db.batch(() => {
    const put = db.put('areas', area);
    const way = linkAreaToWay(db, put.id);
    return {
      area: put,
      way,
      undo: () =>
        db.batch(() => {
          way?.undo();
          if (db.getSnapshot().areas[put.id]) db.remove('areas', put.id);
        }),
    };
  });
}

/** Die Wege, deren Gelände diese Karte ist – nach Kennung geordnet. */
export function waysOfArea(data: Pick<CampaignData, 'paths'>, areaId: string): TravelPath[] {
  return Object.values(data.paths)
    .filter((path) => path.areaId === areaId)
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Löst die Wege von einer Karte, die gelöscht wird (`path.areaId` wird leer). `undo` hängt sie
 * wieder an – nur, wo noch nichts anderes eingetragen wurde.
 */
export function unlinkAreaWays(db: CampaignDb, areaId: string): () => void {
  const ways = waysOfArea(db.getSnapshot(), areaId);
  if (ways.length)
    db.batch(() => ways.forEach((path) => db.patch('paths', path.id, { areaId: null })));
  return () =>
    db.batch(() => {
      for (const path of ways) {
        const now = db.getSnapshot().paths[path.id];
        if (now && !now.areaId) db.patch('paths', path.id, { areaId });
      }
    });
}

/** Der Weg einer Karte für ihren Kopf: „Eichenfurt – Dornwacht“, Dauer im Tempo der Gruppe. */
export interface AreaWayView {
  path: TravelPath;
  label: string;
  /**
   * Dauer in Minuten über die gewöhnlichen Wege-Funktionen – ohne feste Dauer Feld für Feld über
   * diese Karte (`trailMinutes`), wie am Spieltisch und beim Antreten der Reise; null = unbekannt.
   */
  minutes: number | null;
}

export function areaWay(data: CampaignData, areaId: string): AreaWayView | null {
  const path = waysOfArea(data, areaId)[0];
  if (!path) return null;
  const way = waysFrom(data, path.fromId, partyTravel(data)).find((w) => w.path.id === path.id);
  const name = (id: string) => data.entities[id]?.name ?? '?';
  return {
    path,
    label: path.name.trim() || `${name(path.fromId)} – ${name(path.toId)}`,
    minutes: way?.minutes ?? null,
  };
}
