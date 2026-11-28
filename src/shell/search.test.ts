import { describe, expect, it } from 'vitest';
import { startSession } from '../data/actions';
import { CampaignDb } from '../data/db';
import { elarisCampaign } from '../data/seed';
import { MemoryStore } from '../data/store';
import {
  createClock,
  createCreature,
  createEncounter,
  createEntity,
  createEvent,
  createBastion,
  createChronicleEntry,
  createSession,
  createHandout,
  createGuess,
  createLoot,
  createMount,
  createShop,
  createStock,
  createStory,
  createThread,
  createTrack,
} from '../domain/schema';
import { currentPrep, secretOfText } from '../domain/prep';
import { MINUTES_PER_DAY, dayIndexOf } from '../domain/time/calendar';
import { patchPrep } from '../features/abend/actions';

import { saveRun } from '../features/geschehen/actions';
import { createArticle } from '../features/wiki/actions';
import { inSecretBox, searchWorld, snippetAround } from './search';

/** Eine erfundene Gegend rund um Hohenfurt, in der vieles „Aal“ im Namen trägt. */
async function setup() {
  const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
  for (const id of Object.keys(db.getSnapshot().events)) db.remove('events', id);
  const now = db.getSnapshot().state.now;
  const town = db.put('entities', createEntity({ kind: 'place', name: 'Hohenfurt' }));
  const isle = db.put('entities', createEntity({ kind: 'place', name: 'Aalinsel' }));
  const guild = db.put('entities', createEntity({ kind: 'faction', name: 'Die Aalfischer' }));
  const story = db.put(
    'stories',
    createStory({ title: 'Die Aalfischer greifen nach dem Hafen', ownerId: guild.id }),
  );
  const thread = db.put(
    'threads',
    createThread({ title: 'Wer bezahlt den Aalwächter?', storyId: story.id }),
  );
  const loose = db.put('threads', createThread({ title: 'Das Licht auf der Aalinsel' }));
  const clock = db.put('clocks', createClock({ title: 'Der Aalzug beginnt', start: now }));
  const run = saveRun(db, {
    name: 'Salzkahn',
    fromId: town.id,
    toId: isle.id,
    start: now,
    every: { every: 5, unit: 'day' },
    carrier: 'Aalkutter',
    operatorId: null,
    stoppedAt: null,
    stopReason: '',
    note: '',
  });
  const market = db.put(
    'events',
    createEvent({
      title: 'Aalmarkt',
      at: now - 3 * MINUTES_PER_DAY,
      placeId: town.id,
      repeat: { every: 1, unit: 'week' },
    }),
  );
  const creature = db.put('creatures', createCreature({ name: 'Aalwächter' }));
  const encounter = db.put(
    'encounters',
    createEncounter({ name: 'Überfall am Aalsteg', placeId: town.id }),
  );
  const stock = db.put('stocks', createStock({ name: 'Nest der Moorhunde', placeId: isle.id }));
  const article = createArticle(db, { title: 'Vom Aalfang' })!;
  return {
    db,
    data: () => db.getSnapshot(),
    now,
    isle,
    story,
    thread,
    loose,
    clock,
    run,
    market,
    creature,
    encounter,
    stock,
    article,
  };
}

describe('Die Suche', () => {
  it('findet alles, was angelegt ist – nicht nur die Welt', async () => {
    const world = await setup();
    const hits = searchWorld(world.data(), 'aal');
    const sorts = new Set(hits.map((hit) => hit.sort));
    expect([...sorts].sort()).toEqual(
      [
        'article',
        'clock',
        'creature',
        'encounter',
        'entity',
        'event',
        'run',
        'story',
        'thread',
      ].sort(),
    );
    // Die Einträge der Welt stehen vorn.
    expect(hits[0]!.sort).toBe('entity');
    expect(searchWorld(world.data(), 'moorhund').map((hit) => hit.key)).toEqual([
      `stock:${world.stock.id}`,
    ]);
    expect(searchWorld(world.data(), '  ')).toEqual([]);
  });

  it('sagt, wohin ein Treffer führt und was die Seite zeigen soll', async () => {
    const world = await setup();
    const hit = (key: string) => searchWorld(world.data(), 'aal').find((h) => h.key === key)!;
    expect(hit(`creature:${world.creature.id}`).href).toBe(`/bestiarium/${world.creature.id}`);
    expect(hit(`encounter:${world.encounter.id}`)).toMatchObject({
      href: `/begegnungen/${world.encounter.id}`,
      sub: 'Begegnung · Hohenfurt',
    });
    // Eine Geschichte öffnet ihr Blatt.
    expect(hit(`story:${world.story.id}`)).toMatchObject({
      href: `/geschichte/${world.story.id}`,
      sub: 'Geschichte · Die Aalfischer',
    });
    // Ein Faden einer Geschichte liegt auf deren Karte, ein loser auf seiner eigenen.
    expect(hit(`thread:${world.thread.id}`).focus).toEqual({
      type: 'card',
      key: `story:${world.story.id}`,
    });
    expect(hit(`thread:${world.loose.id}`).focus).toEqual({
      type: 'card',
      key: `thread:${world.loose.id}`,
    });
    expect(hit(`clock:${world.clock.id}`).focus).toEqual({ type: 'clock', id: world.clock.id });
    // Der Ablauf wird über seinen Träger gefunden.
    expect(hit(`run:${world.run.id}`)).toMatchObject({
      href: '/geschehen',
      sub: 'Ablauf · Hohenfurt → Aalinsel · alle 5 Tage',
    });
    // Ein Termin, der sich wiederholt, führt zu seinem nächsten Mal.
    expect(hit(`event:${world.market.id}`).focus).toEqual({
      type: 'day',
      day: dayIndexOf(world.now) + 4,
    });
    expect(hit(`article:${world.article.id}`).href).toBe(`/wiki/${world.article.id}`);
  });

  it('stellt voran, was genau so heißt wie gesucht', async () => {
    const world = await setup();
    const hits = searchWorld(world.data(), 'Salzkahn');
    expect(hits[0]!.key).toBe(`run:${world.run.id}`);
    const exact = searchWorld(world.data(), 'aalinsel');
    expect(exact[0]).toMatchObject({ sort: 'entity', label: 'Aalinsel' });
  });

  it('findet Fortschrittsleisten, Handouts, Bastionen mit Einrichtungen und Beute', async () => {
    const world = await setup();
    const db = world.db;
    const track = db.put(
      'tracks',
      createTrack({ name: 'Schulden beim Aalhändler', ownerId: null }),
    );
    const letter = db.put(
      'handouts',
      createHandout({ kind: 'letter', title: '', text: 'Kommt allein zum Aalsteg.' }),
    );
    const keep = db.put(
      'bastions',
      createBastion({
        name: 'Burg Graufels',
        placeId: world.isle.id,
        facilities: [
          {
            id: 'f1',
            name: 'Aalräucherei',
            roomId: null,
            kind: 'special',
            ownerId: null,
            orders: [],
            hirelings: '',
            state: 'ready',
            trackId: null,
            order: null,
            notes: '',
          },
        ],
      }),
    );
    const loot = db.put('loot', createLoot({ text: 'Silberner Aalhaken', source: 'aus dem Nest' }));
    const guess = db.put(
      'guesses',
      createGuess({ text: 'Der Aalkönig lebt noch', truth: 'half', note: 'Nur halb' }),
    );
    const hits = searchWorld(world.data(), 'aal');
    const hit = (key: string) => hits.find((h) => h.key === key)!;
    expect(hit(`track:${track.id}`)).toMatchObject({
      href: '/fortschritt',
      sub: 'Fortschritt · Gruppe',
    });
    // Ein Handout ohne Titel heißt nach seiner Art und wird über seinen Wortlaut gefunden.
    expect(hit(`handout:${letter.id}`)).toMatchObject({
      label: 'Brief',
      focus: { type: 'handout', id: letter.id },
    });
    expect(hit('facility:f1')).toMatchObject({
      sub: 'Einrichtung · Burg Graufels',
      focus: { type: 'bastion', id: keep.id },
    });
    expect(hit(`loot:${loot.id}`)).toMatchObject({
      href: '/beute',
      sub: 'Beute · liegt bereit · aus dem Nest',
    });
    expect(hit(`guess:${guess.id}`)).toMatchObject({
      href: '/spielerbuch',
      sub: 'Vermutung · halb',
      focus: { type: 'guess', id: guess.id },
    });
    expect(searchWorld(world.data(), 'graufels')[0]).toMatchObject({
      key: `bastion:${keep.id}`,
      sub: 'Bastion · Aalinsel',
    });
  });

  it('findet Läden – nach Namen, Art und Waren', async () => {
    const world = await setup();
    const shop = world.db.put(
      'shops',
      createShop({
        title: 'Zum Rostigen Aal',
        kind: 'Krämer',
        placeId: world.isle.id,
        stock: [
          {
            id: 's1',
            entityId: null,
            text: 'Räucheraal',
            price: 0.5,
            qty: null,
            srdId: null,
            creatureId: null,
            unit: '',
          },
        ],
      }),
    );
    const hit = searchWorld(world.data(), 'rostigen')[0];
    expect(hit).toMatchObject({
      key: `shop:${shop.id}`,
      sort: 'shop',
      sub: 'Laden · Krämer · Aalinsel',
      href: `/welt/${world.isle.id}`,
      focus: { type: 'shop', id: shop.id },
      // Ein Klick öffnet den Laden selbst – auch einen, der an einer Stadt nur genannt ist.
      shopId: shop.id,
    });
    expect(searchWorld(world.data(), 'räucheraal').map((h) => h.key)).toContain(`shop:${shop.id}`);
  });

  it('findet Reittiere, Fahrzeuge und Schiffe', async () => {
    const world = await setup();
    const boat = world.db.put(
      'mounts',
      createMount({ name: 'Seewind', kind: 'ship', condition: 'damaged', notes: 'Leck am Bug' }),
    );
    world.db.setState({ travelBy: boat.id });
    expect(searchWorld(world.data(), 'seewind')[0]).toMatchObject({
      key: `mount:${boat.id}`,
      sort: 'mount',
      sub: 'Schiff oder Boot · der Gruppe · beschädigt · damit reist die Gruppe',
      href: '/gruppe',
      focus: { type: 'mount', id: boat.id },
      mountKind: 'ship',
    });
    expect(searchWorld(world.data(), 'leck').map((h) => h.key)).toContain(`mount:${boat.id}`);
  });

  it('findet die Regeln des Tisches über ihren Namen und über eine Zeile daraus', async () => {
    const world = await setup();
    expect(searchWorld(world.data(), 'kritisch').map((h) => h.key)).not.toContain('rules');
    world.db.setCampaign({
      tableRules: [
        '## Würfel',
        '',
        '- Kritische Treffer: doppelte Würfel',
        '- Kein Nachwürfeln',
      ].join('\n'),
    });
    expect(searchWorld(world.data(), 'kritisch').find((h) => h.key === 'rules')).toEqual({
      key: 'rules',
      sort: 'rules',
      label: 'Regeln des Tisches',
      sub: 'Hausregeln und Absprachen · Kritische Treffer: doppelte Würfel',
      href: '/',
      focus: { type: 'rules' },
    });
    expect(searchWorld(world.data(), 'regeln des')[0]?.key).toBe('rules');
  });

  it('findet, was auf den Blättern der Abende steht – das laufende, das nächste und ein früheres', async () => {
    const world = await setup();
    const { db } = world;
    const running = db.getSnapshot().state.sessionId!;
    patchPrep(db, { start: 'Glocken läuten Sturm.\nEin leeres Boot treibt heran.' });
    const sheet = currentPrep(db.getSnapshot())!;
    expect(searchWorld(world.data(), 'leeres boot').find((h) => h.sort === 'prep')).toEqual({
      key: `prep:${sheet.id}`,
      sort: 'prep',
      label: 'Ein leeres Boot treibt heran.',
      sub: `Abend-Blatt · Session ${db.getSnapshot().sessions[running]!.number} (läuft)`,
      href: '/abend',
      focus: { type: 'prep', which: 'now' },
    });
    patchPrep(db, { secrets: [secretOfText('Der Zöllner hat zwei Kassen')] }, 'next');
    expect(searchWorld(world.data(), 'kassen').find((h) => h.sort === 'prep')).toMatchObject({
      sub: 'Abend-Blatt · nächster Abend',
      href: '/abend',
      focus: { type: 'prep', which: 'next' },
    });
    // Ein früherer Abend: Sein Blatt liegt bei der Session in der Chronik. Der Einstieg wurde
    // nicht gespielt – er steht auch auf dem Blatt des neuen Abends, und das zuerst.
    startSession(db);
    const hits = searchWorld(world.data(), 'leeres boot').filter((h) => h.sort === 'prep');
    expect(hits.map((h) => h.href)).toEqual(['/abend', '/chronik']);
    expect(hits[1]).toMatchObject({
      key: `prep:${sheet.id}`,
      href: '/chronik',
      focus: { type: 'sheet', sessionId: running },
    });
  });

  it('findet ein Wort, das nur im freien Text „Deine Vorbereitung“ steht', async () => {
    const world = await setup();
    const { db } = world;
    patchPrep(
      db,
      {
        text: ['Erst Markt, dann die Fähre.', 'Der Kesselflicker lügt über die Glocke.'].join('\n'),
      },
      'next',
    );
    expect(searchWorld(world.data(), 'kesselflicker').find((h) => h.sort === 'prep')).toMatchObject(
      {
        label: 'Der Kesselflicker lügt über die Glocke.',
        sub: 'Abend-Blatt · nächster Abend',
        href: '/abend',
      },
    );
  });
});

describe('Die Suche im Text', () => {
  async function textWorld() {
    const world = await setup();
    const { db, now } = world;
    const keeper = db.put(
      'entities',
      createEntity({
        kind: 'person',
        name: 'Merla Korbin',
        notes: 'Handelt mit Tuch. Verwahrt hinter dem Tresen einen Silberschlüssel für die Gilde.',
      }),
    );
    const spy = db.put(
      'entities',
      createEntity({
        kind: 'person',
        name: 'Oswin',
        secret: 'Er hat den Silberschlüssel gestohlen.',
      }),
    );
    const owned = createArticle(db, {
      title: 'Die Zollstube',
      text: 'Ein enges Haus am Kai.\n\n> [!geheim]\n> Unter der Diele liegt der Silberschlüssel.',
    })!;
    const place = db.put(
      'entities',
      createEntity({ kind: 'place', name: 'Zollstube', lk: { resourceId: owned.id, title: '' } }),
    );
    const loose = createArticle(db, {
      title: 'Alte Sagen',
      text: 'Man erzählt von einem **Silberschlüssel**, der jede Tür öffnet.',
    })!;
    const entry = db.put(
      'chronicle',
      createChronicleEntry({
        at: now,
        text: 'Die Gruppe findet im Brunnen einen Silberschlüssel und gibt ihn nicht ab.',
      }),
    );
    const secretEntry = db.put(
      'chronicle',
      createChronicleEntry({
        at: now - 60,
        text: 'Silberschlüssel heimlich vertauscht',
        secret: true,
      }),
    );
    const session = db.put(
      'sessions',
      createSession({
        number: 41,
        title: 'Der Brunnen',
        startAt: now - 600,
        notes: 'Vorbereitung: Der silberschlussel liegt im Brunnen.',
      }),
    );
    return { ...world, keeper, spy, owned, place, loose, entry, secretEntry, session };
  }

  it('findet Chronik, Sessions, Notizen, Geheimnisse und Artikeltext – nach den Namen', async () => {
    const world = await textWorld();
    const hits = searchWorld(world.data(), 'Silberschlüssel');
    const byKey = new Map(hits.map((hit) => [hit.key, hit]));
    expect(byKey.get(`chronicle:${world.entry.id}`)).toMatchObject({
      sort: 'chronicle',
      href: '/chronik',
      focus: { type: 'entry', id: world.entry.id },
      inText: true,
    });
    expect(byKey.get(`chronicle:${world.entry.id}`)!.label).toContain('Silberschlüssel');
    expect(byKey.get(`chronicle:${world.secretEntry.id}`)).toMatchObject({ secret: true });
    expect(byKey.get(`chronicle:${world.secretEntry.id}`)!.sub).toContain('geheim');
    // Neuestes zuerst.
    expect(hits.findIndex((h) => h.key === `chronicle:${world.entry.id}`)).toBeLessThan(
      hits.findIndex((h) => h.key === `chronicle:${world.secretEntry.id}`),
    );
    expect(byKey.get(`notes:${world.keeper.id}`)).toMatchObject({
      sort: 'entity',
      entity: world.keeper,
      label: 'Merla Korbin',
    });
    expect(byKey.get(`notes:${world.keeper.id}`)!.sub).toContain('„…');
    expect(byKey.get(`secret:${world.spy.id}`)).toMatchObject({ secret: true });
    expect(byKey.get(`secret:${world.spy.id}`)!.sub).toContain('geheim');
    // Der Artikel eines Eintrags führt zu dessen Seite; die Stelle im Kasten „geheim“ ist geheim.
    expect(byKey.get(`text:${world.owned.id}`)).toMatchObject({
      sort: 'entity',
      entity: world.place,
      secret: true,
    });
    expect(byKey.get(`text:${world.loose.id}`)).toMatchObject({
      sort: 'article',
      label: 'Alte Sagen',
      href: `/wiki/${world.loose.id}`,
    });
    expect(byKey.get(`text:${world.loose.id}`)!.sub).not.toContain('**');
    expect(byKey.get(`text:${world.loose.id}`)!.secret).toBeUndefined();
    // Ein ganzer Artikel, der vor den Spielern verborgen ist, ist geheim.
    world.db.patch('articles', world.loose.id, { hidden: true });
    const hidden = searchWorld(world.data(), 'Silberschlüssel').find(
      (hit) => hit.key === `text:${world.loose.id}`,
    )!;
    expect(hidden.secret).toBe(true);
    expect(hidden.sub).toContain('geheim');
    // Ohne Akzente gefunden; die Session öffnet sich in der Chronik.
    expect(byKey.get(`session:${world.session.id}`)).toMatchObject({
      label: 'Session 41 – Der Brunnen',
      href: '/chronik',
      focus: { type: 'session', id: world.session.id },
    });
    expect(byKey.get(`session:${world.session.id}`)!.sub).toContain('Mitschrift');
  });

  it('stellt Namenstreffer vor die Treffer im Text und zeigt nichts doppelt', async () => {
    const world = await textWorld();
    const hits = searchWorld(world.data(), 'merla');
    expect(hits[0]!.key).toBe(world.keeper.id);
    const zoll = searchWorld(world.data(), 'zollstube');
    // Die Zollstube steht über ihren Namen da – ihr Artikel nicht noch einmal über den Text.
    expect(zoll.filter((h) => h.entity?.id === world.place.id)).toHaveLength(1);
    const silver = searchWorld(world.data(), 'silberschlüssel');
    const firstText = silver.findIndex((h) => h.inText);
    expect(silver.slice(firstText).every((h) => h.inText)).toBe(true);
  });

  it('sucht im Text erst ab drei Zeichen und höchstens wenige Treffer je Quelle', async () => {
    const world = await textWorld();
    expect(searchWorld(world.data(), 'si').some((h) => h.inText)).toBe(false);
    for (let i = 0; i < 12; i++)
      world.db.put(
        'chronicle',
        createChronicleEntry({ at: world.now - i, text: `Kupferkessel Nummer ${i}` }),
      );
    const hits = searchWorld(world.data(), 'kupferkessel');
    expect(hits.filter((h) => h.sort === 'chronicle')).toHaveLength(6);
    // Neu eingetragen ist sofort zu finden – die Sammlung ist eine neue.
    world.db.put(
      'chronicle',
      createChronicleEntry({ at: world.now, text: 'Ein Kupferkesselchen' }),
    );
    expect(searchWorld(world.data(), 'kupferkesselchen').filter((h) => h.inText)).toHaveLength(1);
  });
});

describe('snippetAround', () => {
  it('schneidet um die Stelle, nicht mitten im Wort, ohne Schreibweise', () => {
    const text = `${'Wort '.repeat(30)}der [[Silberschlüssel]] liegt ${'hier '.repeat(30)}`;
    const snippet = snippetAround(text, 'silberschlussel')!;
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.endsWith('…')).toBe(true);
    expect(snippet).toContain('der Silberschlüssel liegt');
    // Ganze Wörter am Rand.
    expect(snippet).toMatch(/^…Wort /);
    expect(snippet).toMatch(/ hier…$/);
    expect(snippetAround('Kurz', 'lang')).toBeNull();
    expect(snippetAround('> [!geheim]\n> Das Siegel', 'siegel')).toBe('Das Siegel');
  });

  it('erkennt den Kasten „geheim“', () => {
    expect(inSecretBox('Offen.\n\n> [!geheim]\n> Das Siegel', 'siegel')).toBe(true);
    expect(inSecretBox('> [!steckbrief]\n> Siegel: ja', 'siegel')).toBe(false);
    expect(inSecretBox('> [!geheim]\n> x\n\nDas Siegel', 'siegel')).toBe(false);
  });
});
