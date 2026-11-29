/**
 * Die Felder je Art beim Festhalten – geteilt von „Festhalten“ (shell/dialogs.tsx) und dem
 * Eintrag der Chronik (EntryDialog). Nur Anzeige: Was daraus wird, rechnet `recordInputOf` in
 * `recordDraft.ts`; was noch fehlt, sagen `draftProblem` / `recordCheck`.
 *
 * Gebrauch:
 *
 *   <RecordFields kind="fate" draft={draft} onChange={setDraft} />
 *
 * - `kind`: die gewählte Art (`RecordKind`) oder `'repute'` („Ruf“: Haltung, nur Fraktionen).
 * - `draft`: der Entwurf (`RecordDraft`, neu über `emptyRecordDraft()`, aus einem Eintrag über
 *   `draftOfEntry(entry)`, aus einem Vorschlag über `draftFromRecognized(item).draft`).
 * - `onChange`: bekommt den ganzen neuen Entwurf.
 * - `at` (freiwillig): Zeitpunkt des Eintrags – welche Zustände beim Aufheben zur Wahl stehen.
 *   Vorgabe: jetzt.
 *
 * Gibt ein Raster aus zwei Spalten zurück (`wf-form-grid`) – oder nichts, wenn die Art nur aus
 * Text besteht (Notiz, Veränderung, Entscheidung, Weltwissen).
 */
import { useMemo, type ReactNode } from 'react';
import { useData, useDb } from '../../data/hooks';
import { FATE_LABEL, FIGHT_OUTCOME_LABEL, RUMOR_TRUTH_LABEL } from '../../domain/chronicleKinds';
import { PROMISE_OUTCOME_LABEL, activeParty } from '../../domain/derive';
import { attitudeTargets } from '../../domain/attitudeSetting';
import { activeConditions } from '../../domain/history';
import { RELATION_TYPES } from '../../domain/relations';
import {
  FIGHT_OUTCOMES,
  PARTY_ID,
  PERSON_STATUS,
  RUMOR_TRUTHS,
  type Entity,
  type EntityKind,
} from '../../domain/schema';
import type { WorldTime } from '../../domain/time/calendar';
import {
  AttitudeScale,
  Button,
  Checkbox,
  EntityPicker,
  EntityRefsEditor,
  Field,
  fieldCreate,
  Input,
  Select,
} from '../../ui';
import {
  WHO_KINDS,
  clueChoices,
  secretChoices,
  type RecordDraft,
  type RecordFieldsKind,
} from './recordDraft';

export type { RecordDraft, RecordFieldsKind } from './recordDraft';

const PEOPLE: EntityKind[] = WHO_KINDS.attitude!;
const OPPONENTS: EntityKind[] = ['person', 'faction', 'family', 'species', 'animal', 'character'];

/** Erster Buchstabe groß: „tot“ → „Tot“ für Auswahllisten. */
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** Beziehungsarten nach Gruppen, ohne die eigene Bezeichnung (die braucht ein eigenes Wort). */
const RELATION_GROUPS = [...new Set(RELATION_TYPES.map((type) => type.group))].map((group) => ({
  group,
  types: RELATION_TYPES.filter((type) => type.group === group && type.key !== 'custom'),
}));

export function RecordFields({
  kind,
  draft,
  onChange,
  at,
}: {
  kind: RecordFieldsKind;
  draft: RecordDraft;
  onChange: (draft: RecordDraft) => void;
  at?: WorldTime;
}) {
  const db = useDb();
  const data = useData();
  const set = (change: Partial<RecordDraft>) => onChange({ ...draft, ...change });

  const conditions = useMemo(() => {
    if (kind !== 'condition' || !draft.ended || !draft.whoId) return [];
    const open = activeConditions(data, draft.whoId, at ?? data.state.now);
    // Beim Bearbeiten eines Endes ist der Zustand, den es aufhebt, nicht mehr offen – er bleibt wählbar.
    const ends = draft.endsId ? data.chronicle[draft.endsId] : undefined;
    return ends && !open.some(({ entry }) => entry.id === ends.id)
      ? [{ entry: ends }, ...open]
      : open;
  }, [kind, draft.ended, draft.whoId, draft.endsId, data, at]);
  const threads = useMemo(() => (kind === 'clue' ? clueChoices(data) : []), [kind, data]);
  const secrets = useMemo(
    () => (kind === 'reveal' ? secretChoices(data, draft.prepSecretId) : []),
    [kind, data, draft.prepSecretId],
  );

  /** Das Feld „Wer“; welche Einträge passen, sagt `WHO_KINDS`. */
  const who = (
    label: string,
    placeholder = 'Wählen …',
    onCreated?: (entity: Entity, created: boolean) => void,
  ) => (
    <Field label={label}>
      <EntityPicker
        value={draft.whoId}
        onChange={(whoId) => set({ whoId, endsId: null })}
        kinds={WHO_KINDS[kind]}
        placeholder={placeholder}
        create={fieldCreate(WHO_KINDS[kind], { onCreated })}
      />
    </Field>
  );
  const party = useMemo(() => (kind === 'downtime' ? activeParty(data) : []), [kind, data]);
  // Haltung zur Gruppe oder zu einem einzelnen Gefährten – mit einem Klick (`attitudeTargets`).
  const mates = useMemo(
    () => (kind === 'attitude' && draft.whoId ? attitudeTargets(data, draft.whoId, undefined) : []),
    [kind, data, draft.whoId],
  );
  const article = draft.articleId ? data.articles[draft.articleId] : undefined;

  let fields: ReactNode = null;
  switch (kind) {
    case 'travel':
      fields = (
        <Field
          label="Wohin"
          className="wf-span-2"
          hint="Nur der Eintrag – die Zeit bleibt stehen. Mit Weg und Dauer zieht die Gruppe über „Ort wechseln“."
        >
          <EntityPicker
            value={draft.placeId}
            onChange={(placeId) => set({ placeId })}
            kinds={['place']}
            placeholder="Ort wählen oder neu anlegen …"
            create={{ onlyKinds: true }}
          />
        </Field>
      );
      break;
    case 'attitude':
    case 'repute':
      fields = (
        <>
          {kind === 'repute' ? who('Fraktion', 'Fraktion wählen …') : who('Wessen Haltung')}
          <Field label="Gegenüber">
            <EntityPicker
              value={draft.towardId ?? PARTY_ID}
              onChange={(id) => set({ towardId: id === PARTY_ID ? null : id })}
              kinds={PEOPLE}
              allowParty
              allowClear={false}
              create={{ onlyKinds: true }}
            />
          </Field>
          {kind === 'attitude' && mates.length > 1 && (
            <div
              className="wf-btn-group wf-span-2"
              role="group"
              aria-label="Gegenüber: Gruppe oder ein Gefährte"
              style={{ flexWrap: 'wrap' }}
            >
              {mates.map((target) => (
                <Button
                  key={target.id}
                  size="sm"
                  aria-pressed={(draft.towardId ?? PARTY_ID) === target.id}
                  onClick={() => set({ towardId: target.id === PARTY_ID ? null : target.id })}
                >
                  {target.id === PARTY_ID ? 'zur Gruppe' : `zu ${target.name}`}
                </Button>
              ))}
            </div>
          )}
          <Field label="Neue Haltung" className="wf-span-2">
            <AttitudeScale value={draft.attitude} onChange={(attitude) => set({ attitude })} />
          </Field>
        </>
      );
      break;
    case 'promise':
    case 'job':
      fields = (
        <>
          {kind === 'job' && who('Auftraggeber', 'Niemand Bestimmtes')}
          <Field label="Frist in Tagen" hint="Leer lassen, wenn es keine Frist gibt.">
            <Input
              type="number"
              min={0}
              value={draft.dueDays}
              onChange={(e) => set({ dueDays: e.target.value })}
            />
          </Field>
          <Field label="Stand">
            <Select
              value={draft.promiseOutcome}
              onChange={(e) =>
                set({ promiseOutcome: e.target.value as RecordDraft['promiseOutcome'] })
              }
            >
              {(['open', 'kept', 'failed'] as const).map((value) => (
                <option key={value} value={value}>
                  {PROMISE_OUTCOME_LABEL[value]}
                </option>
              ))}
            </Select>
          </Field>
        </>
      );
      break;
    case 'fight': {
      const encounters = Object.values(data.encounters).sort((a, b) =>
        a.name.localeCompare(b.name, 'de'),
      );
      fields = (
        <>
          <Field label="Gegen" className="wf-span-2">
            <EntityRefsEditor
              value={draft.withIds}
              onChange={(withIds) => set({ withIds })}
              kinds={OPPONENTS}
              placeholder="Gegner hinzufügen …"
              create={{ onlyKinds: true }}
            />
          </Field>
          <Field label="Ausgang">
            <Select
              value={draft.fightOutcome}
              onChange={(e) => set({ fightOutcome: e.target.value as RecordDraft['fightOutcome'] })}
            >
              {FIGHT_OUTCOMES.map((value) => (
                <option key={value} value={value}>
                  {capital(FIGHT_OUTCOME_LABEL[value])}
                </option>
              ))}
            </Select>
          </Field>
          {encounters.length > 0 && (
            <Field label="Begegnung aus dem Bestiarium">
              <Select
                value={draft.encounterId ?? ''}
                onChange={(e) => set({ encounterId: e.target.value || null })}
              >
                <option value="">Keine</option>
                {encounters.map((encounter) => (
                  <option key={encounter.id} value={encounter.id}>
                    {encounter.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </>
      );
      break;
    }
    case 'meeting':
      fields = (
        <Field label="Getroffen" className="wf-span-2" hint="Personen gelten danach als bekannt.">
          <EntityRefsEditor
            value={draft.withIds}
            onChange={(withIds) => set({ withIds })}
            kinds={PEOPLE}
            placeholder="Wen hat die Gruppe getroffen?"
            create={{ onlyKinds: true }}
          />
        </Field>
      );
      break;
    case 'rest':
      fields = (
        <Field label="Rast" hint="Nur der Eintrag – die Zeit bleibt stehen.">
          <Select
            value={draft.longRest ? 'long' : 'short'}
            onChange={(e) => set({ longRest: e.target.value === 'long' })}
          >
            <option value="short">Kurze Rast</option>
            <option value="long">Lange Rast</option>
          </Select>
        </Field>
      );
      break;
    case 'quote':
      fields = who('Wer sagte es', 'Niemand Bestimmtes');
      break;
    case 'fate':
      fields = (
        <>
          {who('Wer', 'Person oder Gefährte …')}
          <Field
            label="Neues Schicksal"
            hint="Gilt auch für den Eintrag. Ein toter Gefährte bleibt in der Gruppe, als tot gekennzeichnet."
          >
            <Select
              value={draft.status}
              onChange={(e) => set({ status: e.target.value as RecordDraft['status'] })}
            >
              {PERSON_STATUS.map((value) => (
                <option key={value} value={value}>
                  {capital(FATE_LABEL[value])}
                </option>
              ))}
            </Select>
          </Field>
        </>
      );
      break;
    case 'whereabouts': {
      const character = draft.whoId && data.entities[draft.whoId]?.kind === 'character';
      fields = (
        <>
          {who('Wer', 'Person oder Gefährte …')}
          <Field label="Hält sich jetzt auf in">
            <EntityPicker
              value={draft.placeId}
              onChange={(placeId) => set({ placeId })}
              kinds={['place']}
              placeholder={character ? 'Wieder bei der Gruppe' : 'Unbekannt'}
              create={{ onlyKinds: true }}
            />
          </Field>
        </>
      );
      break;
    }
    case 'discovery':
      fields = (
        <Field label="Was entdeckt wurde" className="wf-span-2">
          <EntityPicker
            value={draft.placeId}
            onChange={(placeId) => set({ placeId })}
            kinds={['place']}
            placeholder="Ort wählen oder neu anlegen …"
            create={{ onlyKinds: true }}
          />
        </Field>
      );
      break;
    case 'rumor':
      fields = (
        <>
          {who('Wer erzählt es', 'Niemand Bestimmtes')}
          <Field label="Stand" hint="Ein Gerücht gilt nicht als Tatsache.">
            <Select
              value={draft.truth}
              onChange={(e) => set({ truth: e.target.value as RecordDraft['truth'] })}
            >
              {RUMOR_TRUTHS.map((value) => (
                <option key={value} value={value}>
                  {capital(RUMOR_TRUTH_LABEL[value])}
                </option>
              ))}
            </Select>
          </Field>
        </>
      );
      break;
    case 'bond':
      fields = (
        <>
          {who('Wer')}
          <Field label="Mit wem">
            <EntityPicker
              value={draft.towardId}
              onChange={(towardId) => set({ towardId })}
              kinds={PEOPLE}
              allowParty
              placeholder="Wählen …"
              create={{ onlyKinds: true }}
            />
          </Field>
          <Field label="Beziehung">
            <Select
              value={draft.relationType}
              onChange={(e) => set({ relationType: e.target.value })}
            >
              {RELATION_GROUPS.map(({ group, types }) => (
                <optgroup key={group} label={group}>
                  {types.map((type) => (
                    <option key={type.key} value={type.key}>
                      {type.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </Field>
          <Field label="Beginnt oder endet">
            <Select
              value={draft.ended ? 'ended' : 'begins'}
              onChange={(e) => set({ ended: e.target.value === 'ended' })}
            >
              <option value="begins">Beginnt</option>
              <option value="ended">Endet</option>
            </Select>
          </Field>
        </>
      );
      break;
    case 'condition':
      fields = (
        <>
          {who('Wer', 'Person oder Gefährte …')}
          <Field
            label="Beginnt oder endet"
            hint={draft.ended ? undefined : 'Der Text oben ist der Zustand, etwa „Pfeil im Bein“.'}
          >
            <Select
              value={draft.ended ? 'ended' : 'begins'}
              onChange={(e) => set({ ended: e.target.value === 'ended', endsId: null })}
            >
              <option value="begins">Beginnt</option>
              <option value="ended">Wird aufgehoben</option>
            </Select>
          </Field>
          {draft.ended && (
            <Field
              label="Welcher Zustand"
              className="wf-span-2"
              hint={
                draft.whoId && !conditions.length
                  ? 'Gerade besteht kein Zustand – dann zählt der gleiche Wortlaut.'
                  : undefined
              }
            >
              <Select
                value={draft.endsId ?? ''}
                onChange={(e) => set({ endsId: e.target.value || null })}
              >
                <option value="">Der mit gleichem Wortlaut</option>
                {conditions.map(({ entry }) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.text}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </>
      );
      break;
    case 'milestone':
      fields = (
        <>
          {who('Gefährte', 'Gefährten wählen …')}
          <Field label="Neue Stufe" hint="Leer lassen, wenn sich die Stufe nicht ändert.">
            <Input
              type="number"
              min={1}
              max={20}
              value={draft.level}
              onChange={(e) => set({ level: e.target.value })}
            />
          </Field>
        </>
      );
      break;
    case 'wish':
      fields = (
        <>
          {who('Gefährte', 'Gefährten wählen …')}
          <Field label="Ziel">
            <Checkbox checked={draft.setGoal} onChange={(setGoal) => set({ setGoal })}>
              Als Ziel des Gefährten übernehmen
            </Checkbox>
          </Field>
        </>
      );
      break;
    case 'clue': {
      const thread = threads.find((t) => t.threadId === draft.threadId);
      fields = (
        <>
          <Field label="Faden">
            <Select
              value={draft.threadId ?? ''}
              onChange={(e) => set({ threadId: e.target.value || null, hintId: null })}
            >
              <option value="">Ohne Faden</option>
              {threads.map((t) => (
                <option key={t.threadId} value={t.threadId}>
                  {t.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Hinweis">
            <Select
              value={draft.hintId ?? ''}
              disabled={!thread?.hints.length}
              onChange={(e) => set({ hintId: e.target.value || null })}
            >
              <option value="">
                {thread?.hints.length ? 'Keiner von der Liste' : 'Keine Hinweise'}
              </option>
              {thread?.hints.map((hint) => (
                <option key={hint.id} value={hint.id}>
                  {hint.found ? `${hint.text} (schon gefunden)` : hint.text}
                </option>
              ))}
            </Select>
          </Field>
        </>
      );
      break;
    }
    case 'reveal':
      fields = (
        <>
          <Field
            label="Geheimnis vom Abend-Blatt"
            className="wf-span-2"
            hint={
              secrets.length
                ? 'Ohne Text oben gilt der Wortlaut des Geheimnisses.'
                : 'Auf den Abend-Blättern steht kein offenes Geheimnis.'
            }
          >
            <Select
              value={draft.prepSecretId ?? ''}
              disabled={!secrets.length}
              onChange={(e) => set({ prepSecretId: e.target.value || null })}
            >
              <option value="">Keines vom Blatt</option>
              {secrets.map((secret) => (
                <option key={secret.id} value={secret.id}>
                  {secret.text}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Wahrer Name von">
            <EntityPicker
              value={draft.whoId}
              onChange={(whoId) => set({ whoId })}
              placeholder="Niemandem"
              create={{}}
            />
          </Field>
          <Field
            label="Name"
            hint="Ein enthüllter wahrer Name oder Deckname – kommt zu den zweiten Namen des Eintrags."
          >
            <Input
              value={draft.aliasName}
              disabled={!draft.whoId}
              onChange={(e) => set({ aliasName: e.target.value })}
            />
          </Field>
        </>
      );
      break;
    case 'knowledge':
      fields = who('Wer erfährt es');
      break;
    case 'writing':
      fields = (
        <>
          {who('Von wem oder woher', 'Niemand Bestimmtes')}
          <Field label="Titel" hint="Etwa „Brief an Mira“ oder „Aushang am Tor“.">
            <Input value={draft.title} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field
            label="Im Wiki"
            className="wf-span-2"
            hint={
              article
                ? undefined
                : 'Legt einen Artikel mit Titel und Wortlaut an – im Ordner „Schriftstücke“.'
            }
          >
            {article ? (
              <span>Abgelegt als Artikel „{article.title}“</span>
            ) : (
              <Checkbox
                checked={draft.createArticle}
                onChange={(createArticle) => set({ createArticle })}
              >
                Als Artikel ablegen
              </Checkbox>
            )}
          </Field>
        </>
      );
      break;
    case 'downtime':
      fields = (
        <>
          <Field label="Dauer in Tagen" hint="Nur der Eintrag – die Weltzeit bleibt stehen.">
            <Input
              type="number"
              min={0}
              value={draft.days}
              onChange={(e) => set({ days: e.target.value })}
            />
          </Field>
          <span />
          {party.length > 0 && (
            <Field label="Was die Gefährten tun" className="wf-span-2">
              <div className="wf-form-grid">
                {party.map((character) => {
                  const current =
                    draft.activities.find((a) => a.characterId === character.id)?.text ?? '';
                  return (
                    <Input
                      key={character.id}
                      aria-label={`Was ${character.name} tut`}
                      placeholder={character.name}
                      value={current}
                      onChange={(e) =>
                        set({
                          activities: [
                            ...draft.activities.filter((a) => a.characterId !== character.id),
                            { characterId: character.id, text: e.target.value },
                          ],
                        })
                      }
                    />
                  );
                })}
              </div>
            </Field>
          )}
        </>
      );
      break;
    case 'transformation':
      fields = (
        <>
          {who('Gefährte', 'Gefährten wählen …')}
          <span className="wf-field__hint">
            Der Text oben sagt, was sich wandelt – neue Kräfte, Gestalt, ein verlorenes Glied.
          </span>
        </>
      );
      break;
    case 'companion':
      fields = (
        <>
          {who(
            'Tier oder Wesen',
            'Wählen oder neu anlegen …',
            // Ein neuer Begleiter trägt gleich seine Rolle – ein vorhandener behält seine.
            (entity, made) => {
              if (made && entity.kind === 'person' && entity.stub && !entity.person.role)
                db.patch('entities', entity.id, { person: { ...entity.person, role: 'Begleiter' } });
            },
          )}
          <Field label="Kommt oder geht">
            <Select
              value={draft.ended ? 'left' : 'joined'}
              onChange={(e) => set({ ended: e.target.value === 'left' })}
            >
              <option value="joined">Kommt zur Gruppe</option>
              <option value="left">Geht</option>
            </Select>
          </Field>
          <Field label="Gehört zu">
            <EntityPicker
              value={draft.towardId}
              onChange={(towardId) => set({ towardId })}
              kinds={['character']}
              placeholder="Die ganze Gruppe"
            />
          </Field>
        </>
      );
      break;
    default:
      fields = null;
  }
  return fields ? <div className="wf-form-grid">{fields}</div> : null;
}
