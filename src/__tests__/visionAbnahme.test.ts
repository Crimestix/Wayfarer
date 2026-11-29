/**
 * Gesamtabnahme der Vision (docs/VISION-UMSETZUNG.md, Punkte 0–5 und die Tabelle am Ende) als ein
 * durchgehender Ablauf: Vorbereitung → Probe-Session → Korrekturen → Abend beenden und neu öffnen,
 * dazu Suche, Spielerbuch und Sichern/Wiederherstellen.
 *
 * Alles läuft über die echten Befehle (data/actions, features/…/actions, db) auf einem Speicher im
 * Arbeitsspeicher – keine Komponenten. Was sich nur in der Oberfläche zeigt, steht als Kommentar
 * „nur in der App prüfbar“ da. Die Welt ist erfunden; unter der Erde gibt es kein Wetter, deshalb
 * sind Dauern fest.
 *
 * Die Schritte bauen aufeinander auf und laufen in dieser Reihenfolge (ein Spielstand für alle).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  endSession,
  leadGroup,
  logEntry,
  advanceTime,
  moveParty,
  sendOff,
  startSession,
} from '../data/actions';
import { CampaignDb, STATE_MISSING } from '../data/db';
import { recordEntry } from '../data/record';
import { emptyCampaign } from '../data/seed';
import { MemoryStore } from '../data/store';
import { addLevel, addRoom, rectCells } from '../domain/dungeon';
import { startPlay, unsyncedMinutes } from '../domain/dungeonPlay';
import { encounterView } from '../domain/creature';
import { journeyUnderway, planJourney, type Roll } from '../domain/journey';
import { lootBook } from '../domain/loot';
import { marchedMinutes } from '../domain/march';
import { ledMembers, groupOf } from '../domain/party';
import { partyArea } from '../domain/partyMap';
import { enterAction, pickRows } from '../domain/pick';
import { knownPlaceIds, playerBook } from '../domain/playerBook';
import { playView } from '../domain/play';
import { prepHasContent, prepView, storiesInPlay } from '../domain/prep';
import {
  createBastion,
  createCreature,
  createDungeon,
  createEntity,
  createPath,
  createStock,
  type CampaignData,
  type Character,
  type DungeonLevel,
  type Entity,
  type Place,
} from '../domain/schema';
import { stockView } from '../domain/stock';
import { storiesOf, storyMaps } from '../domain/storySheet';
import { stubRows } from '../domain/stub';
import { snapshotFiles } from '../domain/testMode';
import { ELARIS_CALENDAR, ELARIS_START } from '../domain/time/elaris';
import { waysFrom } from '../domain/ways';
import { partyTravel } from '../domain/mounts';
import { writtenNames } from '../domain/written';
import { setActiveSync } from '../features/abgleich';
import { replaceAllForSync } from '../features/abgleich';
import { patchPrep, setInPlayOnSheet, setOnSheet } from '../features/abend/actions';
import { spareNames } from '../features/abend/model';
import { patchBastion } from '../features/bastion/actions';
import { addFoes, newEncounter, recordFight, setFoeHp } from '../features/bestiarium/encounterActions';
import { giveLoot, saveLoot } from '../features/beute/actions';
import { deleteRecorded, reviseRecorded } from '../features/chronik/actions';
import { WHO_KINDS } from '../features/chronik/recordDraft';
import { enterDungeon, heroesOf, syncDungeon } from '../features/dungeons/playWorld';
import {
  digBetween,
  encounterFromHex,
  patchHexes,
  placeParty,
  travelTo,
} from '../features/erkundung/actions';
import { blankArea } from '../features/erkundung/freeMap';
import { applyHexAdd } from '../features/erkundung/quickAddActions';
import { rollEncounters } from '../features/erkundung/travel';
import { attachToStory, newStory, patchStory } from '../features/faeden/actions';
import { saveCharacter } from '../features/gruppe/actions';
import { giveHandout } from '../features/handouts/actions';
import { clearHalt, saveRegionRows, startJourney, travelOn } from '../features/reise/actions';
import { withHexes } from '../features/reise/hexway';
import { meetNewName, quickSuggestions } from '../features/tisch/quick';
import { spareToTable } from '../features/tisch/commands';
import { inViewIds } from '../features/tisch/peek';
import { relate } from '../features/welt/actions';
import { materialHandouts, newHandoutIn, pinMaterial, pinNewArea } from '../features/welt/material';
import { recentWork } from '../features/welt/model';
import { addFromWriting } from '../features/welt/writing';
import {
  chooseMeant,
  createArticle,
  savePageText,
  syncFacts,
  takeDrift,
} from '../features/wiki/actions';
import { pendingFacts } from '../features/wiki/facts';
import { parseBackupText, serializeBackup } from '../features/einstellungen/backup';
import { saveBeforeClosing } from '../shell/closing';
import { resumeLine } from '../shell/resume';
import { searchWorld } from '../shell/search';
import { searchOpens } from '../shell/searchOpen';
import { handleAreaKey, type AreaKeyEvent } from '../shell/shortcuts';
import { pageBack, stepTrail } from '../shell/trail';
import { forgetBoards, keepOnBoard, keptOnBoard, type BoardView } from '../ui/board';
import { closeSheet, openSheet, sheetStack } from '../ui/sideSheet';

/** Lässt den Zeitgeber der Dateiüberwachung einmal laufen. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Ein Würfel, der der Reihe nach die gegebenen Zahlen zeigt (danach 1). */
const dice = (...values: number[]): Roll => {
  const queue = [...values];
  return () => queue.shift() ?? 1;
};

/** Ein Ordner, in dem sich einzelne Dateien sperren lassen (schreibgeschützt). */
class LockedStore extends MemoryStore {
  locked = new Set<string>();
  override async write(path: string, content: string) {
    if (this.locked.has(path)) throw new Error('Die Datei ist gesperrt.');
    return super.write(path, content);
  }
}

/** Ein Textfeld, das erst beim Verlassen schreibt – wie die Felder der App, ohne Browser. */
function fieldThatWritesOnLeave(write: (text: string) => void) {
  const doc = { body: {}, activeElement: null as { blur: () => void } | null };
  let typed = '';
  const field = {
    blur() {
      write(typed);
      doc.activeElement = null;
    },
  };
  return {
    doc,
    type(text: string) {
      doc.activeElement = field;
      typed = text;
    },
  };
}

/** Alle Dateien eines Stands, je Dokument – zum Vergleich zweier Stände. */
const filesOf = (data: CampaignData) => {
  const { manifest, parts } = snapshotFiles(data, 'vergleich');
  const head = JSON.parse(manifest) as { campaign: unknown; state: unknown };
  return { campaign: head.campaign, state: head.state, parts };
};

// ── Der eine Spielstand ─────────────────────────────────────────────────────

const store = new LockedStore();
let db: CampaignDb;
const data = () => db.getSnapshot();

/** Was die Schritte einander weiterreichen. */
const w = {} as {
  arn: Character;
  bela: Character;
  cato: Character;
  dara: Character;
  below: Place;
  wide: Place;
  start: Place;
  town: Place;
  harbor: Place;
  goal: Place;
  crypt: Place;
  lairPlace: Place;
  townTwin: Place;
  guard: Entity;
  storyId: string;
  varekId: string;
  areaId: string;
  handoutId: string;
  lootId: string;
  sporeId: string;
  stockId: string;
  hexEncounterId: string;
  journeyEncounterId: string;
  ilkaId: string;
  ilkaArticle: string;
  groupA: string;
  groupB: string;
  freeText: string;
  hagrimId: string;
  savedAfterEvening: CampaignData;
};

const place = (name: string, more: Partial<Place['place']> = {}) =>
  db.put('entities', createEntity({ kind: 'place', name, place: more })) as Place;
const mate = (name: string, hp: number) =>
  db.put(
    'entities',
    createEntity({
      kind: 'character',
      name,
      character: { hpMax: 20, hp } as Character['character'],
    }),
  ) as Character;

beforeAll(async () => {
  db = await CampaignDb.create(store, emptyCampaign('Testwelt', ELARIS_CALENDAR, ELARIS_START));
  w.arn = mate('Arn', 20);
  w.bela = mate('Bela', 12);
  w.cato = mate('Cato', 18);
  w.dara = mate('Dara', 9);
  w.below = place('Unterreich');
  w.wide = place('Dunkelweite', { parentId: w.below.id, ground: 'Kriechgänge' });
  w.start = place('Kesselbrück', { parentId: w.below.id });
  w.town = place('Grauwacht', { parentId: w.below.id });
  w.harbor = place('Schwarzhafen', { parentId: w.below.id });
  w.goal = place('Nachtzinne', { parentId: w.wide.id });
  w.crypt = place('Gruft der Nachtzinne', { parentId: w.goal.id });
  w.guard = db.put('entities', createEntity({ kind: 'faction', name: 'Graue Wacht' }));
  moveParty(db, w.start.id);
  await db.flush();
});

// ── Punkt 0 – Ablage und Datenverlust ──────────────────────────────────────

describe('Punkt 0 – Ablage und Datenverlust', () => {
  it('0.2: die Ereignistabelle der Bastion getippt, App sofort geschlossen – nach dem Öffnen da', async () => {
    const bastion = db.put('bastions', createBastion({ name: 'Turm am Schlund' }));
    const field = fieldThatWritesOnLeave((events) => patchBastion(db, bastion.id, { events }));
    field.type('1–50: Alles ruhig\n51–100: Besuch aus der Tiefe');
    expect(await saveBeforeClosing(db, field.doc)).toBe(true);
    db.close();
    db = await CampaignDb.open(store);
    expect(data().bastions[bastion.id]!.events).toBe(
      '1–50: Alles ruhig\n51–100: Besuch aus der Tiefe',
    );
    // Wie das Feld der Bastion bei Abbau oder Cmd+Q reagiert: nur in der App prüfbar.
  });

  it('0.3: ohne state.json öffnet die Kampagne nicht und schreibt nichts', async () => {
    const copy = new MemoryStore();
    for (const [path, text] of store.files) if (path !== 'state.json') copy.files.set(path, text);
    const before = new Map(copy.files);
    await expect(CampaignDb.open(copy)).rejects.toThrow(STATE_MISSING);
    expect(copy.files).toEqual(before);
  });

  it('0.3: eine gesperrte Datei bleibt ungespeichert, alles andere wird geschrieben', async () => {
    const path = `entities/${w.harbor.id}.json`;
    store.locked.add(path);
    db.patch('entities', w.harbor.id, { tagline: 'Hier legen die Pilzflöße an.' });
    db.patch('entities', w.town.id, { tagline: 'Die letzte Stadt vor der Weite.' });
    await db.flush();
    expect(db.getStatus()).toBe('error');
    expect(db.getLastError()).toContain(`„${path}“`);
    expect(store.files.get(`entities/${w.town.id}.json`)).toContain('Die letzte Stadt');
    expect(store.files.get(path)).not.toContain('Pilzflöße');
    store.locked.clear();
    await db.flush();
    expect(db.getStatus()).toBe('saved');
    expect(store.files.get(path)).toContain('Pilzflöße');
  });

  it('0.1: ein Befehl, der mittendrin scheitert, hinterlässt nichts Halbes', async () => {
    const victim = db.put('entities', createEntity({ kind: 'person', name: 'Ödo Schachtmann' }));
    await db.flush();
    const path = `entities/${victim.id}.json`;
    const good = store.files.get(path)!;
    store.externalWrite(path, '{kaputt');
    await settle();
    expect(db.problems.map((p) => p.path)).toEqual([path]);
    const count = Object.keys(data().chronicle).length;
    expect(() =>
      recordEntry(db, {
        kind: 'whereabouts',
        whereabouts: { entityId: victim.id, placeId: w.town.id },
      }),
    ).toThrow(/unlesbare Datei/);
    expect(Object.keys(data().chronicle)).toHaveLength(count);
    expect(db.hasUnsavedChanges()).toBe(false);
    // Wieder lesbar: die Meldung ist fort.
    store.externalWrite(path, good);
    await settle();
    expect(db.problems).toEqual([]);
  });
});

// ── Vorbereitung (Punkt 1 und 3, Tabelle Schritte 1–5) ──────────────────────

describe('Vorbereitung', () => {
  it('Schritt 1: Geschichte mit @Hauptmann Varek (neu) und @Grauwacht (vorhanden)', () => {
    const story = newStory(db, { title: 'Die stille Brut' });
    w.storyId = story.id;
    const text =
      'Hauptmann Varek aus Grauwacht verschweigt, was in der Brutkammer unter der Weite wächst.';
    patchStory(db, story.id, { text });
    // „@“ beim Tippen: der neue Name wird Platzhalter der Geschichte, der vorhandene nur genommen.
    const varek = addFromWriting(db, { name: 'Hauptmann Varek', kind: 'person', storyId: story.id })!;
    expect(varek.created).toBe(true);
    attachToStory(db, story.id, varek.entity.id);
    const grau = addFromWriting(db, { name: 'Grauwacht', kind: 'place', storyId: story.id })!;
    expect(grau).toMatchObject({ created: false });
    expect(grau.entity.id).toBe(w.town.id);
    attachToStory(db, story.id, w.town.id);
    w.varekId = varek.entity.id;
    expect(Object.values(data().entities).filter((e) => e.name === 'Grauwacht')).toHaveLength(1);
    // Noch zu schreiben: Varek steht als Platzhalter aus der Geschichte da.
    expect(stubRows(data()).map((row) => row.entity.id)).toContain(varek.entity.id);
    // Die Namen im Text: beide jetzt an der Geschichte, nichts mehr unbekannt außer der Brutkammer.
    const names = writtenNames(data(), [text], data().stories[story.id]!.refs);
    expect(names.known.map((e) => e.id)).not.toContain(w.town.id);
    expect(storiesOf(data(), varek.entity.id).map((row) => row.story.id)).toEqual([story.id]);
  });

  it('Schritt 2: aus der Mappe eine Unterreich-Hexkarte, Gänge gegraben, „Brutkammer“ über „Was ist hier?“', () => {
    const owner = { type: 'story' as const, id: w.storyId };
    const area = db.put(
      'areas',
      blankArea({ name: 'Gänge der Weite', cols: 5, rows: 2, hexKm: 9.66, terrain: 'underdark' }),
    );
    const map = pinNewArea(db, owner, area.id)!;
    expect(map.href).toBe(`/erkundung/${area.id}`);
    w.areaId = area.id;
    // Ein Gang von Feld zu Feld durch die obere Reihe.
    for (let q = 0; q < 4; q++)
      expect(digBetween(db, area.id, { q, r: 0 }, { q: q + 1, r: 0 }, 'open')).toBe(true);
    // Die Felder des Ganges gehören zur Gegend Dunkelweite (Gebiet).
    const row = [0, 1, 2, 3, 4].map((q) => ({ q, r: 0 }));
    patchHexes(db, area.id, row.slice(1), { regionId: w.wide.id });
    // Kesselbrück steht am Anfang, die Brutkammer entsteht an Ort und Stelle als Platzhalter.
    applyHexAdd(
      db,
      area.id,
      { q: 0, r: 0 },
      { type: 'place', place: w.start, dungeon: null, elsewhere: false },
    );
    const made = applyHexAdd(
      db,
      area.id,
      { q: 3, r: 0 },
      { type: 'newPlace', name: 'Brutkammer' },
      { parentId: w.wide.id },
    );
    expect(made && 'undo' in made).toBe(true);
    const lairPlaceId = data().areas[area.id]!.hexes.find((h) => h.q === 3 && h.r === 0)!.placeId!;
    w.lairPlace = data().entities[lairPlaceId] as Place;
    expect(w.lairPlace).toMatchObject({ name: 'Brutkammer', stub: true });
    // Die Karte steht in der Mappe und bei den Schauplätzen; „Zurück“ führt zur Geschichte.
    expect(storyMaps(data(), data().stories[w.storyId]!).map((m) => m.id)).toContain(area.id);
    const sheet = `/geschichte/${w.storyId}`;
    const page = `/erkundung/${area.id}`;
    expect(pageBack(data(), stepTrail(stepTrail([], sheet), page), page)).toEqual({
      href: sheet,
      label: 'Die stille Brut',
    });
    // Malen, Zoomen und der Rand der Karte: nur in der App prüfbar.
  });

  it('Schritt 3: Varek in der Mappe, „Liegt in: Grauwacht“ bei zwei Grauwacht fragt nach', () => {
    pinMaterial(db, { type: 'story', id: w.storyId }, { type: 'entity', id: w.varekId });
    expect(storiesOf(data(), w.varekId).map((row) => row.story.id)).toEqual([w.storyId]);
    // Die Falle: ein zweites Grauwacht.
    w.townTwin = place('Grauwacht', { parentId: w.harbor.id });
    const article = createArticle(db, {
      title: 'Wachturm am Schlund',
      text: '> [!steckbrief]\n> Art: Turm\n> Liegt in: Grauwacht\n\nEin Turm aus schwarzem Stein.',
    })!;
    syncFacts(db, [article.id]);
    const tower = Object.values(data().entities).find((e) => e.name === 'Wachturm am Schlund');
    expect(tower?.kind).toBe('place');
    expect((tower as Place).place.parentId).toBeNull();
    const asked = pendingFacts(data(), [article.id]).ambiguous;
    expect(asked.map((x) => [x.name, x.candidates.length])).toEqual([['Grauwacht', 2]]);
    const chosen = chooseMeant(db, {
      articleId: article.id,
      label: 'Liegt in',
      name: 'Grauwacht',
      entityId: w.town.id,
    })!;
    expect((data().entities[tower!.id] as Place).place.parentId).toBe(w.town.id);
    expect(pendingFacts(data(), [article.id]).ambiguous).toEqual([]);
    expect(typeof chosen.undo).toBe('function');
    // Die Frage „welches Grauwacht?“ als Hinweis am Artikel: nur in der App prüfbar.
  });

  it('Schritt 4: Sporenläufer mit Bau „Brutkammer (12)“, Tabelle, Beute und Handout bereit', () => {
    const spore = db.put(
      'creatures',
      createCreature({
        name: 'Sporenläufer',
        block: { hitDice: 2, ac: 12 },
        roaming: { appearing: '2–5', signs: 'Pilzhüte', active: null },
      }),
    );
    w.sporeId = spore.id;
    const stock = db.put(
      'stocks',
      createStock({
        name: 'Brutkammer',
        placeId: w.wide.id,
        groups: [{ id: 'g', creatureId: spore.id, count: 12, lost: 0 }],
      }),
    );
    w.stockId = stock.id;
    saveRegionRows(
      db,
      w.wide.id,
      'encounter',
      [{ text: 'Sporenläufer', creatureId: null, weight: 4, when: null }],
      null,
    );
    const loot = saveLoot(db, {
      text: 'Ein Beutel Glimmsporen',
      gold: 12,
      itemId: null,
      toId: null,
      source: 'Brutkammer',
      storyId: w.storyId,
    })!;
    w.lootId = loot.id;
    const letter = newHandoutIn(db, { type: 'story', id: w.storyId }, 'Brief an Varek')!;
    w.handoutId = letter.id;
    expect(data().handouts[letter.id]!.storyId).toBe(w.storyId);
    expect(materialHandouts(data(), { type: 'story', id: w.storyId }).map((h) => h.id)).toEqual([
      letter.id,
    ]);
  });

  it('Schritt 5: „Nächster Abend“ – Geschichte vorgemerkt, Varek bei Personen, freier Text', () => {
    setInPlayOnSheet(db, `story:${w.storyId}`, true, 'next');
    setOnSheet(db, 'personIds', w.varekId, true, 'next');
    w.freeText = 'Erst die Weite, dann die Kammer. Der Pilzhändler lügt über die Flöße.';
    patchPrep(db, { text: w.freeText }, 'next');
    // Vor dem Beginn ist am Tisch nichts umgeschaltet.
    expect(data().stories[w.storyId]!.inPlay).toBe(false);
    expect(playView(data()).cards.some((c) => c.card.story?.id === w.storyId)).toBe(false);
    expect(storiesInPlay(data(), prepView(data(), 'next').content).map((s) => s.id)).toEqual([
      w.storyId,
    ]);
    expect(prepHasContent(data(), prepView(data(), 'next').content)).toBe(true);
    // Die Suche findet den freien Text.
    expect(searchWorld(data(), 'Pilzhändler').find((h) => h.sort === 'prep')).toMatchObject({
      href: '/abend',
    });
  });
});

// ── Probe-Session (Punkt 1, 2, 4, 5; Tabelle Schritte 6–7) ──────────────────

describe('Probe-Session', () => {
  it('Schritt 6: Session beginnt – Geschichte im Spiel, „Dieser Abend“ zeigt, was bereitliegt', () => {
    startSession(db);
    expect(data().stories[w.storyId]!.inPlay).toBe(true);
    const card = playView(data()).cards.find((c) => c.card.story?.id === w.storyId)!;
    expect(card).toBeDefined();
    expect(card.handouts.map((h) => h.id)).toEqual([w.handoutId]);
    expect(card.loot.map((l) => l.id)).toEqual([w.lootId]);
    expect(inViewIds(data())).toContain(w.varekId);
    const view = prepView(data(), 'now');
    expect(view.content.text).toBe(w.freeText);
    expect(spareNames(data(), view.number, view.content.namesRound).length).toBeGreaterThan(0);
    // Die Karte der Geschichte ist mit einem Klick erreichbar.
    expect(storyMaps(data(), data().stories[w.storyId]!).map((m) => m.href)).toContain(
      `/erkundung/${w.areaId}`,
    );
  });

  it('Punkt 2: Gruppe geteilt – A auf der Unterreich-Karte, B in der Stadt, Cato im Hafen', () => {
    // B (Dara) bleibt in Grauwacht.
    sendOff(db, [w.dara.id], w.town.id, 0);
    w.groupA = data().state.leadId!;
    w.groupB = groupOf(data(), w.dara.id)!.id;
    // Cato bekommt im Dialog den Hafen: eine eigene Teilgruppe, sein Feld bleibt leer.
    saveCharacter(db, w.cato.id, {
      name: w.cato.name,
      tagline: w.cato.tagline,
      image: w.cato.image,
      character: { ...(data().entities[w.cato.id] as Character).character, placeId: w.harbor.id },
    });
    expect((data().entities[w.cato.id] as Character).character.placeId).toBeNull();
    expect(groupOf(data(), w.cato.id)).toMatchObject({ memberIds: [w.cato.id], placeId: w.harbor.id });
    expect(ledMembers(data()).sort()).toEqual([w.arn.id, w.bela.id].sort());

    // A zieht über die Karte.
    expect(placeParty(db, w.areaId, { q: 0, r: 0 })).not.toBeNull();
    expect(typeof travelTo(db, w.areaId, { q: 1, r: 0 })).toBe('object');
    expect(typeof travelTo(db, w.areaId, { q: 2, r: 0 })).toBe('object');
    expect(marchedMinutes(data(), data().state.now)).toBeGreaterThan(0);
    expect(partyArea(data())?.id).toBe(w.areaId);

    // Umschalten: B hat ihren Ort und ihre Zeit, der Gewaltmarsch steht nur bei A.
    leadGroup(db, w.groupB);
    expect(data().state.placeId).toBe(w.town.id);
    expect(marchedMinutes(data(), data().state.now)).toBe(0);
    expect(travelTo(db, w.areaId, { q: 3, r: 0 })).toBe('other-group');
    leadGroup(db, w.groupA);
    expect(marchedMinutes(data(), data().state.now)).toBeGreaterThan(0);
  });

  it('Punkt 2.4: die Dauer des Weges mit Hexkarte ist am Tisch und beim Antreten gleich', () => {
    const path = db.put(
      'paths',
      createPath({ fromId: w.start.id, toId: w.lairPlace.id, areaId: w.areaId, distanceKm: 40 }),
    );
    const table = waysFrom(data(), w.start.id, partyTravel(data())).find(
      (way) => way.path.id === path.id,
    )!.minutes;
    const plan = planJourney(data(), w.start.id, w.lairPlace.id)!;
    expect(table).not.toBeNull();
    expect(table).toBe(withHexes(data(), plan).legs[0]!.minutes);
  });

  it('Punkt 2.3: ein verletzter Einzelner ist in der nächsten Begegnung verletzt', () => {
    const grimm = db.put(
      'creatures',
      createCreature({ name: 'Grimm', kind: 'individual', block: { hitDice: 6, ac: 11 } }),
    );
    const first = newEncounter(db, 'Grimm am Steg');
    addFoes(db, first.id, grimm.id);
    setFoeHp(db, first.id, data().encounters[first.id]!.foes[0]!.id, 5);
    expect(data().creatures[grimm.id]!.hpNow).toBe(5);
    const second = newEncounter(db, 'Grimm kehrt zurück');
    const { hint } = addFoes(db, second.id, grimm.id);
    expect(hint).toBe('Grimm steht schon in „Grimm am Steg“.');
    expect(encounterView(data(), data().encounters[second.id]!).foes[0]!.hp).toBe(5);
  });

  it('Schritt 7: Notfall-Name am Tisch, Hagrim im Festhalten, Sporenläufer aus dem Bau', () => {
    // Ein Notfall-Name wird eine Platzhalter-Person am Ort der Gruppe, im Blick, mit Rückgängig.
    const view = prepView(data(), 'now');
    const spare = spareNames(data(), view.number, view.content.namesRound)[0]!;
    const met = spareToTable(db, spare.name, spare.role)!;
    expect(met.created).toBe(true);
    expect(inViewIds(data())).toContain(met.entity.id);
    met.undo();
    expect(data().entities[met.entity.id]).toBeUndefined();

    // „Hagrim“ im Feld „Getroffen“: Die Eingabetaste legt an.
    const rows = pickRows(data(), { query: 'Hagrim', kinds: WHO_KINDS.attitude, create: true, onlyKinds: true });
    expect(enterAction(rows, null, 'Hagrim')).toEqual({ type: 'create', kind: 'person' });
    // In der Mitschrift: ein eindeutig neuer Name wird „neu anlegen als Begegnung“.
    const text = 'Am Schlund wartet ein Fährmann namens Hagrim';
    const offer = quickSuggestions(data(), text, []).find((item) => item.newName)!;
    expect(offer.label).toBe('„Hagrim“ neu anlegen als Begegnung');
    const meeting = meetNewName(db, offer, { text, refs: [] })!;
    expect(meeting.created).toBe(true);
    const hagrim = Object.values(data().entities).find((e) => e.name === 'Hagrim')!;
    w.hagrimId = hagrim.id;
    expect(stubRows(data()).map((row) => row.entity.id)).toContain(hagrim.id);
    expect(meeting.entries.some((entry) => entry.kind === 'meeting')).toBe(true);

    // Ein Feld der Karte meldet Sporenläufer aus dem Bau – „Begegnung anlegen“.
    const area = data().areas[w.areaId]!;
    const hex = area.hexes.find((h) => h.q === 2 && h.r === 0)!;
    const found = rollEncounters(data(), area, hex, data().state.now)[0];
    expect(found).toBeDefined();
    expect(found!.creatureId).toBe(w.sporeId);
    expect(found!.stockId).toBe(w.stockId);
    const made = encounterFromHex(db, w.areaId, hex, found!)!;
    w.hexEncounterId = made.encounterId;
    const encounter = data().encounters[made.encounterId]!;
    expect(encounter.foes.length).toBeGreaterThan(0);
    expect(encounter.foes.every((foe) => foe.stockId === w.stockId)).toBe(true);
    const line = Object.values(data().chronicle).find((e) => e.text.startsWith('Begegnung:'))!;
    expect(line).toMatchObject({ secret: true, placeId: w.wide.id });
  });

  it('Schritt 7: Kampf festhalten, Verluste gebucht, Beute ausgeben, Handout übergeben', () => {
    const encounter = data().encounters[w.hexEncounterId]!;
    const count = encounter.foes.length;
    for (const foe of encounter.foes) setFoeHp(db, encounter.id, foe.id, 0);
    const alive = () => stockView(data(), data().stocks[w.stockId]!).alive;
    expect(alive()).toBe(12);
    const done = recordFight(db, encounter.id, { outcome: 'won', book: true });
    if ('problem' in done) throw new Error(done.problem);
    expect(done.booked).toBe(count);
    expect(alive()).toBe(12 - count);
    expect(data().chronicle[done.entryId]).toMatchObject({
      kind: 'fight',
      fight: { outcome: 'won', encounterId: encounter.id },
    });
    // Rückgängig nach dem Kampf nimmt Zeile und Verluste zurück – danach wird neu festgehalten.
    done.undo();
    expect(data().chronicle[done.entryId]).toBeUndefined();
    expect(alive()).toBe(12);
    const again = recordFight(db, encounter.id, { outcome: 'won', book: true });
    if ('problem' in again) throw new Error(again.problem);
    expect(alive()).toBe(12 - count);

    // Beute aus der Begegnung: mit Ort, Zeile in der Chronik, im Beute-Buch.
    const undoLoot = giveLoot(db, w.lootId, { placeId: encounter.placeId })!;
    expect(typeof undoLoot).toBe('function');
    const given = data().loot[w.lootId]!;
    expect(given).toMatchObject({ given: true, storyId: w.storyId });
    expect(data().chronicle[given.chronicleId!]!.text).toContain('Glimmsporen');
    expect(JSON.stringify(lootBook(data()))).toContain('Glimmsporen');

    // Handout übergeben: hält es fest, danach liegt es nicht mehr bereit.
    expect(giveHandout(db, w.handoutId)).not.toBeNull();
    const card = playView(data()).cards.find((c) => c.card.story?.id === w.storyId)!;
    expect(card.handouts).toEqual([]);
  });

  it('Punkt 4: die Reise ins Ziel – Vorbereitetes und Bau geheim, der Weg wird bekannt', () => {
    // A geht auf der Karte in die Brutkammer.
    expect(typeof travelTo(db, w.areaId, { q: 3, r: 0 })).toBe('object');
    expect(data().state.placeId).toBe(w.lairPlace.id);
    const path = db.put(
      'paths',
      createPath({
        fromId: w.lairPlace.id,
        toId: w.goal.id,
        minutes: 600,
        name: 'Schlund',
        onTheWay: 'Hinterhalt der Grauzwerge an der Engstelle',
        secret: true,
      }),
    );
    const plan = planJourney(data(), w.lairPlace.id, w.goal.id)!;
    startJourney(db, { toId: w.goal.id, plan, food: 10, water: 10 });
    expect(travelOn(db, dice())!.halt.kind).toBe('prepared');
    clearHalt(db);
    // Auf der Karte ist A schon marschiert: Vor der Begegnung kann die achte Stunde halten.
    const halts: string[] = [];
    let met = travelOn(db, dice(1, 3))!;
    for (let i = 0; i < 6 && met.halt.kind !== 'encounter'; i++) {
      halts.push(met.halt.kind);
      clearHalt(db);
      met = travelOn(db, dice(1, 3))!;
    }
    expect(halts.every((kind) => kind !== 'encounter')).toBe(true);
    expect(met.halt.kind).toBe('encounter');
    expect(met.halt.foe?.stockId).toBe(w.stockId);
    w.journeyEncounterId = met.journey.halt!.encounterId!;
    expect(
      data().encounters[w.journeyEncounterId]!.foes.every((foe) => foe.stockId === w.stockId),
    ).toBe(true);
    clearHalt(db);
    for (let i = 0; i < 10 && journeyUnderway(data()); i++) {
      travelOn(db, dice());
      clearHalt(db);
    }
    expect(data().state.placeId).toBe(w.goal.id);
    expect(data().paths[path.id]!.secret).toBe(false);
    expect(knownPlaceIds(data()).has(w.goal.id)).toBe(true);
  });

  it('Punkt 4.4: in die Gruft – Figuren der geleiteten Teilgruppe, Ort und Zeile', () => {
    const base = addLevel({ levels: [] as DungeonLevel[] }, 'above', 'Oben');
    const level = addRoom(base.level, rectCells({ x: 0, y: 0 }, { x: 4, y: 2 }), 'Sporenhalle').level;
    const dungeon = db.put(
      'dungeons',
      createDungeon({ name: 'Gruft', levels: [level], placeId: w.crypt.id }),
    );
    pinMaterial(db, { type: 'story', id: w.storyId }, { type: 'dungeon', id: dungeon.id });
    const play = startPlay(dungeon, heroesOf(data()), level.id, { x: 1, y: 1 })!;
    db.patch('dungeons', dungeon.id, { play });
    const entered = enterDungeon(db, data().dungeons[dungeon.id]!)!;
    expect(entered.placeId).toBe(w.crypt.id);
    expect(data().state.placeId).toBe(w.crypt.id);
    const heroes = data().dungeons[dungeon.id]!.play!.tokens.filter((t) => t.kind === 'hero');
    expect(heroes).toHaveLength(ledMembers(data()).length);
    const stored = () => data().dungeons[dungeon.id]!;
    db.patch('dungeons', dungeon.id, { play: { ...stored().play!, seconds: 20 * 60 } });
    const from = data().state.now;
    const id = syncDungeon(db, dungeon.id, (to) => void advanceTime(db, to))!;
    expect(data().chronicle[id]).toMatchObject({ secret: true, placeId: w.crypt.id });
    expect(data().state.now).toBe(from + 20);
    expect(unsyncedMinutes(stored().play!)).toBe(0);
    expect(syncDungeon(db, dungeon.id, (to) => void advanceTime(db, to))).toBeNull();
  });

  it('Mitschrift: eine Notiz am Tisch', () => {
    const note = logEntry(db, { text: 'Bela schwört, die Brut auszuräuchern' });
    expect(data().chronicle[note.id]!.sessionId).toBe(data().state.sessionId);
  });
});

// ── Korrekturen (Punkt 3; Tabelle Schritt 8) ────────────────────────────────

describe('Korrekturen', () => {
  it('3.1: Beziehung von Hand geändert, danach der Fließtext – die Beziehung bleibt', () => {
    const article = createArticle(db, {
      title: 'Ilka Sporn',
      text: '> [!steckbrief]\n> Art: Person\n> Fraktion: Graue Wacht\n\nSie hütet die Flöße.',
    })!;
    w.ilkaArticle = article.id;
    syncFacts(db, [article.id]);
    const ilka = Object.values(data().entities).find((e) => e.name === 'Ilka Sporn')!;
    w.ilkaId = ilka.id;
    const between = () =>
      Object.values(data().relations).filter(
        (r) =>
          (r.from === ilka.id && r.to === w.guard.id) || (r.from === w.guard.id && r.to === ilka.id),
      );
    expect(between()).toMatchObject([{ type: 'member', articleId: article.id }]);
    relate(db, { from: ilka.id, to: w.guard.id, type: 'leads' });
    const doc = data().articles[article.id]!.docs[0]!;
    savePageText(db, article.id, doc.id, doc.text.replace('Flöße', 'Flösse'));
    syncFacts(db, [article.id]);
    expect(between()).toMatchObject([{ type: 'leads' }]);
    expect(between()).toHaveLength(1);
  });

  it('3.3: „Zustand: tot“ im Steckbrief wird während der Kampagne als Schicksal angeboten', () => {
    const doc = data().articles[w.ilkaArticle]!.docs[0]!;
    savePageText(
      db,
      w.ilkaArticle,
      doc.id,
      doc.text.replace('> Fraktion: Graue Wacht', '> Fraktion: Graue Wacht\n> Zustand: tot'),
    );
    syncFacts(db, [w.ilkaArticle]);
    const ilka = () => data().entities[w.ilkaId] as Extract<Entity, { kind: 'person' }>;
    expect(ilka().person.status).toBe('alive');
    const held = pendingFacts(data(), [w.ilkaArticle]).held;
    expect(held.map((h) => h.drift.key)).toEqual(['status']);
    const count = Object.keys(data().chronicle).length;
    const undo = takeDrift(db, w.ilkaId, held[0]!.drift) as () => void;
    expect(ilka().person.status).toBe('dead');
    expect(Object.keys(data().chronicle)).toHaveLength(count + 1);
    // Jede Übernahme hat Rückgängig.
    undo();
    expect(ilka().person.status).toBe('alive');
    expect(Object.keys(data().chronicle)).toHaveLength(count);
  });

  it('ein falscher Ortswechsel wird gelöscht – der Ort stimmt wieder', () => {
    const here = data().state.placeId;
    const wrong = moveParty(db, w.harbor.id)!;
    expect(data().state.placeId).toBe(w.harbor.id);
    const back = deleteRecorded(db, wrong.id)!;
    expect(data().chronicle[wrong.id]).toBeUndefined();
    expect(data().state.placeId).toBe(here);
    // Auch das Löschen lässt sich zurücknehmen – und dann wieder löschen.
    back();
    expect(data().state.placeId).toBe(w.harbor.id);
    deleteRecorded(db, wrong.id);
    expect(data().state.placeId).toBe(here);
  });

  it('Festgehaltenes ändern: eine Notiz wird ein Aufenthalt, die Wirkung zieht mit', () => {
    const note = logEntry(db, { text: 'Hagrim bleibt am Schlund zurück' });
    const problem = reviseRecorded(db, note.id, {
      kind: 'whereabouts',
      text: 'Hagrim bleibt in der Brutkammer zurück',
      whereabouts: { entityId: w.hagrimId, placeId: w.lairPlace.id },
    });
    expect(problem).toBe('');
    expect(data().chronicle[note.id]!.kind).toBe('whereabouts');
    const hagrim = data().entities[w.hagrimId] as Extract<Entity, { kind: 'person' }>;
    expect(hagrim.person.placeId).toBe(w.lairPlace.id);
  });
});

// ── Abend beenden, schließen, neu öffnen (Tabelle Schritte 9–10) ─────────────

describe('Abend beenden und Kampagne neu öffnen', () => {
  it('Schritt 9: Abend beendet, im Abend-Blatt mitten im Satz geschlossen – alles bleibt', async () => {
    endSession(db);
    expect(data().state.sessionId).toBeNull();
    const field = fieldThatWritesOnLeave((text) => patchPrep(db, { text }, 'next'));
    field.type('Nächstes Mal: die Grauzwerge am Schlund, und Hagrim');
    expect(await saveBeforeClosing(db, field.doc)).toBe(true);
    const before = data();
    db.close();
    db = await CampaignDb.open(store);
    expect(db.problems).toEqual([]);
    expect(prepView(data(), 'next').content.text).toBe(
      'Nächstes Mal: die Grauzwerge am Schlund, und Hagrim',
    );
    // Die Datei mit dem Spielstand ist vollständig: Jede Datei gleicht dem Stand vor dem Schließen.
    expect(filesOf(data())).toEqual(filesOf(before));
    w.savedAfterEvening = data();
  });

  it('Schritt 10: „Weiterarbeiten“ nennt die Geschichte; Abend-Blatt und Handout stehen darin', () => {
    expect(resumeLine(data(), `/geschichte/${w.storyId}`)).toEqual({
      href: `/geschichte/${w.storyId}`,
      label: 'Die stille Brut',
    });
    const work = recentWork(data(), 30);
    expect(work.some((item) => item.label === 'Abend-Blatt')).toBe(true);
    expect(work.some((item) => item.key === w.handoutId)).toBe(true);
    // Dass die Adresse in der Konfiguration der App neben dem Ordner steht: nur in der App prüfbar.
  });
});

// ── Suche, Spielerbuch, Bedienung (Punkt 5; Tabelle Schritte 11–12) ─────────

describe('Suche und Spieler-Export', () => {
  it('Schritt 11: die Suche findet den freien Text, das Handout und Hagrim', () => {
    const word = searchWorld(data(), 'Grauzwerge').find((hit) => hit.sort === 'prep');
    expect(word?.href).toBe('/abend');
    expect(searchWorld(data(), 'Brief an Varek').some((hit) => hit.key.includes(w.handoutId))).toBe(
      true,
    );
    const hagrim = searchWorld(data(), 'Hagrim').find((hit) => hit.entity?.id === w.hagrimId);
    expect(hagrim).toBeDefined();
    // Am Spieltisch öffnet der Treffer das Seitenblatt – die Adresse bleibt „/“ (die Suche gibt
    // einem Eintrag sein Blatt wie `shell/dialogs.tsx`).
    expect(searchOpens({ sheetId: hagrim!.entity!.id }, '/')).toEqual({
      type: 'sheet',
      key: w.hagrimId,
    });
  });

  it('Schritt 12: das Spielerbuch zeigt nichts Geheimes, aber die gegangenen Orte', () => {
    const book = JSON.stringify(playerBook(data()));
    expect(book).not.toContain('Hinterhalt');
    expect(book).not.toContain('Am Weg:');
    expect(book).not.toContain('aus:');
    expect(book).not.toContain('Sporenhalle');
    for (const entry of Object.values(data().chronicle))
      if (entry.secret && entry.text.length > 12) expect(book).not.toContain(entry.text);
    expect(knownPlaceIds(data()).has(w.goal.id)).toBe(true);
    expect(book).toContain('Nachtzinne');
    // Drucken von Spielerbuch und Handout: nur in der App prüfbar.
  });

  it('Punkt 5: Tasten, Nachsehen, Brett, Rückweg', () => {
    // 5.1: Wahl+5 in einem Textfeld bleibt ein Zeichen (am Mac „[“).
    const went: string[] = [];
    let prevented = 0;
    const event: AreaKeyEvent = {
      code: 'Digit5',
      altKey: true,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      target: { closest: (s: string) => (s.split(',').some((p) => p.trim() === 'textarea') ? {} : null) },
      preventDefault: () => prevented++,
    };
    expect(handleAreaKey(event, true, ['/a', '/b', '/c', '/d', '/e'], (p) => went.push(p))).toBe(
      false,
    );
    expect([went, prevented]).toEqual([[], 0]);
    // 5.3: Ein Artikel aus der Suche öffnet am Tisch über dem Tisch.
    const article = createArticle(db, {
      title: 'Die Sage vom Sporenkönig',
      text: 'Einst herrschte ein König über die Pilze der Weite.',
    })!;
    const hit = searchWorld(data(), 'Sporenkönig').find((h) => h.key === `article:${article.id}`)!;
    expect(searchOpens(hit, '/')).toEqual({ type: 'article', id: article.id });
    // 5.3: Brett verschieben, Blatt öffnen und schließen – der Ausschnitt bleibt.
    forgetBoards();
    const view: BoardView = { x: -200, y: 80, k: 0.9 };
    keepOnBoard('fadenbrett:view', view);
    openSheet(w.varekId);
    expect(sheetStack()).toEqual([w.varekId]);
    closeSheet();
    expect(keptOnBoard<BoardView>('fadenbrett:view')).toEqual(view);
    // 5.4: Aus der Begegnung führt ein Klick zum Tisch.
    const page = `/begegnungen/${w.journeyEncounterId}`;
    expect(pageBack(data(), stepTrail(stepTrail([], '/'), page), page)).toEqual({
      href: '/',
      label: 'Spieltisch',
    });
    // Dass die Fenster wirklich über dem Tisch aufgehen, Zoom und Rollen der Hexkarte: nur in der
    // App prüfbar (die gemerkte Ansicht selbst prüft erkundung/prep.test.ts).
  });
});

// ── Sichern und Wiederherstellen (Tabelle Schritt 13) ───────────────────────

describe('Sichern und Wiederherstellen', () => {
  it('Schritt 13: Sicherung, danach etwas geändert, eingespielt – alle Dateien wie gesichert', async () => {
    const saved = data();
    const backup = serializeBackup(saved);
    // „Jetzigen Stand vorher sichern“ ist eine zweite Sicherung über denselben Weg.
    const before = serializeBackup(saved);
    expect(parseBackupText(before).data.campaign.name).toBe('Testwelt');

    // Danach wird weitergearbeitet.
    db.put('entities', createEntity({ kind: 'person', name: 'Nachzügler' }));
    patchStory(db, w.storyId, { text: 'Ganz anders.' });

    // Einspielen – mit laufendem Abgleich: Der gemeinsame Stand wird vorher verworfen.
    const marks: unknown[] = [];
    setActiveSync({
      engine: { hold: async (work: () => Promise<void>) => work() },
      port: {
        state: async () => ({ link: { repo: 'x' } }),
        mark: async (input: unknown) => void marks.push(input),
      },
      root: '/kampagne',
    } as never);
    try {
      const restored = parseBackupText(backup);
      expect(restored.skipped).toEqual([]);
      expect(restored.repaired).toBe(0);
      await replaceAllForSync(db, restored.data);
    } finally {
      setActiveSync(null);
    }
    expect(marks).toEqual([{ root: '/kampagne', dropBase: true }]);
    expect(filesOf(data())).toEqual(filesOf(saved));
    expect(Object.values(data().entities).some((e) => e.name === 'Nachzügler')).toBe(false);
    // Auf der Platte ebenso: neu geöffnet gleicht jede Datei der Sicherung, die Probe-Session ist da.
    await db.flush();
    db.close();
    db = await CampaignDb.open(store);
    expect(filesOf(data())).toEqual(filesOf(saved));
    expect(Object.values(data().sessions)).toHaveLength(1);
    expect(data().chronicle[Object.keys(saved.chronicle)[0]!]).toBeDefined();
    // Nichts still gelöscht: Es gibt genau so viele Dateien wie Dokumente in der Sicherung.
    const docs = filesOf(saved).parts.join('').match(/"c":"/g)?.length ?? 0;
    const onDisk = [...store.files.keys()].filter((p) => p.includes('/')).length;
    expect(onDisk).toBe(docs);
  });
});
