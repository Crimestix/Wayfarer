/**
 * Vision 2.4: Ein Weg mit Hexkarte hat eine Dauer – am Spieltisch (`waysFrom`), im Kopf der Karte
 * (`areaWay`) und beim Antreten der Reise (`withHexes(planJourney(…))`) steht dieselbe.
 */
import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { planJourney } from '../../domain/journey';
import { trailMinutes } from '../../domain/hexTrail';
import { createEntity, createPath, type CampaignData, type Place } from '../../domain/schema';
import { groundCounted, waysFrom } from '../../domain/ways';
import { partyTravel } from '../../domain/mounts';
import { areaLine } from '../erkundung/generate';
import { addHex } from '../erkundung/actions';
import { areaWay } from '../erkundung/wayLink';
import { hexMapForWay, wayWithHexMap, withHexes } from './hexway';

async function world() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  const place = (name: string, more: Partial<Place['place']> = {}) =>
    db.put('entities', createEntity({ kind: 'place', name, place: more })) as Place;
  return { db, data: () => db.getSnapshot(), place };
}

const tableMinutes = (data: CampaignData, fromId: string, pathId: string) =>
  waysFrom(data, fromId, partyTravel(data)).find((way) => way.path.id === pathId)!.minutes;

const journeyMinutes = (data: CampaignData, fromId: string, toId: string) =>
  withHexes(data, planJourney(data, fromId, toId)!).legs[0]!.minutes;

describe('Ein Weg mit Hexkarte hat eine Dauer', () => {
  it('unter der Erde: am Tisch und beim Antreten dieselbe Dauer, in beiden Richtungen', async () => {
    const { db, data, place } = await world();
    const below = place('Unterreich');
    const wide = place('Dunkelweite', { parentId: below.id, ground: 'Kriechgänge', groundSlow: true });
    const grotto = place('Glimmergrotten', { parentId: wide.id });
    const goal = place('Nachtzinne', { parentId: wide.id });
    const path = db.put('paths', createPath({ fromId: grotto.id, toId: goal.id, distanceKm: 60 }));
    db.setState({ placeId: grotto.id });
    hexMapForWay(db, path.id);
    const there = tableMinutes(data(), grotto.id, path.id);
    expect(there).not.toBeNull();
    expect(there).toBe(journeyMinutes(data(), grotto.id, goal.id));
    expect(tableMinutes(data(), goal.id, path.id)).toBe(journeyMinutes(data(), goal.id, grotto.id));
    // Die Hexkarte zählt das Gelände schon – Unterwegs verdoppelt es nicht noch einmal.
    expect(groundCounted(data(), data().paths[path.id]!)).toBe(true);
  });

  it('oben: gleich, auch nachdem Felder angefügt und bemalt wurden; die Länge ist nur Ansicht', async () => {
    const { db, data, place } = await world();
    const a = place('Eichenfurt');
    const b = place('Dornwacht');
    db.setState({ placeId: a.id });
    const path = wayWithHexMap(db, a.id, b.id, 60)!;
    const areaId = path.areaId!;
    const before = tableMinutes(data(), a.id, path.id);
    expect(before).not.toBeNull();
    expect(before).toBe(journeyMinutes(data(), a.id, b.id));
    expect(areaWay(data(), areaId)!.minutes).toBe(before);

    // Ein Feld am Rand angefügt, ein Feld auf der Spur zu Sumpf gemalt.
    const area = data().areas[areaId]!;
    const maxQ = Math.max(...area.hexes.map((hex) => hex.q));
    expect(addHex(db, areaId, { q: maxQ + 1, r: 0 })).toBe(true);
    const line = areaLine(data().areas[areaId]!);
    const middle = line[Math.floor(line.length / 2)]!;
    db.patch('areas', areaId, {
      hexes: data().areas[areaId]!.hexes.map((hex) =>
        hex.q === middle.q && hex.r === middle.r
          ? { ...hex, terrain: 'swamp' as const, kind: null, road: 'none' as const }
          : hex,
      ),
    });
    const after = tableMinutes(data(), a.id, path.id);
    expect(after).toBe(journeyMinutes(data(), a.id, b.id));
    expect(after).toBe(areaWay(data(), areaId)!.minutes);

    // Die eingetragene Länge ändert an der Dauer nichts mehr.
    db.patch('paths', path.id, { distanceKm: 500 });
    expect(tableMinutes(data(), a.id, path.id)).toBe(after);
  });

  it('eine feste Dauer am Weg gilt weiter; ohne Spur bleibt es bei der Länge', async () => {
    const { db, data, place } = await world();
    const a = place('Eichenfurt');
    const b = place('Dornwacht');
    db.setState({ placeId: a.id });
    const path = wayWithHexMap(db, a.id, b.id, 60)!;
    db.patch('paths', path.id, { minutes: 90 });
    expect(waysFrom(data(), a.id).find((w) => w.path.id === path.id)!.path.minutes).toBe(90);
    // Ein Weg, dessen Karte die Orte nicht kennt, hat keine Spur.
    const loose = db.put(
      'paths',
      createPath({ fromId: b.id, toId: a.id, distanceKm: 12, areaId: path.areaId }),
    );
    const area = data().areas[path.areaId!]!;
    db.patch('areas', area.id, { hexes: area.hexes.map((hex) => ({ ...hex, placeId: null })) });
    expect(trailMinutes(data(), loose, 'normal', null)).toBeNull();
    expect(tableMinutes(data(), b.id, loose.id)).toBeGreaterThan(0);
  });
});
