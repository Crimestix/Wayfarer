# Spieltisch für das MacBook – Bauplan

Stand: 29. 11. 2026. Grundlage ist die angenommene Probe `docs/proben/spieltisch-macbook.html`
(1440 × 900, Gruppe in Gracklstugh). Anlass, in den Worten des Spielleiters: Fadennetz,
Wegenetz, Hexkarte und das Leiten liegen zu weit auseinander; auf dem MacBook ist alles
zusammengequetscht, die Fenster sind zu klein, überall steht zu viel, und Suchen beim Leiten dauert
zu lange. „Man kann nicht sagen ‚es gibt doch nen Hotkey‘. Das ganze Layout muss stimmen.“

Maß: MacBook Air 13" im Fenster etwa **1440 × 820** (Leiten), Windows bis 1920 × 1080
(Vorbereiten). Alles, was der Spieltisch heute kann, bleibt erreichbar – nur anders angeordnet.
Kein Schema-Wechsel: Offenes Fach, gewählter Reiter der Bühne und die schmale Leiste sind Ansicht
und leben im Arbeitsspeicher (wie `workView`, `peek`, `useKept`), nie im Spielstand.

## Das Bild

```
┌────┬──────────────────────────────────────────────────────────────────────────────┐
│    │ 13:00 23. Tauwind 701 · Zeit ▾ │ Gracklstugh [Unter der Erde · dunkel] │ Marken der Gefährten │ ⌕ │ FESTHALTEN │  56 px
│ L  ├───────────────────────────────────────────────┬──────────────────────────────┤
│ e  │ ORT │ HEXKARTE │ WEGENETZ │ FADENBRETT  …  ⟶  │ Mitschrift (groß)            │
│ i  │ ┌───────────────────────────────────────────┐ │ letzte zwei Einträge         │
│ s  │ │                                           │ ├──────────────────────────────┤
│ t  │ │          Bühne: die gewählte Fläche       │ │ IM SPIEL ▾ (offen)           │
│ e  │ │                                           │ │   Geschichte · Als Nächstes  │
│    │ │ [Hier: 3 Personen · 2 Szenen]  [Angaben ▸]│ │ HIER          3 Pers. · Wege │
│60px│ └───────────────────────────────────────────┘ │ DIESER ABEND  noch nichts    │
│    │                 ~ 960 px                      │ SONST NOCH    Soldaten …   2 │
└────┴───────────────────────────────────────────────┴──────────────────────────────┘
                                                        clamp(380px, 29vw, 500px)
```

Höhenrechnung bei 820: Kopf 56, Reiter der Bühne 44, Bühne ≈ 700; rechts Mitschrift ≈ 150,
fünf Fachköpfe à 44 ≈ 220, offenes Fach ≈ 430 – eine Rollfläche je Spalte, keine winzigen.

## Schriftgrößen (gilt für alle drei Schritte)

Der Grundgrad ist 16,5 px (`base.css`). Inhalt am Tisch nie unter **`--text-sm`** (15,2 px);
`--text-xs` (13,5 px) und `--text-2xs` (12,2 px) nur noch für Etiketten in Versalien (Cinzel) und
Zahlen in Marken. `tisch.css` hat heute 28 Stellen mit `--text-xs`/`--text-2xs` – jede wird in dem
Schritt geprüft, der ihren Baustein anfasst. Keine neuen Tokens für Schrift; neue Maße als Tokens in
`tokens.css`: `--rail-narrow: 60px`, `--bar-slim: 56px` (entfallen am 30. 11.: ein Kopf
`--bar-height` für alle Seiten), `--tisch-side: clamp(380px, 29vw, 500px)`.

---

## S1 – Rahmen: schmale Leiste, Kopf in einer Zeile, Gefährten als Marken

> **Überholt (30. 11. 2026):** `TableBar`, `--bar-slim`, die Marken im Kopf und „Vorbereiten/
> Spielen im Fuß der Leiste“ gibt es nicht mehr. Es gilt der Abschnitt „Kopf und Leiste nach der
> Rückmeldung vom 30. 11.“ weiter unten: ein Kopf für alle Seiten (`AppBar`), Gefährten unten,
> „Vorbereiten | Spielen“ rechts im Kopf. Der Plan hier bleibt als Verlauf stehen.

### Was entsteht

| Datei | Was |
|---|---|
| `src/shell/railView.ts` (neu) | Ansicht der Leiste nach dem Muster von `workView.ts`: `RailMode = 'narrow' \| 'wide'`, `railModeFor(atTable, chosen)` – am Spieltisch immer `narrow`, sonst die eigene Wahl, Vorgabe `wide`; `setRailMode`, `useRailMode`, `resetRailMode`. Gemerkt bis zum Neustart. Mit Test `railView.test.ts`. |
| `src/shell/TimeMenu.tsx` (neu, verschoben) | Das Zeitmenü aus `WorldBar` (+1 Std., Rast, Bis zum Morgen …, Andere Dauer, Zeitsprung zurück) als eigener Baustein – `WorldBar` und `TableBar` nutzen denselben. Nichts doppelt. |
| `src/shell/PartyPlace.tsx` (neu, verschoben) | Der Ort-Knopf aus `WorldBar` (Nachschlagen im Seitenblatt, „Unterwegs“, Ort wechseln über `openMoveParty`) samt Logik. |
| `src/shell/barModel.ts` (neu) | Reine Rechnung für den Kopf: `placeTag(data)` – „Unterwegs“ (`partyBetween`), unter der Erde „Unter der Erde · dunkel/dämmrig/hell“ (`isUnderground`, `lightStatus`), sonst null (dann steht das Wetter als `WeatherChip`). Mit Test. |
| `src/shell/TableBar.tsx` (neu) | Der Kopf am Spieltisch, eine Zeile `--bar-slim`: Uhrzeit groß + Datum (Wochentag, zweite Zeitrechnung und Monde im Titel bzw. im Kopf des Zeitmenüs), `TimeMenu`, `PartyPlace` mit `placeTag`/Wetter, `PartyMarks`, Session (Zeichen + Nummer, Menü wie bisher), Suche als Zeichen, **Festhalten** (der eine Messingknopf). |
| `src/features/tisch/PartyMarks.tsx` (neu) | Die Gefährten als kleine Marken: Name + ein Zustandswort, daneben eine sichtbare Feder (≥ 24 px Trefferfläche) → `nameIntoJournal`. Klick auf den Namen öffnet `MateCard` im `Popover`. Am Ende der Reihe „Wer macht was …“ (`SplitButton`); bei getrennten Wegen davor der Umschalter der Teilgruppen (`PartyGroupBar` im Popover „Teilgruppen“). Ohne Gefährten eine Marke „Gefährten anlegen“ → `/gruppe`. |
| `src/features/tisch/Companions.tsx` | `Mate` wird `MateCard` (Inhalt unverändert: Bild/Charakterbogen, Name → Seite, Feder, Erschöpfungs-Marken mit Pfeiltasten, passive Wahrnehmung, `BodySwitch`, Schicksal/abseits/Zustände) plus Knopf „Kurzblick“ (`openPeek(character.id)`). `CompanionStrip` und `useToastsAbove` entfallen. |
| `src/features/tisch/model.ts` | `markOf(companion)`: das eine Wort der Marke nach Vorrang Schicksal › Zustand (erster + „+n“) › Erschöpfung n › abseits (Ort) › ruht › passive Wahrnehmung; `tone: 'hurt' \| 'apart' \| 'calm'`. Test in `__tests__/model.test.ts`. |

### Was sich ändert

- **`AppShell.tsx` / `NavRail`**: `data-rail="narrow"` an `.wf-app`; Spalte `var(--rail-narrow)`.
  Schmal: nur das Emblem, je Bereich das Zeichen mit `title` (Name, Hinweis, Tastenkürzel aus
  `areaKeyLabel`), `aria-current` wie bisher. **Die Reiter des Bereichs** (`area.tabs`) stehen in
  der schmalen Leiste als eingerückte Unterzeichen unter dem gewählten Bereich – am Spieltisch also
  Spieltisch, Abend vorbereiten, Chronik, Noch offen, Handouts, je ein Klick. Unten: Einstellungen,
  „Gespeichert“ als Punkt mit Titel, `SyncSign`/`MachineSign`/`CopySign`/`TestModeSign` in ihrer
  kleinen Form, darunter der Umschalter Vorbereiten/Spielen als Zeichenpaar (`wf-btn-group`,
  `aria-pressed`) und – außer am Spieltisch – „Leiste breit/schmal“ (`aria-pressed`).
- **`AreaTabs.tsx`**: Bei schmaler Leiste zeichnet es keine Reiterzeile (die Leiste zeigt sie);
  breit wie heute. Am Spieltisch gewinnt die Bühne so 38 px Höhe.
- **`WorldBar`**: bleibt für alle anderen Seiten, nutzt `TimeMenu` und `PartyPlace`. Am Spieltisch
  (`atTable`) rendert `AppShell` statt ihrer `TableBar`; die Zeile `--bar-height` wird dort
  `--bar-slim`.
- **`features/tisch/index.tsx`**: `CompanionStrip` fällt weg; Zeile 2 des Rasters entfällt.

### Was wohin wandert

| Heute | Danach |
|---|---|
| Gefährten-Reihe unten | Marken im Kopf; Einzelheiten in `MateCard` (Popover) |
| Feder → Name in Mitschrift | Feder an jeder Marke, sichtbar |
| Erschöpfung, passive Wahrnehmung, Körperwechsel | `MateCard` |
| „Wer macht was …“, Zusammenführen, Teilgruppen | Ende der Markenreihe / Popover „Teilgruppen“ |
| Vorbereiten/Spielen in der Weltleiste | Fuß der Leiste (überholt: rechts im Kopf) |
| Reiter Spieltisch/Abend/Chronik/Offen/Handouts | Unterzeichen in der schmalen Leiste |

### Risiken

- **Breite des Kopfes**: Uhr 150 + Zeit 80 + Ort 260 + sechs Marken à ~110 + Session 44 + Suche
  44 + Festhalten 130 ≈ 1370 px bei 1380 verfügbaren. Die Marken brauchen eine Stufe kleiner
  (`@container`: nur Anfangsbuchstabe + Wort, voller Name im Titel); der Ort kürzt mit
  `wf-clamp-1`. Bei 1280 × 800 (125 % Anzeige) muss es ohne Überlauf gehen – prüfen.
- Die kleinen Formen von `SyncSign` & Co. gibt es teils noch nicht (Worte nur aus
  `abgleich/model.ts`, nie rot) – sie bekommen ein `compact` mit Text im Titel.
- Meldungen standen über der Gefährten-Reihe (`--wf-toast-lift`); ohne Reihe unten rechts liegen
  sie über „Sonst noch“ – kurz, mit Rückgängig, das ist hinnehmbar; `ui.css` aufräumen.
- Tests, die `CompanionStrip` kennen: keine (nur `tisch.css`, `ui.css`); `shellGuards`,
  `handgrips` prüfen nach dem Umbau.

### Gebaut (29. 11. 2026) – Abweichungen vom Plan

- **Kein `placeTag`.** `WeatherChip` zeigt unter der Erde schon „Unter der Erde“ mit dem Licht
  (und sein Popover mit Lichtern und Dunkelsicht) – ein eigenes Schild hätte es doppelt gesagt
  oder das Popover verloren. `barModel.ts` rechnet stattdessen, was beide Köpfe brauchen:
  `placeLine` (Unterwegs / Ort / Ort darüber, Nachschlagen oder Wechseln) und `dateAside`
  (Wochentag · zweite Zeitrechnung). Beide mit Test.
- **`SessionMenu.tsx`** (neu): das Session-Menü aus `WorldBar`, von beiden Köpfen genutzt
  (`compact`: Zeichen + Nummer).
- **`TimeMenu compact`**: am Spieltisch ein Knopf „Zeit“, im Menü oben Wochentag und Monde,
  darin auch „1 Stunde“ und „Letzten Zeitsprung zurücknehmen“; in der Weltleiste wie bisher mit
  +10 Min., +1 Std. und „zurück“ daneben.
- **Teilgruppen im Popover**: `PartyGroupBar` bekommt `onSplit`/`onMerge`, `SplitDialog` und
  `MergeDialog` sind exportiert und stehen außerhalb des Popovers – sonst schlösse das Popover beim
  ersten Klick ins Fenster auch das Fenster.
- **Nur die Seite des Spieltischs** (`isTablePage`: `/` und unbekannte Adressen) hat schmale
  Leiste und `TableBar`; Abend, Chronik, Noch offen, Handouts folgen der eigenen Wahl. Der
  Umschalter „Leiste schmal/breit“ steht deshalb in beiden Formen der Leiste (außer am Spieltisch).
- Marken: unter 720 px Platz (`@container`) Anfangsbuchstabe statt Name, das Wort gekürzt; der
  volle Name und alle Einzelheiten (`markOf().detail`) stehen im Titel. Nicht in einem Browser
  geprüft – die Sichtprüfung bei 1440 × 820, 1280 × 800 und 1920 × 1080 steht aus.
- **Nachbesserung:** Am Spieltisch fehlt der Umschalter Vorbereiten/Spielen (der Kopf dort zeigt
  Zeit, Ort und Session immer; der Umschalter wirkte nur auf `WorldBar`). Die Marken rollen nicht
  mehr unsichtbar seitlich: Wird es eng, kürzen erst die Wörter, dann die Namen mit „…“, jede Marke
  behält Buchstaben und Feder. Das Wort steht in Fließschrift `--text-sm` (es ist Inhalt, kein
  Etikett), ebenso der Stand je Teilgruppe im Popover. Bei 1280 Breite bleibt das Datum ohne Jahr
  stehen (`formatDayMonth`). Im Kopf steht hinter dem Ort leise das Ziel der Reise („nach …“) oder
  der Ort darüber (`placeLine().aside`, mit Test für Reise und Hexkarte ohne Ziel). „Schmale
  Leiste“ hat eine feste Beschriftung mit `aria-pressed`.

---

## S2 – Bühne: die Mitte als große Fläche mit Reitern

### Rechnung (rein, getestet)

`src/features/tisch/stage.ts` (neu) mit `__tests__/stage.test.ts`:

- `StageKey = 'place' | 'hex' | 'net' | 'board' | 'dungeon'`.
- `stagePlan(data): StagePlan` – je Reiter, ob und was er zeigt:
  - **place**: immer. Läuft eine Reise (`journeyUnderway`), heißt er „Unterwegs“ und zeigt die
    Reise; sonst den Ort; ohne Ort `NoPlace`.
  - **hex**: in dieser Reihenfolge (1) die Karte, auf der die Figur der geleiteten Teilgruppe
    steht – `partyArea(data)` (deckt laufende Reise mit `leg.areaId` und `partyBetween` ab),
    `onIt: true`; (2) sonst die Karte, auf der der Ort der Gruppe oder ein Ort darüber liegt –
    `tableHexSpot(data, placeId)`, mit dem Feld zum Anwählen, `onIt: false`; (3) sonst
    `null` → der Reiter steht trotzdem da und zeigt den ruhigen Hinweis mit „Hexkarte anlegen“.
    Unterzeile des Reiters: „Unter der Erde“ / Name der Karte.
  - **net**: das Netz, in dem der Ort der Gruppe (oder ein Ort darüber) ein Punkt ist –
    `netsOfPlace`; gehört eines zu einer Geschichte im Spiel (`net.storyId`), dieses zuerst. Ohne
    Netz Hinweis mit „Wegenetz anlegen“.
  - **board**: immer; mit `focus` = die Karten aus `state.boardNow`, sonst die Karten der
    Geschichten im Spiel (`story.inPlay`), sonst leer (ganzes Brett).
  - **dungeon**: nur, wenn ein Dungeon des Ortes (`tableDungeons`) einen Stand am Tisch hat
    (`dungeon.play`, nicht im Probelauf).
- `stageFront(plan)`: Dungeon mit offener Zeit (`minutes ≥ 1`; ein Stand allein bleibt nach dem
  Spielen stehen und holt ihn nie nach vorn) › Hexkarte mit `onIt` › Ort.
- `stageShown(plan, chosen, lastFront)`: die eigene Wahl, solange sie verfügbar ist; ändert sich
  `stageFront` (die Gruppe betritt eine Hexkarte, kommt an, die Reise endet), gilt einmal die neue
  Front – danach wieder die Wahl. Fälle im Test: Reise mit/ohne Hexkarte, getrennte Wege (fremde
  Figur zählt nicht), Ort nur über Elternort auf der Karte, kein Ort, mehrere Netze, Dungeon im
  Probelauf.
- Für das Netz: `netFocus(view, placeIds)` in `domain/net.ts` – der Punkt der Gruppe und seine
  direkten Nachbarn zum Einpassen (Test in `net`-Tests). Für das Brett: `boardFocusKeys(data)` in
  `domain/whiteboard.ts` (Test).

Gewählter Reiter und letzte Front: `src/features/tisch/stageView.ts` (Arbeitsspeicher,
`useSyncExternalStore` wie `peek.ts`).

### Bausteine

| Datei | Was |
|---|---|
| `src/features/tisch/Stage.tsx` (neu) | Reiterzeile (Knöpfe mit `aria-pressed`, Cinzel-Etikett + Unterzeile ≥ `--text-sm`), rechts darin die ruhigen Zeilen `ResumeLine` und `DungeonLine` (aus `tisch/index.tsx` verschoben) und der Handgriff des Reiters („Weiterziehen …“ = `openMoveParty` am Ort). Darunter die Fläche (`container-type: inline-size`). **Nur der gewählte Reiter ist gemountet**; seine Lage (Zoom, Ausschnitt) hält er über eigene `useKept`-Schlüssel `tisch:buehne:*`, getrennt von den Seiten. |
| `src/features/tisch/StageHere.tsx` (neu) | Der Chip unten links über Hexkarte, Netz, Brett: „Gracklstugh – hier“ mit drei Zeilen aus `hereSummary` (S3); Klick öffnet das Fach „Hier“. Über dem Ort steht er nicht. |
| `src/features/erkundung/AreaView.tsx` (neu, verschoben) | `AreaView` und seine Helfer aus `erkundung/index.tsx` (heute ~870 Zeilen in der Seitendatei) – erst **reiner Umzug ohne Änderung**, eigener Commit, dann Prop `stage`. Mit `stage`: Ansicht fest „Spielen“ (Nebel), ohne Kartenliste und Werkzeuge; im Kopf nur Ebenen und „Vorbereiten ↗“ (führt nach `/erkundung/<id>`); die rechte Spalte (`TravelPanel`, Feld, `HexFacts`) wird ein einklappbares Blatt rechts in der Fläche (`wf-erk-detail--float`, 340 px). Läuft eine Reise, steht dort `reise/TravelPanel` statt des Schritt-Panels der Hexkarte. Ein angesprungenes Feld (`target`) wählt der Bühne das Feld des Ortes, wenn `onIt` falsch ist. |
| `src/features/wegenetz/index.tsx` | `NetSheet` exportieren, Prop `stage`: ohne Kopf mit „Neu/Strecke schreiben“, Angaben (`NetPanel`/`PointPanel`/`LinkPanel`) als einklappbares Blatt rechts, Einpassen über `netFocus` statt „Alles zeigen“. |
| `src/features/faeden/index.tsx` | `FaedenPage` bekommt Prop `stage`: eigener Schlüssel statt `BOARD_KEEP`, Seitenteil (`Side`, `LooseDrawer`) erst bei gewählter Karte bzw. auf Knopf als Blatt rechts, Einpassen auf `boardFocusKeys`. `BoardNowBox` liegt dort oben als Chip. Die Seite `/faeden` bleibt, wie sie ist. |
| Dungeon-Reiter | In S2 schlank: Name, nicht übernommene Minuten (`unsyncedDungeons`, „Übernehmen“ wie heute) und „Dungeon öffnen“. Die Zeichenfläche einzubetten ist ein eigener Schritt danach. |

`TischPage` wird: `Stage` in der Mitte, `TableSide` (S3) rechts. Am Ort zeigt die Bühne
`PlacePanel` / `reise/TravelPanel` / `NoPlace` **unverändert**; in 960 px Breite stehen
„Im Blick/Wer hier ist“ und „Was hier passieren kann“ nebeneinander (`wf-tisch-cols` über
`@container`). Die Knöpfe „Hexkarte“, „Wegenetz“, „Karte“ im Kopf des Ortes (`PlaceJumps`, Link
`nets[0]`) schalten jetzt den Reiter der Bühne statt die Seite zu wechseln; „Dungeon“ ebenso, wenn
der Reiter da ist.

**Kurzblick** (`PeekPanel`) legt sich über die Fläche der Bühne statt „Im Spiel“ zu ersetzen;
↑ ↓ und Escape wie bisher, danach steht derselbe Reiter wieder da.

### Was wohin wandert

| Heute | Danach |
|---|---|
| Linke Spalte (Ort / Unterwegs / kein Ort) | Reiter „Ort“ bzw. „Unterwegs“ der Bühne |
| Hexkarte, Wegenetz, Fadenbrett als eigene Seiten | zusätzlich als Reiter der Bühne; die Seiten bleiben für die Vorbereitung |
| „Weiterarbeiten“, Dungeon-Zeile über „Im Spiel“ | Reiterzeile der Bühne |
| Kurzblick in der Mitte | über der Bühne |
| `BoardNowBox` in „Im Spiel“ | Chip auf dem Reiter „Fadenbrett“ und oben im Fach „Im Spiel“ |

### Risiken

- **Tastatur**: Die eingebetteten Seiten horchen am `window` (Brett: Entf nimmt Gewähltes vom
  Brett, Escape; Hexkarte: Werkzeugtasten nur im Editor; Netz: Escape). Mit `stage` nur, solange
  der Reiter gemountet ist – das ist er nur, wenn er gewählt ist. Escape: der Kurzblick zuerst.
  Strg+E bleibt Festhalten – keine eingebettete Fläche ruft `claimShortcut('e')`.
- **`AreaView` ist groß**: Umzug und Prop getrennt committen; die Tests der Hexkarte
  (`HexEditor`, `travel`, `position` …) müssen nach dem Umzug unverändert grün sein.
- Zwei Reise-Panels (`erkundung/TravelPanel` für Schritt für Schritt, `reise/TravelPanel` für die
  Reise) – auf der Bühne nie beide zugleich; die Regel steht in `stagePlan` (`journey` ja/nein).
- „Hexkarte anlegen“ öffnet `CreateDialog`; eine neue freie Karte enthält den Ort der Gruppe noch
  nicht, also zeigt der Reiter sie erst, wenn der Ort darauf liegt – im Hinweis sagen
  („Leg den Ort mit dem Werkzeug ‚Ort‘ darauf“) und nach dem Anlegen dorthin führen.
- Leistung: nur ein Reiter gemountet; das Brett mit vielen Karten nie im Hintergrund zeichnen.


### Gebaut (29. 11. 2026) – Abweichungen vom Plan

- **`stagePlan.ts` statt `stage.ts`** (Test `__tests__/stagePlan.test.ts`): Windows unterscheidet
  `stage.ts` und `Stage.tsx` nicht. Dazu `stageTabs` (Etikett und Unterzeile je Reiter) und
  `stageAvailable`. `stageShown(plan, memo)` gibt den neuen Stand zum Merken mit zurück.
- **Hexkarte auf einer Reise**: Hat der laufende Abschnitt eine Hexkarte (`leg.areaId`), gilt sie
  als Karte der Gruppe, auch bevor die Figur den ersten Schritt tat.
- **`hereSummary` steht schon in `stagePlan.ts`** (S3 nimmt es von dort). Das Schild „hier“ führt
  bis S3 zum Reiter „Ort“ (das Fach „Hier“ gibt es noch nicht).
- **Rechte Spalte bis S3**: Mitschrift, „Im Spiel“ (`PlayPanel`, unverändert) und „Sonst noch“
  untereinander in `--tisch-side`. `BoardNowBox` steht weiter in „Im Spiel“ und zusätzlich oben
  mittig über dem Brett.
- **„Weiterziehen …“** steht in der Reiterzeile nur über Hexkarte, Netz und Brett – am Ort steht
  es schon in seinem Kopf.
- **Ohne Wegenetz**: „Wegenetz anlegen“ legt eines mit dem Ort der Gruppe als erstem Punkt an
  (mit Rückgängig) – so steht es gleich auf der Bühne.
- **„Karte“** im Kopf des Ortes (die Karte aus dem Wiki) bleibt ihr Fenster; sie ist kein Reiter.
- **Dungeon-Reiter**: „Übernehmen“ ruft `syncDungeon` wie die Tafel des Dungeons.
- Der Kurzblick liegt über der Fläche der Bühne; „Feld vorbereiten“ auf der Bühne führt zur Seite
  der Hexkarte mit dem gewählten Feld.
- Nicht in einem Browser geprüft – die Sichtprüfung bei 1440 × 820, 1280 × 800 und 1920 × 1080
  steht aus (besonders: Breite der Reiterzeile mit „Weiterarbeiten“, Blätter über Karte und Netz).

---

## S3 – Rechte Spalte: Mitschrift oben, darunter Fächer, eines offen

### Rechnung (rein, getestet)

- `src/features/tisch/folds.ts` (neu) mit Test: `FoldKey = 'play' | 'here' | 'evening' |
  'agenda' | 'log'`; `foldLines(input)` – je Fach die eine Zusammenfassung:
  Im Spiel „3 · Haus Duskryn: Als Nächstes …“, Hier „3 Personen · 2 Szenen · Wege“ (oder „auf der
  Bühne“, wenn dort der Ort steht), Dieser Abend „noch nichts vorbereitet“ / „Einstieg offen ·
  2 Szenen“, Sonst noch das erste Ding + „n überfällig“, Verlauf „12 Einträge heute Abend“.
  `defaultFold`: Im Spiel, wenn etwas im Spiel ist; sonst Dieser Abend, wenn das Blatt etwas hat;
  sonst Hier. `toggleFold(open, key)`: höchstens eines offen; ein Klick auf das offene schließt es.
  Gewähltes Fach im Arbeitsspeicher (`foldView.ts`).
- `hereSummary(data)` (in `folds.ts`) für das Fach und den Chip `StageHere`: aus `castView`,
  `scenesHere`, `looseEndsHere`, `foundAt` (Brett), `waysFrom` – gezählt, nie neu gerechnet.
- `domain/play.ts`: `nextUp(card, now)` – „Als Nächstes“ aus vorhandenen Daten: nächster Schritt
  der Uhr (`clock.next`, mit `step.sign` „Woran man es merkt“; angehalten: „Angehalten vor …“),
  sonst die nächste offene Szene (`scenes[0]`), sonst ein Hinweis oder Einstieg, der hier liegt;
  null, wenn nichts. `playLine(card, now)` – die bisherige Zeile `brief` aus `PlayPanel` (Uhr,
  bereitliegende Sachen, Fäden, Abmachungen, wer hier ist) wandert als reine Funktion hierher.
  Beides mit Test in den `play`-Tests.

### Bausteine

| Datei | Was |
|---|---|
| `src/features/tisch/TableSide.tsx` (neu) | Die Spalte `--tisch-side`: oben `JournalPanel compact`, darunter die Fächer – je Kopf Etikett (Cinzel), Zusammenfassung (`--text-sm`, eine Zeile, Rest im Titel), Zahl bzw. ›. Das offene Fach füllt den Rest und rollt als einzige Fläche. |
| `src/features/tisch/Journal.tsx` | `JournalPanel` mit `compact`: Eingabe (unverändert: „/“, Erkennen, Knöpfe, `NameMemory`, `@`, `draftKey`, `TableRulesButton`), darunter nur die letzten zwei Einträge; der Verlauf mit Filter wird das Fach **Verlauf** (`JournalLog`, derselbe Code, herausgelöst). Die Eingabe ist ≥ 64 px hoch und `--text-md`. |
| `src/features/tisch/PlayPanel.tsx` | Wird das Fach **Im Spiel** ohne eigenen `Panel`: oben `TableRecap` („Letztes Mal“) und `BoardNowBox`, dann je Geschichte zugeklappt **Name** (Display), **Als Nächstes** (`nextUp`), **eine Zeile** (`playLine`); die erste als „lead“ hervorgehoben. Aufgeklappt (höchstens eine) alles von heute: Uhr mit Marken, Hinweise mit Haken, Einstiege, Fäden mit „weiter“, Abmachungen, Termine, Szenen (`setSceneDone`), Beute (`useGiveLoot`), Handouts, Notizen, Merkzettel und Notizzeile, „Aus dem Spiel nehmen“, Blatt öffnen. „+ Geschichte“ und „Berührt diesen Ort …“ bleiben am Ende. |
| `src/features/tisch/HereFold.tsx` (neu) | Fach **Hier**: `InView`, Liste „Wer hier ist“ (Klick = Kurzblick), `ScenesHere`, `BoardHere`, `WayRow`. Dafür wird aus `PlacePanel` `CastList` herausgelöst (Suchfeld ab `CAST_SEARCH_FROM`, `castSections`, alle `CastGroup`s, `order` für ↑ ↓) – `PlacePanel` nutzt denselben Baustein. Steht der Ort auf der Bühne, zeigt das Fach nur „Steht auf der Bühne – Ort“ und schaltet auf Klick dorthin: nie doppelt. |
| `src/features/tisch/EveningBlock.tsx` | Fach **Dieser Abend** (heute in `PlayPanel`), unverändert im Inhalt. |
| `src/features/tisch/Agenda.tsx` | Inhalt als `AgendaList` ohne `Panel` → Fach **Sonst noch** (mit `RechargeOffers`, Leerzustand, „Kalender“-Verweis). |

### Was wohin wandert

| Heute | Danach |
|---|---|
| Mitte „Im Spiel“ | Fach „Im Spiel“, verdichtet |
| Rückblick „Letztes Mal“, „Dieser Abend“ in der Mitte | oben im Fach „Im Spiel“ bzw. eigenes Fach |
| Rechts Mitschrift + Verlauf | Mitschrift oben (Eingabe + zwei Einträge), Verlauf als Fach |
| Rechts „Sonst noch“ | Fach „Sonst noch“ |
| Wer hier ist, Szenen, Brett hier, Wege (linke Spalte) | Bühne „Ort“ **oder** Fach „Hier“, wenn die Bühne eine Karte zeigt |

### Risiken

- `playClaims` bleibt die eine Stelle gegen Doppeltes (Im Spiel ↔ Sonst noch ↔ Dieser Abend).
- Der Fokus der Mitschrift darf beim Auf- und Zuklappen nicht springen; Fächer nie über
  `autoFocus`.
- Das Merkzettel-Feld ist ein Entwurf (`useHoldDraft`) – nur im aufgeklappten Zustand gemountet,
  sonst hielte jedes zugeklappte Feld den Abgleich an.
- Lange Namen von Geschichten: zwei Zeilen (`wf-clamp-2`), Rest im Titel.

### Gebaut (29. 11. 2026) – Abweichungen vom Plan

- **`hereSummary` bleibt in `stagePlan.ts`**; `folds.ts` nimmt es von dort. Dazu in `folds.ts`:
  `foldInput` (die Eingaben der Kopfzeilen aus dem Spielstand), `eveningSummary` (die Zeile von
  „Dieser Abend“, vorher in `EveningBlock`) und `sideAgenda` (was „Sonst noch“ zeigt, ohne das, was
  bei einer Geschichte im Spiel steht – vorher in `AgendaPanel`). Test `__tests__/folds.test.ts`.
- **`defaultFold`**: Steht der Ort schon auf der Bühne, sagte „Hier“ nur das – dann ist der
  **Verlauf** von selbst offen statt „Hier“.
- **`nextUp`/`playLine`** stehen in `domain/play.ts` mit schmalen Eingabetypen (eine `PlayCard`
  passt); Test `domain/__tests__/play.test.ts`. `playLine` sagt Nähe und Stand der Uhr
  („Uhr läuft“), den Schritt selbst sagt nur `nextUp` – nie doppelt.
- **`CastList.tsx`** (neu) statt eines Bausteins in `PlacePanel`: `CastLine`, `CastGroup`, `InView`
  sind dorthin umgezogen; `PlacePanel` und `HereFold` nutzen `CastList` (mit `inViewOnly` für
  einen Ort, über den noch nichts eingetragen ist).
- **Im Spiel** (`PlayFold`, Datei bleibt `PlayPanel.tsx`): Keine Geschichte ist von selbst
  aufgeklappt, die erste ist hervorgehoben; welche aufgeklappt ist, merkt `foldView.ts`
  (`setOpenStory`), damit sie einen Wechsel der Fächer übersteht. „+ Geschichte“ und „Fadenbrett“
  stehen am Ende des Fachs. „Dieser Abend“ steht nicht mehr darin (eigenes Fach).
- **Mitschrift** (`JournalPanel`): eine schmale Kopfzeile mit „Session n“, den Regeln des Tisches
  und „Chronik“; „Session beginnen“ darunter wie bisher. Die Zeile ist ≥ 52 px plus Rahmen hoch und
  in `--text-md`. Der Verlauf ist `JournalLog` im Fach.
- **`EveningBlock`** hat keinen eigenen Kopf mehr (das Fach ist der Kopf); oben steht leise, für
  welche Session das Blatt ist.
- **Das Schild „hier“** über Karte, Netz und Brett öffnet jetzt das Fach „Hier“ statt den Reiter
  „Ort“ – die Karte bleibt stehen.
- „Sonst noch“ endet mit „Alles im Kalender“ (vorher Knopf im Kopf des Panels).
- Schrift: Hinweis unter der Zeile, Auswahl „Geschichte“, „ausgeblendet“ der Suche, Notizen am
  Brett jetzt `--text-sm`.
- Nicht in einem Browser geprüft – die Sichtprüfung bei 1440 × 820, 1280 × 800 und 1920 × 1080
  steht aus (besonders: Höhe der Mitschrift mit „Session beginnen“, lange Zeilen der Fachköpfe,
  Fach „Hier“ an großen Orten).

---

## Reihenfolge, Prüfen, Abschluss

1. S1 (ein Commit), 2. S2 in zwei Commits (Umzug `AreaView`, dann Bühne), 3. S3.
2. Je Schritt `npm run typecheck` und `npx vitest run` (ganz); die Sichtprüfung bei 1440 × 820,
   1280 × 800 und 1920 × 1080 macht die Hauptsitzung.
3. Nach S3 den Abschnitt „Spieltisch (`features/tisch`)“ in `CLAUDE.md` knapp neu fassen: Kopf
   `TableBar` mit Marken (`markOf`, `MateCard`), schmale Leiste (`railView`), Bühne (`stagePlan`,
   `stageShown`, eingebettete Seiten mit `stage`), rechte Spalte (`folds`, `nextUp`, `playLine`,
   `CastList`); die alte Beschreibung „drei Spalten … Gefährten unten“ entfällt.
4. Nichts davon ändert den Spielstand oder das Schema; `DATA_VERSION` bleibt.

Offen für später: die Wahl der Leiste über einen Neustart hinaus merken (Feld in der Konfiguration
der App, `config.rs` + `platform.ts`), die Dungeon-Zeichenfläche auf der Bühne, ein Reiter
„Begegnung“, sobald Kampf am Tisch gebaut wird.

---

## Nachtrag 30. 11. 2026 – Gefährten wieder unten

Rückmeldung des Spielleiters: „Die Leiste oben mit den Spielern gefällt mir auch nicht so gut wie
die vorherige, wo sie unten waren.“ Die Marken im Kopf (`PartyMarks`, `MateCard`) sind entfallen.
Die Gefährten stehen wieder als Reihe unten (`CompanionStrip` in `tisch/Companions.tsx`, letztes
Stück der Bühne in `Stage.tsx`) – Aufbau und Handgriffe wie vor S1, aber flacher (~64 px statt
~100): Bild, Name (Klick: Kurzblick), Feder, Erschöpfung, passive Wahrnehmung und Zustände in
einer Zeile; „Wer macht was …“ bzw. „Teilgruppen“ (Popover `GroupsButton`) am Ende. Meldungen
stehen über der Reihe (`--wf-toast-lift`). Der Kopf zeigt dafür das ganze Datum und die Wärme.
Im Kampf stehen die Gefährten zusätzlich in der Initiative – das bleibt so.

---

## Nachtrag 30. 11. 2026 – ein Kopf und die schmale Leiste für alle Seiten

Rückmeldung des Spielleiters: „Einige Sachen sind mittlerweile verloren gegangen. Bspw. gefällt
mir nun die aktuelle Zeit/Datumsansicht nicht mehr wirklich. Auch sollten wir den Deadspace im
Header irgendwie nutzen. Der Umschalter von Spielen und Vorbereiten ist auch weg. Der schmalere
linke Balken, den wir beim Spieltisch haben, gefällt mir super gut. Den können wir für alles
nutzen, aber man sollte den breiten Balken einblenden können, wo alle benannt sind.“

- **Ein Kopf für alle Seiten** (`shell/AppBar.tsx` ersetzt Weltleiste und `TableBar`), eine Zeile
  von 62 px (`--bar-height`; `--bar-slim` entfällt). Links Zeit und Datum wie früher in der
  Weltleiste: große Uhrzeit, daneben das Datum, darunter klein Wochentag · zweite Zeitrechnung. Die
  Uhr ist der Knopf für das Menü „Zeit“ (`TimeMenu face`): 1 Stunde, 10 Minuten, Rast, bis zum
  Morgen …, andere Dauer, Zeitsprung zurück; oben Wochentag und Monde. Die Monde stehen außerdem
  klein hinter Wochentag · Zeitrechnung unter dem Datum – dort fallen sie nie weg (Nachbesserung:
  in der Mitte waren sie bei 1440 und 1280 nie zu sehen). +10 Min. und +1 Std. stehen nur noch im
  Menü (zwei Klicks) – neben der Uhr war kein Platz ohne die Mitte zu verdrängen.
- **Die Mitte** zeigt in dieser Reihenfolge, so viel passt (Containerabfrage auf
  `.wf-appbar__mid`: zuerst gibt das Nächste nach und geht dann ganz, dann spricht das Wetter nur
  durch sein Zeichen, zuletzt geht die Session – der Name des Ortes bleibt lesbar; das Wetter wird
  nie mitten im Wort gekürzt): Ort der
  Gruppe mit Wetter oder Licht (`PartyPlace slim`, `WeatherChip`), Session (`sessionPiece`; Klick:
  beginnen/beenden), das Nächste (`nextPiece`, aus `recapAhead` – Termin ohne Alltag oder Schritt
  einer laufenden Uhr, eine Woche voraus; Klick: der Tag im Kalender bzw. das Blatt der
  Geschichte). Session und Nächstes stehen zweizeilig wie das Datum.
- **Vorbereiten | Spielen** steht beschriftet rechts im Kopf auf allen Seiten (`wf-btn-group`,
  `aria-pressed`); der Fuß der Leiste trägt ihn nicht mehr. Daneben Suche (Zeichen) und
  Festhalten – Messing nur am Spieltisch.
- **Die Leiste** ist überall schmal (Vorgabe), mit den Reitern des Bereichs als Unterzeichen.
  „Leiste breit“ steht als Eintrag im Fuß der Leiste – ein Umschalter mit fester Beschriftung,
  gedrückt = breit (`aria-pressed`, auch am Spieltisch); breit zeigt sie alle Namen und Hinweise, und über der Seite steht wieder die
  Reiterzeile (`AreaTabs`). Gemerkt wird die Wahl als Einstellung dieses Rechners: `railWide` in
  der Konfiguration (`config.rs` – fehlt das Feld bei `config_set`, bleibt der alte Wert –,
  `platform.ts`, `railMemory`/`loadRailMode` in `railView.ts`, geladen in `App.tsx`). Damit ist
  der Punkt „über einen Neustart hinaus merken“ von oben erledigt.
- **Nachbesserung (30. 11.):** Mit breiter Leiste bei 1280 reichte die Reiterzeile der Bühne unter
  die Mitschrift: Unter 720 px Bühne behält nur der gewählte Reiter seinen Namen, die anderen
  sprechen durch ihr Zeichen (Name im Titel). In der Reihe der Gefährten fällt unter 110 px je
  Gefährte das Bild weg, damit der Name lesbar bleibt (der Charakterbogen bleibt als Zeichen). Die
  Suche zeigt als Zuhause der Handgriffe „Kopf oben rechts“ bzw. „Kopf · Uhr links“.
  „Vorbereiten | Spielen“ wirkt sichtbar nur auf Hexkarten und Dungeons; das sagt sein Titel.
