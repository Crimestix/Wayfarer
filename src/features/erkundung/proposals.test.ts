import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../data/db';
import { MemoryStore } from '../../data/store';
import { hexDistance, hexKey } from '../../domain/hex';
import { AreaSchema, createCreature } from '../../domain/schema';
import { lairsOnArea, strandedLairs } from '../../domain/landscape';
import {
  addLairByHand,
  clearStrandedLairs,
  fillArea,
  removeArea,
  rerollArea,
  settleProposals,
} from './actions';
import { elarisCampaign } from '../../data/seed';
import { afarFrom } from '../../domain/afar';
import { isUnderground } from '../../domain/underground';
import { sensesAt } from '../../domain/senses';
import {
  HexSchema,
  RollTableSchema,
  createEntity,
  type CampaignData,
  type Hex,
} from '../../domain/schema';
import { MILE_KM, blankArea, caveArea } from './freeMap';
import { digCave } from './dig';
import { paintOfKind } from '../../domain/hexKinds';
import { prepOverview } from './prep';
import { freeUndergroundPlaces } from './inspect';
import {
  acceptAll,
  acceptPart,
  declineAll,
  declinePart,
  densityOfArea,
  fillBlocker,
  fillPlan,
  hasAnyProposal,
  hasProposal,
  mapProposals,
  nextProposal,
  partLabel,
  proposeFor,
  roleOfHex,
  roleWords,
  rollSlot,
  siteSlot,
  withoutDeclinedParts,
  writeField,
  writeSiteText,
} from './proposals';
import { hasEntryParts } from '../../domain/rollTable';
import { DEFAULT_GENERATOR_TABLES } from './tables';
import { planSearch } from './travel';

const sides = (...dirs: number[]) => dirs.map((dir) => ({ dir }));

const hex = (patch: Record<string, unknown>): Hex =>
  HexSchema.parse({ q: 0, r: 0, terrain: 'underdark', exits: [], ...patch });

const tunnel = hex({ exits: sides(0, 3) });
const deadEnd = hex({ exits: sides(1) });
const junction = hex({ exits: sides(0, 2, 4) });
const cave = hex({ exits: sides(0, 3), kind: 'fungus' });
const rock = hex({ kind: 'solid-rock' });

/** Eine erfundene Welt mit eigenen Würfeltabellen – je Platz ein einziger Eintrag. */
function world(): CampaignData {
  const base = elarisCampaign();
  const table = (id: string, slot: string, text: string) =>
    RollTableSchema.parse({
      id,
      created: '',
      updated: '',
      name: slot,
      kind: 'generator',
      slot,
      die: 2,
      entries: [{ id: `e${id}`, min: 1, max: 2, text }],
    });
  return {
    ...base,
    tables: {
      a: table('a', 'feature:cave', 'Höhlenprobe'),
      b: table('b', 'feature:deadend', 'Sackgassenprobe'),
      c: table('c', 'site:underdark', 'Gangprobe (von fern: ein Klopfen) (verborgen: eine Münze)'),
      d: table('d', 'hidden', 'Verborgene Probe'),
    },
  };
}

const area = { seed: 5 };

describe('Vorschläge am Feld', () => {
  it('nimmt einen Vorschlag an: Text in die gültigen Felder, von Hand, Vorschlag leer', () => {
    const before = hex({
      exits: sides(0, 3),
      proposal: { feature: 'Ein Lager', sign: 'Rauch', afar: '', hidden: '' },
    });
    const after = acceptPart(before, 'site');
    expect(after).toMatchObject({ feature: 'Ein Lager', sign: 'Rauch', manual: true });
    expect(after.proposal).toBeNull();
    const both = acceptAll(
      hex({ proposal: { feature: 'A', sign: '', afar: '', hidden: 'B' }, exits: sides(0) }),
    );
    expect([both.feature, both.hidden, both.proposal]).toEqual(['A', 'B', null]);
  });

  it('verwirft: merkt es in declined und lässt Gültiges unberührt', () => {
    const before = hex({
      exits: sides(0, 3),
      feature: 'Selbst geschrieben',
      sign: 'Tropfen',
      hidden: 'Alt',
      proposal: { feature: '', sign: '', afar: '', hidden: 'Neu' },
    });
    const after = declinePart(before, 'hidden');
    expect(after.declined).toEqual(['hidden']);
    expect([after.feature, after.sign, after.hidden]).toEqual(['Selbst geschrieben', 'Tropfen', 'Alt']);
    expect(after.proposal).toBeNull();
    expect(declineAll(hex({ proposal: { feature: 'x', sign: '', afar: '', hidden: 'y' } })).declined)
      .toEqual(['site', 'hidden']);
  });

  it('würfelt nach fester Regel aus der passenden Tabelle', () => {
    const data = world();
    const one = proposeFor(data, area, tunnel, 'site', 3);
    expect(proposeFor(data, area, tunnel, 'site', 3)).toEqual(one);
    expect(one.proposal).toEqual({
      feature: 'Gangprobe',
      sign: 'Ein Klopfen',
      afar: '',
      hidden: 'Eine Münze',
    });
    expect(proposeFor(data, area, cave, 'site', 1).proposal?.feature).toBe('Höhlenprobe');
    expect(proposeFor(data, area, deadEnd, 'site', 1).proposal?.feature).toBe('Sackgassenprobe');
    expect(proposeFor(data, area, junction, 'site', 1).proposal?.feature).toBe('Gangprobe');
    expect(proposeFor(data, area, tunnel, 'hidden', 1).proposal?.hidden).toBe('Verborgene Probe');
    expect(proposeFor(data, area, rock, 'site', 1)).toBe(rock);
  });

  it('überschreibt keinen gültigen Text – nur „Neu würfeln“ ersetzt ihn', () => {
    const data = world();
    const written = { ...tunnel, feature: 'Von Hand' };
    expect(proposeFor(data, area, written, 'site', 2)).toBe(written);
    const replaced = proposeFor(data, area, written, 'site', 2, { replace: true });
    expect(replaced).toMatchObject({ feature: 'Gangprobe', sign: 'Ein Klopfen', manual: true });
  });

  it('nimmt den Teil aus declined, wenn neu gewürfelt wird', () => {
    const data = world();
    const declined = { ...tunnel, declined: ['site' as const, 'hidden' as const] };
    const next = proposeFor(data, area, declined, 'site', 4);
    expect(next.declined).toEqual(['hidden']);
    // Weggeklicktes Verborgenes kommt nicht über die Fundstelle zurück.
    expect(next.proposal?.hidden).toBe('');
  });

  it('lässt eigenen Text gelten, sobald der Spielleiter schreibt', () => {
    const before = hex({ proposal: { feature: 'Vorschlag', sign: '', afar: '', hidden: 'v' } });
    const after = writeField(before, 'feature', 'Eigenes');
    expect(after.feature).toBe('Eigenes');
    expect(after.proposal).toEqual({ feature: '', sign: '', afar: '', hidden: 'v' });
    expect(after.manual).toBe(true);
  });

  it('erkennt Fels, Sackgasse, Kreuzung, Gang und Höhle', () => {
    expect([tunnel, deadEnd, junction, cave, rock, hex({})].map(roleOfHex)).toEqual([
      'tunnel',
      'deadend',
      'junction',
      'cave',
      'rock',
      'rock',
    ]);
    expect(roleOfHex(hex({ kind: 'cavern' }))).toBe('cave');
    expect(roleWords(junction)).toBe('Kreuzung mit 3 Ausgängen');
    expect(roleWords(hex({ exits: [{ dir: 1 }, { dir: 7 }] }))).toBe('Sackgasse · Schacht hinab');
  });

  it('am Tisch zählt ein Vorschlag nicht: Witterung, Sicht von fern und Durchsuchen sehen nichts', () => {
    const map = caveArea({
      name: 'Probe',
      cols: 14,
      rows: 10,
      hexKm: 6 * MILE_KM,
      density: 'busy',
      seed: 21,
      tables: DEFAULT_GENERATOR_TABLES,
    });
    const offered = map.hexes.filter(hasAnyProposal);
    expect(offered.length).toBeGreaterThan(0);
    expect(map.hexes.every((h) => !h.feature && !h.sign && !h.afar && !h.hidden)).toBe(true);
    const data = elarisCampaign();
    for (const at of map.hexes) {
      for (const sense of sensesAt(data, map, at))
        for (const line of sense.noticed)
          expect(offered.some((h) => h.proposal!.sign && line === h.proposal!.sign)).toBe(false);
      expect(afarFrom(map, at)).toEqual([]);
    }
    const target = offered.find((h) => h.proposal!.hidden) ?? offered[0]!;
    const party = {
      q: target.q,
      r: target.r,
      level: target.level,
      pace: 'normal' as const,
      day: 0,
      minutes: 0,
      trail: [],
      legs: [],
      groupId: null,
    };
    expect(planSearch(data, { ...map, party }, 0)?.found ?? null).toBeNull();
  });
});

describe('Ort hierher', () => {
  it('bietet Orte unter der Erde an, die noch auf keinem Feld stehen – die der Gegend zuerst', () => {
    const base = elarisCampaign();
    const deep = createEntity({ kind: 'place', name: 'Unterreich' });
    const under = (name: string, parentId: string, room = false) =>
      createEntity({ kind: 'place', name, place: { parentId, room } });
    const region = under('Schwarzgrund', deep.id);
    const inRegion = under('Zehrkammer', region.id);
    const aside = under('Aschenhall', deep.id);
    const placed = under('Bleigrund', deep.id);
    const room = under('Brunnenraum', deep.id, true);
    const above = createEntity({ kind: 'place', name: 'Sonnenwiese' });
    const data: CampaignData = {
      ...base,
      entities: {
        ...base.entities,
        ...Object.fromEntries(
          [deep, region, inRegion, aside, placed, room, above].map((e) => [e.id, e]),
        ),
      },
    };
    expect(isUnderground(data, aside.id)).toBe(true);
    expect(isUnderground(data, above.id)).toBe(false);
    const map = {
      hexes: [
        hex({ exits: sides(0), placeId: placed.id }),
        hex({ q: 1, exits: sides(3), regionId: region.id }),
      ],
    };
    const ids = freeUndergroundPlaces(data, map).map((place) => place.id);
    expect(ids[0]).toBe(inRegion.id);
    expect(ids).toContain(aside.id);
    expect(ids).not.toContain(placed.id);
    expect(ids).not.toContain(room.id);
    expect(ids).not.toContain(above.id);
  });
});

// ── Karte füllen ───────────────────────────────────────────────────────────

/** Ein leeres Gangnetz (Dichte „leer“) mit festem Ausgangswert. */
const emptyNet = (seed = 21) =>
  caveArea({
    name: 'Probe',
    cols: 16,
    rows: 12,
    hexKm: 6 * MILE_KM,
    density: 'empty',
    seed,
    tables: DEFAULT_GENERATOR_TABLES,
  });

const shape = (hexes: Hex[]) => hexes.map((h) => JSON.stringify([hexKey(h), h.exits, h.kind]));
const sitesIn = (hexes: Hex[]) =>
  hexes.filter((h) => {
    const role = roleOfHex(h);
    return (role === 'tunnel' || role === 'junction') && (hasProposal(h, 'site') || h.feature);
  });

describe('Karte füllen', () => {
  const data = elarisCampaign();

  it('füllt ein leeres Gangnetz nur mit Vorschlägen – Gestalt bleibt, fest je Anlass', () => {
    const map = emptyNet();
    expect(map.hexes.some(hasAnyProposal)).toBe(false);
    const filled = fillPlan(data, map, 'busy', 7);
    const added = filled.filter(hasAnyProposal);
    expect(added.length).toBeGreaterThan(0);
    expect(shape(filled)).toEqual(shape(map.hexes));
    // Nichts Gültiges entsteht, nur Vorschläge.
    expect(filled.every((h) => !h.feature && !h.sign && !h.hidden && !h.manual)).toBe(true);
    expect(fillPlan(data, map, 'busy', 7)).toEqual(filled);
    expect(fillPlan(data, map, 'empty', 7)).toEqual(map.hexes);
  });

  it('hält Abstand zwischen Fundstellen und legt Verborgenes nie nebeneinander', () => {
    const filled = fillPlan(data, emptyNet(), 'busy', 3);
    const sites = sitesIn(filled);
    for (const a of sites)
      for (const b of sites) if (a !== b) expect(hexDistance(a, b)).toBeGreaterThanOrEqual(3);
    const hidden = filled.filter((h) => hasProposal(h, 'hidden'));
    for (const a of hidden)
      for (const b of hidden) if (a !== b) expect(hexDistance(a, b)).toBeGreaterThan(1);
  });

  it('fasst nichts mit Notiz, Vorbereitetem, Ort, Text oder Weggeklicktem an', () => {
    const map = emptyNet();
    const open = map.hexes.filter((h) => roleOfHex(h) !== 'rock');
    const marks: Partial<Hex>[] = [
      { note: 'Meine Notiz' },
      { prepared: 'Ein Hinterhalt' },
      { placeId: 'ort' },
      { feature: 'Eigener Text', hidden: 'Eigenes Verborgenes' },
      { declined: ['site', 'hidden'] },
    ];
    const touched = new Map<string, Hex>();
    const hexes = map.hexes.map((h) => {
      const index = open.indexOf(h);
      if (index < 0 || index % 3 !== 0) return h;
      const next = { ...h, ...marks[(index / 3) % marks.length] } as Hex;
      touched.set(hexKey(h), next);
      return next;
    });
    const filled = fillPlan(data, { ...map, hexes }, 'busy', 11);
    expect(filled.filter(hasAnyProposal).length).toBeGreaterThan(0);
    for (const h of filled) {
      const before = touched.get(hexKey(h));
      if (before) expect(h).toBe(before);
    }
  });

  it('füllt auch selbst gegrabene Felder einer leeren Felskarte – die Gestalt bleibt', () => {
    let hexes = blankArea({ name: 'Fels', cols: 8, rows: 6, hexKm: 9.66, terrain: 'underdark' })
      .hexes;
    const cells = [0, 1, 2, 3, 4, 5, 6, 7].map((q) => ({ q, r: 2, level: 0 }));
    let from: (typeof cells)[number] | null = null;
    for (const cell of cells) {
      hexes = digCave(hexes, {
        at: cell,
        coords: [cell],
        kind: 'underdark',
        paint: paintOfKind('underdark')!,
        from,
      });
      from = cell;
    }
    expect(hexes.some((h) => h.manual && roleOfHex(h) !== 'rock')).toBe(true);
    const filled = fillPlan(data, { seed: 3, hexes }, 'busy', 4);
    expect(filled.filter(hasAnyProposal).length).toBeGreaterThan(0);
    for (const [i, h] of filled.entries()) {
      expect(h.exits).toEqual(hexes[i]!.exits);
      expect(h.kind).toBe(hexes[i]!.kind);
    }
    // Auch eine Höhle, deren Art von Hand umgestellt wurde, bekommt einen Vorschlag.
    const wide = { ...cave, manual: true };
    expect(hasAnyProposal(fillPlan(data, { seed: 3, hexes: [wide] }, 'busy', 1)[0]!)).toBe(true);
  });

  it('sagt, warum nichts zu füllen war, und schätzt die Dichte', () => {
    const rockOnly = blankArea({ name: 'Fels', cols: 3, rows: 3, hexKm: 9.66, terrain: 'underdark' });
    expect(fillBlocker(rockOnly)).toBe('no-cave');
    expect(fillBlocker(emptyNet())).toBe('all-done');
    expect(densityOfArea({ ...emptyNet(), density: 'busy' })).toBe('busy');
    expect(densityOfArea(emptyNet())).toBe('empty');
    expect(densityOfArea({ hexes: fillPlan(data, emptyNet(), 'busy', 2) })).toBe('busy');
  });

  it('nimmt aus einem frischen Vorschlag, was weggeklickt war', () => {
    const proposal = { feature: 'A', sign: 'B', afar: '', hidden: 'C' };
    expect(withoutDeclinedParts(proposal, ['site'])).toEqual({
      feature: '',
      sign: '',
      afar: '',
      hidden: 'C',
    });
    expect(withoutDeclinedParts(proposal, ['site', 'hidden'])).toBeNull();
    expect(withoutDeclinedParts(proposal, undefined)).toBe(proposal);
  });

  it('nennt den Teil überall gleich: Besonderheit in Höhlen, Fundstelle in Gängen', () => {
    expect(partLabel(cave, 'site')).toBe('Besonderheit');
    expect(partLabel(deadEnd, 'site')).toBe('Besonderheit');
    expect(partLabel(tunnel, 'site')).toBe('Fundstelle');
    expect(partLabel(junction, 'hidden')).toBe('Verborgenes');
    const rows = prepOverview({
      hexes: [
        { ...tunnel, feature: 'Ein Lager' },
        { ...cave, q: 2, feature: 'Pilze' },
      ],
    });
    expect(rows.find((row) => row.key === 'site')?.label).toBe('Fundstellen');
    expect(rows.find((row) => row.key === 'feature')?.coords).toHaveLength(1);
  });

  it('bringt beim zweiten Lauf mit gleicher Dichte kaum etwas, nie doppelt', () => {
    const map = emptyNet();
    const once = fillPlan(data, map, 'sparse', 1);
    const twice = fillPlan(data, { ...map, hexes: once }, 'sparse', 2);
    const first = once.filter(hasAnyProposal).length;
    const more = twice.filter((h, i) => h !== once[i]);
    expect(more.length).toBeLessThanOrEqual(Math.max(1, Math.round(first / 5)));
    // Was schon vorgeschlagen war, bleibt, wie es ist.
    for (const [i, h] of once.entries()) if (hasAnyProposal(h)) expect(twice[i]!.proposal).toEqual(h.proposal);
    // Mehr Dichte bringt mehr.
    expect(fillPlan(data, { ...map, hexes: once }, 'busy', 2).filter(hasAnyProposal).length).toBeGreaterThan(first);
  });
});

describe('Karte füllen auf der Karte', () => {
  async function setup() {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    db.put(
      'creatures',
      createCreature({ name: 'Tunnelkriecher', block: { habitat: 'Höhlen, Unterreich' } }),
    );
    const area = db.put('areas', AreaSchema.parse(emptyNet()));
    return { db, data: () => db.getSnapshot(), area };
  }

  it('füllt Felder und Bewohner in einem Schritt – Rückgängig stellt alles her', async () => {
    const { db, data, area } = await setup();
    const done = fillArea(db, area.id, 'busy', 5)!;
    expect(done.fields).toBeGreaterThan(0);
    expect(done.lairs).toBeGreaterThan(0);
    expect(lairsOnArea(data(), area.id).every((s) => s.proposed)).toBe(true);
    done.undo();
    expect(data().areas[area.id]!.hexes).toEqual(area.hexes);
    expect(lairsOnArea(data(), area.id)).toEqual([]);
  });

  it('nimmt alle Vorschläge an oder verwirft sie – mit Rückgängig', async () => {
    const { db, data, area } = await setup();
    fillArea(db, area.id, 'busy', 5);
    const filled = data().areas[area.id]!.hexes;
    const lairs = lairsOnArea(data(), area.id);
    const accepted = settleProposals(db, area.id, 'accept')!;
    expect(accepted.fields).toBeGreaterThan(0);
    expect(mapProposals(data(), data().areas[area.id]!)).toEqual({ fields: [], lairs: [] });
    expect(lairsOnArea(data(), area.id).every((s) => !s.proposed)).toBe(true);
    accepted.undo();
    expect(data().areas[area.id]!.hexes).toEqual(filled);
    const declined = settleProposals(db, area.id, 'decline')!;
    expect(lairsOnArea(data(), area.id)).toEqual([]);
    const after = data().areas[area.id]!.hexes;
    expect(after.some(hasAnyProposal)).toBe(false);
    for (const stock of lairs)
      expect(after.find((h) => hexKey(h) === hexKey(stock.at!))!.declined).toContain('dweller');
    // Weggeklicktes schlägt „Karte füllen“ nicht wieder vor.
    const again = fillPlan(data(), data().areas[area.id]!, 'busy', 5);
    for (const [i, h] of after.entries())
      if (h.declined?.includes('site')) expect(hasProposal(again[i]!, 'site')).toBe(false);
    declined.undo();
    expect(data().areas[area.id]!.hexes).toEqual(filled);
    expect(lairsOnArea(data(), area.id).map((s) => s.id).sort()).toEqual(lairs.map((s) => s.id).sort());
    expect(settleProposals(db, 'gibt-es-nicht', 'accept')).toBeNull();
  });

  it('Rückgängig nach dem Füllen lässt spätere Arbeit stehen', async () => {
    const { db, data, area } = await setup();
    const done = fillArea(db, area.id, 'busy', 5)!;
    const filled = data().areas[area.id]!.hexes;
    const later = filled.find(hasAnyProposal)!;
    const noted = filled.find((h) => roleOfHex(h) !== 'rock' && !hasAnyProposal(h))!;
    db.patch('areas', area.id, {
      hexes: filled.map((h) =>
        h === later ? acceptAll(h) : h === noted ? { ...h, note: 'Später geschrieben' } : h,
      ),
    });
    done.undo();
    const now = data().areas[area.id]!.hexes;
    // Das später Angenommene und die Notiz bleiben; der Rest ist wie vorher.
    expect(now.find((h) => hexKey(h) === hexKey(later))!.feature || now.find((h) => hexKey(h) === hexKey(later))!.hidden).toBeTruthy();
    expect(now.find((h) => hexKey(h) === hexKey(noted))!.note).toBe('Später geschrieben');
    expect(now.filter(hasAnyProposal)).toEqual([]);
    expect(data().areas[area.id]!.density).toBe('empty');
  });

  it('löscht mit der Karte ihre vorgeschlagenen Baue; angenommene bleiben ohne Lage', async () => {
    const { db, data, area } = await setup();
    fillArea(db, area.id, 'busy', 5);
    const lairs = lairsOnArea(data(), area.id);
    expect(lairs.length).toBeGreaterThan(1);
    const kept = lairs[0]!;
    db.patch('stocks', kept.id, { proposed: false });
    const undo = removeArea(db, area.id)!;
    expect(data().stocks[kept.id]!.at).toBeNull();
    for (const stock of lairs.slice(1)) expect(data().stocks[stock.id]).toBeUndefined();
    undo();
    expect(data().areas[area.id]).toBeDefined();
    expect(lairsOnArea(data(), area.id).map((s) => s.id).sort()).toEqual(
      lairs.map((s) => s.id).sort(),
    );
  });

  it('Neu würfeln: Weggeklicktes bleibt weg, die Dichte bleibt, Baue im Fels verschwinden', async () => {
    const { db, data, area } = await setup();
    fillArea(db, area.id, 'busy', 5);
    const filled = data().areas[area.id]!.hexes;
    // Überall Fundstelle und Verborgenes wegklicken.
    db.patch('areas', area.id, {
      hexes: filled.map((h) =>
        h.exits !== null && roleOfHex(h) !== 'rock' ? declinePart(declinePart(h, 'site'), 'hidden') : h,
      ),
    });
    const lairs = lairsOnArea(data(), area.id);
    const undo = rerollArea(db, area.id)!.undo;
    const after = data().areas[area.id]!;
    expect(after.density).toBe('busy');
    for (const h of after.hexes)
      if (h.declined?.includes('site')) expect(hasProposal(h, 'site')).toBe(false);
    for (const h of after.hexes)
      if (h.declined?.includes('hidden')) expect(hasProposal(h, 'hidden')).toBe(false);
    // Kein vorgeschlagener Bau liegt im Fels oder neben der Karte.
    expect(strandedLairs(data(), after).stale).toEqual([]);
    undo();
    expect(lairsOnArea(data(), area.id).map((s) => s.id).sort()).toEqual(
      lairs.map((s) => s.id).sort(),
    );
  });

  it('Neu würfeln behält Felder anderer Ebenen mit ihren Orten', async () => {
    const { db, data, area } = await setup();
    const top = area.hexes.find((h) => roleOfHex(h) !== 'rock')!;
    const deep = HexSchema.parse({
      q: top.q,
      r: top.r,
      level: 1,
      terrain: 'underdark',
      exits: [],
      placeId: 'tiefer-ort',
      note: 'Unten',
    });
    db.patch('areas', area.id, { hexes: [...area.hexes, deep] });
    rerollArea(db, area.id);
    const kept = data().areas[area.id]!.hexes.find((h) => h.level === 1)!;
    expect(kept.placeId).toBe('tiefer-ort');
    expect(kept.note).toBe('Unten');
  });

  it('zählt Vorschläge ohne Wesen nicht und räumt sie beim Füllen weg', async () => {
    const { db, data, area } = await setup();
    fillArea(db, area.id, 'busy', 5);
    const lairs = lairsOnArea(data(), area.id);
    const creatureId = lairs[0]!.groups[0]!.creatureId;
    db.remove('creatures', creatureId);
    expect(mapProposals(data(), data().areas[area.id]!).lairs).toEqual([]);
    expect(strandedLairs(data(), data().areas[area.id]!).stale).toHaveLength(lairs.length);
    const again = fillArea(db, area.id, 'busy', 6)!;
    expect(again.cleared).toBe(lairs.length);
    expect(lairsOnArea(data(), area.id)).toEqual([]);
  });

  it('räumt vorgeschlagene Baue im Fels weg, angenommene nur gemeldet', async () => {
    const { db, data, area } = await setup();
    fillArea(db, area.id, 'busy', 5);
    const [proposed, taken] = lairsOnArea(data(), area.id);
    db.patch('stocks', taken!.id, { proposed: false });
    const before = data().areas[area.id]!.hexes;
    const onRock = (at: { q: number; r: number; level: number }) => (h: Hex) =>
      hexKey(h) === hexKey(at) ? { ...h, exits: [], kind: 'solid-rock' } : h;
    db.patch('areas', area.id, {
      hexes: before.map(onRock(proposed!.at!)).map(onRock(taken!.at!)),
    });
    const cleared = clearStrandedLairs(db, area.id, before)!;
    expect(cleared).toMatchObject({ removed: 1, stranded: 1 });
    expect(data().stocks[proposed!.id]).toBeUndefined();
    expect(data().stocks[taken!.id]).toBeDefined();
    cleared.undo();
    expect(data().stocks[proposed!.id]).toBeDefined();
  });

  it('trägt einen Bau von Hand ein – gleich gültig, mit Rückgängig', async () => {
    const { db, data, area } = await setup();
    const spot = area.hexes.find((h) => roleOfHex(h) !== 'rock' && !h.placeId)!;
    const creatureId = Object.values(data().creatures)[0]!.id;
    const made = addLairByHand(db, area.id, spot, creatureId, 3)!;
    const stock = data().stocks[made.stockId]!;
    expect(stock.proposed).toBeFalsy();
    expect(stock.groups[0]).toMatchObject({ creatureId, count: 3 });
    expect(stock.at).toMatchObject({ areaId: area.id, q: spot.q, r: spot.r });
    made.undo();
    expect(data().stocks[made.stockId]).toBeUndefined();
    expect(addLairByHand(db, area.id, spot, 'fehlt', 1)).toBeNull();
  });
});

describe('Vorschläge oben', () => {
  const data = elarisCampaign();
  const land = () =>
    blankArea({ name: 'Wald', cols: 14, rows: 10, hexKm: 9.66, terrain: 'forest' });

  it('füllt eine Karte oben nur mit Vorschlägen: Besonderheiten, Fundstellen mit von fern, Verborgenes', () => {
    const map = land();
    const filled = fillPlan(data, map, 'busy', 5);
    const proposed = filled.filter(hasAnyProposal);
    expect(proposed.length).toBeGreaterThan(10);
    // Nichts Gültiges – am Tisch, auf der Reise und in der Sicht der Spieler zählt es nicht.
    expect(filled.every((h) => !h.feature && !h.afar && !h.sign && !h.hidden && !h.manual)).toBe(true);
    expect(filled.some((h) => h.proposal?.afar)).toBe(true);
    expect(filled.some((h) => h.proposal?.feature && !h.proposal.afar)).toBe(true);
    expect(filled.some((h) => h.proposal?.hidden && !h.proposal.feature)).toBe(true);
    // Fundstellen mit Abstand, Verborgenes nie nebeneinander.
    const sites = filled.filter((h) => h.proposal?.afar);
    for (const a of sites)
      for (const b of sites) if (a !== b) expect(hexDistance(a, b)).toBeGreaterThanOrEqual(3);
    // Fest je Anlass, und „Leer“ füllt nichts.
    expect(fillPlan(data, map, 'busy', 5)).toEqual(filled);
    expect(fillPlan(data, map, 'empty', 5)).toEqual(map.hexes);
    expect(fillBlocker(map)).toBe('all-done');
  });

  it('nimmt oben an wie unten: von fern wird gültig, von Hand', () => {
    const filled = fillPlan(data, land(), 'busy', 5);
    const site = filled.find((h) => h.proposal?.afar)!;
    const taken = acceptAll(site);
    expect(taken.afar).toBe(site.proposal!.afar);
    expect(taken.sign).toBe('');
    expect(taken.manual).toBe(true);
  });

  it('würfelt am Feld oben aus „Fundstellen“, eine Besonderheit des Geländes aus ihrer Tabelle', () => {
    const forest = HexSchema.parse({ q: 0, r: 0, terrain: 'forest' });
    expect(siteSlot(forest)).toBe('site');
    expect(siteSlot({ ...forest, terrain: 'water' })).toBe('feature:water');
    expect(siteSlot({ ...forest, terrain: null })).toBeNull();
    const rolled = proposeFor(data, area, forest, 'site', 1);
    expect(hasProposal(rolled, 'site')).toBe(true);
    expect(rolled.proposal!.sign).toBe('');
    const feature = proposeFor(data, area, forest, 'site', 1, { slot: 'feature:forest' });
    expect(rollSlot(data, feature)).toBe('feature:forest');
    expect(rollSlot(data, forest)).toBe('site');
  });

  it('„Köhlerlager (von fern: Rauchsäule)“ füllt beides – unter der Erde die Witterung', () => {
    const forest = HexSchema.parse({ q: 0, r: 0, terrain: 'forest' });
    const written = writeSiteText(forest, 'Köhlerlager (von fern: Rauchsäule) (verborgen: Ein Beil)');
    expect(written.feature).toBe('Köhlerlager');
    expect(written.afar).toBe('Rauchsäule');
    expect(written.hidden).toBe('Ein Beil');
    expect(written.manual).toBe(true);
    const below = writeSiteText(tunnel, 'Lager (von nebenan: Rauch)');
    expect(below.feature).toBe('Lager');
    expect(below.sign).toBe('Rauch');
    expect(below.afar).toBe('');
    // Ohne Klammern bleibt der Wortlaut, wie er ist.
    expect(writeSiteText(forest, 'ein kleiner Bach ').feature).toBe('ein kleiner Bach ');
    expect(hasEntryParts('Turm (von fern: Licht)')).toBe(true);
    expect(hasEntryParts('Turm (alt)')).toBe(false);
  });

  it('oben hält die Witterung keinen Wurf auf und lässt einen Vorschlag stehen', () => {
    const forest = HexSchema.parse({ q: 0, r: 0, terrain: 'forest', sign: 'Harzgeruch' });
    const rolled = proposeFor(data, area, forest, 'site', 1);
    expect(hasProposal(rolled, 'site')).toBe(true);
    const written = writeField(rolled, 'sign', 'Rauch');
    expect(written.proposal).toEqual(rolled.proposal);
    // Unter der Erde ist sie das „von nebenan“ der Fundstelle.
    expect(proposeFor(data, area, { ...tunnel, sign: 'Tropfen' }, 'site', 1).proposal ?? null).toBeNull();
  });
});

describe('Nächster Vorschlag', () => {
  const at = (q: number, r: number, proposed: boolean, level = 0) =>
    HexSchema.parse({
      q,
      r,
      level,
      terrain: 'forest',
      ...(proposed ? { proposal: { feature: 'X', sign: '', afar: '', hidden: '' } } : {}),
    });
  const map = {
    orientation: 'pointy' as const,
    hexes: [at(0, 0, false), at(3, 0, true), at(0, 2, true), at(1, 0, true), at(0, 0, true, 1)],
  };

  it('geht in Lesefolge weiter und fängt am Ende von vorn an', () => {
    expect(nextProposal(map, null)).toEqual({ q: 1, r: 0, level: 0 });
    expect(nextProposal(map, { q: 1, r: 0, level: 0 })).toEqual({ q: 3, r: 0, level: 0 });
    expect(nextProposal(map, { q: 3, r: 0, level: 0 })).toEqual({ q: 0, r: 2, level: 0 });
    expect(nextProposal(map, { q: 0, r: 2, level: 0 })).toEqual({ q: 0, r: 0, level: 1 });
    expect(nextProposal(map, { q: 0, r: 0, level: 1 })).toEqual({ q: 1, r: 0, level: 0 });
  });

  it('kennt vorgeschlagene Baue und sagt null, wenn nichts offen ist', () => {
    const withLair = { ...map, hexes: [...map.hexes, at(2, 0, false)] };
    expect(nextProposal(withLair, { q: 1, r: 0, level: 0 }, [{ q: 2, r: 0 }])).toEqual({
      q: 2,
      r: 0,
      level: 0,
    });
    expect(nextProposal({ ...map, hexes: [at(0, 0, false)] }, null)).toBeNull();
    // Ein Bau außerhalb der Karte zählt nicht.
    expect(nextProposal({ ...map, hexes: [at(0, 0, false)] }, null, [{ q: 9, r: 9 }])).toBeNull();
  });
});
