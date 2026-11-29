import { describe, expect, it } from 'vitest';
import { emptyRecipe } from '../../domain/crafting';
import { readDatePoint } from '../../domain/lifespan';
import { fromTime } from '../../domain/time/calendar';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { createEntity, createSession, type CampaignData, type Entity } from '../../domain/schema';
import { lkExportFixture } from './__fixtures__/lkExport';
import {
  applyLkImport,
  canUndoLkImport,
  chooseMeant,
  createArticle,
  createNamedEntity,
  lastLkImport,
  savePageText,
  syncFacts,
  takeDrift,
  undoLkImport,
} from './actions';
import { planLkImport } from './apply';
import {
  articleFacts,
  UNRESOLVED,
  articleShare,
  boxDrift,
  factField,
  fromBox,
  kindFromFolder,
  kindFromText,
  nameParts,
  pendingFacts,
  planFacts,
  statedKind,
  statusFromText,
} from './facts';
import { convertLkExport } from './lkexport';

const imported = (): CampaignData =>
  planLkImport(elarisCampaign(), convertLkExport(lkExportFixture())).data;

/** `beforeCampaign`: ohne Sessions – vor Beginn der Mitschrift setzt der Steckbrief alles still. */
async function setup(options: { beforeCampaign?: boolean } = {}) {
  const start = imported();
  const db = await CampaignDb.create(
    new MemoryStore(),
    options.beforeCampaign ? { ...start, sessions: {} } : start,
  );
  const data = () => db.getSnapshot();
  const entity = <K extends Entity['kind']>(name: string, kind: K) =>
    Object.values(data().entities).find((e) => e.name === name && e.kind === kind) as Extract<
      Entity,
      { kind: K }
    >;
  /** Schreibt den Text der ersten Seite eines Artikels. */
  const write = (articleId: string, text: string) =>
    savePageText(db, articleId, data().articles[articleId]!.docs[0]!.id, text);
  const relations = () =>
    Object.values(data().relations)
      .map((r) => `${r.from} ${r.type} ${r.to}${r.articleId ? ` (${r.articleId})` : ''}`)
      .sort();
  return { db, data, entity, write, relations };
}

describe('Steckbrief lesen', () => {
  it('kennt die Bezeichnungen je Art von Eintrag', () => {
    expect(factField('person', 'Aufenthaltsort')).toBe('whereabouts');
    expect(factField('person', 'TITEL')).toBe('role');
    expect(factField('person', 'Zugehörigkeit')).toBe('membership');
    // Dasselbe Wort heißt je nach Eintrag etwas anderes.
    expect(factField('person', 'Ort')).toBe('whereabouts');
    expect(factField('place', 'Ort')).toBe('location');
    expect(factField('item', 'Ort')).toBe('owner');
    expect(factField('faction', 'Führung')).toBe('leader');
    // Was Wayfarer nicht kennt, lässt es in Ruhe.
    expect(factField('person', 'Haare')).toBeNull();
    expect(factField('character', 'Titel')).toBeNull();
  });

  it('liest die Art aus einem Wort', () => {
    expect(kindFromText('Dorf')).toBe('place');
    expect(kindFromText('Rebellenfraktion')).toBe('faction');
    expect(kindFromText('Religiöse Bewegung / Kult')).toBe('faction');
    expect(kindFromText('Gladiatorenarena')).toBe('place');
    expect(kindFromText('Stadt am Fluss')).toBe('place');
    expect(kindFromText('Person')).toBe('person');
    expect(kindFromText('Adelshaus')).toBe('family');
    // Kurze Wörter zählen nur ganz, nicht als Ende eines anderen Wortes.
    expect(kindFromText('Pirat')).toBeNull();
    expect(kindFromText('Natürlicher Trabant')).toBeNull();
    expect(kindFromText('')).toBeNull();
  });

  it('liest Zustand und Namensteile', () => {
    expect(statusFromText('Lebendig')).toBe('alive');
    expect(statusFromText('Verletzt')).toBe('alive');
    expect(statusFromText('tot')).toBe('dead');
    expect(statusFromText('Verschollen seit dem Winter')).toBe('missing');
    expect(statusFromText('Totengräber')).toBeNull();
    expect(statusFromText('schlecht gelaunt')).toBeNull();
    expect(nameParts('Hohenfurt, Hafenviertel')).toEqual(['Hohenfurt', 'Hafenviertel']);
    expect(nameParts('Der Speicher - Kammer 3 (oben)')).toEqual(['Der Speicher', 'Kammer 3']);
    expect(nameParts('Mira und Odo')).toEqual(['Mira', 'Odo']);
  });
});

describe('Steckbrief speist die Welt', () => {
  it('trägt bei einer Person ein, was im Steckbrief steht', async () => {
    const { db, data, entity, write, relations } = await setup({ beforeCampaign: true });
    const before = entity('Vera Kohl', 'person');
    expect(before.person.role).toBe('');
    write(
      'vera0001',
      [
        '> [!steckbrief]',
        '> Titel: Hafenmeisterin',
        '> Spezies: Halbling - 41 Jahre',
        '> Status: Verletzt',
        '> Aufenthaltsort: Hohenfurt, Hafenviertel',
        '> Herkunft: aus Hohenfurt',
        '> Zugehörigkeit: Die Aalfischer',
        '> Arbeitet bei: [[Zum Krummen Aal]]',
        '> Haare: grau',
        '',
        'Sie führt Buch über jedes Boot.',
      ].join('\n'),
    );
    const sync = syncFacts(db, ['vera0001']);
    const vera = entity('Vera Kohl', 'person');
    expect(vera.person).toMatchObject({
      role: 'Hafenmeisterin',
      species: 'Halbling',
      speciesId: null,
      status: 'alive',
      // Von zwei genannten Orten zählt der genauere.
      placeId: 'lk-hafen001',
      // Die Herkunft gilt als Zuhause, solange kein Wohnort dasteht.
      homeId: 'lk-hohenf01',
      workplaceId: 'lk-aal00001',
    });
    // Der Eintrag merkt sich, was er aus dem Steckbrief hat – mit dem Wortlaut von dort.
    expect(vera.fromArticle).toEqual({
      role: 'Hafenmeisterin',
      species: 'Halbling',
      status: 'Verletzt',
      placeId: 'Hohenfurt, Hafenviertel',
      homeId: 'aus Hohenfurt',
      workplaceId: 'Zum Krummen Aal',
      'member>lk-fischer1': '1',
    });
    expect(relations()).toContain(`${vera.id} member lk-fischer1 (vera0001)`);
    expect(sync.created).toEqual([]);
    expect(sync.changed).toHaveLength(1);
    expect(sync.changed[0]!.changes).toEqual([
      'Beruf oder Rolle: Hafenmeisterin',
      'Spezies: Halbling',
      'Aufenthaltsort: Hafenviertel',
      'Zuhause: Hohenfurt',
      'Arbeitet bei: Zum Krummen Aal',
      'Gehört zu: Die Aalfischer',
    ]);

    // Ein zweiter Lauf ändert nichts mehr.
    const rev = vera.rev;
    const again = syncFacts(db, ['vera0001']);
    expect(again.changed).toEqual([]);
    expect(entity('Vera Kohl', 'person').rev).toBe(rev);

    // Der Steckbrief ändert sich: Der Wohnort geht der Herkunft vor, die Zugehörigkeit fällt weg.
    write(
      'vera0001',
      ['> [!steckbrief]', '> Herkunft: Hohenfurt', '> Wohnort: Der Speicher', '> Status: tot'].join(
        '\n',
      ),
    );
    syncFacts(db, ['vera0001']);
    const later = entity('Vera Kohl', 'person');
    expect(later.person).toMatchObject({ homeId: 'lk-speich01', status: 'dead' });
    // Was nicht mehr im Steckbrief steht, bleibt als Angabe stehen, gilt aber nicht mehr als gelesen.
    expect(later.person.role).toBe('Hafenmeisterin');
    expect(later.fromArticle).toEqual({ homeId: 'Der Speicher', status: 'tot' });
    expect(relations().some((r) => r.includes('(vera0001)'))).toBe(false);

    // Zurücknehmen stellt den Eintrag wieder her.
    sync.undo();
    expect(data().entities[vera.id]).toMatchObject({
      person: before.person,
      aliases: before.aliases,
      fromArticle: {},
    });
  });

  it('liest Lebensdaten: Geboren, Alter, Gestorben', async () => {
    const { db, data, entity, write } = await setup();
    write(
      'vera0001',
      ['> [!steckbrief]', '> Alter: 34', '> Gestorben: 12. Tauwind 701'].join('\n'),
    );
    syncFacts(db, ['vera0001']);
    const vera = entity('Vera Kohl', 'person');
    const cal = data().campaign.calendar;
    expect(vera.born?.precision).toBe('year');
    expect(fromTime(cal, data().state.now).year - fromTime(cal, vera.born!.at).year).toBe(34);
    expect(vera.ended).toMatchObject({ precision: 'day' });
    expect(vera.fromArticle).toMatchObject({ born: '34', ended: '12. Tauwind 701' });
  });

  it('liest „Geboren: 650“ bei einer Person als Jahr, nicht als Alter', async () => {
    const { db, data, entity, write } = await setup();
    write('vera0001', ['> [!steckbrief]', '> Geboren: 650'].join('\n'));
    syncFacts(db, ['vera0001']);
    const vera = entity('Vera Kohl', 'person');
    const cal = data().campaign.calendar;
    // Das Jahr 650 der Zeitrechnung – nicht 650 Jahre vor heute.
    expect(vera.born).toEqual(readDatePoint(cal, '650', data().state.now));
    expect(fromTime(cal, data().state.now).year - fromTime(cal, vera.born!.at).year).not.toBe(650);
  });

  it('lässt stehen, was von Hand geändert wurde, bis der Artikel etwas anderes sagt', async () => {
    const { db, data, entity, write, relations } = await setup({ beforeCampaign: true });
    const text = (place: string) =>
      `> [!steckbrief]\n> Aufenthaltsort: ${place}\n> Zugehörigkeit: Die Aalfischer`;
    write('vera0001', text('Hafenviertel'));
    syncFacts(db, ['vera0001']);
    const vera = entity('Vera Kohl', 'person');
    expect(vera.person.placeId).toBe('lk-hafen001');

    // Am Tisch zieht Vera weiter und verlässt die Fischer – von Hand eingetragen.
    db.put('entities', { ...vera, person: { ...vera.person, placeId: 'lk-speich01' } });
    const membership = Object.values(data().relations).find((r) => r.articleId === 'vera0001')!;
    db.remove('relations', membership.id);
    // Der Artikel wird an anderer Stelle geändert; der Steckbrief sagt dasselbe wie zuvor.
    write('vera0001', `${text('Hafenviertel')}\n\nEin neuer Absatz.`);
    expect(syncFacts(db, ['vera0001']).changed).toEqual([]);
    expect(entity('Vera Kohl', 'person').person.placeId).toBe('lk-speich01');
    expect(relations().some((r) => r.includes('(vera0001)'))).toBe(false);

    // Erst wenn im Steckbrief etwas anderes steht, gilt wieder der Artikel.
    write('vera0001', text('Zum Krummen Aal'));
    expect(syncFacts(db, ['vera0001']).changed[0]!.changes).toEqual([
      'Aufenthaltsort: Zum Krummen Aal',
    ]);
    expect(entity('Vera Kohl', 'person').person.placeId).toBe('lk-aal00001');
  });

  it('erkennt eine Person an ihren Feldern, auch ohne das Feld „Art“', async () => {
    const { db, data, entity } = await setup();
    createArticle(db, {
      title: 'Brun Kesselflicker',
      text: '> [!steckbrief]\n> Spezies: Zwerg\n> Titel: Kesselflicker\n> Herkunft: Hohenfurt',
    });
    // Ein einzelnes Feld reicht nicht.
    const lone = createArticle(db, {
      title: 'Die Flusskrebse',
      text: '> [!steckbrief]\n> Volk: Krebse',
    })!;
    expect(statedKind(articleFacts(data().articles, data().articles[lone.id]!))).toBeNull();
    const sync = syncFacts(db);
    expect(sync.created.map((e) => `${e.kind} ${e.name}`)).toEqual(['person Brun Kesselflicker']);
    expect(entity('Brun Kesselflicker', 'person').person).toMatchObject({
      species: 'Zwerg',
      role: 'Kesselflicker',
      homeId: 'lk-hohenf01',
    });
  });

  it('zeigt, was noch nicht in der Welt steht, und legt Fehlendes auf einen Klick an', async () => {
    const { db, data, entity, write, relations } = await setup();
    expect(pendingFacts(data())).toEqual({
      changes: [],
      create: [],
      missing: [],
      ambiguous: [],
      held: [],
    });
    write(
      'vera0001',
      '> [!steckbrief]\n> Beruf: Hafenmeisterin\n> Zugehörigkeit: Die Lotsen\n> Aufenthaltsort: Alte Idee\n> Arbeitet bei: Lotsen',
    );
    write('mira0001', '> [!steckbrief]\n> Zugehörigkeit: Die Lotsen, Die Aalfischer');
    createArticle(db, { title: 'Graufels', text: '> [!steckbrief]\n> Art: Bergdorf' });

    const pending = pendingFacts(data());
    expect(pending.changes.map((c) => [c.entity.name, c.changes])).toEqual([
      ['Mira Tannhaus', ['Gehört zu: Die Aalfischer']],
      ['Vera Kohl', ['Beruf oder Rolle: Hafenmeisterin']],
    ]);
    expect(pending.create.map((c) => [c.article.title, c.kind])).toEqual([['Graufels', 'place']]);
    // Am häufigsten Genanntes zuerst.
    expect(pending.missing).toEqual([
      // Ein Name steht einmal da, auch wenn ihn zwei Felder nennen – mit oder ohne „Die“.
      {
        name: 'Die Lotsen',
        fields: ['membership', 'workplace'],
        kinds: ['faction', 'family', 'place'],
        articleIds: ['mira0001', 'vera0001'],
      },
      { name: 'Alte Idee', fields: ['whereabouts'], kinds: ['place'], articleIds: ['vera0001'] },
    ]);
    // Nur für einen Artikel gefragt, kommt nur dessen Teil.
    expect(pendingFacts(data(), ['vera0001']).changes.map((c) => c.entity.name)).toEqual([
      'Vera Kohl',
    ]);

    // „Die Lotsen“ entstehen neu; beide Steckbriefe zeigen sofort darauf.
    const lotsen = createNamedEntity(db, 'Die Lotsen', 'faction', ['mira0001', 'vera0001']);
    expect(lotsen.entity).toMatchObject({ kind: 'faction', name: 'Die Lotsen', lk: null });
    // Auch „Lotsen“ ohne „Die“ meint sie.
    expect(entity('Vera Kohl', 'person').person.workplaceId).toBe(lotsen.entity.id);
    expect(relations()).toEqual(
      expect.arrayContaining([
        `lk-mira0001 member ${lotsen.entity.id} (mira0001)`,
        `lk-vera0001 member ${lotsen.entity.id} (vera0001)`,
      ]),
    );
    // Zu „Alte Idee“ gibt es einen Artikel ohne Eintrag: Er wird der Artikel des neuen Ortes.
    const idea = createNamedEntity(db, 'Alte Idee', 'place', ['vera0001']);
    expect(idea.entity.lk).toEqual({ resourceId: 'entwurf1', title: 'Alte Idee' });
    expect(entity('Vera Kohl', 'person').person.placeId).toBe(idea.entity.id);
    expect(pendingFacts(data()).missing).toEqual([]);

    // Zurücknehmen entfernt den Eintrag und was auf ihn zeigte.
    idea.undo();
    expect(data().entities[idea.entity.id]).toBeUndefined();
    expect(entity('Vera Kohl', 'person').person.placeId).toBeNull();
  });

  it('wertet die Steckbriefe bei der Übernahme gleich mit aus', async () => {
    const before = elarisCampaign();
    const db = await CampaignDb.create(new MemoryStore(), before);
    const plan = planLkImport(before, convertLkExport(lkExportFixture()));
    applyLkImport(db, plan, 'welt.lk', { facts: true });
    // Nichts mehr offen: Was die Steckbriefe der Übernahme sagen, steht schon in der Welt.
    expect(pendingFacts(db.getSnapshot()).changes).toEqual([]);
    expect(lastLkImport()?.facts).toEqual({
      created: expect.any(Number),
      changed: expect.any(Number),
    });
    // Die Übernahme lässt sich weiterhin als Ganzes zurücknehmen.
    expect(canUndoLkImport(db)).toBe(true);
    expect(undoLkImport(db)).toBe(true);
    expect(Object.keys(db.getSnapshot().articles)).toEqual([]);
  });

  it('lässt von Hand eingetragene Beziehungen in Ruhe', async () => {
    const { db, write, relations } = await setup();
    // Odo gehört schon zu den Aalfischern – von der Übernahme, nicht aus dem Steckbrief.
    expect(relations()).toContain('lk-odo00001 member lk-fischer1');
    write('odo00001', '> [!steckbrief]\n> Zugehörigkeit: Die Aalfischer');
    syncFacts(db, ['odo00001']);
    expect(relations().filter((r) => r.startsWith('lk-odo00001 member'))).toEqual([
      'lk-odo00001 member lk-fischer1',
    ]);
    write('odo00001', 'Ohne Steckbrief.');
    syncFacts(db, ['odo00001']);
    expect(relations()).toContain('lk-odo00001 member lk-fischer1');
  });

  it('liest Lage, Sitz, Führung und Art bei Orten und Fraktionen', async () => {
    const { db, data, entity, write, relations } = await setup();
    write(
      'hafen001',
      [
        '> [!steckbrief]',
        '> Art: Stadtviertel',
        // Der Speicher liegt im Hafenviertel – umgekehrt geht es nicht.
        '> Liegt in: Der Speicher',
        '> Herrscher: Mira Tannhaus',
      ].join('\n'),
    );
    write(
      'fischer1',
      [
        '> [!steckbrief]',
        '> Art: Fischergilde',
        '> Sitz: Der Speicher',
        '> Führung: Jost Reuse, Die Alte vom Wehr',
      ].join('\n'),
    );
    syncFacts(db);
    const quarter = entity('Hafenviertel', 'place');
    expect(quarter.place).toMatchObject({ category: 'Stadtviertel', parentId: 'lk-hohenf01' });
    expect(Object.keys(quarter.fromArticle).sort()).toEqual(['category', 'rules<lk-mira0001']);
    const guild = entity('Die Aalfischer', 'faction');
    expect(guild.faction).toMatchObject({ category: 'Fischergilde', seatId: 'lk-speich01' });
    expect(relations()).toEqual(
      expect.arrayContaining([
        'lk-mira0001 rules lk-hafen001 (hafen001)',
        // Jost gehört schon von Hand zur Gilde: Seine Beziehung bleibt, wie der Spielleiter sie
        // eingetragen hat – der Steckbrief übernimmt sie nicht.
        'lk-jost0001 member lk-fischer1',
      ]),
    );
    expect(relations().filter((r) => r.startsWith('lk-jost0001'))).toHaveLength(1);
    // Wen es nicht gibt, nennt der Plan – angelegt wird niemand.
    const plan = planFacts(data(), data().articles.fischer1!, guild);
    expect(plan.readings.find((r) => r.field === 'leader')).toMatchObject({
      missing: ['Die Alte vom Wehr'],
      kinds: expect.arrayContaining(['person']),
    });
    expect(plan.changes).toEqual([]);
  });

  it('legt einen Eintrag an, wenn der Steckbrief die Art nennt', async () => {
    const { db, data, entity, write } = await setup();
    const village = createArticle(db, {
      title: 'Graufels',
      text: '> [!steckbrief]\n> Art: Bergdorf\n> Region: Hohenfurt\n\nEin Dorf am Hang.',
    })!;
    // Eine Person, die auf das neue Dorf zeigt – im selben Lauf.
    const smith = createArticle(db, {
      title: 'Bran Eisenhand',
      text: '> [!steckbrief]\n> Art: Person\n> Beruf: Schmied\n> Wohnort: Graufels',
    })!;
    // Kein Wort, das eine Art verrät: bleibt ein reiner Artikel.
    write('entwurf1', '> [!steckbrief]\n> Art: Natürlicher Trabant');
    expect(statedKind(articleFacts(data().articles, data().articles.entwurf1!))).toBeNull();

    const sync = syncFacts(db);
    expect(sync.created.map((e) => `${e.kind} ${e.name}`).sort()).toEqual([
      'person Bran Eisenhand',
      'place Graufels',
    ]);
    const place = entity('Graufels', 'place');
    expect(place.lk).toEqual({ resourceId: village.id, title: 'Graufels' });
    expect(place.place).toMatchObject({ category: 'Bergdorf', parentId: 'lk-hohenf01' });
    const person = entity('Bran Eisenhand', 'person');
    expect(person.lk?.resourceId).toBe(smith.id);
    expect(person.person).toMatchObject({ role: 'Schmied', homeId: place.id });

    // Zurücknehmen entfernt auch die neuen Einträge.
    sync.undo();
    expect(entity('Graufels', 'place')).toBeUndefined();
    expect(entity('Bran Eisenhand', 'person')).toBeUndefined();
    // Vorlagen bekommen nie einen Eintrag.
    expect(Object.values(data().entities).some((e) => e.lk?.resourceId === 'vorlage1')).toBe(false);
  });
  it('sagt, was ein Eintrag aus dem Steckbrief hat', () => {
    expect(
      articleShare({
        fromArticle: {
          role: 'Fischerin',
          speciesId: 'Mensch',
          species: 'Mensch',
          homeId: 'Hohenfurt',
          'sibling>abc': '1',
          'member<def': '1',
          unbekannt: 'x',
        },
      }),
    ).toEqual({ fields: ['Beruf oder Rolle', 'Spezies', 'Zuhause'], relations: 2 });
    expect(articleShare({ fromArticle: {} })).toEqual({ fields: [], relations: 0 });
  });
});

describe('Steckbrief: Pflanzen, Tiere, Gesteine und Berufe', () => {
  it('erkennt die neuen Arten am Wort', () => {
    expect(kindFromText('Heilkraut')).toBe('plant');
    expect(kindFromText('Pilz')).toBe('plant');
    expect(kindFromText('Reittier')).toBe('animal');
    expect(kindFromText('Tier')).toBe('animal');
    // „Quartier“ endet zwar auf „tier“, ist aber kein Tier.
    expect(kindFromText('Quartier')).toBeNull();
    expect(kindFromText('Edelstein')).toBe('mineral');
    expect(kindFromText('Eisenerz')).toBe('mineral');
    expect(kindFromText('Steinsalz')).toBe('mineral');
    expect(kindFromText('Handwerk')).toBe('profession');
    // Ein Trank ist ein Gegenstand, auch wenn er aus einem Kraut gemacht ist.
    expect(kindFromText('Trank')).toBe('item');
    // Gifte, Salben und Bücher sind von Hand gemacht: Gegenstände, auch aus Kräutern.
    expect(kindFromText('Kräutersalbe')).toBe('item');
    expect(kindFromText('Pflanzengift')).toBe('item');
    expect(kindFromText('Heilelixier')).toBe('item');
    expect(kindFromText('Zauberbuch')).toBe('item');
    expect(kindFromText('Blutbuche')).toBeNull();
    expect(factField('plant', 'Blütezeit')).toBe('season');
    expect(factField('animal', 'Verbreitung')).toBe('region');
    expect(factField('mineral', 'Preis')).toBe('price');
    expect(factField('profession', 'Werkzeug')).toBe('tool');
    expect(factField('person', 'Beruf')).toBe('profession');
  });

  it('speist Lebensraum, Vorkommen, Zeit, Seltenheit und Wert', async () => {
    const { db, data, entity } = await setup();
    const region = db.put(
      'entities',
      createEntity({ kind: 'place', name: 'Krummzahn-Sumpf' } as never),
    );
    const article = createArticle(db, {
      title: 'Mondkraut',
      text: '> [!steckbrief]\n> Art: Heilkraut\n> Lebensraum: Wald, Sümpfe\n> Vorkommen: Krummzahn-Sumpf\n> Blütezeit: Frühling\n> Seltenheit: selten\n> Preis: 5 Silber',
    })!;
    syncFacts(db, [article.id]);
    const herb = entity('Mondkraut', 'plant');
    expect(herb.plant).toMatchObject({
      category: 'Heilkraut',
      habitat: ['Wald', 'Sümpfe'],
      regionIds: [region.id],
      seasons: ['Frühling'],
      rarity: 'rare',
      price: 0.5,
    });
    expect(articleShare(herb).fields).toEqual([
      'Art',
      'Lebensraum',
      'Vorkommen',
      'Jahreszeit',
      'Seltenheit',
      'Wert',
    ]);
    // Ein zweiter Lauf ändert nichts.
    expect(planFacts(data(), data().articles[article.id]!, herb).changes).toEqual([]);
  });

  it('schlägt die Art nach dem Ordner vor', async () => {
    const { db, data } = await setup();
    const flora = createArticle(db, { title: 'Flora' })!;
    const herbs = createArticle(db, { title: 'Kräuter', parentId: flora.id })!;
    const herb = createArticle(db, { title: 'Mondkraut', parentId: herbs.id })!;
    const loose = createArticle(db, { title: 'Allerlei' })!;
    expect(kindFromFolder(data().articles, herb)).toEqual({ kind: 'plant', folder: 'Kräuter' });
    expect(kindFromFolder(data().articles, herbs)).toEqual({ kind: 'plant', folder: 'Flora' });
    expect(kindFromFolder(data().articles, loose)).toBeNull();
  });

  it('verbindet eine Person mit ihrem Beruf und behält ihn als Rolle', async () => {
    const { db, data, entity, write, relations } = await setup();
    const smith = db.put(
      'entities',
      createEntity({ kind: 'profession', name: 'Schmied' } as never),
    );
    write('vera0001', '> [!steckbrief]\n> Beruf: Schmied, Hafenmeisterin');
    syncFacts(db, ['vera0001']);
    const vera = entity('Vera Kohl', 'person');
    expect(vera.person.role).toBe('Schmied, Hafenmeisterin');
    expect(relations()).toContain(`${vera.id} practises ${smith.id} (vera0001)`);
    // Ein Beruf ohne Eintrag ist kein fehlender Eintrag.
    expect(pendingFacts(data()).missing).toEqual([]);
  });
});

describe('Steckbrief eines magischen Gegenstands', () => {
  it('speist Seltenheit, Art, Einstimmung und Ladungen in die Magie', async () => {
    const { db, data, entity } = await setup();
    const staff = createArticle(db, {
      title: 'Stab der Salzgrotte',
      text: [
        '> [!steckbrief]',
        '> Art: Stab',
        '> Seltenheit: selten',
        '> Art des magischen Gegenstands: Stab',
        '> Einstimmung: erfordert Einstimmung durch einen Zauberwirker',
        '> Ladungen: 7 Ladungen, 1W6+1 bei Morgengrauen',
      ].join('\n'),
    })!;
    syncFacts(db);
    const item = entity('Stab der Salzgrotte', 'item');
    expect(item.item.magic).toMatchObject({
      rarity: 'rare',
      type: 'Stab',
      attunement: { required: true, by: 'durch einen Zauberwirker' },
      charges: { max: 7, current: 7, recharge: '1W6+1 bei Morgengrauen' },
      identified: false,
      cursed: false,
    });
    expect(articleShare(item).fields).toEqual(
      expect.arrayContaining([
        'Seltenheit',
        'Art des magischen Gegenstands',
        'Einstimmung',
        'Ladungen',
      ]),
    );

    // Am Tisch verbraucht: Der Stand bleibt, auch wenn der Steckbrief neu gelesen wird.
    const magic = item.item.magic!;
    db.patch('entities', item.id, {
      item: { ...item.item, magic: { ...magic, charges: { ...magic.charges!, current: 2 } } },
    });
    syncFacts(db);
    expect(entity('Stab der Salzgrotte', 'item').item.magic?.charges?.current).toBe(2);

    // Mehr Ladungen im Text: neuer Höchstwert, der Stand bleibt.
    savePageText(
      db,
      staff.id,
      data().articles[staff.id]!.docs[0]!.id,
      '> [!steckbrief]\n> Art: Stab\n> Seltenheit: sehr selten\n> Ladungen: 10 (alle bei Morgengrauen)',
    );
    syncFacts(db);
    expect(entity('Stab der Salzgrotte', 'item').item.magic).toMatchObject({
      rarity: 'very-rare',
      charges: { max: 10, current: 2, recharge: 'alle bei Morgengrauen' },
    });
  });

  it('zieht die Seltenheit eines älteren Rezepts mit um, wenn der Steckbrief ihn magisch macht', async () => {
    const { db, data, entity } = await setup();
    const wand = createArticle(db, { title: 'Furtstab', text: '> [!steckbrief]\n> Art: Stab' })!;
    syncFacts(db);
    const before = entity('Furtstab', 'item');
    db.patch('entities', before.id, {
      item: { ...before.item, recipe: { ...emptyRecipe(), rarity: 'rare', consumable: true } },
    });
    savePageText(
      db,
      wand.id,
      data().articles[wand.id]!.docs[0]!.id,
      '> [!steckbrief]\n> Art: Stab\n> Ladungen: 3',
    );
    syncFacts(db);
    const after = entity('Furtstab', 'item').item;
    expect(after.magic).toMatchObject({ rarity: 'rare', consumable: true, charges: { max: 3 } });
    expect(after.recipe?.rarity).toBe('');
  });

  it('macht einen gewöhnlichen Gegenstand nicht von selbst magisch', async () => {
    const { db, entity } = await setup();
    createArticle(db, {
      title: 'Seil der Furt',
      text: '> [!steckbrief]\n> Art: Gegenstand\n> Preis: 1 GM',
    });
    syncFacts(db);
    expect(entity('Seil der Furt', 'item').item).toMatchObject({ magic: null, price: 1 });
    expect(factField('item', 'Seltenheit')).toBe('rarity');
    expect(factField('item', 'Ladungen')).toBe('charges');
  });
});

describe('Mehrdeutige Namen werden gemeldet, nicht still entschieden', () => {
  const place = (name: string) => createEntity({ kind: 'place', name });

  it('setzt bei zwei Orten gleichen Namens nichts und fragt; die Wahl macht den Text eindeutig', async () => {
    const { db, data, entity } = await setup();
    const a = db.put('entities', place('Kesselmark'));
    const b = db.put('entities', place('Kesselmark'));
    const article = createArticle(db, {
      title: 'Funkenhof',
      text: '> [!steckbrief]\n> Art: Dorf\n> Liegt in: Kesselmark\n',
    })!;
    syncFacts(db, [article.id]);
    expect(entity('Funkenhof', 'place').place.parentId).toBeNull();

    const pending = pendingFacts(data(), [article.id]);
    expect(pending.missing).toEqual([]);
    expect(
      pending.ambiguous.map((x) => [x.name, x.label, x.candidates.map((e) => e.id).sort()]),
    ).toEqual([['Kesselmark', 'Liegt in', [a.id, b.id].sort()]]);

    // Der Spielleiter wählt den zweiten: Er bekommt einen Artikel, der Steckbrief den Verweis.
    const chosen = chooseMeant(db, {
      articleId: article.id,
      label: 'Liegt in',
      name: 'Kesselmark',
      entityId: b.id,
    })!;
    expect(chosen).not.toBeNull();
    const target = data().entities[b.id]!.lk!.resourceId;
    // Der Verweis führt zu seinem Artikel (`linkIndex.linkTo` hängt die Kennung an, wo nötig).
    expect(data().articles[article.id]!.docs[0]!.text).toContain('Liegt in: [[Kesselmark');
    expect(data().articles[target]!.title).toBe('Kesselmark');
    expect(entity('Funkenhof', 'place').place.parentId).toBe(b.id);
    expect(pendingFacts(data(), [article.id]).ambiguous).toEqual([]);

    // Rückgängig: Text, Lage und der neue Artikel sind wie vorher.
    chosen.undo();
    expect(entity('Funkenhof', 'place').place.parentId).toBeNull();
    expect(data().articles[target]).toBeUndefined();
    expect(data().entities[b.id]!.lk).toBeNull();
    expect(data().articles[article.id]!.docs[0]!.text).not.toContain('[[');
  });

  it('vergisst Änderungen von Hand nicht, solange ein Name mehrdeutig ist', async () => {
    const { db, data, entity } = await setup();
    const a = db.put('entities', place('Rabenfurt'));
    const c = db.put('entities', place('Grauhain'));
    const article = createArticle(db, {
      title: 'Nebelhof',
      text: '> [!steckbrief]\n> Art: Dorf\n> Liegt in: Rabenfurt\n',
    })!;
    const hof = db.put('entities', {
      ...place('Nebelhof'),
      lk: { resourceId: article.id, title: 'Nebelhof' },
    });
    syncFacts(db, [article.id]);
    expect(entity('Nebelhof', 'place').place.parentId).toBe(a.id);
    // Von Hand umgehängt.
    const now = entity('Nebelhof', 'place');
    db.put('entities', { ...now, place: { ...now.place, parentId: c.id } });
    // Ein Zwilling taucht auf, dann verschwindet er wieder.
    const twin = db.put('entities', place('Rabenfurt'));
    syncFacts(db, [article.id]);
    expect(data().entities[hof.id]!.fromArticle.parentId).toBe('Rabenfurt');
    db.remove('entities', twin.id);
    syncFacts(db, [article.id]);
    expect(entity('Nebelhof', 'place').place.parentId).toBe(c.id);
  });

  it('legt eine von Hand gelöschte Beziehung nicht neu an, wenn ein Zwilling kam und ging', async () => {
    const { db, data } = await setup();
    const bund = db.put('entities', createEntity({ kind: 'faction', name: 'Die Wellenbinder' }));
    const article = createArticle(db, {
      title: 'Hella Torn',
      text: '> [!steckbrief]\n> Zugehörigkeit: Die Wellenbinder\n',
    })!;
    const hella = db.put('entities', {
      ...createEntity({ kind: 'person', name: 'Hella Torn' }),
      lk: { resourceId: article.id, title: 'Hella Torn' },
    });
    syncFacts(db, [article.id]);
    const member = () =>
      Object.values(data().relations).filter(
        (r) => r.from === hella.id && r.to === bund.id && r.type === 'member',
      );
    expect(member()).toHaveLength(1);
    db.remove('relations', member()[0]!.id);
    const twin = db.put('entities', createEntity({ kind: 'faction', name: 'Die Wellenbinder' }));
    syncFacts(db, [article.id]);
    db.remove('entities', twin.id);
    syncFacts(db, [article.id]);
    expect(member()).toHaveLength(0);
  });

  it('meint neben einem Zwilling nie sich selbst', async () => {
    const { db } = await setup();
    const other = db.put('entities', place('Doppelau'));
    const self = db.put('entities', place('Doppelau'));
    const article = createArticle(db, {
      title: 'Doppelau',
      text: '> [!steckbrief]\n> Art: Gegend\n> Liegt in: Doppelau\n',
    })!;
    // Der zweite Eintrag „Doppelau“ trägt den Artikel.
    db.put('entities', { ...self, lk: { resourceId: article.id, title: 'Doppelau' } });
    syncFacts(db, [article.id]);
    const now = db.getSnapshot().entities[self.id]!;
    expect(db.getSnapshot().entities[other.id]!.lk).toBeNull();
    expect(now.kind === 'place' && now.place.parentId).toBe(other.id);
  });

  it('legt keinen Eintrag an, wenn der Name einem anderer Art gehört – außer auf Wunsch', async () => {
    const { db, data } = await setup();
    const ort = db.put('entities', place('Silberhand'));
    const count = Object.keys(data().entities).length;
    const asked = createNamedEntity(db, 'Silberhand', 'faction', []);
    expect(asked.created).toBe(false);
    expect(asked.otherKind?.id).toBe(ort.id);
    expect(Object.keys(data().entities).length).toBe(count);
    // Gleiche Art: Es bleibt beim vorhandenen, kein zweiter.
    const same = createNamedEntity(db, 'Silberhand', 'place', []);
    expect(same).toMatchObject({ created: false, otherKind: null });
    expect(same.entity.id).toBe(ort.id);
    // „Trotzdem anlegen“.
    const anyway = createNamedEntity(db, 'Silberhand', 'faction', [], {}, { anyway: true });
    expect(anyway.created).toBe(true);
    expect(anyway.entity.kind).toBe('faction');
    anyway.undo();
    expect(Object.keys(data().entities).length).toBe(count);
  });
});

describe('Woher ein Wert stammt – ein unbekannter Name überschreibt später nichts', () => {
  const place = (name: string) => createEntity({ kind: 'place', name });
  async function person(text: string) {
    const env = await setup({ beforeCampaign: true });
    const article = createArticle(env.db, { title: 'Lene Kar', text })!;
    const lene = env.db.put('entities', {
      ...createEntity({ kind: 'person', name: 'Lene Kar' }),
      lk: { resourceId: article.id, title: 'Lene Kar' },
    });
    const now = () => env.data().entities[lene.id] as Extract<Entity, { kind: 'person' }>;
    return { ...env, article, lene, now };
  }

  it('übernimmt einen später angelegten Ort nur, wenn das Feld in der Welt leer ist', async () => {
    const { db, data, article, now, write } = await person(
      '> [!steckbrief]\n> Aufenthalt: Nebelkate\n',
    );
    const grau = db.put('entities', place('Grauwacht'));
    syncFacts(db, [article.id]);
    expect(now().person.placeId).toBeNull();
    expect(now().fromArticle.placeId).toBe(`${UNRESOLVED}Nebelkate`);
    expect(articleShare(now()).fields).toEqual([]);
    // Am Tisch nach Grauwacht versetzt, danach Nebelkate angelegt und der Text geändert.
    db.put('entities', { ...now(), person: { ...now().person, placeId: grau.id } });
    const kate = db.put('entities', place('Nebelkate'));
    write(article.id, '> [!steckbrief]\n> Aufenthalt: Nebelkate\n\nSie wartet auf Nachricht.');
    syncFacts(db, [article.id]);
    expect(now().person.placeId).toBe(grau.id);

    // Die Abweichung ist zu sehen – und mit einem Klick übernommen (mit Rückgängig).
    const drift = boxDrift(data(), data().articles[article.id]!, now());
    expect(drift.map((d) => [d.key, d.label, d.shown, d.world, d.history])).toEqual([
      ['placeId', 'Aufenthalt', 'Nebelkate', 'Grauwacht', false],
    ]);
    const undo = takeDrift(db, now().id, drift[0]!) as () => void;
    expect(now().person.placeId).toBe(kate.id);
    expect(boxDrift(data(), data().articles[article.id]!, now())).toEqual([]);
    undo();
    expect(now().person.placeId).toBe(grau.id);

    // „So lassen“ blendet die Abweichung aus, bis der Steckbrief etwas anderes sagt.
    db.setState({ dismissed: [...data().state.dismissed, drift[0]!.dismissKey] });
    expect(boxDrift(data(), data().articles[article.id]!, now())).toEqual([]);
  });

  it('sagt, ob ein Wert aus dem Steckbrief stammt', async () => {
    const { db, data, article, now } = await person('> [!steckbrief]\n> Aufenthalt: Grauwacht\n');
    const grau = db.put('entities', place('Grauwacht'));
    const other = db.put('entities', place('Felsgrund'));
    syncFacts(db, [article.id]);
    expect(now().person.placeId).toBe(grau.id);
    expect(fromBox(data(), now(), 'placeId')).toBe('Grauwacht');
    db.put('entities', { ...now(), person: { ...now().person, placeId: other.id } });
    expect(fromBox(data(), now(), 'placeId')).toBeNull();
  });

  it('setzt den später angelegten Ort, wenn die Welt nichts weiß', async () => {
    const { db, article, now } = await person('> [!steckbrief]\n> Aufenthalt: Nebelkate\n');
    syncFacts(db, [article.id]);
    const kate = db.put('entities', place('Nebelkate'));
    syncFacts(db, [article.id]);
    expect(now().person.placeId).toBe(kate.id);
    expect(now().fromArticle.placeId).toBe('Nebelkate');
  });

  it('setzt nach Beginn der Mitschrift den Tod nicht still, sondern bietet ihn an', async () => {
    const { db, data, article, now } = await person('> [!steckbrief]\n> Zustand: tot\n');
    db.put('sessions', createSession({ number: 1, startAt: data().state.now }));
    syncFacts(db, [article.id]);
    expect(now().person.status).toBe('alive');
    const held = pendingFacts(data(), [article.id]).held;
    expect(held.map((h) => [h.drift.key, h.drift.world, h.drift.history])).toEqual([
      ['status', 'lebt', true],
    ]);
    // Als Schicksal festgehalten: mit Zeile in der Chronik, mit Rückgängig.
    const count = Object.keys(data().chronicle).length;
    const undo = takeDrift(db, now().id, held[0]!.drift) as () => void;
    expect(now().person.status).toBe('dead');
    const fates = Object.values(data().chronicle).filter((c) => c.kind === 'fate');
    expect(fates).toHaveLength(1);
    expect(pendingFacts(data(), [article.id]).held).toEqual([]);
    undo();
    expect(now().person.status).toBe('alive');
    expect(Object.keys(data().chronicle).length).toBe(count);
    // „War schon so“: nur eingetragen, keine Zeile.
    takeDrift(db, now().id, held[0]!.drift, { given: true });
    expect(now().person.status).toBe('dead');
    expect(Object.keys(data().chronicle).length).toBe(count);
  });

  it('setzt den Tod vor der ersten Session wie bisher', async () => {
    const { db, article, now } = await person('> [!steckbrief]\n> Zustand: tot\n');
    syncFacts(db, [article.id]);
    expect(now().person.status).toBe('dead');
  });
});
