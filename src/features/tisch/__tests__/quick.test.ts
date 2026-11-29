import { describe, expect, it } from 'vitest';
import { CampaignDb } from '../../../data/db';
import { demoCampaign } from '../../../data/__fixtures__/demoWorld';
import { MemoryStore } from '../../../data/store';
import { entitiesOfKind, runningTimers } from '../../../domain/derive';
import { recognizeEntry } from '../../../domain/recognize';
import { castSpell } from '../commands';
import { recordFiled } from '../../chronik/actions';
import { ChronicleEntrySchema, createEntity } from '../../../domain/schema';
import {
  QUICK_OPTIONS,
  lineAfterHandgrip,
  lootPreset,
  moveNote,
  otherKindRequest,
  placeIn,
  quickChoiceOf,
  quickMatches,
  meetNewName,
  quickPlan,
  quickSuggestions,
  restKindIn,
  restModeOfRecognized,
  routeOf,
  slashOf,
} from '../quick';
import { casterFromRefs, concentrationOf, spellLabelFrom, spellTitle } from '../spells';
import { withName } from '../journalInsert';
import { WHO_KINDS } from '../../chronik/recordDraft';
import { enterAction, pickRows } from '../../../domain/pick';
import { stubRows } from '../../../domain/stub';
import { addFromWriting } from '../../welt/writing';

async function demoDb() {
  return CampaignDb.create(new MemoryStore(), demoCampaign());
}
const named = (db: CampaignDb, kind: 'person' | 'place' | 'character', name: string) =>
  entitiesOfKind(db.getSnapshot(), kind).find((e) => e.name === name)!;

describe('Kurzwahl „/“ in der Mitschrift', () => {
  it('liest Kürzel und Rest', () => {
    expect(slashOf('Notiz')).toBeNull();
    expect(slashOf('/or')).toEqual({ query: 'or', rest: '', typing: true });
    expect(slashOf('/ort nach Dornhafen')).toEqual({
      query: 'ort',
      rest: 'nach Dornhafen',
      typing: false,
    });
  });

  it('findet Arten über Namen und Wörter, ohne Kürzel alle', () => {
    expect(quickMatches('')).toHaveLength(QUICK_OPTIONS.length);
    expect(quickMatches('ort')[0]!.choice).toBe('travel');
    expect(quickMatches('zau')[0]!.choice).toBe('spell');
    expect(quickMatches('beu')[0]!.choice).toBe('loot');
    expect(quickMatches('haltung')[0]!.choice).toBe('attitude');
    // Groß/klein und Umlaute zählen nicht.
    expect(quickMatches('GERUCHT')[0]!.choice).toBe('rumor');
    expect(quickChoiceOf('tot')?.choice).toBe('fate');
    expect(quickChoiceOf('')).toBeNull();
  });

  it('kennt jede Art des Festhaltens und dazu Zauber', () => {
    const choices = QUICK_OPTIONS.map((option) => option.choice);
    expect(new Set(choices).size).toBe(choices.length);
    expect(choices).toContain('spell');
    expect(choices).toContain('trade');
    expect(QUICK_OPTIONS.every((option) => option.label && !/^[a-z]/.test(option.label))).toBe(
      true,
    );
  });

  it('führt Ortswechsel, Rast, Handel und Zauber zu ihrem Handgriff', () => {
    expect(routeOf('travel')).toBe('move');
    expect(routeOf('rest')).toBe('rest');
    expect(routeOf('trade')).toBe('shop');
    expect(routeOf('spell')).toBe('spell');
    expect(routeOf('fate')).toBe('record');
    expect(restKindIn('kurze Rast am Fluss')).toBe('short');
    expect(restKindIn('Rast')).toBe(null);
    expect(restKindIn('Lager am Fluss')).toBe('camp');
    expect(restKindIn('lange Rast')).toBe('long');
    // Wie beim Erkennen: „lange Rast“ geht vor dem Lager, nur ganze Wörter zählen.
    expect(restKindIn('lange Rast am Lagerfeuer')).toBe('long');
    expect(restKindIn('Rast in der Lagerhalle')).toBe(null);
    expect(restKindIn('Rast im Zelt')).toBe('camp');
  });
});

describe('Festhalten aus der Mitschrift', () => {
  it('findet den Ort eines Ortswechsels im Satz', async () => {
    const db = await demoDb();
    const dornhafen = named(db, 'place', 'Dornhafen');
    expect(placeIn(db.getSnapshot(), 'weiter nach Dornhafen', [])).toBe(dornhafen.id);
    expect(placeIn(db.getSnapshot(), 'weiter, irgendwohin', [])).toBeNull();
    // Der ganze Name ohne Groß/Klein zählt, ein Teil davon nie.
    const raben = named(db, 'place', 'Zum Salzigen Raben');
    expect(placeIn(db.getSnapshot(), 'rüber zum salzigen raben', [])).toBe(raben.id);
    expect(placeIn(db.getSnapshot(), 'rüber zum Raben', [])).toBeNull();
  });

  it('hält ohne Rückfrage fest, wenn nichts fehlt', async () => {
    const db = await demoDb();
    const voss = named(db, 'person', 'Hauptmann Voss');
    const data = db.getSnapshot();
    const plan = quickPlan(data, { text: 'Hauptmann Voss ist tot.', refs: [] }, { choice: 'fate' });
    expect(plan.direct).not.toBeNull();
    expect(plan.direct![0]).toMatchObject({ kind: 'fate', fate: { entityId: voss.id } });
  });

  it('übernimmt einen erkannten Vorschlag mit seinen Angaben', async () => {
    const db = await demoDb();
    const data = db.getSnapshot();
    const item = recognizeEntry(data, 'Hauptmann Voss ist tot.').find((r) => r.kind === 'fate')!;
    const plan = quickPlan(
      data,
      { text: 'Hauptmann Voss ist tot.', refs: [] },
      { recognized: item },
    );
    expect(plan.direct?.[0]?.kind).toBe('fate');
  });

  it('fragt nach, wenn etwas fehlt – mit Art und Text', async () => {
    const db = await demoDb();
    const plan = quickPlan(
      db.getSnapshot(),
      { text: 'Hauptmann Voss mag uns nicht mehr', refs: [] },
      { choice: 'attitude' },
    );
    expect(plan.direct).toBeNull();
    expect(plan.parts[0]!.choice).toBe('attitude');
    // „Wer“ steht schon da: genau eine Person ist genannt.
    expect(plan.parts[0]!.draft.whoId).toBe(named(db, 'person', 'Hauptmann Voss').id);
  });
});

describe('Zauber am Tisch', () => {
  it('läuft als Wirkung, schreibt eine Zeile und beendet eine alte Konzentration', async () => {
    const db = await demoDb();
    const caster = entitiesOfKind(db.getSnapshot(), 'character')[0]!;
    expect(casterFromRefs(db.getSnapshot(), [caster.id])).toBe(caster.id);
    const first = castSpell(db, {
      casterId: caster.id,
      label: 'Segen',
      minutes: 1,
      concentration: true,
    });
    expect(concentrationOf(db.getSnapshot(), caster.id).map((t) => t.id)).toEqual([first.timer.id]);
    const second = castSpell(db, {
      casterId: caster.id,
      label: 'Unsichtbarkeit',
      minutes: 60,
      concentration: true,
    });
    expect(second.ended.map((t) => t.id)).toEqual([first.timer.id]);
    const data = db.getSnapshot();
    expect(runningTimers(data).map((t) => t.label)).toEqual(['Unsichtbarkeit']);
    expect(spellTitle(data, second.timer)).toBe(`${caster.name}: Unsichtbarkeit`);
    const line = Object.values(data.chronicle).find((e) => e.text.includes('Unsichtbarkeit'))!;
    expect(line.text).toContain('Segen endet');
    expect(line.refs).toContain(caster.id);

    second.undo();
    const back = db.getSnapshot();
    expect(runningTimers(back).map((t) => t.label)).toEqual(['Segen']);
    expect(Object.values(back.chronicle).some((e) => e.text.includes('Unsichtbarkeit'))).toBe(
      false,
    );
  });
});

describe('Namen aus der Leiste in die Mitschrift', () => {
  it('setzt den Namen an den Anfang einer leeren Zeile, sonst dahinter', () => {
    expect(withName('', 'Mira')).toBe('Mira ');
    expect(withName('Mira schleicht,  ', 'Brann')).toBe('Mira schleicht, Brann ');
  });
});

describe('Zauber aus dem Satz', () => {
  it('nimmt den Wirker und „wirkt“ heraus', () => {
    expect(spellLabelFrom('Corrin wirkt Unsichtbarkeit', 'Corrin')).toBe('Unsichtbarkeit');
    expect(spellLabelFrom('corrin: Segen', 'Corrin')).toBe('Segen');
    expect(spellLabelFrom('Feuerball', null)).toBe('Feuerball');
  });
});

describe('Stolpersteine aus dem Rundgang', () => {
  it('nimmt bei „Wessen Haltung“ nicht den Gefährten, der nur handelt', async () => {
    const db = await demoDb();
    const data = db.getSnapshot();
    const voss = named(db, 'person', 'Hauptmann Voss');
    const corrin = entitiesOfKind(data, 'character')[0]!;
    const plan = quickPlan(
      data,
      { text: `Hauptmann Voss ist jetzt freundlich, weil ${corrin.name} ihm half`, refs: [] },
      { choice: 'attitude' },
    );
    expect(plan.parts[0]!.draft.whoId).toBe(voss.id);
  });

  it('lässt die Anmerkung eines Ortswechsels leer, wenn nur der Ort im Satz steht', async () => {
    const db = await demoDb();
    const data = db.getSnapshot();
    const hafen = named(db, 'place', 'Dornhafen').id;
    expect(moveNote(data, 'Dornhafen', hafen)).toBe('');
    expect(moveNote(data, 'weiter nach Dornhafen.', hafen)).toBe('');
    expect(moveNote(data, 'nach Dornhafen, die Wache folgt', hafen)).toBe(
      'nach Dornhafen, die Wache folgt',
    );
    expect(moveNote(data, 'irgendwohin', null)).toBe('irgendwohin');
  });
});

describe('Aus der ganzen Session', () => {
  it('„/beute 30 Gold für …“ füllt Gold und Empfänger vor', async () => {
    const db = await demoDb();
    const data = db.getSnapshot();
    const mate = entitiesOfKind(data, 'character')[0]!;
    expect(lootPreset(data, `Beutel der Söldner, 30 Gold für ${mate.name}`, [])).toEqual({
      text: `Beutel der Söldner, für ${mate.name}`,
      gold: 30,
      toId: mate.id,
    });
    expect(lootPreset(data, 'ein alter Kompass', [])).toEqual({
      text: 'ein alter Kompass',
      gold: null,
      toId: null,
    });
  });

  it('bietet „Begegnung“ an, wenn die Gruppe jemanden noch nicht kennt – und hält sie fest', async () => {
    const db = await demoDb();
    const stranger = db.put(
      'entities',
      createEntity({ kind: 'person', name: 'Ilvara Schattenhand', person: { met: false } }),
    );
    const text = 'Ilvara Schattenhand bittet die Gruppe um Hilfe';
    const offers = quickSuggestions(db.getSnapshot(), text, []);
    const meeting = offers.find((item) => item.kind === 'meeting')!;
    expect(meeting.label).toBe('Begegnung: Ilvara Schattenhand');
    const plan = quickPlan(db.getSnapshot(), { text, refs: [] }, { recognized: meeting });
    expect(plan.direct).not.toBeNull();
    recordFiled(db, plan.direct!);
    const after = db.getSnapshot().entities[stranger.id]!;
    expect(after.kind === 'person' && after.person.met).toBe(true);
    // Danach kein Angebot mehr.
    expect(quickSuggestions(db.getSnapshot(), text, []).some((i) => i.kind === 'meeting')).toBe(
      false,
    );
  });
});

describe('Handgriffe aus der Mitschrift', () => {
  it('leert die Zeile nie sofort: Rast, freie Zeit und Handel lassen die Worte stehen', () => {
    expect(lineAfterHandgrip(routeOf('rest'))).toBe('keep');
    expect(lineAfterHandgrip(routeOf('downtime'))).toBe('keep');
    expect(lineAfterHandgrip(routeOf('trade'))).toBe('keep');
    // Beute, Vermutung, Ortswechsel und Zauber nehmen den Satz mit und leeren erst danach.
    for (const choice of ['loot', 'guess', 'travel', 'spell', 'note'] as const)
      expect(lineAfterHandgrip(routeOf(choice))).toBe('onSaved');
  });

  it('„Als andere Art …“ behält, was der Notiz eigen ist', () => {
    const note = ChronicleEntrySchema.parse({
      id: 'n1',
      at: 500,
      text: 'Die Wirtin ist die Spionin.',
      secret: true,
      storyId: 'g1',
      precision: 'approx',
    });
    expect(otherKindRequest(note, note.text, ['p1'])).toEqual({
      text: 'Die Wirtin ist die Spionin.',
      refs: ['p1'],
      at: 500,
      replaces: 'n1',
      secret: true,
      storyId: 'g1',
      precision: 'approx',
    });
  });
});

describe('Ein spontaner Name entsteht, wo er genannt wird (Vision 5.2)', () => {
  it('Festhalten → Begegnung → „Hagrim“ + Eingabetaste legt einen Platzhalter an; Rückgängig nimmt ihn zurück', async () => {
    const db = await demoDb();
    // Das Feld „Getroffen“ nimmt Personen und legt an, was fehlt.
    const rows = pickRows(db.getSnapshot(), {
      query: 'Hagrim',
      kinds: WHO_KINDS.attitude,
      create: true,
      onlyKinds: true,
    });
    const action = enterAction(rows, null, 'Hagrim');
    expect(action).toEqual({ type: 'create', kind: 'person' });
    // Die Eingabetaste im kleinen Formular legt an – über `addFromWriting`.
    const made = addFromWriting(db, { name: 'Hagrim', kind: 'person' })!;
    expect(made.created).toBe(true);
    expect(stubRows(db.getSnapshot()).some((row) => row.entity.id === made.entity.id)).toBe(true);
    // Ein zweites Mal entsteht kein zweiter Eintrag.
    expect(addFromWriting(db, { name: 'hagrim', kind: 'person' })!.created).toBe(false);
    made.undo();
    expect(db.getSnapshot().entities[made.entity.id]).toBeUndefined();
  });

  it('die Mitschrift bietet einen eindeutig neuen Namen zum Anlegen an – nie geraten', async () => {
    const db = await demoDb();
    const text = 'Am Tor wartet ein Fährmann namens Hagrim';
    const offer = quickSuggestions(db.getSnapshot(), text, []).find((item) => item.newName);
    expect(offer?.label).toBe('„Hagrim“ neu anlegen als Begegnung');
    // Ein großgeschriebenes Wort allein ist kein Name.
    expect(
      quickSuggestions(db.getSnapshot(), 'Die Gruppe sieht Rauch über dem Hafen', []).some(
        (item) => item.newName,
      ),
    ).toBe(false);
  });

  it('„neu anlegen als Begegnung“ legt an und hält fest; Rückgängig nimmt beides zurück', async () => {
    const db = await demoDb();
    const text = 'Am Tor wartet ein Fährmann namens Hagrim';
    const offer = quickSuggestions(db.getSnapshot(), text, []).find((item) => item.newName)!;
    const before = Object.keys(db.getSnapshot().chronicle).length;
    const met = meetNewName(db, offer, { text, refs: [] })!;
    expect(met.created).toBe(true);
    const after = db.getSnapshot();
    const hagrim = Object.values(after.entities).find((entity) => entity.name === 'Hagrim')!;
    expect(hagrim.kind).toBe('person');
    expect(hagrim.kind === 'person' && hagrim.person.met).toBe(true);
    expect(met.entries.some((entry) => entry.kind === 'meeting')).toBe(true);
    expect(Object.keys(after.chronicle).length).toBe(before + met.entries.length);
    met.undo();
    expect(db.getSnapshot().entities[hagrim.id]).toBeUndefined();
    expect(Object.keys(db.getSnapshot().chronicle).length).toBe(before);
  });
});

describe('Rast aus der Mitschrift (Rasten nach Nimble)', () => {
  it('richtet eine Nacht ohne nähere Angabe nach dem Ort', () => {
    const base = {
      entities: {
        inn: {
          id: 'inn',
          kind: 'place',
          name: 'Gasthaus',
          place: { safeRest: true, room: false, parentId: null },
        },
      },
      journeys: {},
      state: { placeId: 'inn', groups: [], leadId: null },
    } as unknown as Parameters<typeof restModeOfRecognized>[0];
    expect(restModeOfRecognized(base, 'Wir rasten über Nacht', { long: true })).toBe('long');
    expect(restModeOfRecognized(base, 'Nachtlager', { long: false, camp: true })).toBe('camp');
    expect(restModeOfRecognized(base, 'kurze Rast', { long: false })).toBe('short');
    const wild = { ...base, state: { ...base.state, placeId: null } };
    expect(restModeOfRecognized(wild, 'Wir rasten über Nacht', { long: true })).toBe('camp');
    // Ausdrücklich „Lange Rast“ bleibt lang – auch ohne sicheren Ort (nie einschränken).
    expect(restModeOfRecognized(wild, 'Lange Rast', { long: true })).toBe('long');
  });
});
