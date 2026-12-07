# Werkzeuge – Bauplan

Entscheidung des Spielleiters, 7. 12. 2026: Wayfarer war zu verschachtelt. Leiten bleibt das volle
Wayfarer, aber „das Ein- und Ausschalten von Werkzeugen find ich mega“ und „Beim ersten Start darf
ruhig alles aus sein und ich schalte ein, was ich brauche. Ganz modular.“ Wirklich benutzt hat er:
Mitschrift, Ortswechsel in der Stadt (die Gruppe geht von Ort zu Ort, Zeit vergeht), Kalender und
Termine, Gefährten am Tisch, Welt/Wiki. Das ist der **Kern** – alles andere ist ein **Werkzeug**.

## Grundsätze

- **Nur die Oberfläche blendet aus.** Daten bleiben, wie sie sind; kein Schema, kein neues Feld im
  Spielstand. Rechnungen, die der Kern braucht (Wege und ihre Dauer, Weltzeit, Termine, Lichter,
  Wetter für den Zustand der Wege, Lage der Orte), laufen weiter.
- **Ausgeschaltet heißt: nirgends.** Kein Eintrag in Leiste oder Reitern, kein Reiter auf der Bühne
  des Spieltischs, kein Fach, kein Abschnitt und kein „Hinzufügen: …“ auf einer Seite, keine
  „/“-Art und kein Erkennen-Knopf in der Mitschrift, kein Treffer in der Suche, kein Handgriff,
  kein Tastenkürzel, kein Menüpunkt, nichts im Kopf.
- **Einschalten wirkt sofort**, ohne Neustart (kleiner Speicher mit `useSyncExternalStore`, wie
  `face.ts`/`railView.ts`).
- **Ohne Eintrag ist alles aus** – auch beim ersten Start nach diesem Update (siehe Risiken).
- **Eine Adresse auf ein ausgeschaltetes Werkzeug** (alter Link, „Weiterarbeiten“, Verweis aus
  einer Meldung) zeigt einen ruhigen Satz „<Name> ist ausgeschaltet.“ mit dem Knopf
  „Werkzeug einschalten“ (`ToolOff`, `EmptyState` aus `src/ui`) – nie ein Fehler, nie ein Umleiten.
- **Nie einschränken:** Ein Werkzeug auszuschalten ist die Wahl des Spielleiters; Wayfarer schaltet
  nie von selbst etwas aus. Hängt ein Werkzeug an einem anderen, schaltet Einschalten das andere
  mit ein (nur eine solche Abhängigkeit, siehe Kampf).

## Wo gespeichert: in der Konfiguration dieses Rechners

`AppConfig.tools: string[] | null` (Liste der eingeschalteten Schlüssel), neben `railWide` und
`face`; Rust `src-tauri/src/config.rs`: Feld optional, `merged` behält den alten Wert, `with_tools`
nimmt nur bekannte Wörter (Kleinbuchstaben, ohne Prüfung gegen die Liste – unbekannte Schlüssel
einer neueren Fassung bleiben stehen und werden in TypeScript nur nicht gelesen).
Im Browser nur im Arbeitsspeicher.

**Begründung:** Welche Werkzeuge an sind, ist eine *Arbeitsweise*, kein Stück Welt – wie die Breite
der Leiste oder das Gesicht (Vorbereiten/Leiten). Am MacBook am Tisch will der Spielleiter
vielleicht weniger sehen als am Windows-PC beim Vorbereiten. Im Spielstand stünde es außerdem im
Abgleich (`state.json`, Regeln in `STATE_RULES`) und in jeder Sicherung, und jedes Umschalten wäre
ein Schema-Wechsel (`DATA_VERSION`). Nachteil: Am zweiten Rechner schaltet man einmal selbst ein –
dafür ein Satz in den Einstellungen („Gilt für diesen Rechner“).

## Die Rechnung: `src/shell/tools.ts` (rein, mit Test `tools.test.ts`)

- `TOOLS: readonly ToolInfo[]` – je Werkzeug `key`, `label`, `line` (ein Satz, was es bringt),
  `group` (Gliederung der Liste), `needs?` (nur `kampf → bestiarium`).
- `ToolKey`, `ToolSet = ReadonlySet<ToolKey>`, `NO_TOOLS`, `ALL_TOOLS`.
- `toolsOfConfig(value: unknown): ToolSet` – fehlt/leer/kaputt = `NO_TOOLS`; unbekannte Wörter fallen
  weg. `withTool(set, key, on)` – Einschalten nimmt `needs` mit, Ausschalten nimmt nichts mit.
- **Die Zuordnungen, je Fundort eine Tabelle** (damit Komponenten nicht rechnen):
  - `TOOL_OF_PATH` + `toolOfPath(path)` – Adresse → Werkzeug (`/faeden`, `/geschichte/…` …); dazu
    `visibleAreas(areas, set)` filtert `AREAS` und ihre `tabs` (`features/registry.ts`); ein Bereich
    ohne sichtbaren Reiter fällt weg, ein Bereich behält seinen ersten sichtbaren Reiter als Ziel.
  - `TOOL_OF_STAGE: Record<StageKey, ToolKey | null>` (`tisch/stagePlan.ts`).
  - `TOOL_OF_FOLD: Record<FoldKey, ToolKey | null>` (`tisch/folds.ts`).
  - `TOOL_OF_MAIN`, `TOOL_OF_SIDE`, `TOOL_OF_ADD` (`welt/page.ts`) – `planWithTools(plan, set)`.
  - `TOOL_OF_QUICK: Partial<Record<QuickChoice, ToolKey>>` (`tisch/quick.ts`, auch Erkennen-Knöpfe
    aus `quickSuggestions` und die Arten im Dialog „Festhalten“ über `RECORD_GROUPS`).
  - `TOOL_OF_SORT: Record<SearchSort, ToolKey | null>` (`shell/search.ts`) – `hitsWithTools`.
  - `TOOL_OF_GRIP` (`shell/handgrips.ts`) und `TOOL_OF_DIALOG` (`shell/commands.ts`/`dialogs.tsx`).
  - `TOOL_OF_SETTINGS: Partial<Record<SettingsSectionId, ToolKey>>` (`einstellungen/sections.ts`).
  - Der Test prüft, dass jede Stelle jedes Schlüssels zugeordnet ist (`null` = Kern) – eine neue
    Bühne, Art, Sorte oder ein neuer Abschnitt ohne Eintrag lässt ihn rot werden.
- **Speicher:** `loadTools(set, memory)` in `boot()` (`App.tsx`) neben `loadFace`; `setTool(key, on)`
  schreibt über `toolsMemory(port)` in `inConfigStep`; `useTools(): ToolSet`, `useTool(key): boolean`,
  `currentTools()` ohne React (für Befehle wie `openShop`, Tastenkürzel). `resetTools()` für Tests.
- Reine Rechnungen in `domain/` bekommen keinen Werkzeug-Parameter; gefiltert wird an der Stelle,
  wo die Oberfläche die Liste nimmt, mit den Tabellen oben. Ausnahme `playView()`/`foldInput()`:
  Was dort ohne Werkzeug gezählt würde (Zahl am Fach), filtert `playWithTools(view, set)`.

## Kern (immer an, nicht in der Liste – oben ein Satz „Immer dabei: …“)

- **Spieltisch mit Ort:** Bühne „Ort“, wer hier ist (`CastList`, Kurzblick, „Im Blick“), Wege und
  Hingehen (`WayRow`, `openMoveParty`, `walk`, Ortswechsel), „Seit eurem letzten Besuch“, was hier
  ist (Orte darin, Räume), Fach „Hier“, „Sonst noch“ (Termine), „Verlauf“.
- **Mitschrift, Festhalten, Chronik:** `Journal`, `quick.ts`, `EntryDialog`, alle Arten der Chronik
  außer den Werkzeug-Arten unten, Regeln des Tisches, Gedächtnis beim Tippen, Abmachungen, Haltungen,
  Beziehungen, Sessions (Abend beginnen/beenden).
- **Zeit:** Kalender (`/kalender`, Monde im Kopf, Termine, Jahreszeiten), Zeit vorstellen
  (`openTimeDialog`, `TimeMenu`), Rasten (`openRest`), freie Zeit (`openDowntime`), Lichter/Fackeln
  als Wirkungen, Meldung „Inzwischen“ (`meanwhile.ts`) – mit den Werkzeug-Quellen gefiltert.
- **Gefährten am Tisch:** `/gruppe`, `Companions` am Tisch, Marschordnung, Heldenbogen, Zustände,
  Erschöpfung, zwei Gefährten in einem Körper, Backstory (ohne „aufs Fadenbrett“).
- **Welt:** `/welt`, `/wiki`, Seiten, Einträge, Kategorien und Unterkategorien, Steckbrief,
  Räume und Etagen, Zusammenlegen, „Noch zu schreiben“, „Ohne Kategorie“, Suche nach Einträgen,
  Artikeln, Chronik und Sessions; Vorbereiten (schlank).
- **Einstellungen, Abgleich, Sicherung, Testmodus, Übernehmen (alt, LegendKeeper).**

## Werkzeuge (einzeln schaltbar)

Gliederung der Liste in vier Gruppen. Je Werkzeug: Schlüssel, Name, Satz, was dazugehört.

### Geschichten

| Schlüssel | Name | Satz | Was dazugehört |
|---|---|---|---|
| `geschichten` | Fadenbrett und Geschichten | Geschichten schreiben und am Brett verbinden – mit Fäden, Uhren und Vorhaben. | Bereich „Fadenbrett“ (`/faeden`, `/geschichte/:id`); Bühne `board`; Fach `play` („Im Spiel“, `PlayPanel`, `BoardNowBox`), `tisch/BoardHere`; Welt: `SideBlock` `stories` („Kommt vor in“), `schemes`, `AddKey` `scheme`; Backstory „aufs Brett“, Bastionsereignis aufs Brett; Weltgeschehen-Quelle Uhren; `ClockDialog`; Suche `story`, `thread`, `clock`, `card`; Handgriff `newStory`; Mitschrift: Notiz zu einer Geschichte (`chronicle.storyId`-Wahl). Wegenetz an Geschichte (`addStoryNet`) nur, wenn auch `wegenetze` an. |
| `abend` | Abend vorbereiten und Handouts | Ein Blatt je Abend, „Letztes Mal“ und Handouts zum Zeigen und Drucken. | Reiter `/abend`, `/handouts`; Fach `evening` („Dieser Abend“), `RecapBox`/„Letztes Mal“ am Tisch, Szenen am Ort aus dem Blatt (`ScenesHere`, Anteil Abend), `PrepSheetDialog` in der Chronik; Suche `prep`, `sheet`, `handout`; Handgriffe `prep`, `handout`; Mitschrift: Geheimnis aufdecken aus dem Blatt (`reveal` bleibt Kern, nur die Wahl der Blatt-Geheimnisse fällt weg). |
| `offen` | Noch offen | Was die Gruppe angestoßen und nie beendet hat – und was nicht zusammenpasst. | Reiter `/offen`; „Was hier passieren kann“ offene Punkte (`looseEndsHere`); Nadel an Einträgen der Chronik; Hinweis „Passt nicht zusammen“ auf Seiten (`continuityIssues`). |
| `ki` | KI-Leser | Claude liest deine Artikel und schlägt vor, was daraus folgt. | `AiPanel` am Artikel, `AiOverview`; Einstellungen `ai`; Lesen im Nachtragen (`readSession`); Suche nichts. |

### Unterwegs und Karten

| Schlüssel | Name | Satz | Was dazugehört |
|---|---|---|---|
| `reisen` | Reisen unterwegs | Längere Reisen mit Halten, Begegnungen, Vorräten und Regeln für Marsch, Kälte und Hunger. | `TravelPanel`, `JourneyDialog`, `openJourney`, Handgriff `journey`; Bühne `place` heißt nur mit Reise „Unterwegs“; Welt: `MainBlock`/`AddKey` `travel` („Unterwegs hier“, Begegnungstabellen, Klima, Ertrag); Gewaltmarsch-Hinweis am Weg; Suche nichts Eigenes. Ortswechsel in der Stadt bleibt Kern. |
| `hexkarten` | Hexkarten | Gelände zwischen Orten als Hexkarte – erzeugen, bemalen, bereisen. | Reiter `/erkundung`; Bühne `hex`; Welt: `SideBlock` `hexmaps`, `OnHexMaps`, `LandscapeSection`; `HexWayButton`; Einstellungen `tables` (Würfeltabellen); Suche `hexmap`; Handgriff `hexmap`. |
| `wegenetze` | Wegenetze | Strecken und Gegenden auf einem Blatt vorbereiten. | Reiter `/wegenetze`; Bühne `net`; Suche `net`; Handgriff `net`. Wege selbst bleiben Kern. |
| `atlas` | Weltkarte | Der ganze Planet, Landmassen und wo die Orte liegen. | Reiter `/atlas` (und die verworfene Adresse `/karten`); Einstellungen `atlas`; `MapDialog`/„Karten“ in `PlacePanel` (`placeMaps`); Suche `map`. Lage, Klima, Sonnenstand rechnen weiter. |
| `fortbewegung` | Reittiere, Fahrzeuge, Schiffe | Womit die Gruppe reist, Überfahrten nach Fahrplan. | `MeansPanel` auf der Gefährten-Seite, `TravelBy`, `CrossingRow` am Ort, `bookCrossing`; Laden „als Fortbewegung eintragen“; Suche `mount`. `partyTravel` rechnet weiter (zu Fuß ohne Eintrag). |
| `dungeons` | Dungeons | Räume und Ebenen auf dem Raster bauen und spielen. | Bereich `/dungeons`; Bühne `dungeon`; Welt `hexmaps` (Anteil Dungeons); Suche `dungeon`. |
| `wetter` | Wetter und Licht | Wetter am Ort und im Kopf, unter der Erde Licht und Sicht. | `WeatherChip` (Kopf), `WeatherLine` (Ort), `DayWeather` im Kalender, `unterreich`-Feld. Rechnung (`wayCondition`, `lightStatus`) läuft weiter. |

### Kampf, Wesen und Dinge

| Schlüssel | Name | Satz | Was dazugehört |
|---|---|---|---|
| `bestiarium` | Bestiarium | Wesen bauen, Begegnungen zusammenstellen, Baue und Horte führen. | Bereich `/bestiarium`, `/begegnungen`, `/bestaende`; `StocksHere`; Welt `AddKey`/`MainBlock` `combat` (Kampfwerte am Tier); Suche `creature`, `encounter`, `stock`; Handgriffe `creature`, `encounter`. |
| `kampf` | Kampf | Initiative, Züge und Schaden am Tisch – braucht das Bestiarium. | Bühne `fight`, Fach `fight`, `StartFightLink`, `DamageDock`, `openFightLog`; Mitschrift `/kampf` und `/zauber` (`openSpell`, Handgriff `spell`). `needs: ['bestiarium']`. |
| `beute` | Beute-Buch | Was die Gruppe bekommen hat und was bereitliegt. | Reiter `/beute`; Mitschrift `/beute` (`loot`), Handgriff `loot`; Beute im Fach „Im Spiel“/„Dieser Abend“; Gold im Kasten „Unterwegs“ (Anteil Beute); Suche `loot`. |
| `laden` | Läden und Handel | Läden an Orten und bei Händlern, kaufen und verkaufen am Tisch. | `ShopSection`, `MainBlock` `shop`, `shopsHere`, `AddKey` `shop`; `ShopsHere` am Ort; Mitschrift `/handel` (`trade`), Handgriff `trade`, `openShop`; Ladenvorlagen, Nachschlagewerk des Regelwerks; Suche `shop`. |
| `gegenstaende` | Gegenstände genauer | Magie, Bücher und Lebenslauf von Gegenständen. | Welt `magic`, `book`, `life` (Main, Side und Add), `RechargeOffers` am Tisch, `RechargeDialog`, `BookPaper`; Spielerbuch-Anteil Bücher. |
| `natur` | Natur und Handwerk | Lexikon der Pflanzen, Tiere, Gesteine und Berufe, Rezepte und Herstellung. | `LexiconView`, `NatureFold` am Ort, `NatureList`; Welt `recipe`, `madeBy`, `usedIn`, `nature`; `ProfessionSuggestions`; Herstellen in der freien Zeit (`craftPlan`-Anteil im Dialog). Die Arten selbst bleiben Kern. |

### Gruppe und Welt im Großen

| Schlüssel | Name | Satz | Was dazugehört |
|---|---|---|---|
| `getrennt` | Getrennte Wege | Die Gruppe teilt sich – jede Teilgruppe mit eigener Zeit. | `PartyGroups`, „Wer macht was?“ (`splitParty`), Umschalten der geleiteten Gruppe im Kopf; Ortswechsel „wer“. Die Regel der vordersten Uhr läuft immer. |
| `fortschritt` | Fortschrittsleisten | Ausbildungswege, Ruf, Schulden, Studien als Leisten. | Reiter `/fortschritt`; `SideBlock` `tracks`, `TrackCard` im Heldenbogen; Suche `track`. Vorhaben der freien Zeit zählen weiter (`track.downtime`), gezeigt nur mit Werkzeug. |
| `bastion` | Bastion | Einrichtungen, Befehle und Bastionszüge nach den Regeln. | Reiter `/bastion`; Welt `MainBlock` `facility`; fällige Züge unter „Sonst noch“; Suche `bastion`. |
| `spielerbuch` | Spielerbuch und Vermutungen | Was die Gruppe weiß und vermutet. | Reiter `/spielerbuch`; Welt `SideBlock` `knows`, `GroupKnows`; Mitschrift `/vermutung` (`guess`), Handgriff `guess`; Suche `guess`. |
| `zeitleiste` | Zeitleiste | Was war und was kommt in Bahnen – und die Welt an einem Tag. | Reiter `/zeitleiste`, Adresse `/damals`; Zeitalter; Suche `day`. |
| `weltgeschehen` | Weltgeschehen und Abläufe | Was abseits der Gruppe geschieht, regelmäßige Fahrten nach Fahrplan. | Reiter `/geschehen`; Quelle Abläufe in „Inzwischen“; Suche `run`; Beobachten (`state.watch`). |
| `nachtragen` | Nachtragen | Alte Sessions aus deinen Notizen lesen und einordnen. | Reiter `/nachtragen`; Handgriff `backfill`. |
| `netz` | Stammbaum und Fraktionsnetz | Familien als Stammbaum, Fraktionen und ihre Leute als Netz. | Welt-Ansicht „Netz“ (`FactionNet`), Reiter „Stammbaum“ (`FamilyTree`), `KinSuggestions`; Häuser-Hinweis bleibt Kern. |

## Wie ausgeblendet wird – eine Stelle je Fundort

| Fundort | Datei | Wie |
|---|---|---|
| Leiste, Reiter | `shell/AppShell.tsx` (NavRail), `shell/AreaTabs.tsx` | `visibleAreas(AREAS, useTools())` |
| Adressen | `shell/AppShell.tsx` (`<Route>`) | Hülle `ToolRoute tool="…"`: aus → `ToolOff` |
| Weiterarbeiten | `shell/resume.ts` | `toolOfPath` – aus → nicht anbieten |
| Bühne | `tisch/Stage.tsx` | `stageAvailable` + `TOOL_OF_STAGE`; `stageFront` fällt auf `place` zurück |
| Fächer | `tisch/TableSide.tsx`, `folds.ts` | `foldLines` gefiltert mit `TOOL_OF_FOLD` |
| Ort-Spalte | `tisch/PlacePanel.tsx` | je Kasten `useTool` (Läden, Bestände, Brett, Überfahrt, Wetter, Natur, Karten) |
| Welt-Seite | `welt/Dossier.tsx` | `planWithTools(pagePlan(…), set)` |
| Mitschrift | `tisch/quick.ts`, `Journal.tsx`, `chronik/EntryDialog` | `quickMatches`/`quickSuggestions`/`RECORD_GROUPS` gefiltert mit `TOOL_OF_QUICK` |
| Suche | `shell/searchOpen.ts` | `hitsWithTools(searchWorld(…), set)` |
| Handgriffe, Kürzel | `shell/handgrips.ts`, `shortcuts.ts`, `dialogs.tsx` | `TOOL_OF_GRIP`; `open…`-Befehle prüfen `currentTools()` |
| Kopf | `shell/AppBar.tsx` | `WeatherChip` nur mit `wetter`; Teilgruppen nur mit `getrennt` |
| Einstellungen | `einstellungen/sections.ts`, `index.tsx` | `TOOL_OF_SETTINGS` + neuer Abschnitt `tools` |
| Inzwischen, Weltgeschehen | `shell/meanwhile.ts` | Quellen Uhren/Abläufe nach Werkzeug |

Die Seite **Einstellungen → „Werkzeuge“** (neuer Abschnitt `tools`, eigene Gruppe ganz oben
„Werkzeuge“, Komponente `einstellungen/ToolsSection.tsx`): oben „Immer dabei: Spieltisch mit Ort,
Mitschrift und Chronik, Kalender und Zeit, Gefährten, Welt.“ und „Gilt für diesen Rechner.“;
darunter die vier Gruppen, je Werkzeug eine Zeile mit Schalter (`role="switch"`,
`aria-checked`), Name, Satz; bei Kampf der Hinweis „schaltet das Bestiarium mit ein“. Die Suche
findet den Abschnitt unter „Werkzeuge“, „einschalten“, „ausschalten“, „Module“.

## Fehler aus Vorbereiten (schlank): Bild doppelt, „PROPERTIES“

Auf Seiten aus LegendKeeper wird der alte Seitenteil (`article.sidebar`, `lkexport.ts`
`propertyNodes`) als `> [!steckbrief]` mit Bild und Feldern unter der englischen Überschrift
„Properties“ übernommen. In Vorbereiten steht dasselbe Bild schon in `PrepImage` darüber.
Behebung in der Anzeige (Text bleibt unverändert): `slimAside(nodes, { picture })` in
`wiki/text.ts` (rein, mit Test) – entfernt Bilder aus dem Steckbrief, wenn die Seite ein Bild
zeigt, und Überschriften, die nur der englische Vorgabename eines Seitenteils sind
(„Properties“, ohne Groß/Klein); Felder bleiben. Genutzt in `LocalArticle` nur bei `slim`.

## Risiken

- **Erster Start nach dem Update: alles aus.** So gewollt; damit der Spielleiter nicht sucht, steht
  auf dem Spieltisch einmal leise „Werkzeuge einschalten“ (wegklickbar, `SUGGESTION.tools`), solange
  die Konfiguration keinen Eintrag `tools` hat.
- **Am zweiten Rechner** ist ebenfalls alles aus, bis dort eingeschaltet wird (Rechner-Einstellung).
- **Laufendes im Spielstand bei ausgeschaltetem Werkzeug** (eine Reise unterwegs, ein Kampf, ein
  Dungeon mit Stand, getrennte Gruppen): Daten und Rechnung bleiben; der Spieltisch zeigt dann eine
  ruhige Zeile „Eine Reise läuft – Reisen unterwegs ist ausgeschaltet. Einschalten“. Nie still
  verstecken, was gerade Zeit oder Ort bestimmt.
- **Zeit vorstellen** tritt Schritte von Uhren und Abläufe weiter ein (Weltzeit ist eine); nur die
  Meldung schweigt dazu.
- **Fehlende Zuordnung** ist der größte Fehler: der Test über alle Tabellen fängt neue Arten ab;
  Komponenten, die ein Werkzeug brauchen, fragen `useTool` selbst ganz oben.
- **Abhängigkeiten zwischen Werkzeugen** klein halten: nur `kampf → bestiarium`. Wo ein Werkzeug
  etwas aus einem anderen anbietet (Wegenetz an einer Geschichte, Hexkarte am Weg, Beute im Fach
  „Im Spiel“), steht das Angebot nur, wenn beide an sind.
- **Rust:** neues Feld in `config.rs` (`tools: Option<Vec<String>>`), `merged`/`with_tools`,
  Vertrag in `data/platform.ts`; `cargo check`.

## Für künftige Arbeit (kommt in CLAUDE.md, Abschnitt „Werkzeuge“)

Jedes neue Feature gehört zu einem Werkzeug (oder ausdrücklich zum Kern) und fragt `useTool`; neue
Seiten, Bühnen, Fächer, Abschnitte, Mitschrift-Arten, Sorten der Suche und Handgriffe bekommen
ihren Eintrag in den Tabellen von `shell/tools.ts`.

## Prüfen

`npm run typecheck`, `npx vitest run` (`tools.test.ts`, `text`-Test für `slimAside`), `cargo check`;
Sichtprüfung in der Prüffassung mit einer Kopie des Spielstands (1440 × 900): erster Start alles aus,
einschalten ohne Neustart, alte Adresse auf ausgeschaltetes Werkzeug, Suche, „/“-Arten, Seite aus
LegendKeeper in Vorbereiten (Bild einmal, kein „PROPERTIES“).
