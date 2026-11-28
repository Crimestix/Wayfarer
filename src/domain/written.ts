/**
 * Namen im geschriebenen Text eines Blatts (Geschichte, Abend): wer genannt ist, aber noch nicht
 * dazugehört – und Eigennamen, die es in der Welt noch nicht gibt. Die Welt wächst aus der
 * Geschichte: Wayfarer zeigt nur, was im Text steht; dazunehmen und anlegen tut der Spielleiter.
 * Bekannte Namen folgen den Regeln des Erkennens (`namesIn`), unbekannte denen des Nachtragens
 * (`unknownNames`) – nie einem eigenen Muster.
 */
import { foldName, unknownNames } from './readNames';
import { ambiguousIn, namesIn } from './recognize';
import type { CampaignData, Entity, EntityKind } from './schema';

/** Wer auf einem Blatt als „genannt“ gilt: Leute, Orte, Gruppen und Dinge – keine Begriffe. */
export const WRITTEN_KINDS: readonly EntityKind[] = [
  'person',
  'character',
  'place',
  'faction',
  'family',
  'item',
];

/** Mehr zeigt die Zeile unter dem Feld nicht – sie soll ruhig bleiben. */
export const WRITTEN_KNOWN = 6;
export const WRITTEN_UNKNOWN = 4;

export interface UnknownName {
  /** Woran der Name wiedererkannt wird (für „nicht gemeint“). */
  key: string;
  /** Wie er im Text steht. */
  name: string;
}

/** Ein Name im Text, der mehrere Einträge meinen kann – der Spielleiter wählt. */
export interface AmbiguousWritten {
  /** Woran der Name wiedererkannt wird (für „nicht gemeint“). */
  key: string;
  /** Wie er im Text steht. */
  name: string;
  /** Die Einträge, die er meinen kann. */
  candidates: Entity[];
}

export interface WrittenNames {
  /** Einträge der Welt, die im Text genannt, aber noch nicht angeheftet sind – wie sie vorkommen. */
  known: Entity[];
  /** Eigennamen, die mehrfach oder eindeutig als Name dastehen und in der Welt fehlen. */
  unknown: UnknownName[];
  /** Namen, die mehrere Einträge meinen können – „Mehrdeutig“, nie still entschieden. */
  ambiguous: AmbiguousWritten[];
}

/**
 * Was der Text nennt. `attachedIds` – was schon dazugehört (macht auch mehrdeutige Namen
 * eindeutig); `ignored` – was der Spielleiter weggeklickt hat: Kennungen von Einträgen und
 * unbekannte Namen. Mehrdeutige Namen stehen für sich (`ambiguous`), mit den Einträgen zur Wahl.
 */
export function writtenNames(
  data: CampaignData,
  texts: readonly string[],
  attachedIds: readonly string[],
  ignored: readonly string[] = [],
  kinds: readonly EntityKind[] = WRITTEN_KINDS,
): WrittenNames {
  const written = texts.filter((text) => text.trim());
  if (!written.length) return { known: [], unknown: [], ambiguous: [] };
  const skip = new Set(ignored);
  const skipNames = new Set(ignored.map(foldName));
  const attached = new Set(attachedIds);

  const known: Entity[] = [];
  for (const text of written)
    for (const hit of namesIn(data, text, attachedIds)) {
      if (!hit.id || attached.has(hit.id) || skip.has(hit.id)) continue;
      const entity = data.entities[hit.id];
      if (!entity || !kinds.includes(entity.kind) || known.includes(entity)) continue;
      known.push(entity);
    }

  const unknown = unknownNames(
    data,
    written.map((text, line) => ({ text, line })),
    [],
    WRITTEN_UNKNOWN + skipNames.size,
    true,
  )
    .filter((entry) => !skipNames.has(entry.key))
    .slice(0, WRITTEN_UNKNOWN)
    .map(({ key, name }) => ({ key, name }));

  const ambiguous: AmbiguousWritten[] = [];
  for (const text of written)
    for (const hit of ambiguousIn(data, text, attachedIds)) {
      const key = foldName(hit.name);
      if (skipNames.has(key) || ambiguous.some((a) => a.key === key)) continue;
      const candidates = hit.candidates
        .map((id) => data.entities[id])
        .filter((e): e is Entity => !!e && kinds.includes(e.kind) && !skip.has(e.id));
      // Gehört einer davon schon dazu, ist das Blatt im Bilde.
      if (candidates.length < 2 || candidates.some((e) => attached.has(e.id))) continue;
      ambiguous.push({ key, name: hit.name, candidates });
    }

  return {
    known: known.slice(0, WRITTEN_KNOWN),
    unknown,
    ambiguous: ambiguous.slice(0, WRITTEN_UNKNOWN),
  };
}

/** Ein Stück geschriebener Text – mit dem Eintrag, wenn das Stück sein Name ist. */
export interface TextPiece {
  text: string;
  id: string | null;
}

/**
 * Ein Text in Stücke, damit genannte Namen als Verweise stehen können – nur eine Sicht: Die
 * Stücke ergeben zusammen genau den Text, wie er geschrieben wurde. Namen findet `namesIn`;
 * mehrdeutige Namen und gelöschte Einträge bleiben gewöhnlicher Text.
 */
export function namePieces(data: CampaignData, text: string): TextPiece[] {
  const pieces: TextPiece[] = [];
  let at = 0;
  for (const hit of namesIn(data, text)) {
    if (!hit.id || !data.entities[hit.id] || hit.from < at) continue;
    if (hit.from > at) pieces.push({ text: text.slice(at, hit.from), id: null });
    pieces.push({ text: text.slice(hit.from, hit.to), id: hit.id });
    at = hit.to;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), id: null });
  return pieces;
}
