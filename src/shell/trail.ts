/**
 * Der Weg durch die App: Von wo kam man auf eine Seite? Ein Blatt (die Geschichte) führt damit
 * dorthin zurück, woher man kam – zum Fadenbrett, zum Abend, zur Seite eines Eintrags –, statt
 * immer an denselben Ort. Gemerkt wird nur für die Dauer der Sitzung; reine Funktionen und ein
 * kleiner Merker.
 */
import type { CampaignData } from '../domain/schema';

/** Länger wird die Spur nicht – ältere Schritte fallen vorn heraus. */
const TRAIL_MAX = 40;

/**
 * Ein Schritt weiter: Die neue Adresse kommt ans Ende. Führt er auf die Seite davor zurück, wird
 * die Spur kürzer – „zurück“ ist kein neuer Schritt.
 */
export function stepTrail(trail: readonly string[], location: string): string[] {
  const last = trail[trail.length - 1];
  if (last === location) return [...trail];
  if (trail.length >= 2 && trail[trail.length - 2] === location) return trail.slice(0, -1);
  return [...trail, location].slice(-TRAIL_MAX);
}

/**
 * Die Seite vor der jetzigen – null, wenn es keine gab. `alias` sagt, welche Adressen dieselbe
 * Seite meinen (ein Artikel, der zur Seite seines Eintrags weiterleitet): Sie werden übersprungen,
 * sonst führte „zurück“ im Kreis.
 */
export function cameFrom(
  trail: readonly string[],
  location: string,
  alias: (location: string) => boolean = () => false,
): string | null {
  let index = trail.lastIndexOf(location) - 1;
  while (index >= 0 && (trail[index] === location || alias(trail[index]!))) index--;
  return index >= 0 ? trail[index]! : null;
}

export interface BackLink {
  href: string;
  label: string;
}

export const PLAIN: Record<string, string> = {
  '/': 'Spieltisch',
  '/faeden': 'Fadenbrett',
  '/abend': 'Abend vorbereiten',
  '/handouts': 'Handouts',
  '/offen': 'Noch offen',
  '/welt': 'Welt',
  '/gruppe': 'Gefährten',
  '/geschehen': 'Weltgeschehen',
  '/zeitleiste': 'Zeitleiste',
  '/kalender': 'Kalender',
  '/chronik': 'Chronik',
  '/nachtragen': 'Nachtragen',
  '/bestiarium': 'Bestiarium',
  '/begegnungen': 'Begegnungen',
  '/bestaende': 'Bestände',
  '/beute': 'Beute-Buch',
  '/fortschritt': 'Fortschritt',
  '/bastion': 'Bastion',
  '/spielerbuch': 'Spielerbuch',
  '/atlas': 'Weltkarte',
  '/karten': 'Karten',
  '/erkundung': 'Hexkarten',
  '/dungeons': 'Dungeons',
  '/damals': 'Welt an einem Tag',
};

const FALLBACK: BackLink = { href: '/faeden', label: 'Fadenbrett' };

export type BackData = Pick<
  CampaignData,
  | 'entities'
  | 'stories'
  | 'nets'
  | 'articles'
  | 'areas'
  | 'dungeons'
  | 'creatures'
  | 'encounters'
  | 'stocks'
>;

/**
 * Der Zurück-Verweis eines Blatts: dorthin, woher man kam, mit dem Namen der Seite – der Name
 * eines Eintrags, eines Artikels, einer Geschichte, eines Wegenetzes, einer Hexkarte, eines
 * Dungeons. Unbekanntes führt zum Fadenbrett, auf den Seiten der Welt zur Übersicht (`fallback`).
 */
export function backLink(
  data: BackData,
  from: string | null,
  fallback: BackLink = FALLBACK,
): BackLink {
  return backFrom(data, from) ?? fallback;
}

/** Wie `backLink`, aber ohne Ersatz: null, wenn die Herkunft unbekannt ist oder es sie nicht mehr gibt. */
export function backFrom(data: BackData, from: string | null): BackLink | null {
  if (!from) return null;
  const plain = PLAIN[from];
  if (plain) return { href: from, label: plain };
  const [, area, id] = from.split('/');
  if (!id) return null;
  // Ein Tag der Welt hat keinen Namen – die Seite heißt, was sie zeigt.
  if (area === 'damals') return { href: from, label: 'Welt an einem Tag' };
  if (area === 'bestiarium') {
    const creature = data.creatures[id];
    return creature ? { href: from, label: creature.name || 'Wesen' } : null;
  }
  if (area === 'begegnungen') {
    const encounter = data.encounters[id];
    return encounter
      ? { href: from, label: `Begegnung „${encounter.name || 'ohne Namen'}“` }
      : null;
  }
  if (area === 'bestaende') {
    const stock = data.stocks[id];
    return stock ? { href: from, label: `Bestand „${stock.name || 'ohne Namen'}“` } : null;
  }
  if (area === 'welt' || area === 'gruppe') {
    const entity = data.entities[id];
    return entity ? { href: from, label: entity.name } : null;
  }
  if (area === 'geschichte') {
    const story = data.stories[id];
    return story ? { href: from, label: story.title } : null;
  }
  if (area === 'wiki') {
    const article = data.articles[id];
    return article ? { href: from, label: article.title } : null;
  }
  if (area === 'wegenetze') {
    const net = data.nets[id];
    // Das Netz einer Geschichte heißt wie sie – das Wort davor sagt, wohin es zurückgeht.
    return net ? { href: from, label: `Wegenetz „${net.name}“` } : null;
  }
  if (area === 'erkundung') {
    const map = data.areas[id];
    return map ? { href: from, label: `Hexkarte „${map.name}“` } : null;
  }
  if (area === 'dungeons') {
    const dungeon = data.dungeons[id];
    return dungeon ? { href: from, label: `Dungeon „${dungeon.name}“` } : null;
  }
  return null;
}

/**
 * Der Rückweg auf einer Seite ohne eigenes Blatt (Hexkarte, Dungeon, Handouts, Begegnung, Bestand,
 * Wesen): die Seite davor,
 * wenn sie aus einem anderen Bereich kam – zwischen zwei Hexkarten führt die Liste der Seite.
 */
export function pageBack(
  data: BackData,
  trailNow: readonly string[],
  location: string,
): BackLink | null {
  const from = cameFrom(trailNow, location);
  if (!from || from.split('/')[1] === location.split('/')[1]) return null;
  return backFrom(data, from);
}

let trail: string[] = [];

/** Für das Gerüst: meldet die Adresse, auf der die App gerade steht. */
export function noteLocation(location: string): void {
  trail = stepTrail(trail, location);
}

/** Für eine Seite ohne eigenes Blatt: der Rückweg in einen anderen Bereich (`pageBack`). */
export function pageBackLink(data: BackData, location: string): BackLink | null {
  return pageBack(data, trail, location);
}

/** Für ein Blatt: die Seite, von der man hierher kam. */
export function previousLocation(
  location: string,
  alias?: (location: string) => boolean,
): string | null {
  return cameFrom(trail, location, alias);
}
