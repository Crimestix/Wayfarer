import { describe, expect, it } from 'vitest';
import { recordEntry } from '../../data/record';
import { CampaignDb } from '../../data/db';
import { elarisCampaign } from '../../data/seed';
import { MemoryStore } from '../../data/store';
import { patchPrep } from '../../features/abend/actions';
import { deleteRecorded } from '../../features/chronik/actions';
import { giveHandout, saveHandout } from '../../features/handouts/actions';
import { handoutSources, paragraphs, prepHintCards, sealMark } from '../handout';
import { secretOfText } from '../prep';
import { ArticleSchema, newId } from '../schema';

describe('Handouts', () => {
  it('teilt den Wortlaut in Absätze und kürzt das Siegel', () => {
    expect(paragraphs('An euch,\n\nkommt zum Anleger.\nAllein.\n\n\n')).toEqual([
      'An euch,',
      'kommt zum Anleger.\nAllein.',
    ]);
    expect(sealMark(' lfx ')).toBe('LF');
  });

  it('kennt Schriftstücke der Chronik und Hinweiskarten vom Abend-Blatt', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const recorded = recordEntry(db, {
      kind: 'writing',
      text: 'Wartet am Anleger, wenn die Glocke zweimal schlägt.\n— L. F.',
      writing: { title: 'Botschaft vom Fährmann' },
    });
    expect('entry' in recorded).toBe(true);
    expect(handoutSources(db.getSnapshot())[0]).toMatchObject({
      title: 'Botschaft vom Fährmann',
      from: 'Schriftstück aus der Chronik',
    });
    patchPrep(db, {
      secrets: [
        {
          id: newId(),
          text: 'Der Fährmann schmuggelt Salz.',
          storyId: null,
          revealed: false,
          revealedAt: null,
          hint: null,
          carried: 0,
        },
        { ...secretOfText('Schon bekannt.'), revealed: true },
      ],
    });
    expect(prepHintCards(db.getSnapshot()).map((card) => card.text)).toEqual([
      'Der Fährmann schmuggelt Salz.',
    ]);
  });

  it('übernimmt aus Artikeln nur, was die Spieler lesen dürfen', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    db.put('articles', ArticleSchema.parse({ id: 'ordner', title: 'Schriftstücke' }));
    db.put(
      'articles',
      ArticleSchema.parse({
        id: 'brief',
        title: 'Brief des Kämmerers',
        parentId: 'ordner',
        docs: [
          {
            id: 'seite',
            text: [
              '> [!steckbrief]',
              '> Verfasser: Kämmerer',
              '',
              'Kommt zur [[Mühle]], wenn es dunkel wird.',
              '',
              '> [!geheim] Gefälscht',
              '> Geschrieben von Vaela.',
            ].join('\n'),
          },
          { id: 'verborgen', hidden: true, text: 'Nur für die Spielleitung.' },
        ],
      }),
    );
    const source = handoutSources(db.getSnapshot()).find((entry) => entry.id === 'article:brief');
    expect(source?.text).toBe('Kommt zur Mühle, wenn es dunkel wird.');
  });

  it('übergibt ein Handout mit Zeile in der Mitschrift – und nimmt es zurück', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const handout = saveHandout(db, {
      kind: 'letter',
      title: 'Brief an die Gruppe',
      text: 'Kommt.',
    });
    const undo = giveHandout(db, handout.id)!;
    const given = db.getSnapshot().handouts[handout.id]!;
    expect(given.givenAt).toBe(db.getSnapshot().state.now);
    expect(db.getSnapshot().chronicle[given.chronicleId!]!.text).toBe(
      'Brief übergeben: Brief an die Gruppe',
    );
    expect(giveHandout(db, handout.id)).toBeNull();
    undo();
    expect(db.getSnapshot().handouts[handout.id]!.givenAt).toBeNull();
    expect(db.getSnapshot().chronicle[given.chronicleId!]).toBeUndefined();
  });

  it('gilt nicht mehr als übergeben, wenn seine Zeile gelöscht wird – Rückgängig holt beides', async () => {
    const db = await CampaignDb.create(new MemoryStore(), elarisCampaign());
    const handout = saveHandout(db, { kind: 'letter', title: 'Falscher Brief', text: 'Kommt.' });
    giveHandout(db, handout.id);
    const lineId = db.getSnapshot().handouts[handout.id]!.chronicleId!;
    const undo = deleteRecorded(db, lineId)!;
    expect(db.getSnapshot().handouts[handout.id]).toMatchObject({
      givenAt: null,
      chronicleId: null,
    });
    undo();
    expect(db.getSnapshot().handouts[handout.id]!.chronicleId).toBe(lineId);
    expect(db.getSnapshot().chronicle[lineId]).toBeDefined();
  });
});
