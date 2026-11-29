# Bericht: Vision durchgängig – Paket 0.2.0-alpha.9

Stand 29. 11. 2026, Zweig `alpha-1.0` (letzter Commit vor dem Bau: 4de1a2c).
Paket: `D:\Wayfarer\src-tauri\target\release\bundle\nsis\Wayfarer_0.2.0-alpha.9_x64-setup.exe`.
Datenversion 49 – ein älteres Wayfarer holt weiter, lädt aber erst nach dem Aktualisieren hoch.

Plan: `docs/VISION-UMSETZUNG.md`. Jedes Paket wurde umgesetzt, gegengelesen, bei Befunden
nachgebessert und einzeln gesichert; danach Gesamtabnahme als durchgehender Szenario-Test
(`src/__tests__/visionAbnahme.test.ts`, erfundene Welt) und eine zweite Gegenlese der Nachbesserungen.
Typprüfung grün, 281 Testdateien / 3325 Tests grün, Rust übersetzt (`cargo check`, `cargo test --no-run`).

## Kurz zum Ausprobieren

- **Abend vorbereiten ohne Seitenwechsel:** Auf dem Blatt „Nächster Abend“ eine Geschichte ins
  Spiel nehmen – sie ist nur vorgemerkt, am Tisch ändert sich nichts, bis der Abend beginnt. Im freien
  Text „@Hauptmann Varek“ tippen: Varek entsteht als Platzhalter und gehört zum Abend.
- **Mappe einer Geschichte:** unten „+ Neue Hexkarte“, „+ Neuer Dungeon“, „+ Neues Handout“ – das
  Stück hängt gleich an der Geschichte; oben auf der Karte führt „Zurück: …“ wieder hin.
- **Am Tisch:** „Dieser Abend“ zeigt Personen und Orte des Blatts (Klick = Kurzblick) und die
  Notfall-Namen – ein Klick legt die Person am Ort der Gruppe an, mit Rückgängig.
- **Nach dem Neustart:** über „Im Spiel“ steht „Weiterarbeiten: …“ und bringt dich zurück.
- **Begegnung beenden:** Kampf, Verluste im Bau und Beute in einem Griff; ein Einzelner trägt seine
  Wunden in die nächste Begegnung mit.
- **Getrennte Wege auf der Hexkarte:** Die Figur gehört der Teilgruppe, die dort unterwegs ist;
  „Gruppe hierher setzen“ auf einem Ort bringt sie dort an, ohne dass Zeit vergeht.
- **Jedes Auswahlfeld kann anlegen** (Verfasser, Eingestimmt auf, Zutat, Befindet sich bei …).
- **Mac:** Wahl+Ziffer schreibt wieder Klammern; Seiten wechselt man mit Ctrl+Ziffer.

## Fertig (umgesetzt und mit Tests belegt)

- **Punkt 0 – Ablage ohne Datenverlust:** Schließen speichert das offene Feld; ein Befehl, der
  mittendrin scheitert, hinterlässt nichts Halbes; fehlender oder kaputter Spielstand öffnet keine
  zurückgesetzte Welt; gesperrte Datei hält nur sich selbst an; Rückgängig im Dungeon nur auf dem
  Stand, den es kennt; LegendKeeper-Übernahme plant neu, wenn sich etwas geändert hat.
- **Punkt 1 – Vorbereiten fließt in den Abend:** 1.1–1.6 (Vormerken, freier Text zählt, Mappe zählt
  überall, Abend-Blatt und Tisch zeigen Bereitliegendes, Material aus der Mappe, Weiterarbeiten).
- **Punkt 2 – Gruppe, Orte, Zeit stimmen zusammen:** 2.1 Figur je Teilgruppe, 2.2 Aufenthalt eines
  Gefährten nur über seine Teilgruppe (auch „Nur für dich“ bleibt), 2.3 Trefferpunkte eines
  Einzelnen an einer Stelle, 2.4 ein Weg mit Hexkarte hat eine Dauer.
- **Punkt 3 – Der Text bleibt führend, Hand-Änderungen bleiben:** Beziehungen aus dem Steckbrief
  über `relate`, von Hand Angelegtes wird nie übernommen oder gelöscht, beendete Beziehungen bleiben
  Geschichte; mehrdeutige Namen werden gemeldet statt still entschieden; woher ein Wert stammt, ist zu
  sehen.
- **Punkt 4 – Was unterwegs geschieht, erreicht die Welt:** Reise schreibt nichts Geheimes ins
  Spielerbuch, Begegnungen aus Tabellen kommen aus dem Bau und zählen dort, Ende einer Begegnung mit
  einem Griff, Dungeon-Zeit und -Ereignisse in die Weltzeit.
- **Punkt 5 – Am Tisch nicht stören:** Mac-Tasten, jedes Auswahlfeld legt an, Nachsehen bleibt
  über dem Tisch und dem Brett, Hexkarte und Dungeon behalten Ansicht und Verlauf.
- **Gesamtabnahme:** Vorbereiten → Probe-Session → Korrekturen → Abend beenden → neu öffnen, dazu
  Suche, Spielerbuch und Sichern/Wiederherstellen mit laufendem Abgleich – im Szenario alles „geht“.

## Eingeschränkt (bewusst so, oder mit bekannter Grenze)

- „Gruppe hierher setzen“ auf die Figur einer **anderen** Teilgruppe: deren Schritte auf dieser Karte
  gehen verloren – Wayfarer sagt es jetzt immer und bietet Rückgängig. Beide Figuren gleichzeitig
  bräuchte eine Schemaänderung.
- Vorgemerkte Geschichten zeigt das Blatt einfach als „im Spiel“; ein eigenes Zeichen „vorgemerkt“
  gibt es noch nicht. Ohne laufenden Abend nimmt auch „Nächster Abend“ nichts sofort ins Spiel.
- „+ Neues Handout“ nur in der Mappe einer Geschichte, nicht in der eines Textes.
- Wer nur über das Abend-Blatt „Im Blick“ steht, lässt sich nur auf dem Blatt herausnehmen.
- Blockiert eine Hand-Beziehung eine Steckbrief-Zeile, tut die Zeile nichts – ohne sichtbaren Hinweis.
- Alte Stände (vor Datenversion 49) mit mehreren alten Wunden eines Einzelnen: es gilt die tiefste.
- Ändern sich Felder einer Hexkarte, während ihr Editor offen ist (Abgleich mitten im Vorbereiten),
  bleibt der Verlauf wie früher; nur über das Verlassen der Seite hinweg wird er verworfen.
- Feld „Gegend“ (mehrere Werte) lässt einen mehrdeutigen Namen weiterhin weg, ohne Meldung.

## Ungeprüft

- **Nichts davon ist in der laufenden App angesehen** – auf Wunsch ohne Vorschau und ohne Browser,
  um die Grafikkarte zu schonen. Aussehen der neuen Zeilen, Knöpfe, Meldungen, Kurzblick,
  „Weiterarbeiten“ (merkt sich nur die installierte App), Drucken des Spielerbuchs, Cmd+Q am Mac.
- Das Paket alpha.9 ist gebaut, aber nicht installiert und nicht gestartet.
- Der Konfigurationstest `config_commands_follow_the_contract` (`src-tauri/src/tests.rs`) läuft nur
  unter Linux – erst die Prüfung bei GitHub zeigt ihn.
- `npm run build` allein ist nicht gelaufen (der Paketbau enthält ihn und ging durch).
- Der Abgleich-Test „Dauerarbeit ohne 30 s Ruhe“ wackelte einmal unter Last; er wartet jetzt sauber,
  ob er dauerhaft stabil ist, zeigt sich erst über mehrere Läufe.

## Ideen für später (nicht umgesetzt)

- Zeichen „vorgemerkt“ auf dem Blatt „Nächster Abend“.
- Hinweis, wenn eine Steckbrief-Zeile wegen einer Hand-Beziehung nichts tut.
- Zwei Teilgruppen-Figuren auf derselben Hexkarte.
