/**
 * Hält ein Feld auf einem Blatt (`Written`) noch Ungeschriebenes? Ja, solange der Text weder dem
 * gespeicherten Wert gleicht noch dem, was zuletzt zum Schreiben übergeben wurde. Schreibt das
 * Blatt eine bereinigte Fassung (ohne Leerzeichen am Ende, ein unlesbares Datum gar nicht), bliebe
 * der Text sonst für immer „anders“ – und der Abgleich wartete, bis die Seite verlassen wird.
 */
export function isUnwritten(text: string, value: string, handedOver: string | null): boolean {
  return text !== value && text !== handedOver;
}
