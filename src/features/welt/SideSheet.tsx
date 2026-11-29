/**
 * Das Seitenblatt: die Seite eines Eintrags rechts neben der Seite, auf der man arbeitet
 * (`ui/sideSheet.ts`). Oben „Zurück“, wenn Seiten aufeinanderliegen, „Ganze Seite“ und
 * Schließen. Zuerst steht dort nur das Nötigste zum Nachschlagen (F07: Kurzblick und der Anfang des
 * Textes); „Alles hier zeigen“ öffnet dieselbe Seite wie in der Welt (`Dossier`), auch zum Schreiben.
 * Escape schließt, ein Wechsel in die Welt schließt es auch (dort ist die Seite die ganze Seite).
 * Eine Geschichte liegt dort zum Lesen (`storySheetKey`, `storyReading`); geschrieben wird auf
 * ihrem Blatt.
 */
import { useEffect, useMemo, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, Maximize2, PanelRightOpen, Waypoints, X } from 'lucide-react';
import { useData } from '../../data/hooks';
import type { CampaignData, Story } from '../../domain/schema';
import { storyReading } from '../../domain/storyReading';
import {
  EntityLink,
  IconButton,
  KindIcon,
  closeSheet,
  entityHref,
  sheetBack,
  sheetOpensAt,
  sheetStoryId,
  showFullSheet,
  useSheetFull,
  useSheetStack,
} from '../../ui';
import { articleOf } from '../tisch/wiki';
import { PeekCard } from '../tisch/PeekCard';
import { Dossier } from './Dossier';
import { leadOf } from './lookup';
import { EntityDialogHost } from './EntityDialog';
import { isWorldKind, type WorldEntity } from './model';

export function SideSheet() {
  const stack = useSheetStack();
  const data = useData();
  const [location, navigate] = useLocation();
  const id = stack[stack.length - 1];
  const storyId = id ? sheetStoryId(id) : null;
  const story = storyId ? data.stories[storyId] : undefined;
  const entity = id && !storyId ? data.entities[id] : undefined;
  const open = (!!story || (!!entity && isWorldKind(entity.kind))) && sheetOpensAt(location);
  // Die volle Seite nur auf Wunsch – je Eintrag neu (F07), oder gleich so geöffnet.
  const fullId = useSheetFull();
  const full = !!id && fullId === id;
  const lead = useMemo(() => {
    if (!entity) return '';
    const article = articleOf(data, entity);
    return leadOf(article?.docs[0]?.text ?? '');
  }, [data, entity]);

  // In der Welt ist die Seite die ganze Seite – dort braucht es kein Blatt daneben.
  useEffect(() => {
    if (stack.length && !sheetOpensAt(location)) closeSheet();
  }, [location, stack.length]);
  // Gibt es den Eintrag (die Geschichte) nicht mehr, fällt er vom Stapel.
  useEffect(() => {
    if (!id) return;
    const gone = storyId ? !data.stories[storyId] : !data.entities[id];
    if (gone) sheetBack();
  }, [id, storyId, data.entities, data.stories]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      // Ein offenes Fenster (Dialog) oder ein Feld fängt Escape selbst.
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"], .cm-editor')) return;
      closeSheet();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;
  const belowKey = stack.length > 1 ? stack[stack.length - 2]! : null;
  const belowName = belowKey ? sheetTitle(data, belowKey) : null;
  const back = belowName ? (
    <button type="button" className="wf-sidesheet__back" onClick={sheetBack}>
      <ArrowLeft /> {belowName}
    </button>
  ) : null;
  if (story)
    return (
      <StorySheet
        story={story}
        back={back}
        onOpenPage={() => {
          closeSheet();
          navigate(`/geschichte/${story.id}`);
        }}
      />
    );
  if (!entity) return null;
  return (
    <aside
      className="wf-sidesheet"
      data-compact={full ? undefined : ''}
      aria-label={`Seite: ${entity.name}`}
    >
      <header className="wf-sidesheet__head">
        {back ?? (
          <span className="wf-sidesheet__kind">
            <KindIcon kind={entity.kind} />{' '}
            {full ? 'Nachsehen, ohne die Seite zu verlassen' : 'Nachschlagen'}
          </span>
        )}
        <span className="wf-sidesheet__tools">
          {!full && (
            <IconButton label="Alles hier zeigen" onClick={() => showFullSheet(entity.id)}>
              <PanelRightOpen />
            </IconButton>
          )}
          <IconButton
            label="Ganze Seite öffnen"
            onClick={() => {
              closeSheet();
              navigate(entityHref(entity));
            }}
          >
            <Maximize2 />
          </IconButton>
          <IconButton label="Schließen (Escape)" onClick={closeSheet}>
            <X />
          </IconButton>
        </span>
      </header>
      <div className="wf-sidesheet__body">
        {full ? (
          <Dossier key={entity.id} entity={entity as WorldEntity} inSheet />
        ) : (
          <div className="wf-sidesheet__lookup">
            <PeekCard id={entity.id} />
            {lead ? (
              <p className="wf-sidesheet__lead">{lead}</p>
            ) : (
              !entity.tagline && (
                <p className="wf-sidesheet__lead" data-empty="">
                  Hierzu steht noch nichts geschrieben.
                </p>
              )
            )}
            <div className="wf-sidesheet__more">
              <button type="button" onClick={() => showFullSheet(entity.id)}>
                Alles hier zeigen
              </button>
              <span aria-hidden>·</span>
              <button
                type="button"
                onClick={() => {
                  closeSheet();
                  navigate(entityHref(entity));
                }}
              >
                Ganze Seite öffnen
              </button>
            </div>
          </div>
        )}
      </div>
      <EntityDialogHost />
    </aside>
  );
}

/** Der Name einer Seite im Blatt – für „Zurück“. */
function sheetTitle(data: CampaignData, key: string): string | null {
  const storyId = sheetStoryId(key);
  if (storyId) return data.stories[storyId]?.title ?? null;
  return data.entities[key]?.name ?? null;
}

/** Eine Geschichte zum Lesen: was auf ihrem Blatt steht, ohne das Blatt zu öffnen. */
function StorySheet({
  story,
  back,
  onOpenPage,
}: {
  story: Story;
  back: ReactNode;
  onOpenPage: () => void;
}) {
  const data = useData();
  const reading = useMemo(() => storyReading(data, story), [data, story]);
  const empty =
    !reading.parts.length &&
    !reading.steps.length &&
    !reading.scenes.length &&
    !reading.cast.length;
  return (
    <aside className="wf-sidesheet" aria-label={`Geschichte: ${reading.title}`}>
      <header className="wf-sidesheet__head">
        {back ?? (
          <span className="wf-sidesheet__kind">
            <Waypoints /> Nachlesen
          </span>
        )}
        <span className="wf-sidesheet__tools">
          <IconButton label="Blatt der Geschichte öffnen" onClick={onOpenPage}>
            <Maximize2 />
          </IconButton>
          <IconButton label="Schließen (Escape)" onClick={closeSheet}>
            <X />
          </IconButton>
        </span>
      </header>
      <div className="wf-sidesheet__body">
        <div className="wf-sidesheet__story">
          <p className="wf-sidesheet__sort">{reading.sort}</p>
          <h2 className="wf-sidesheet__title">{reading.title}</h2>
          {reading.owner && (
            <p className="wf-sidesheet__line">
              Treibt sie an: <EntityLink id={reading.owner.id} icon={false} />
            </p>
          )}
          {reading.parts.map((part) => (
            <section key={part.label}>
              <h3 className="wf-sidesheet__label">{part.label}</h3>
              <p className="wf-sidesheet__lead wf-sidesheet__text">{part.text}</p>
            </section>
          ))}
          {reading.steps.length > 0 && (
            <section>
              <h3 className="wf-sidesheet__label">Wenn niemand eingreift</h3>
              <ol className="wf-sidesheet__list">
                {reading.steps.map((step, index) => (
                  <li key={index} data-done={step.done ? '' : undefined}>
                    {step.text}
                  </li>
                ))}
              </ol>
            </section>
          )}
          {reading.scenes.length > 0 && (
            <section>
              <h3 className="wf-sidesheet__label">Szenen</h3>
              <ul className="wf-sidesheet__list">
                {reading.scenes.map((scene, index) => (
                  <li key={index}>{scene}</li>
                ))}
              </ul>
            </section>
          )}
          {reading.cast.length > 0 && (
            <section>
              <h3 className="wf-sidesheet__label">Beteiligte</h3>
              <p className="wf-sidesheet__line">
                {reading.cast.map((entity, index) => (
                  <span key={entity.id}>
                    {index > 0 && ', '}
                    <EntityLink id={entity.id} icon={false} />
                  </span>
                ))}
              </p>
            </section>
          )}
          {empty && (
            <p className="wf-sidesheet__lead" data-empty="">
              Auf dem Blatt dieser Geschichte steht noch nichts.
            </p>
          )}
          <div className="wf-sidesheet__more">
            <button type="button" onClick={onOpenPage}>
              Blatt öffnen und schreiben
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
