# Vision umsetzen – Arbeitsplan

Stand: Zweig `alpha-1.0`, Commit 4f193a2, 28. 11. 2026. Grundlage sind die sechs Prüfberichte vom 28. 11. Jede Fundstelle unten ist im heutigen Code bestätigt. Selbst nachgesehen habe ich diese Stellen: `db.ts:327-335` (`batch` ohne Zurückrollen), `db.ts:110-111` (fehlende `state.json` wird still zu `now: 0`), `App.tsx:108-121` (Schließen ohne Fokus-Verlassen), `AppShell.tsx:456-461` (Wahl+Ziffer ohne Prüfung auf ein Textfeld), `reise/actions.ts:195-205` (Reisezeilen ohne `secret`), `PrepStories.tsx:143/358/380/397` (`setInPlay` global), `prep.ts:946-956` (`prepTexts` ohne `text`), `RecordFields.tsx:100-108` (`who()` ohne Anlegen), `bastion/index.tsx:291-296` (`defaultValue` und `onBlur` schreiben immer), `erkundung/travel.ts:269-290` (`rollEncounters` liefert nur Text).

**Leitbild:** Kreative Freiheit, durch Technik verbessert. Wayfarer erleichtert das Vorbereiten und nimmt am Tisch die Buchführung ab.

**Regeln für diesen Plan**
- Reihenfolge: 0 (Ablage und Datenverlust) → 1 → 2 → 3 → 4 → 5. Ein Punkt gilt erst als fertig, wenn sein Abnahme-Ablauf als Ganzes geht.
- Kleine Schritte. Jeder Schritt hat einen Test und einen eigenen Commit; vor dem Commit läuft `npm test` ohne Pipe und muss mit 0 enden.
- Kein neues Hauptmodul, keine Einbindung eines „Weltwerks“, kein allgemeiner Umbau. Was es schon gibt, wird weiterverwendet: `addFromWriting`, `recordEntry`, `relate`, `moveParty`, `fieldFromStock`, `giveLoot`, `backLink`, `openSheet`, `useHoldDraft`.
- Keine Pflicht zur KI aus dem Netz. Kein Versprechen, freien Text zu verstehen, über die heutigen Regeln hinaus (`namesIn`, `VOCABULARY`, `sentences.ts`).
- Echte Kampagnendaten bleiben unberührt. Tests nutzen erfundene Welten; geprüft wird in einem Testordner bzw. mit der Prüffassung.
- **Änderung am Schema:** `DATA_VERSION` erhöhen und `DATA_SHAPE` setzen. Pakete mit Änderung am Schema (gekennzeichnet mit **[Schema]**) laufen nie gleichzeitig.
- **⇢ nach X.Y** heißt: Das Paket berührt dieselben Dateien wie X.Y und läuft erst danach.

---

## Punkt 0 – Ablage und Datenverlust

**Ziel:** Was der Spielleiter schreibt, geht nicht verloren, wird nicht halb gespeichert und wird nicht still mit einem alten Stand überschrieben.

**0.1 `db.batch` wird alles oder nichts**
- **Was:** `batch` merkt sich auf der äußersten Ebene `data`, eine Kopie von `pending` und `changes`. Wirft etwas, stellt es alles wieder her und wirft den Fehler weiter. Das ist sicher, weil ein Speicherlauf nur über einen Zeitgeber startet, nie mitten in einem synchronen `batch`.
- **Dateien:** `src/data/db.ts`
- **Test:** `src/data/__tests__/db.test.ts`. `MemoryStore` mit A und B, danach `externalWrite(B, '{kaputt')`, dann `db.batch(() => { put(A'); patch(B) })`. Erwartet: Es wirft, A ist im Abbild und nach `flush` auf der Platte unverändert, `hasUnsavedChanges()` ist falsch. Dazu ein Test, dass `record` (`record.ts:803-807`) bei einer Wirkung, die wirft, keinen Eintrag ohne Wirkung zurücklässt.
- **Ergebnis:** Der Spielleiter hält einen Ortswechsel fest, die Wirkung scheitert. Er sieht eine Fehlermeldung, und in der Chronik steht nichts Halbes.

**0.2 Schließen schreibt, was gerade getippt wird**
- **Was:**
  - Beim Schließen (`onAppClosing`) und in `flush` bei `beforeunload` zuerst `(document.activeElement as HTMLElement | null)?.blur()`.
  - `Written` schreibt beim Abbau, wenn noch etwas ungeschrieben ist.
  - Die Notizen der Session in der Chronik (Verzögerung 600 ms) melden sich über `useHoldDraft` an und schreiben sofort, wenn das verlangt wird.
- **Dateien:** `src/App.tsx`, `src/ui/sheet.tsx`, `src/features/chronik/Sessions.tsx`
- **Test:**
  - Eine Komponente mit Textarea und `onBlur → db.patch`: fokussieren, tippen, Schließ-Handler auslösen. Erwartet: Der Text steht im Store.
  - `Written`: tippen, abbauen. Erwartet: `onSave` wurde gerufen.
- **Ergebnis:** Der Spielleiter tippt die Ereignistabelle der Bastion und schließt mit Cmd+Q. Nach dem Öffnen steht der Text da.

**0.3 Spielstand-Dateien: fehlend, kaputt, gesperrt** (⇢ nach 0.1)
- **Was:**
  - Liegt `campaign.json` da, aber `state.json` fehlt, öffnet Wayfarer nicht. Es meldet einen deutschen Satz, wie bei unlesbaren Dateien.
  - `JSON.parse` und die Prüfung mit dem Schema beim Öffnen werden eingefangen („„state.json“ lässt sich nicht lesen: …“).
  - `applyExternal` trägt für `campaign.json` und `state.json` ein Problem ein (`setProblem`), statt den Fehler zu verschlucken.
  - Der Speicherlauf überspringt eine Datei, die sich nicht schreiben lässt, schreibt die übrigen und nennt die gescheiterten Pfade in der Meldung.
- **Dateien:** `src/data/db.ts`
- **Test:**
  - Öffnen ohne `state.json` wirft und schreibt nichts.
  - Nach dem Öffnen `externalWrite('state.json','{x')` → `db.problems` enthält den Pfad.
  - Ein Store, dessen `write` für einen Pfad immer wirft: Die anderen Dokumente sind geschrieben, der Status ist `error`.
- **Ergebnis:**
  - Fehlt die Datei mit dem Spielstand, sieht der Spielleiter einen klaren Satz statt einer zurückgesetzten Welt.
  - Ist eine Datei gesperrt, bleibt nur sie ungespeichert.

**0.4 Felder ohne eigenen Zustand schreiben nur, was sich geändert hat**
- **Was:**
  - `onBlur` schreibt nur bei `e.target.value !== e.target.defaultValue`.
  - Der `key` des Feldes enthält den gespeicherten Wert, damit eine vom anderen Rechner übernommene Fassung angezeigt wird.
- **Dateien:** `src/features/bastion/index.tsx`, `src/features/bestiarium/Stocks.tsx`, `src/features/laden/parts.tsx`
- **Test:** Feld rendern, Dokument von außen ändern, fokussieren und verlassen. Erwartet: Die äußere Fassung bleibt.
- **Ergebnis:** Am Mac geänderte Notizen zu einem Bau sind am PC zu sehen. Ein Klick hinein und wieder heraus dreht sie nicht zurück.

**0.5 Rückgängig und Übernahme nur auf unverändertem Stand**
- **Was:**
  - Der Verlauf des Dungeon-Editors merkt sich je Schritt die Ebenen danach. Rückgängig und Wiederholen gibt es nur, solange `stored.levels` genau diesem Stand entspricht, sonst wird der Verlauf geleert (Muster `welt/merge.ts:237-251`).
  - Die Übernahme aus LegendKeeper ruft vorher `flushEdits()` auf, merkt sich `base` im Plan und plant neu, wenn `db.getSnapshot() !== plan.base`.
- **Dateien:** `src/features/dungeons/editor.ts`, `src/features/einstellungen/WikiImportSection.tsx`, `src/features/wiki/actions.ts`
- **Test:**
  - Ein Schritt im Editor, dann `patch` der Ebenen von außen, dann Rückgängig. Erwartet: Der Stand von außen bleibt.
  - Plan rechnen, `db.put` eines neuen Eintrags, dann mit dem alten Plan übernehmen. Erwartet: Der neue Eintrag bleibt.
- **Ergebnis:** Strg+Z im Dungeon nimmt nie eine Änderung vom anderen Rechner mit zurück.

**Abnahme Punkt 0:**
1. Im Testordner eine Kampagne öffnen.
2. Die Ereignistabelle der Bastion tippen und die App sofort schließen, dann neu öffnen: Der Text ist da.
3. `state.json` umbenennen und öffnen: Es kommt ein deutscher Satz, und nichts wird geschrieben.
4. Eine Datei schreibgeschützt setzen, weiterarbeiten: Alles andere wird gespeichert, die Meldung nennt die Datei.
5. Ein Befehl, der mittendrin scheitert, hinterlässt nichts Halbes.

---

## Punkt 1 – Eine zusammenhängende Vorbereitung

**Ziel:** Eine Geschichte und ihre Mappe sammeln das Material, das Abend-Blatt wählt für einen Abend daraus, und der Spieltisch zeigt genau das. Nichts muss zweimal eingetragen werden, und Neues entsteht an Ort und Stelle.

**1.1 „Nächster Abend“ merkt Geschichten vor, statt sie am Tisch umzuschalten** **[Schema]**
- **Was:**
  - Auf dem offenen Blatt (`which = 'next'`) setzt `PrepStories` nicht mehr `setInPlay`. Es führt eine Vormerkung auf dem Blatt (`prep.inPlayNext`: Schlüssel `story:`/`thread:`, jeweils herein oder heraus).
  - `startSession` wendet die Vormerkung über `setInPlay` an, nach dem Muster von `carriedChange`.
  - Auf dem Blatt „now“ bleibt alles wie bisher.
- **Dateien:** `src/domain/schema.ts`, `src/domain/prep.ts` (`storiesInPlay` liest die Vormerkung für die Sicht „next“), `src/features/abend/PrepStories.tsx`, `src/features/abend/actions.ts`, `startSession` in `src/data/actions.ts`
- **Test:** `prep.test.ts`. Eine Session läuft, auf „next“ eine Geschichte dazunehmen → `playView()` ist unverändert. Nach `startSession` ist sie im Spiel. Herausnehmen verhält sich genauso.
- **Ergebnis:** Der Spielleiter bereitet während des Abends den nächsten vor, und am Tisch verschwindet nichts.

**1.2 Der freie Text des Abends zählt** (⇢ nach 1.1, `prep.ts`)
- **Was:**
  - `prepTexts` liest `content.text`.
  - Das Feld „Deine Vorbereitung“ bekommt `mention={useSheetMention()}` und darunter `<SheetNames texts={[content.text, content.start]}/>`.
  - Am Tisch werden Namen im Text als Verweise gezeigt (Sicht über `namesIn`, der Text bleibt, wie er ist).
- **Dateien:** `src/domain/prep.ts`, `src/features/abend/index.tsx`, `src/features/tisch/EveningBlock.tsx`
- **Test:**
  - `prepTexts` enthält `text`.
  - `searchWorld` findet ein Wort, das nur dort steht, als „Abend-Blatt“.
  - Ein Gefährte, der nur dort genannt ist, fehlt in `partyUncovered`.
- **Ergebnis:** Der Spielleiter schreibt den Abend als Fließtext. Namen werden erkannt, ein neuer Name lässt sich mit @ anlegen, und die Suche findet ihn.

**1.3 Die Mappe einer Geschichte zählt überall**
- **Was:**
  - `storyNodes` nimmt die Einträge aus `story.material` (`type:'entity'`) und `articleIds` dazu.
  - `storyPlaces` nimmt Hexkarten und Dungeons aus der Mappe und von den Orten dazu (`hexSpotsOf`, `dungeonsOfPlace`).
  - `storiesOf` und damit „Kommt vor in“ lesen die Mappe.
  - Die Seite eines Eintrags ohne Artikel zeigt `MaterialBack({type:'entity'})`.
  - Die Eingabetaste in der Mappe nimmt nur den genauen Namen oder die markierte Zeile (Regel wie in `domain/pick.ts`).
- **Dateien:** `src/domain/story.ts`, `src/domain/storySheet.ts`, `src/features/welt/Dossier.tsx`, `src/features/welt/MaterialBox.tsx`
- **Test:** `storySheet.test.ts`.
  - Ein Eintrag nur in der Mappe → `storiesOf` enthält die Geschichte.
  - Eine Hexkarte in der Mappe → erscheint bei den Schauplätzen.
  - Die Eingabetaste ohne genauen Treffer heftet nichts an.
- **Ergebnis:** Der Spielleiter heftet „Hauptmann Varek“ (Platzhalter) in die Mappe. Auf Vareks Seite stehen „Kommt vor in“ und der Rückweg zur Geschichte.

**1.4 Abend-Blatt und Spieltisch zeigen, was bereitliegt** (⇢ nach 1.2, `prep.ts`/`EveningBlock`; ⇢ nach 1.1, `PrepStories`; ⇢ nach 1.3)
- **Was:**
  - `prepHasContent` zählt `placeIds` und `personIds` mit.
  - „Dieser Abend“ (`EveningBlock`) zeigt Personen und Orte als Verweise, die den Kurzblick öffnen. Darunter stehen die Notfall-Namen (`spareNames`); ein Klick legt den Namen über `addFromWriting` als Platzhalter-Person am Ort der Gruppe an.
  - „Im Blick“ wird gelesen als `inView ∪ prep.personIds` des laufenden Blatts, nicht kopiert.
  - Auf dem Abend-Blatt zeigt jede Geschichte im Spiel aufgeklappt „Mappe“ (`materialOf`) und Handouts (`storyHangs`) als Sprünge. `PlacesBody` zeigt je Ort `hexSpotsOf` und `dungeonsOfPlace`.
  - `playView` bekommt `handouts` mit „Übergeben“, nach dem Muster der Beute.
- **Dateien:** `src/domain/prep.ts`, `src/domain/play.ts`, `src/features/tisch/EveningBlock.tsx`, `src/features/tisch/peek.ts`, `src/features/abend/PrepStories.tsx`, `src/features/abend/PrepWorld.tsx`
- **Test:**
  - Ein Blatt nur mit `personIds` → `prepHasContent` ist wahr, und `peek.ts` liefert die Personen.
  - `playView` einer Geschichte mit Handout enthält es.
- **Ergebnis:** Am Tisch fragen die Spieler nach dem Namen des Wirts. Der Spielleiter klickt einen Notfall-Namen an, und die Person steht im Blick. Brief und Hexkarte der Geschichte sind mit einem Klick erreichbar.

**1.5 Material entsteht aus der Mappe, und der Rückweg führt zurück** (⇢ nach 1.3, `MaterialBox`)
- **Was:**
  - Unten in der Auswahl der Mappe stehen „+ Neue Hexkarte“, „+ Neuer Dungeon“, „+ Neues Handout“. Sie legen das Stück an, heften es sofort an (`pinMaterial`, beim Handout zusätzlich `storyId`) und öffnen es, mit Rückgängig.
  - `backLink` kennt `/erkundung/<id>`, `/dungeons/<id>` und `/handouts` und führt dorthin, woher man kam.
- **Dateien:** `src/features/welt/MaterialBox.tsx`, `src/features/welt/material.ts`, `src/shell/trail.ts`
- **Test:**
  - Ein neues Handout aus der Mappe → `handout.storyId === story.id`, und es steht in der Mappe.
  - `trail.test.ts`: Von der Geschichte zur Hexkarte → „Zurück: <Geschichte>“.
- **Ergebnis:** Der Spielleiter braucht für die Geschichte eine Unterreich-Karte. Er legt sie aus der Mappe an, malt und kommt mit einem Klick zurück.

**1.6 Weiterarbeiten nach dem Neustart** (⇢ nach 0.2, `App.tsx`)
- **Was:**
  - Die zuletzt offene Adresse wird als Ansicht in der Konfiguration der App neben `campaignDir` gemerkt (`config_set`), nie in `state`, damit sie nicht über den Abgleich wandert.
  - Am Spieltisch steht nach einem Start eine ruhige Zeile „Weiterarbeiten: …“, wenn zuletzt woanders gearbeitet wurde.
  - `recentWork` nimmt das offene Abend-Blatt und Handouts dazu.
- **Dateien:** `src/App.tsx`, `src/data/platform.ts` (nur der vorhandene Befehl `config_*`), `src/features/welt/model.ts`, `src/features/tisch/index.tsx`
- **Test:** `recentWork` enthält das offene Blatt und ein Handout. Die Rechnung für die Zeile (reine Funktion) liefert die gemerkte Adresse samt Titel.
- **Ergebnis:** Der Spielleiter schließt am Blatt der Geschichte. Am nächsten Tag führt ihn ein Klick dorthin zurück.

**Abnahme Punkt 1:**
1. Eine Geschichte schreiben und @-Namen anlegen.
2. Aus der Mappe eine Hexkarte und ein Handout anlegen.
3. Auf „Nächster Abend“ die Geschichte vormerken, Personen dazunehmen, einen freien Text schreiben.
4. Die Session beginnen: Die Geschichte ist im Spiel, „Dieser Abend“ zeigt Personen, Notfall-Namen, Brief und Karte.
5. Die Suche findet den freien Text.
6. App schließen und neu öffnen: „Weiterarbeiten“ führt zur Geschichte.

---

## Punkt 2 – Einmal pflegen, überall verwenden

**Ziel:** Ort, Aufenthalt, Trefferpunkte und Dauer stehen je an einer Stelle. Alles andere liest sie, statt eine Abschrift zu führen.

**2.1 Die Figur auf der Hexkarte gehört einer Teilgruppe und setzt den Ort** **[Schema]**
- **Was:**
  - `area.party.groupId` (null = alle zusammen). Nur die geleitete Teilgruppe zieht ihre Figur; die Figuren anderer Teilgruppen stehen leise da.
  - `placeParty` auf ein Feld mit einem anderen Ort als `state.placeId` geht über `moveParty` ohne Zeit, mit Rückgängig, und behält `legs`.
  - `marchedMinutes` zählt Schritte auf der Hexkarte und Reiseschritte nur der geleiteten Teilgruppe (`journeyGroup`).
- **Dateien:** `src/domain/schema.ts`, `src/domain/partyMap.ts`, `src/domain/march.ts`, `src/features/erkundung/actions.ts`, `src/features/erkundung/index.tsx`, `src/features/erkundung/TravelPanel.tsx`
- **Test:**
  - Die Gruppe ist geteilt, B wird geleitet, `travelTo` auf der Karte von A → B bekommt weder Zeit noch Ortswechsel, es gibt einen Hinweis.
  - Nach `placeParty` auf ein Ortsfeld ist `state.placeId === hex.placeId`, und `partyArea` findet die Karte.
  - `marchedMinutes` für B ist 0.
- **Ergebnis:** Die Gruppe teilt sich, ein Teil erkundet die Unterreich-Karte. Der Spieltisch kennt den Ort jeder Teilgruppe, und der Gewaltmarsch gilt nur für die, die marschiert.

**2.2 Wo ein Gefährte ist, sagt nur seine Teilgruppe** (⇢ nach 2.1, `data/actions.ts`)
- **Was:**
  - Das Feld „Aufenthaltsort“ im Dialog des Gefährten und „Festhalten → Aufenthalt“ für Gefährten gehen über `moveCharacter`/`sendOff`.
  - Ein vorhandenes `character.placeId` wird beim Laden zu einer Teilgruppe aus einer Person und danach nur gelesen.
  - `deleteEntity` leert auch `state.groups[].placeId`.
- **Dateien:** `src/features/gruppe/EditDialog.tsx`, `src/features/gruppe/actions.ts`, `src/data/record.ts`, `src/data/actions.ts`
- **Test:**
  - Aufenthalt im Dialog setzen → eine Teilgruppe mit Tomlin, `character.placeId` bleibt null.
  - Den Ort einer nicht geleiteten Teilgruppe löschen, dann umschalten → `state.placeId` ist null.
- **Ergebnis:** Tomlin bleibt im Hafen. Er rastet nicht mit, rückt nicht mit der Zeit der Gruppe vor und steht nicht in ihrem Dungeon.

**2.3 Ein Einzelner hat seine Trefferpunkte an einer Stelle**
- **Was:**
  - Für einen Einzelnen ist `creature.hpNow` die einzige Quelle. `setFoeHp` und das Aufstellen aus einem Bestand schreiben dorthin; `foe.hp` gilt nur für Vorlage und Variante.
  - `addFoes` meldet als Hinweis, nie als Verbot, wenn er schon in einer anderen Begegnung steht.
- **Dateien:** `src/features/bestiarium/encounterActions.ts`, `src/features/bestiarium/stockActions.ts`, `src/domain/creature.ts` (Lesen über `encounterView`)
- **Test:**
  - `setFoeHp` auf einen Einzelnen ändert `creature.hpNow`.
  - Ein zweites `addFoes` liefert den Hinweis.
- **Ergebnis:** Der Oger Grimm flieht verletzt und kommt in der nächsten Begegnung verletzt wieder.

**2.4 Ein Weg mit Hexkarte hat eine Dauer**
- **Was:** Hat ein Weg `areaId` und keine feste Dauer, rechnet `wayMinutes` aus der Spur auf der Hexkarte. Die Rechnung ist dieselbe wie in `withHexes`; der gemeinsame Teil wandert nach `domain/`. `path.distanceKm` wird nur angezeigt.
- **Dateien:** `src/domain/ways.ts`, `src/features/reise/hexway.ts`, `src/features/erkundung/wayLink.ts`
- **Test:** Für einen Weg mit `areaId` gilt `waysFrom(…).minutes === withHexes(planJourney(…)).legs[0].minutes`, auch nachdem Felder angefügt wurden.
- **Ergebnis:** Am Spieltisch und beim Antreten der Reise steht dieselbe Dauer.

**Abnahme Punkt 2:**
1. Die Gruppe teilen: A geht auf die Unterreich-Karte, B bleibt in der Stadt.
2. Umschalten: Jede Teilgruppe hat ihren Ort und ihre Zeit, der Gewaltmarsch steht nur bei A.
3. Tomlin bekommt im Dialog den Hafen und erscheint als eigene Teilgruppe.
4. Ein verletzter Einzelner ist in der nächsten Begegnung verletzt.
5. Die Dauer des Weges ist am Tisch und beim Antreten der Reise gleich.

---

## Punkt 3 – Du schreibst, Wayfarer liest

**Ziel:** Was Wayfarer aus dem Text liest, überschreibt nie still eine Hand-Änderung, entscheidet bei Mehrdeutigem nicht still und lässt sich sehen und zurücknehmen.

**3.1 Beziehungen aus dem Text laufen über `relate` und gehören nach einer Hand-Änderung dem Spielleiter**
- **Was:**
  - `relate` setzt `articleId: null`, wenn sich die Art einer Beziehung aus dem Steckbrief ändert.
  - `syncFacts` legt über `relate` an und setzt danach `articleId`.
  - `acceptHint` ruft `relate` auf, bei Verwandtschaft `setKin`.
  - `known()` fragt `findRelation` in beiden Richtungen.
- **Dateien:** `src/features/welt/actions.ts`, `src/features/wiki/actions.ts`, `src/features/wiki/sentences.ts`
- **Test:**
  - Steckbrief „Fraktion: X“ → `syncFacts` → `relate(leads)` → Fließtext ändern → `syncFacts`: `leads` besteht noch.
  - Bei vorhandenem „kennt“ ergibt „Schwester von“ genau eine Beziehung (`family` mit `kin`).
- **Ergebnis:** Der Spielleiter macht Mira von Hand zur Anführerin. Ein späterer Tippfehler im Fließtext ändert daran nichts.

**3.2 Mehrdeutige Namen werden gemeldet, nicht still entschieden**
- **Was:**
  - `resolveEntities` liefert `ambiguous: {name, candidates}`. `planFacts` setzt dann nichts, und `FactsHint` fragt „„Elaris“ meint zwei Einträge – welcher?“. Die Wahl schreibt `[[Elaris~id]]` (über `linkIndex.linkTo`).
  - `writtenNames` liefert die Gruppe „Mehrdeutig“, `NamesHint` zeigt sie.
  - `createNamedEntity` fragt vorher `entryForTitle` („„Silberhand“ gibt es als Ort – trotzdem als Fraktion anlegen?“).
- **Dateien:** `src/features/wiki/facts.ts`, `src/features/wiki/FactsHint.tsx`, `src/domain/written.ts`, `src/ui/names.tsx`, `src/features/wiki/actions.ts`
- **Test:**
  - Zwei Orte „Elaris“ und „Liegt in: Elaris“ → kein `parentId`, und `pendingFacts` meldet die Mehrdeutigkeit.
  - `writtenNames` meldet den Namen.
  - Gibt es einen Ort „Silberhand“, liefert `createNamedEntity` `otherKind` und legt nichts an.
- **Ergebnis:** Der Spielleiter sieht die Frage, wählt einmal, und der Text ist danach eindeutig.

**3.3 Woher ein Wert stammt, ist zu sehen; ein unbekannter Name überschreibt später nichts** (⇢ nach 3.2, `facts.ts`)
- **Was:**
  - `stated[key]` merkt den Wortlaut auch ohne Treffer, mit dem Merker „unaufgelöst“. Übernommen wird später nur, wenn das Feld in der Welt leer ist.
  - Neue reine Funktion `boxDrift` (mit `articleShare`, heute toter Code). `FactRow` vermerkt leise „anders in der Welt: Grauwacht – übernehmen / so lassen“; rechts bei „Wo sie ist“ und „Liegt in“ steht „aus dem Steckbrief“.
  - Nach Beginn der Mitschrift setzt `planFacts` Zustand und Aufenthalt nicht mehr still. `FactsHint` bietet „Als Schicksal/Aufenthalt festhalten“ an (über `recordEntry`, wahlweise „War schon so“).
  - Nebenbei: „Wo sie ist“ liest `personPlace` (`PageParts.tsx:798`).
- **Dateien:** `src/features/wiki/facts.ts`, `src/features/welt/FactBox.tsx`, `src/features/welt/PageParts.tsx`, `src/features/wiki/FactsHint.tsx`
- **Test:**
  - „Aufenthalt: Nebelkate“ (gibt es noch nicht), am Tisch nach Grauwacht versetzen, Nebelkate anlegen, Text ändern → `placeId` bleibt Grauwacht.
  - `boxDrift` meldet die Abweichung.
  - In einer Kampagne mit Session setzt „Zustand: tot“ den `status` nicht und wird angeboten.
- **Ergebnis:** Der Spielleiter sieht, wo Steckbrief und Welt auseinanderlaufen, und entscheidet mit einem Klick.

**Abnahme Punkt 3:**
1. Einen Artikel mit Steckbrief schreiben, eine Beziehung von Hand ändern, den Fließtext ändern: Die Beziehung bleibt.
2. Bei zwei Einträgen „Elaris“ fragt Wayfarer nach.
3. Ein Tod im Steckbrief wird während der Kampagne als Schicksal mit Datum angeboten.
4. Jede Übernahme hat Rückgängig.

---

## Punkt 4 – Spielereignisse vollständig weiterführen

**Ziel:** Was am Tisch geschieht (Reise, Begegnung, Kampf, Beute, Dungeon), landet einmal und richtig in Chronik, Bestand, Beute-Buch und Spielerbuch, ohne dass Geheimes nach außen geht.

**4.1 Die Reise schreibt richtig: nichts Geheimes, an der richtigen Stelle, im richtigen Gewicht**
- **Was:**
  - Die Zeilen `prepared`, `hazard` und `encounter` werden `secret: true`. Für die Spieler entsteht höchstens eine neutrale Zeile ohne „vorher:“ und ohne „aus: …“.
  - `placeId` unterwegs ist die Gegend des Abschnitts (`leg.regionId`), nicht der Startort.
  - Eigene Reisezeilen von Wayfarer tragen ein Merkmal für automatische Zeilen. `recap` gewichtet sie niedriger, `linesOf` im Spielerbuch zählt sie nicht zu den letzten Zeilen eines Ortes.
  - „In Sicht“ und „Entdeckung“ mit Ort werden `discovery` mit dem Ort als Verweis.
  - Nach `walk` über einen geheimen Weg wird `path.secret` falsch, mit Rückgängig.
- **Dateien:** `src/features/reise/actions.ts`, `src/domain/journey.ts`, `src/domain/recap.ts`, `src/domain/playerBook.ts`, `src/features/wege/actions.ts`
- **Test:**
  - Eine Reise über einen Weg mit `onTheWay` und eine Begegnung aus der Tabelle mit Bau → `playerBook(data)` enthält weder den Wortlaut von `onTheWay` noch „aus:“.
  - Nach einem Halt „In Sicht“ steht der Ort in `knownPlaceIds`.
  - Nach dem Gehen eines geheimen Weges gilt `path.secret === false`.
  - Der Rückblick zeigt eine eigene Notiz vor „Acht Stunden unterwegs“.
- **Ergebnis:** Das Spielerbuch nach der Reise zeigt den gesichteten Turm und den gegangenen Pfad, aber keinen Hinterhalt und keinen Bau.

**4.2 Begegnungen aus Tabellen werden Begegnungen, die am Bau zählen** **[Schema]** (⇢ nach 4.1, `reise/actions.ts`; ⇢ nach 2.1, `erkundung/actions.ts`)
- **Was:**
  - `halt.foe` bekommt `stockId` aus `meeting.lair`. `travelOn` und `campCheck` rufen mit Bau `fieldFromStock` auf, ohne Bau `addFoes`.
  - `rollEncounters` gibt `creatureId`, Anzahl und Bau mit. Am Ergebnis eines Schritts und beim Durchsuchen der Hexkarte steht „Begegnung anlegen“: dieselbe Logik, dazu eine geheime Zeile mit der Gegend, mit Rückgängig.
  - Der Halt `prepared` trägt `path.encounterId`, und „Begegnung öffnen“ steht dort auch.
  - `campCheck` gibt ein Rückgängig zurück; bricht die Rast ab, wird die Begegnung weggeräumt.
- **Dateien:** `src/domain/schema.ts`, `src/domain/journey.ts`, `src/features/reise/actions.ts`, `src/features/reise/TravelPanel.tsx`, `src/features/erkundung/travel.ts`, `src/features/erkundung/actions.ts`, `src/features/erkundung/TravelPanel.tsx`
- **Test:**
  - Begegnung auf der Reise mit Bau → die Gegner tragen `stockId`. Nach 0 TP und `bookLosses` sinkt der Bestand genau um die Anzahl, ein zweites `bookLosses` zählt nichts.
  - Hexschritt mit Begegnung und Klick → Begegnung mit `stockId` und eine Zeile.
  - Ein Weg mit `encounterId` ergibt einen Halt mit dieser `encounterId`.
- **Ergebnis:** Auf der Unterreich-Karte meldet ein Feld „Sporenläufer (4)“. Ein Klick legt die Begegnung an, und nach dem Kampf steht die Brutkammer auf 3.

**4.3 Ende einer Begegnung: Kampf, Verluste und Beute mit einem Griff** (⇢ nach 2.3, `encounterActions.ts`)
- **Was:**
  - In der Begegnung steht „Kampf festhalten“ (Art `fight` mit `encounterId`, über `recordEntry`). Auf Wunsch verbucht es die Verluste mit `bookLosses`.
  - „Beute ausgeben“ öffnet den vorhandenen Beute-Dialog (`giveLoot`) mit Ort und Geschichte vorbelegt.
  - Ein Fund beim Durchsuchen bietet „als Beute ausgeben“ an.
  - Festgelegt und getestet wird: Löschen der Kampfzeile nimmt nur die Zeile zurück, die Verluste bleiben.
- **Dateien:** `src/features/bestiarium/Encounters.tsx`, `src/data/record.ts`, `src/features/erkundung/index.tsx`
- **Test:**
  - „Kampf festhalten“ → eine Zeile `fight` mit `encounterId`, Verluste gebucht.
  - `removeRecorded` lässt den Bestand stehen.
  - Beute aus der Begegnung → `loot.given` und eine Zeile in der Chronik.
- **Ergebnis:** Der Spielleiter schreibt nach dem Kampf nichts zweimal von Hand.

**4.4 Was im Dungeon geschieht, erreicht die Welt** (⇢ nach 0.5, `dungeons/`; ⇢ nach 2.2)
- **Was:**
  - `heroesOf` nimmt die Mitglieder der geleiteten Teilgruppe ohne Ruhende, mit `character.hp`. Schaden an einer Figur eines Gefährten schreibt `character.hp`.
  - Beim Aufstellen werden die Lichter der Gruppe (Wirkungen `light`) übernommen.
  - `startPlay` versetzt die Gruppe über `moveParty` an `dungeon.placeId`, mit Rückgängig.
  - „Übernehmen“ schreibt eine geheime, zusammengefasste Zeile über `recordEntry` (Räume, besiegte Gegner, ausgelöste Fallen).
  - Am Spieltisch steht ruhig „Dungeon: N Minuten nicht übernommen“. „Neu beginnen“ nennt diese Minuten.
- **Dateien:** `src/features/dungeons/usePlay.ts`, `src/domain/dungeonPlay.ts`, `src/features/dungeons/PlayPanel.tsx`, `src/features/tisch/index.tsx`
- **Test:**
  - Bei geteilter Gruppe gibt es so viele Figuren wie `ledMembers`.
  - Schaden ändert `character.hp`.
  - Das Aufstellen setzt `state.placeId`.
  - Ein zweites „Übernehmen“ ohne neue Minuten schreibt keine zweite Zeile.
- **Ergebnis:** Drei Gefährten steigen in die Gruft, drei Figuren stehen dort. Danach stehen Ort, Zeit und Geschehen in der Chronik.

**Abnahme Punkt 4:**
1. Eine Reise über die Unterreich-Karte mit Begegnung aus dem Bau.
2. Kampf festhalten, Verluste und Beute ausgeben: Bestand, Beute-Buch und Chronik stimmen überein.
3. Das Spielerbuch zeigt nichts Geheimes.
4. Einen Dungeon betreten und übernehmen: Spieltisch und Chronik kennen ihn.

---

## Punkt 5 – Bedienung: nie aus dem Zusammenhang fallen

**Ziel:** Am Tisch und beim Vorbereiten bleibt der Spielleiter, wo er ist. Nachsehen geschieht im Seitenblatt, Neues entsteht im Feld, und Tasten verschlucken keine Zeichen.

**5.1 Wahl+Ziffer am Mac verschluckt keine Klammern mehr**
- **Was:** Steht der Fokus in einem Textfeld oder Editor (`isEditable`, wie `erkundung/press.ts:110`), gibt es keinen Seitenwechsel. Am Mac gilt Strg+Ziffer statt Wahl+Ziffer.
- **Dateien:** `src/shell/AppShell.tsx` (dazu `src/shell/shortcuts.ts`, falls die Regel dorthin wandert)
- **Test:** `{altKey, code:'Digit5'}` in einer Textarea → kein `navigate`, kein `preventDefault`.
- **Ergebnis:** Am MacBook `[[Verweis]]` tippen geht. Das Paket ist klein und kann gleich nach Punkt 0 gezogen werden.

**5.2 Jedes Auswahlfeld kann anlegen**
- **Was:**
  - `who()` und alle Personenfelder in `RecordFields` bekommen `create={{ onlyKinds: WHO_KINDS[kind] }}`; „Betrifft“ in Festhalten, Mitschrift und Eintrag ebenso.
  - Die weiteren Felder werden auf `create` umgestellt: „Wo“ in Wer macht was, Laden, Neue Hexkarte, Verwandtschaft, Uhr, Termin, Bestand und Begegnung, „Liegt in“ in „Was ist hier?“.
  - Der alte Weg `onCreate` wird ersetzt (`RecordFields`, `EntryDialog`, `EventDialog`, `gruppe/EditDialog`, `gruppe/parts`, `BondDialog`, `LootDialog`, `karten/MapEditor`, `karten/index`).
  - `quickSuggestions` bietet für unbekannte Namen (`unknownNames`) „„Hagrim“ neu anlegen als Begegnung“ an, nie geraten.
- **Dateien:** die genannten, dazu `src/features/tisch/quick.ts`
- **Test:**
  - Ein Test über die Quelltexte meldet jedes `EntityPicker`/`EntityRefsEditor` ohne `create`; eine Erlaubnisliste nimmt reine Filter aus.
  - Festhalten → Begegnung → „Hagrim“ + Eingabetaste legt einen Platzhalter an; Rückgängig nimmt beides zurück.
- **Ergebnis:** Der spontane NSC entsteht im Fenster „Festhalten“ und steht danach unter „Noch zu schreiben“.

**5.3 Nachsehen bleibt am Tisch und auf dem Brett** (⇢ nach 5.1, `AppShell.tsx`)
- **Was:**
  - „Seite“, „Auf der Seite ausarbeiten“, „N ältere Einträge“ (`PlacePanel`) und „Ganze Seite“ (`PeekPanel`) öffnen `openSheet`.
  - In der Suche öffnen Artikel ohne Eintrag `ArticleDialog`. Geschichten öffnen ein Blatt zum Lesen im Seitenblatt. „Neuer Eintrag“ legt an, ohne die Seite zu verlassen.
  - Auf dem Fadenbrett öffnen Namen und Artikel das Seitenblatt bzw. `ArticleDialog`. Ausschnitt, Auswahl und Rahmenansicht liegen je Brett in einem Speicher auf Modulebene (wie `peek`).
  - Der Ortsname in der Weltleiste öffnet das Seitenblatt; „Wechseln“ wird ein kleiner zweiter Knopf.
- **Dateien:** `src/features/tisch/PlacePanel.tsx`, `src/features/tisch/PeekPanel.tsx`, `src/shell/dialogs.tsx`, `src/features/faeden/index.tsx`, `src/ui/board.ts`, `src/shell/AppShell.tsx`
- **Test:**
  - Auf `/` einen Artikel über Strg+K und „Ganze Seite“ öffnen → die Adresse bleibt `/`.
  - Brett verschieben, Blatt öffnen und schließen → der Ausschnitt ist gleich.
- **Ergebnis:** Der Spielleiter schlägt mitten im Spiel eine Sage nach und ist danach noch am Tisch, mit offenem Kurzblick.

**5.4 Hexkarte und Dungeon behalten Ansicht und Verlauf; jede Detailseite hat einen Rückweg** (⇢ nach 1.5, `trail.ts`; ⇢ nach 4.4, `dungeons/`)
- **Was:**
  - Zoom, Rollen, Werkzeug, Auswahl und `HexHistory` liegen je Karte in einem Speicher auf Modulebene und gelten bis zum Neustart.
  - Der Dungeon öffnet beim Spielen die Ebene der Figuren.
  - `backLink` kennt `/begegnungen/<id>`, `/bestiarium/<id>` und `/damals` und steht auf Begegnung, Bestand, Wesen, Hexkarte und Dungeon.
- **Dateien:** `src/features/erkundung/index.tsx`, `src/features/erkundung/HexEditor.tsx`, `src/features/erkundung/prep.ts`, `src/features/dungeons/editor.ts`, `src/shell/trail.ts`, `src/features/bestiarium/Encounters.tsx`
- **Test:**
  - Hinein- und zurückzoomen → Rollposition und Rückgängig bleiben.
  - Ein Dungeon mit der Gruppe auf Ebene 2 neu öffnen → Ebene 2.
  - `trail.test.ts`: Begegnung vom Tisch → „Zurück: Spieltisch“.
- **Ergebnis:** Der Spielleiter zoomt in ein Feld der Unterreich-Karte und zurück. Strg+Z geht noch, und aus der Begegnung führt ein Klick zum Tisch.

**Abnahme Punkt 5:**
1. Am Mac `[[…]]` tippen.
2. Einen spontanen NSC im Fenster „Festhalten“ anlegen.
3. Vom Tisch nachsehen, ohne den Tisch zu verlassen.
4. Auf dem Brett eine Person ansehen, ohne Ausschnitt und Auswahl zu verlieren.
5. Auf der Hexkarte hineinzoomen und zurück, ohne den Verlauf zu verlieren.
6. Aus jeder Detailseite zurückfinden.

---

## Später / Ideen

Diese Punkte sind bewusst nicht in den 25 Paketen:

- **Nebenbefunde zu Punkt 1:**
  - Ein Einstieg vom Brett (`boardStarts`) wird unter „Starker Einstieg“ angeboten.
  - „Wo wir stehen“ nennt eine laufende Reise und das Weltgeschehen (`factionTurn`).
  - Suchtreffer bekommen ein genaues Ziel für Beute, Leiste und Dungeon (`focus.ts`).
- **Doppelt geführte Wesen:**
  - Person und Einzelner bekommen einen Bezug (`person.creatureId`, Vorschlag „Tod festhalten“ bei 0 TP).
  - Ein Bewohner im Dungeon verweist auf Wesen und Bestand (`creatureId`, `stockId`, Verluste über `bookLosses`).
  - Eine Truhe verweist auf bereitliegende Beute („Öffnen“ → `giveLoot`).
- **Räume und Licht:**
  - Ein Dungeonraum oder eine Ebene verweist auf Raum oder Etage der Welt; dazu „Aus Räumen anlegen“.
  - `lightStatus` liest das Leuchten des Feldes der Gruppe auf der Hexkarte (`CAVE_GLOW`); die Ebene eines Dungeons übernimmt `place.light`.
- **Fortbewegung:** Mit `entityId` gelten `holderId` und `animal.creatureId`; Verkauf im Laden nimmt das Reittier weg.
- **Gründlicheres Rückgängig:**
  - Rückgängig der Reise prüft die Weltzeit mit `timeGoesBack`.
  - Löschen eines Ortswechsels aus einer Reise setzt die Reise mit zurück oder gibt einen Hinweis.
  - `removeArea` bei laufender Reise rechnet den Abschnitt auf Luftlinie zurück.
- **KI-Leser:**
  - Das Zitat wird gegen den Text des Artikels geprüft; ohne Fundstelle fällt der Vorschlag nach `skipped`.
  - Abmachungen laufen über `recordEntry`.
  - Weggeklickte Satz-, KI- und Verwandtschaftsvorschläge lassen sich über `SUGGESTION` zurückholen.
- **Fenster „Bearbeiten“:** Eine Änderung dort bietet an, die Zeile im Steckbrief mitzuziehen.
- **„Wer haust hier“ am Hexfeld:** Liste mit Suche statt nativer Auswahl.

---

## Gesamtabnahme: ein Abend von der Vorbereitung bis zum Weiterarbeiten

Durchgeführt wird alles in einem eigenen Testordner mit der Prüffassung (Kennung `app.wayfarer.pruefung`), in einer erfundenen Welt und bei 1440 × 900. Der echte Kampagnenordner bleibt unberührt.

| Schritt | Handlung | Prüfung (Paket) |
|---|---|---|
| 1. Text | Eine neue Geschichte „Die stille Brut“, freier Text mit @Hauptmann Varek (neu) und @Grauwacht (vorhanden). | Varek ist Platzhalter unter „Noch zu schreiben“, Grauwacht ist verknüpft und nicht doppelt (1.3, `addFromWriting`). |
| 2. Unterreich-Karte | Aus der Mappe „+ Neue Hexkarte“ anlegen, unter der Erde, Gänge graben, mit „Was ist hier?“ den Ort „Brutkammer“ anlegen. | Die Karte steht in der Mappe und bei den Schauplätzen, „Zurück“ führt zur Geschichte (1.3, 1.5, 5.4). |
| 3. Orte und Personen | Varek in die Mappe heften. Steckbrief „Liegt in: Grauwacht“ in einem Artikel; ein zweites „Grauwacht“ als Falle für Mehrdeutigkeit. | „Kommt vor in“ auf Vareks Seite; Wayfarer fragt „welches Grauwacht?“ (1.3, 3.2). |
| 4. Begegnung und Beute | Wesen Sporenläufer mit Bau „Brutkammer (12)“, Tabelle der Gegend. Beute an der Geschichte bereitlegen. Ein Handout aus der Mappe anlegen. | `handout.storyId` ist gesetzt; Beute und Handout stehen auf dem Abend-Blatt (1.4, 1.5). |
| 5. Abend-Blatt | „Nächster Abend“: Geschichte vormerken, Varek bei Personen, freier Text. | Vor dem Beginn ist am Tisch nichts umgeschaltet (1.1); die Suche findet den freien Text (1.2). |
| 6. Probe-Session | Session beginnen, die Gruppe teilen, A reist über die Unterreich-Karte. | Die Geschichte ist im Spiel; „Dieser Abend“ zeigt Varek, Notfall-Namen, Handout, Karte (1.1, 1.4); Ort und Marsch je Teilgruppe (2.1). |
| 7. Am Tisch | Notfall-Name anklicken; „Hagrim“ im Fenster „Festhalten“ als Begegnung; Feld mit Sporenläufern → „Begegnung anlegen“; Kampf festhalten; Beute ausgeben; Handout übergeben. | Platzhalter mit Rückgängig (1.4, 5.2); `stockId`, Brutkammer sinkt (4.2); Zeile `fight`, `loot.given` (4.3); Nachsehen ohne den Tisch zu verlassen (5.3). |
| 8. Korrekturen | Eine Beziehung von Hand ändern, danach den Fließtext; einen falschen Ortswechsel löschen; Rückgängig nach einem Kampf; „Zustand: tot“ in einen Steckbrief schreiben. | Die Beziehung bleibt (3.1); der Ort stimmt (`removeRecorded`); der Tod wird als Schicksal angeboten (3.3); nichts Halbes bei einem Fehler (0.1). |
| 9. Schließen | Im Abend-Blatt mitten im Satz Cmd+Q bzw. Fenster-Kreuz. | Nach dem Öffnen steht der Satz da (0.2); die Datei mit dem Spielstand ist vollständig (0.3). |
| 10. Weiterarbeiten | App öffnen. | „Weiterarbeiten: Die stille Brut“ führt mit einem Klick zurück; Abend-Blatt und Handout stehen unter „Weiterarbeiten“ (1.6). |
| 11. Suche | Strg+K nach einem Wort aus dem freien Text, nach dem Handout und nach Hagrim. | Je ein Treffer; Öffnen am Tisch bleibt auf `/` (1.2, 5.3). |
| 12. Für die Spieler | Spielerbuch ansehen und drucken; Handout drucken. | Kein „Am Weg:“, kein „aus: Brutkammer“, keine geheimen Zeilen; gesichtete und durchquerte Orte stehen darin (4.1). |
| 13. Sichern und Wiederherstellen | Einstellungen → Sichern; danach etwas ändern; die Sicherung wiederherstellen (mit „Jetzigen Stand vorher sichern“). | `syncBeforeRestore` läuft; alle Dateien gleichen der Sicherung (Vergleich je Datei mit `snapshotFiles`); die Probe-Session ist so da wie gesichert; nichts wird still gelöscht. |
| 14. Testlauf | `npm run typecheck`, `npm test`, `npm run build`. | Alle enden mit 0; je Paket mit Änderung am Schema ist `DATA_VERSION` erhöht. |

Ein Punkt gilt als abgeschlossen, wenn die Zeilen der Tabelle, die zu ihm gehören, gehen und seine Abnahme oben vollständig durchläuft.