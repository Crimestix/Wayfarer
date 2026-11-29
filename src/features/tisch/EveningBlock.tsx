/**
 * „Dieser Abend“ am Spieltisch: was auf dem Blatt des Abends bereitliegt – der starke Einstieg,
 * mögliche Szenen und Geheimnisse zum Abhaken, Begegnungen, Beute. Es ist das Fach
 * „Dieser Abend“ der rechten Spalte; Szenen mit Ort stehen beim Ort („Was hier passieren
 * kann“ auf der Bühne oder im Fach „Hier“), Szenen einer Geschichte im Spiel bei ihrer Geschichte – ebenso Hinweise, die
 * dort schon als „liegt hier“ stehen (`playClaims`). Was aus einer
 * Geschichte kam, ist mit dem Haken auch dort gespielt oder gefunden. Geschrieben wird es unter
 * „Abend vorbereiten“ (`features/abend`); die Rechnung steht in `domain/prep.ts`.
 */
import { useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useData, useDb } from '../../data/hooks';
import { eveningLoot, lootLine, lootRecipient } from '../../domain/loot';
import { playClaims, playView } from '../../domain/play';
import {
  openScenes,
  openSecrets,
  prepHasContent,
  prepView,
  readyEncounters,
} from '../../domain/prep';
import { namePieces } from '../../domain/written';
import { EntityLink, toast } from '../../ui';
import { setSceneDone, setSecretRevealed, setStartDone } from '../abend/actions';
import { spareNames } from '../abend/model';
import { spareToTable } from './commands';
import { foldAfterStartPlayed } from './foldView';
import { openPeek } from './peek';
import { LootDialog } from '../beute/LootDialog';
import { useGiveLoot } from '../beute/useGive';
import { StartFightLink } from '../kampf/useStartFight';

export function EveningBlock() {
  const db = useDb();
  const data = useData();
  const [, navigate] = useLocation();
  const view = useMemo(() => prepView(data), [data]);
  const { content } = view;
  const start = content.start.trim();
  const all = openScenes(content);
  // Szenen mit Ort stehen links beim Ort, Szenen einer Geschichte im Spiel bei ihrer Geschichte.
  const scenes = all.filter((scene) => {
    const story = scene.from ? data.stories[scene.from.storyId] : undefined;
    return !scene.placeId && !(story?.inPlay && !story.closed);
  });
  const elsewhere = all.length - scenes.length;
  // Ein Hinweis, der bei seiner Geschichte im Spiel schon als „liegt hier“ steht, steht nur dort.
  const claimed = useMemo(() => playClaims(playView(data)), [data]);
  const allSecrets = openSecrets(content);
  const secrets = allSecrets.filter(
    (secret) => !(secret.hint && claimed.has(`hint:${secret.hint.threadId}:${secret.hint.hintId}`)),
  );
  const hintsElsewhere = allSecrets.length - secrets.length;
  const encounters = readyEncounters(data, content);
  const people = content.personIds.filter((id) => !!data.entities[id]);
  const places = content.placeIds.filter((id) => !!data.entities[id]);
  const spare = useMemo(
    () => spareNames(data, view.number, content.namesRound),
    [data, view.number, content.namesRound],
  );
  /** Beute, die bereitliegt und zu keiner Geschichte im Spiel gehört – die steht dort. */
  const loot = eveningLoot(data);
  const give = useGiveLoot();
  const [handing, setHanding] = useState(false);
  const handOut = handing && <LootDialog give onClose={() => setHanding(false)} />;

  if (!prepHasContent(data, content) && loot.length === 0)
    return (
      <div className="wf-tisch-abend wf-tisch-abend--blank">
        Für diesen Abend liegt noch nichts bereit.
        <Link href="/abend">Abend vorbereiten</Link>
        <button type="button" onClick={() => setHanding(true)}>
          Beute ausgeben
        </button>
        {handOut}
      </div>
    );

  const free = content.text.trim();
  const played = (id: string, text: string) => {
    setSceneDone(db, id, true);
    toast({
      title: 'Szene gespielt',
      body: text.slice(0, 120),
      action: { label: 'Rückgängig', run: () => setSceneDone(db, id, false) },
    });
  };
  const began = () => {
    setStartDone(db, true);
    // Der Abend läuft: das Fach klappt zu (Rückgängig klappt es nicht wieder auf).
    foldAfterStartPlayed();
    toast({
      title: 'Einstieg gespielt',
      body: 'Der Abend läuft.',
      action: { label: 'Rückgängig', run: () => setStartDone(db, false) },
    });
  };
  const named = (name: string, role: string) => {
    const result = spareToTable(db, name, role);
    if (!result) return;
    toast({
      title: result.created
        ? `„${result.entity.name}“ angelegt`
        : `„${result.entity.name}“ gibt es schon`,
      body: result.created
        ? 'Als Person am Ort der Gruppe und im Blick – ein Platzhalter, noch zu schreiben.'
        : 'Der vorhandene Eintrag steht jetzt im Blick.',
      action: { label: 'Rückgängig', run: result.undo },
      duration: 8000,
    });
  };
  const revealed = (id: string, text: string) => {
    setSecretRevealed(db, id, true);
    toast({
      title: 'Geheimnis aufgedeckt',
      body: text.slice(0, 120),
      action: { label: 'Rückgängig', run: () => setSecretRevealed(db, id, false) },
    });
  };

  return (
    <section className="wf-tisch-abend">
      <div className="wf-tisch-abend__for">
        {view.session ? `Session ${view.number}` : `Vorbereitet für Session ${view.number}`}
      </div>
      <div className="wf-tisch-dazu">
        {free && (
          <>
            <span className="wf-tisch-dazu__label">Vorbereitung</span>
            <div className="wf-tisch-dazu__row">
              <span className="wf-tisch-abend__text">
                <Named text={free} />
              </span>
            </div>
          </>
        )}
        {start && !content.startDone && (
          <>
            <span className="wf-tisch-dazu__label" data-here>
              Einstieg
            </span>
            <div className="wf-tisch-dazu__row">
              <button
                type="button"
                className="wf-chron__check"
                title="Der Einstieg ist gespielt"
                aria-label="Einstieg gespielt"
                onClick={began}
              />
              <span className="wf-tisch-abend__text">
                <Named text={start} />
              </span>
            </div>
          </>
        )}
        {scenes.map((scene) => (
          <Line key={scene.id} label="Szene">
            <button
              type="button"
              className="wf-chron__check"
              title="Gespielt"
              aria-label={`Gespielt: ${scene.text}`}
              onClick={() => played(scene.id, scene.text)}
            />
            <span>
              {scene.text}
              {scene.storyId && data.stories[scene.storyId] && (
                <em> – {data.stories[scene.storyId]!.title}</em>
              )}
            </span>
          </Line>
        ))}
        {elsewhere > 0 && (
          <>
            <span className="wf-tisch-dazu__label" />
            <div className="wf-tisch-dazu__row">
              <em>
                {elsewhere === 1
                  ? 'Eine weitere Szene steht'
                  : `${elsewhere} weitere Szenen stehen`}{' '}
                bei ihrem Ort oder ihrer Geschichte.
              </em>
            </div>
          </>
        )}
        {secrets.map((secret) => (
          <Line key={secret.id} label="Geheimnis">
            <button
              type="button"
              className="wf-chron__check"
              title="Die Gruppe hat es erfahren"
              aria-label={`Aufgedeckt: ${secret.text}`}
              onClick={() => revealed(secret.id, secret.text)}
            />
            <span>
              {secret.text}
              {secret.storyId && data.stories[secret.storyId] && (
                <em> – {data.stories[secret.storyId]!.title}</em>
              )}
            </span>
          </Line>
        ))}
        {hintsElsewhere > 0 && (
          <>
            <span className="wf-tisch-dazu__label" />
            <div className="wf-tisch-dazu__row">
              <em>
                {hintsElsewhere === 1
                  ? 'Ein Hinweis liegt hier – er steht bei seiner Geschichte im Spiel.'
                  : `${hintsElsewhere} Hinweise liegen hier – sie stehen bei ihrer Geschichte im Spiel.`}
              </em>
            </div>
          </>
        )}
        {people.length > 0 && (
          <Line label="Personen">
            <Peeks ids={people} />
          </Line>
        )}
        {places.length > 0 && (
          <Line label="Orte">
            <Peeks ids={places} />
          </Line>
        )}
        {spare.length > 0 && (
          <Line label="Notfall">
            <span className="wf-tisch-abend__spare">
              {spare.map((entry, index) => (
                <span key={entry.name}>
                  {index > 0 && ' · '}
                  <button
                    type="button"
                    className="wf-tisch-dazu__link wf-tisch-abend__name"
                    title={`„${entry.name}“ (${entry.role}) als Person am Ort der Gruppe anlegen – ein Platzhalter, noch zu schreiben`}
                    onClick={() => named(entry.name, entry.role)}
                  >
                    {entry.name}
                  </button>
                  <em> {entry.role}</em>
                </span>
              ))}
            </span>
          </Line>
        )}
        {encounters.map((encounter) => (
          <Line key={encounter.id} label="Begegnung">
            <span>
              {encounter.name}
              <button
                type="button"
                className="wf-tisch-dazu__link"
                onClick={() => navigate(`/begegnungen/${encounter.id}`)}
              >
                öffnen
              </button>
              <StartFightLink encounterId={encounter.id} className="wf-tisch-dazu__link" />
            </span>
          </Line>
        ))}
        {loot.map((entry) => (
          <Line key={entry.id} label="Beute">
            <span>
              {lootLine(data, entry)}
              <em> – für {lootRecipient(data, entry)}</em>
              <button
                type="button"
                className="wf-tisch-dazu__link"
                title="Steht danach im Beute-Buch und in der Mitschrift"
                onClick={() => give(entry)}
              >
                ausgeben
              </button>
            </span>
          </Line>
        ))}
        {content.treasure.trim() && (
          <>
            <span className="wf-tisch-dazu__label">{loot.length > 0 ? 'Dazu' : 'Beute'}</span>
            <div className="wf-tisch-dazu__row wf-tisch-abend__text">{content.treasure.trim()}</div>
          </>
        )}
        <div className="wf-tisch-dazu__foot">
          <button type="button" onClick={() => setHanding(true)}>
            Beute ausgeben
          </button>
          <button type="button" onClick={() => navigate('/abend')}>
            Vorbereitung öffnen
          </button>
        </div>
      </div>
      {handOut}
    </section>
  );
}

/** Der Text, wie er geschrieben wurde – genannte Namen darin als Verweise (`namePieces`). */
function Named({ text }: { text: string }) {
  const data = useData();
  const pieces = useMemo(() => namePieces(data, text), [data, text]);
  return (
    <>
      {pieces.map((piece, index) =>
        piece.id ? (
          <EntityLink key={index} id={piece.id} icon={false}>
            {piece.text}
          </EntityLink>
        ) : (
          piece.text
        ),
      )}
    </>
  );
}

/** Einträge des Blatts als Verweise, die den Kurzblick öffnen – ↑ ↓ blättert in dieser Reihe. */
function Peeks({ ids }: { ids: string[] }) {
  const data = useData();
  return (
    <span>
      {ids.map((id, index) => (
        <span key={id}>
          {index > 0 && ' · '}
          <button
            type="button"
            className="wf-tisch-dazu__link wf-tisch-abend__name"
            title="Im Kurzblick zeigen"
            onClick={() => openPeek(id, ids)}
          >
            {data.entities[id]!.name}
          </button>
        </span>
      ))}
    </span>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <span className="wf-tisch-dazu__label">{label}</span>
      <div className="wf-tisch-dazu__row">{children}</div>
    </>
  );
}
