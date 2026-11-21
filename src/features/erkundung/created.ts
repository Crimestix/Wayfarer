/**
 * Anlegen an Ort und Stelle auf der Hexkarte – und wieder zurücknehmen.
 *
 * Wer auf der Hexkarte einen Ort, eine Gegend, einen Weg- oder Flusseintrag oder eine Landschaft
 * neu anlegt, bekommt „Rückgängig“ in der Meldung. Dann verschwindet der Eintrag, und die Felder,
 * die auf ihn zeigen, bekommen wieder, was vorher dort stand – nicht einfach nichts: Eine Gegend,
 * die mehreren Feldern zugewiesen war, ein Ort, der dort stand, der Name eines Flusses kommen
 * zurück. Dafür merkt sich die Karte beim Anlegen den Stand ihrer Felder (`rememberBeforeCreated`);
 * `takeFromSheets` (welt/writing.ts) nimmt ihn beim Zurücknehmen (`takeBeforeCreated`).
 */
import { sameHex } from '../../domain/hex';
import type { Hex } from '../../domain/schema';

/** Die Angaben eines Feldes, die auf einen Eintrag der Welt zeigen. */
export const HEX_REF_KEYS = ['placeId', 'regionId', 'roadId', 'riverId', 'landscapeId'] as const;
type RefKey = (typeof HEX_REF_KEYS)[number];

const refOf = (hex: Hex, key: RefKey): string | null => hex[key] ?? null;

/**
 * Für die Auswahl auf der Hexkarte (`onRevert`): Beim „Rückgängig“ einer Anlage setzt sie das Feld
 * nicht selbst zurück – sonst entstünde ein Schritt im Verlauf, der den gelöschten Eintrag trägt.
 * Die Felder holt das Zurücknehmen selbst zurück (`revertCreatedOnHexes`).
 */
export const KEEP_FIELDS = (): void => undefined;

/** Gemerkte Stände, je neu angelegtem Eintrag – nur im Arbeitsspeicher, die jüngsten zuletzt. */
const remembered = new Map<string, { areaId: string; hexes: Hex[] }>();
const KEEP = 20;

/** Merkt den Stand der Felder einer Karte, bevor ein eben angelegter Eintrag dort hinkommt. */
export function rememberBeforeCreated(entityId: string, areaId: string, hexes: Hex[]): void {
  // Der erste Stand zählt – der vor dem Eintrag. Wird derselbe Name noch einmal genannt, bleibt er.
  if (remembered.has(entityId)) return;
  remembered.set(entityId, { areaId, hexes });
  while (remembered.size > KEEP) remembered.delete(remembered.keys().next().value!);
}

/** Holt den gemerkten Stand (einmal) – null, wenn der Eintrag nicht auf einer Hexkarte entstand. */
export function takeBeforeCreated(entityId: string): { areaId: string; hexes: Hex[] } | null {
  const found = remembered.get(entityId) ?? null;
  remembered.delete(entityId);
  return found;
}

/**
 * Die Felder, nachdem ein eben angelegter Eintrag zurückgenommen ist: Wo er steht, steht wieder,
 * was vorher dort stand (Ort, Gegend, Weg, Fluss samt Namen, Landschaft) – auf einem Feld, das es
 * vorher nicht gab, nichts. Ein Ort, den er von seinem Feld verdrängt hat, steht wieder dort, wenn
 * das Feld leer ist und der Ort sonst auf keinem Feld steht. Dieselbe Liste, wenn sich nichts ändert.
 */
export function revertCreatedOnHexes(current: Hex[], before: Hex[], entityId: string): Hex[] {
  const was = (hex: Hex) => before.find((old) => sameHex(old, hex)) ?? null;
  let changed = false;
  const next = current.map((hex) => {
    const old = was(hex);
    const patch: Partial<Hex> = {};
    for (const key of HEX_REF_KEYS)
      if (refOf(hex, key) === entityId) {
        const prior = old ? refOf(old, key) : null;
        patch[key] = prior === entityId ? null : prior;
      }
    // Ein Ort steht auf einem Feld: Steht der alte inzwischen woanders, bleibt dieses Feld leer.
    if (patch.placeId && current.some((other) => other.placeId === patch.placeId)) patch.placeId = null;
    // Ein Fluss, der nach dem neuen Eintrag hieß, bekommt seinen alten Namen zurück.
    if (hex.riverId === entityId) patch.river = old?.river ?? '';
    if (!Object.keys(patch).length) return hex;
    changed = true;
    return { ...hex, ...patch };
  });
  // Verdrängte Orte – nur, wenn der neue Eintrag selbst als Ort auf der Karte steht: Er kann auf
  // seinem Weg über die Karte (erst Feld A, dann Feld B) einen Ort von A verdrängt haben.
  if (!current.some((hex) => hex.placeId === entityId)) return changed ? next : current;
  const placed = new Set(next.map((hex) => hex.placeId).filter(Boolean));
  const back = next.map((hex) => {
    const old = was(hex)?.placeId;
    if (hex.placeId || !old || placed.has(old)) return hex;
    placed.add(old);
    changed = true;
    return { ...hex, placeId: old };
  });
  return changed ? back : current;
}

/**
 * Die Felder ohne Verweise auf Einträge, die es nicht mehr gibt – beim Zurückholen eines älteren
 * Standes (Strg+Z, Strg+Y): Er kann einen Eintrag tragen, der inzwischen zurückgenommen wurde.
 * Ein Fluss behält dabei seinen Namen. Dieselbe Liste, wenn alle Einträge da sind.
 */
export function withoutMissingRefs(hexes: Hex[], exists: (id: string) => boolean): Hex[] {
  let changed = false;
  const next = hexes.map((hex) => {
    const gone = HEX_REF_KEYS.filter((key) => {
      const id = refOf(hex, key);
      return !!id && !exists(id);
    });
    if (!gone.length) return hex;
    changed = true;
    return { ...hex, ...Object.fromEntries(gone.map((key) => [key, null])) };
  });
  return changed ? next : hexes;
}
