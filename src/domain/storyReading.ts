/**
 * Eine Geschichte zum Lesen im Seitenblatt (Vision 5.3): was auf ihrem Blatt steht, in der
 * Reihenfolge des Blatts – nur, was geschrieben ist, im Wortlaut des Spielleiters. Geschrieben
 * wird weiter auf dem Blatt selbst (`/geschichte/<id>`).
 */
import type { CampaignData, Entity, Story } from './schema';

export interface StoryReadingPart {
  label: string;
  text: string;
}

export interface StoryReading {
  title: string;
  /** „Geschichte · im Spiel“ – was sie gerade ist. */
  sort: string;
  /** Wer sie antreibt. */
  owner: Entity | null;
  /** Die geschriebenen Fächer, leere fehlen. */
  parts: StoryReadingPart[];
  /** Wenn niemand eingreift: die Schritte der Uhr, eingetretene abgehakt. */
  steps: { text: string; done: boolean }[];
  /** Szenen, die noch bereitliegen (Gespieltes steht nicht mehr da). */
  scenes: string[];
  /** Die Beteiligten. */
  cast: Entity[];
}

export function storyReading(data: CampaignData, story: Story): StoryReading {
  const owner = story.ownerId ? (data.entities[story.ownerId] ?? null) : null;
  const parts: StoryReadingPart[] = [
    { label: 'Die Geschichte', text: story.text },
    { label: 'Wer will was', text: story.summary },
    { label: 'Was noch fehlt', text: story.needs },
    { label: 'Was auf dem Spiel steht', text: story.stakes },
    { label: 'Wie es enden kann', text: story.ending },
    { label: 'Was die Gruppe davon hat', text: story.reward },
    { label: 'Merkzettel', text: story.memo },
  ]
    .map((part) => ({ ...part, text: part.text.trim() }))
    .filter((part) => part.text);
  const clock = story.clockId ? data.clocks[story.clockId] : undefined;
  const steps = (clock?.steps ?? [])
    .filter((step) => step.text.trim())
    .map((step) => ({ text: step.text.trim(), done: step.at !== null }));
  const scenes = story.scenes
    .filter((scene) => !scene.done && scene.text.trim())
    .map((scene) => scene.text.trim());
  const seen = new Set<string>(owner ? [owner.id] : []);
  const cast: Entity[] = [];
  for (const id of story.refs) {
    const entity = data.entities[id];
    if (!entity || seen.has(id)) continue;
    seen.add(id);
    cast.push(entity);
  }
  const state = story.closed ? 'zu Ende erzählt' : story.inPlay ? 'im Spiel' : '';
  return {
    title: story.title,
    sort: state ? `Geschichte · ${state}` : 'Geschichte',
    owner,
    parts,
    steps,
    scenes,
    cast,
  };
}
