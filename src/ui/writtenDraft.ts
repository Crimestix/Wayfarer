/**
 * Hält ein Feld auf einem Blatt (`Written`) noch Ungeschriebenes? Ja, solange der Text weder dem
 * gespeicherten Wert gleicht noch dem, was zuletzt zum Schreiben übergeben wurde. Schreibt das
 * Blatt eine bereinigte Fassung (ohne Leerzeichen am Ende, ein unlesbares Datum gar nicht), bliebe
 * der Text sonst für immer „anders“ – und der Abgleich wartete, bis die Seite verlassen wird.
 */
export function isUnwritten(text: string, value: string, handedOver: string | null): boolean {
  return text !== value && text !== handedOver;
}

/**
 * Übergibt den Text eines Feldes zum Schreiben – denselben Text nur einmal. Verlassen, Schließen
 * der App und Abbau des Feldes können kurz hintereinander kommen, bevor die Oberfläche neu
 * gezeichnet ist; eine neue Zeile entstünde sonst doppelt. `reset`, wenn der gespeicherte Wert
 * sich ändert.
 */
export function writtenHandOver() {
  let handed: string | null = null;
  return {
    /** Schreibt, wenn noch etwas ungeschrieben ist. Ergebnis: Wurde übergeben? */
    commit(text: string, value: string, onSave: (text: string) => void): boolean {
      if (!isUnwritten(text, value, handed)) return false;
      handed = text;
      onSave(text);
      return true;
    },
    reset(): void {
      handed = null;
    },
  };
}
