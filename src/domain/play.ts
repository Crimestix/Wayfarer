/**
 * „Im Spiel“: die Geschichten, die der Spielleiter gerade am Tisch haben will – mit allem, was an
 * ihnen hängt: der nächste Schritt ihrer Uhr, was am Ort der Gruppe bereitliegt (Hinweise,
 * Einstiege), wer von ihren Leuten hier ist, ihre Fäden, offene Abmachungen, kommende Termine und
 * was zuletzt zu ihnen notiert wurde. Welche Geschichten im Spiel sind, entscheidet der
 * Spielleiter (`story.inPlay`); Wayfarer sammelt nur, was dazugehört. Reine Funktionen.
 */
import { SUGGESTION, isDismissed } from './dismiss';
import { neighboursOf, type WebNeighbour } from './threadWeb';
import { normalize, occurrencesOf, openPromises, personPlace, type Occurrence } from './derive';
import { looseOrder } from './looseThreads';
import { thingFace, type ThingFace } from './whiteboard';
import { readyLoot } from './loot';
import { SCENE_ODDS } from './schema';
import type {
  CampaignData,
  Character,
  ChronicleEntry,
  Entity,
  Handout,
  Loot,
  StoryEntry,
  StoryScene,
  Thread,
  ThreadHint,
} from './schema';
import {
  boardCards,
  entryFit,
  frameKeys,
  heroesOf,
  threadLive,
  threadNodes,
  threadWarning,
  whereOf,
  PACE_LABEL,
  THREAD_STATE_LABEL,
  untilText,
  type BoardCard,
  type StoryPace,
} from './story';
import { MINUTES_PER_DAY, startOfDay, type WorldTime } from './time/calendar';
import { partyTravel } from './mounts';
import { formatWayTime, routeBetween } from './ways';
import { isEveryday, isNear } from './weight';

export interface PlayThread {
  thread: Thread;
  /** Wie viele seiner Hinweise die Gruppe schon hat. */
  found: number;
  /** Warnung, wenn die Gruppe ihn nicht finden kann oder er an einem einzigen Hinweis hängt. */
  warning: string | null;
  /** Er hängt am Ort der Gruppe (eine Person, ein Ort, ein Hinweis hier). */
  here: boolean;
  /**
   * Bei einem Faden am Ort: was im Netz einen Schritt weiter liegt (`neighboursOf`) – nie mehr
   * als dieser eine Schritt, das ganze Netz steht nur auf dem Brett.
   */
  next: WebNeighbour[];
}

/** Eine Geschichte (oder ein loser Faden) im Spiel, mit allem, was an ihr hängt. */
export interface PlayCard {
  card: BoardCard;
  /** „hängt an diesem Ort“, „1 Tag entfernt“, „in der Nähe“, „weit weg“. */
  where: string;
  /** Hinweise, die die Gruppe noch nicht hat und die hier liegen oder von denen hier jemand weiß. */
  hints: { thread: Thread; hint: ThreadHint }[];
  /** Einstiege, die hier liegen – die passenden zuerst. */
  entries: { entry: StoryEntry; fits: boolean; note: string }[];
  /** Wer von den Leuten der Geschichte gerade am Ort der Gruppe ist. */
  present: Entity[];
  /** Die lebendigen Fäden. */
  threads: PlayThread[];
  /** Offene Abmachungen, die zu ihr gehören oder ihre Leute betreffen. */
  promises: ChronicleEntry[];
  /** Kommende Termine, die an ihren Fäden oder ihren Leuten hängen – je Termin das nächste Mal. */
  events: Occurrence[];
  /** Gefährten, die sie persönlich betrifft – mit ihrem Grund. */
  heroes: { character: Character; why: string }[];
  /** Szenen und Begegnungen, die bereitliegen – die sicheren zuerst, ohne schon gespielte. */
  scenes: StoryScene[];
  /** Beute, die für diese Geschichte bereitliegt. */
  loot: Loot[];
  /** Handouts der Geschichte, die die Gruppe noch nicht bekommen hat – zum Übergeben. */
  handouts: Handout[];
  /** Was zuletzt zu ihr notiert wurde, das Neueste zuerst. */
  notes: ChronicleEntry[];
  /** Der Merkzettel des Spielleiters – nur Geschichten haben einen. */
  memo: string;
  /**
   * Was auf dem Fadenbrett im Rahmen der Geschichte liegt (`frameKeys`): Personen, Orte,
   * Gegenstände … mit der Notiz ihrer Karte – damit man am Tisch weiß, was man gerade hat.
   */
  onBoard: ThingFace[];
}

export interface PlayView {
  cards: PlayCard[];
  /**
   * Was den Ort der Gruppe berührt, aber nicht im Spiel ist – zum Hereinnehmen: alle Geschichten,
   * von den losen Fäden nur die ersten (die aktiven zuerst) und keiner, der ruht.
   */
  offered: BoardCard[];
  /** Lose Fäden am Ort, die darüber hinaus zur Wahl stünden. */
  offeredMore: number;
}

/** Mehr lose Fäden bietet der Spieltisch am Ort nicht von selbst an. */
export const OFFERED_THREADS = 3;

/** So weit voraus zählt ein Termin zu dem, was ansteht. */
const AHEAD_DAYS = 30;
const NOTES_SHOWN = 3;
const EVENTS_SHOWN = 4;

const inPlay = (card: BoardCard): boolean =>
  !card.closed && (card.story ? card.story.inPlay : (card.threads[0]?.inPlay ?? false));

/** Wie weit die Gruppe von einer Karte weg ist, in Worten. */
function whereText(data: CampaignData, card: BoardCard): string {
  if (card.nearness === 'here') return 'hängt an diesem Ort';
  const party = data.state.placeId;
  if (!party) return '';
  const places = [
    ...new Set(card.nodes.map((id) => whereOf(data, id)).filter((id) => id !== null)),
  ];
  const minutes = places
    .map((id) => routeBetween(data, party, id, partyTravel(data)))
    .filter((route) => route !== null && route.minutes > 0)
    .map((route) => route!.minutes);
  if (minutes.length) return `${formatWayTime(Math.min(...minutes))} entfernt`;
  return card.nearness === 'reachable' ? 'in der Nähe' : 'weit weg';
}

function playCard(data: CampaignData, card: BoardCard): PlayCard {
  const story = card.story;
  const here = (id: string | null): boolean => {
    const place = id ? whereOf(data, id) : null;
    return place !== null && isNear(data, place);
  };
  const nodes = new Set(card.nodes);
  /** Personen, Fraktionen, Dinge – ein gemeinsamer Ort allein macht noch keine Zugehörigkeit. */
  const people = card.nodes.filter((id) => data.entities[id]?.kind !== 'place');
  const threadIds = new Set(card.threads.map((thread) => thread.id));
  const now = data.state.now;
  const from = startOfDay(now);

  const events: Occurrence[] = [];
  for (const event of Object.values(data.events)) {
    if (event.done && !event.repeat) continue;
    const tied = event.threadId !== null && threadIds.has(event.threadId);
    if (!tied && (isEveryday(data, event) || !event.refs.some((id) => people.includes(id))))
      continue;
    const next = occurrencesOf(
      data.campaign.calendar,
      event,
      from,
      from + AHEAD_DAYS * MINUTES_PER_DAY,
    ).find((occurrence) => !event.timed || occurrence.at >= now);
    if (next) events.push(next);
  }
  events.sort((a, b) => a.at - b.at || a.event.title.localeCompare(b.event.title, 'de'));

  return {
    card,
    where: whereText(data, card),
    hints: card.threads
      .filter(threadLive)
      .flatMap((thread) =>
        thread.hints
          .filter((hint) => !hint.found && (here(hint.placeId) || here(hint.sourceId)))
          .map((hint) => ({ thread, hint })),
      ),
    entries: (story?.entries ?? [])
      .filter((entry) => here(entry.placeId))
      .map((entry) => ({ entry, ...entryFit(data, story!, entry) }))
      .sort((a, b) => Number(b.fits) - Number(a.fits)),
    present: card.nodes
      .map((id) => data.entities[id])
      .filter(
        (entity): entity is Entity =>
          !!entity &&
          ((entity.kind === 'person' &&
            entity.person.status !== 'dead' &&
            entity.person.status !== 'missing' &&
            isNear(data, personPlace(data, entity))) ||
            (entity.kind === 'faction' && isNear(data, entity.faction.seatId)) ||
            (entity.kind === 'family' && isNear(data, entity.family.seatId))),
      ),
    threads: card.threads
      .filter(threadLive)
      .map((thread) => {
        const near = threadNodes(data, thread).some((id) => here(id));
        return {
          thread,
          found: thread.hints.filter((hint) => hint.found).length,
          warning: threadWarning(thread),
          here: near,
          next: near
            ? neighboursOf(data, thread.id).filter((entry) => threadLive(entry.thread))
            : [],
        };
      })
      // Was hier hängt, zuerst – sonst in der Reihung der Geschichte.
      .sort((a, b) => Number(b.here) - Number(a.here)),
    promises: openPromises(data).filter(
      (entry) =>
        (story !== null && entry.storyId === story.id) ||
        entry.refs.some((id) => people.includes(id) && nodes.has(id)),
    ),
    events: events.slice(0, EVENTS_SHOWN),
    heroes: story
      ? heroesOf(data, story).map(({ hero, character }) => ({ character, why: hero.why }))
      : [],
    scenes: (story?.scenes ?? [])
      .filter((scene) => !scene.done)
      .sort((a, b) => SCENE_ODDS.indexOf(a.odds) - SCENE_ODDS.indexOf(b.odds)),
    loot: story ? readyLoot(data, story.id) : [],
    handouts: story ? readyHandouts(data, story.id) : [],
    notes: story
      ? Object.values(data.chronicle)
          .filter((entry) => entry.storyId === story.id && entry.kind !== 'promise')
          .sort((a, b) => b.at - a.at || b.created.localeCompare(a.created))
          .slice(0, NOTES_SHOWN)
      : [],
    memo: story?.memo ?? '',
    onBoard: story
      ? frameKeys(data, story.id).flatMap((key) => {
          const face = thingFace(data, key);
          return face ? [face] : [];
        })
      : [],
  };
}

/** Die Handouts einer Geschichte, die noch nicht übergeben sind – nach Titel. */
export function readyHandouts(data: Pick<CampaignData, 'handouts'>, storyId: string): Handout[] {
  return Object.values(data.handouts)
    .filter((handout) => handout.storyId === storyId && handout.givenAt === null)
    .sort((a, b) => a.title.localeCompare(b.title, 'de') || a.id.localeCompare(b.id));
}

const NEAR_ORDER = ['here', 'reachable', 'far'] as const;

/**
 * Was am Spieltisch „im Spiel“ steht: die Geschichten und losen Fäden, die der Spielleiter
 * hereingenommen hat – was am Ort der Gruppe hängt zuerst, dann nach dem nächsten Schritt ihrer
 * Uhr. Dazu, was den Ort berührt und noch nicht im Spiel ist.
 */
export function playView(data: CampaignData): PlayView {
  const cards = boardCards(data);
  const next = (card: BoardCard) =>
    card.clock?.next && !card.clock.paused ? card.clock.next.at : Number.MAX_SAFE_INTEGER;
  const placeId = data.state.placeId ?? '';
  // Weggeklickt („passt hier nicht“) – gilt für diesen Ort.
  const here = cards.filter(
    (card) =>
      !card.closed &&
      !inPlay(card) &&
      card.nearness === 'here' &&
      !isDismissed(data, SUGGESTION.here(card.key, placeId)),
  );
  // Was ruht, hat der Spielleiter für später weggelegt: Es drängt sich am Tisch nicht auf.
  const looseHere = looseCards(here).filter((card) => card.threads[0]?.state !== 'dormant');
  return {
    cards: cards
      .filter(inPlay)
      .sort(
        (a, b) =>
          NEAR_ORDER.indexOf(a.nearness) - NEAR_ORDER.indexOf(b.nearness) ||
          next(a) - next(b) ||
          a.title.localeCompare(b.title, 'de'),
      )
      .map((card) => playCard(data, card)),
    offered: [...here.filter((card) => card.story), ...looseHere.slice(0, OFFERED_THREADS)],
    offeredMore: Math.max(0, looseHere.length - OFFERED_THREADS),
  };
}

/** Die Karten loser Fäden in der Reihung, in der lose Fäden überall stehen (`looseOrder`). */
function looseCards(cards: readonly BoardCard[]): BoardCard[] {
  return cards
    .flatMap((card) => {
      const thread = card.threads[0];
      return card.story || !thread ? [] : [{ card, thread, nearness: card.nearness }];
    })
    .sort(looseOrder)
    .map((entry) => entry.card);
}

/** So viele Geschichten und lose Fäden stehen ohne Suche zur Wahl – mit Suche so viele Treffer. */
export const CHOICE_STORIES = 8;
export const CHOICE_THREADS = 5;
export const CHOICE_FOUND = 12;

export interface PlayChoices {
  /** Geschichten, die sich ins Spiel nehmen lassen – was am Ort der Gruppe hängt zuerst. */
  stories: BoardCard[];
  /** Lose Fäden, in derselben Reihung. */
  threads: BoardCard[];
  /** Wie viele darüber hinaus zur Wahl stünden. */
  moreStories: number;
  moreThreads: number;
  /** Es gibt mehr, als auf einmal dasteht: Dann hilft die Suche. */
  search: boolean;
}

/**
 * Was sich ins Spiel nehmen lässt: alles Offene, das noch nicht im Spiel ist – Geschichten und
 * lose Fäden getrennt, je in der Reihung des Bretts (was am Ort der Gruppe hängt zuerst; von den
 * losen Fäden, was ruht, zuletzt). Nie eine endlose Liste: Ohne Suche stehen nur die ersten da;
 * die Suche findet nach dem Satz und nach den Namen, an denen etwas hängt.
 */
export function playChoices(
  data: Pick<CampaignData, 'entities'>,
  cards: readonly BoardCard[],
  query = '',
): PlayChoices {
  const idle = cards.filter((card) => !card.closed && !inPlay(card));
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const matches = (card: BoardCard) => {
    if (!words.length) return true;
    const text = normalize(
      [card.title, ...card.nodes.map((id) => data.entities[id]?.name ?? '')].join(' '),
    );
    return words.every((word) => text.includes(word));
  };
  const found = idle.filter(matches);
  const stories = found.filter((card) => card.story);
  const threads = looseCards(found);
  const [storyLimit, threadLimit] = words.length
    ? [CHOICE_FOUND, CHOICE_FOUND]
    : [CHOICE_STORIES, CHOICE_THREADS];
  return {
    stories: stories.slice(0, storyLimit),
    threads: threads.slice(0, threadLimit),
    moreStories: Math.max(0, stories.length - storyLimit),
    moreThreads: Math.max(0, threads.length - threadLimit),
    search:
      idle.filter((card) => card.story).length > CHOICE_STORIES ||
      idle.filter((card) => !card.story).length > CHOICE_THREADS,
  };
}

/**
 * Was die Geschichten im Spiel schon zeigen – als Schlüssel `promise:<id>`, `event:<id>`,
 * `clock:<id>`, `hint:<Faden>:<Hinweis>`. So steht unter „Sonst noch“ und unter „Dieser Abend“
 * nichts ein zweites Mal.
 */
export function playClaims(view: PlayView): Set<string> {
  const claims = new Set<string>();
  for (const play of view.cards) {
    for (const entry of play.promises) claims.add(`promise:${entry.id}`);
    for (const occurrence of play.events) claims.add(`event:${occurrence.event.id}`);
    if (play.card.clock) claims.add(`clock:${play.card.clock.clock.id}`);
    for (const { thread, hint } of play.hints) claims.add(`hint:${thread.id}:${hint.id}`);
  }
  return claims;
}

// ── Zugeklappt am Tisch ───────────────────────────────────────────────────

/** Was „Als Nächstes“ einer Geschichte im Spiel braucht – eine `PlayCard` passt. */
export interface NextUpSource {
  card: {
    clock: {
      paused: boolean;
      next: { at: WorldTime; step: { text: string; sign: string } } | null;
    } | null;
  };
  scenes: readonly Pick<StoryScene, 'text' | 'encounterId'>[];
  hints: readonly { hint: { text: string } }[];
  entries: readonly { entry: { text: string }; fits: boolean }[];
}

export interface NextUp {
  /** Woher es kommt: der nächste Schritt der Uhr, eine Szene, ein Hinweis oder Einstieg hier. */
  from: 'clock' | 'scene' | 'hint' | 'entry';
  /** Die Zeile in den Worten des Spielleiters, mit Frist oder Art davor. */
  text: string;
  /** Woran die Gruppe den nächsten Schritt merkt – leer, wenn nichts dasteht. */
  sign: string;
}

const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * „Als Nächstes“ bei einer Geschichte im Spiel – nur aus dem, was schon dasteht: der nächste
 * Schritt ihrer Uhr (angehalten: „Angehalten vor …“), sonst die nächste Szene (die sicheren
 * zuerst), sonst ein Hinweis oder ein passender Einstieg, der hier liegt. Null, wenn nichts
 * davon da ist. Wayfarer formuliert nichts.
 */
export function nextUp(
  play: NextUpSource,
  now: WorldTime,
  encounters: Readonly<Record<string, { name: string } | undefined>> = {},
): NextUp | null {
  const next = play.card.clock?.next;
  if (play.card.clock && next)
    return {
      from: 'clock',
      text: `${play.card.clock.paused ? 'Angehalten vor' : upperFirst(untilText(next.at - now))}: ${next.step.text}`,
      sign: next.step.sign.trim(),
    };
  const scene = play.scenes.find(
    (entry) => entry.text.trim() || (entry.encounterId && encounters[entry.encounterId]),
  );
  if (scene)
    return {
      from: 'scene',
      text: `Szene: ${scene.text.trim() || encounters[scene.encounterId ?? '']!.name}`,
      sign: '',
    };
  const hint = play.hints.find((entry) => entry.hint.text.trim());
  if (hint) return { from: 'hint', text: `Hinweis hier: ${hint.hint.text.trim()}`, sign: '' };
  const entry = play.entries.find((item) => item.fits && item.entry.text.trim());
  if (entry) return { from: 'entry', text: `Einstieg hier: ${entry.entry.text.trim()}`, sign: '' };
  return null;
}

/** Was die eine Zeile unter einer zugeklappten Geschichte braucht – eine `PlayCard` passt. */
export interface PlayLineSource {
  where: string;
  card: { story: object | null; pace: StoryPace; threads: readonly Pick<Thread, 'state'>[] };
  hints: readonly unknown[];
  entries: readonly unknown[];
  threads: readonly unknown[];
  promises: readonly unknown[];
  present: readonly Pick<Entity, 'name'>[];
}

const counted = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/**
 * Das Wichtigste einer zugeklappten Geschichte in einer Zeile: wie nah, wie ihre Uhr steht, was
 * hier bereitliegt, Fäden, Abmachungen und wer von ihren Leuten hier ist. Den Schritt der Uhr
 * selbst sagt `nextUp`. Steht die Nähe schon im Kopf der Geschichte, lässt `where: false` sie weg.
 */
export function playLine(play: PlayLineSource, opts: { where?: boolean } = {}): string {
  const ready = play.hints.length + play.entries.length;
  const loose = play.card.threads[0];
  return [
    opts.where !== false && play.where,
    play.card.story
      ? play.card.pace !== 'none' && `Uhr ${PACE_LABEL[play.card.pace]}`
      : loose && `loser Faden, ${THREAD_STATE_LABEL[loose.state].toLowerCase()}`,
    ready > 0 && `${counted(ready, 'Sache liegt', 'Sachen liegen')} hier bereit`,
    play.threads.length > 0 && counted(play.threads.length, 'Faden', 'Fäden'),
    play.promises.length > 0 && counted(play.promises.length, 'Abmachung', 'Abmachungen'),
    play.present.length > 0 && play.present.map((entity) => entity.name).join(', '),
  ]
    .filter(Boolean)
    .join(' · ');
}
