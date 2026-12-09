# Wayfarer

Digitaler Spielleiterschirm für eine Pen-&-Paper-Kampagne (D&D 2024, Welt „Elaris“). Installierte
Desktop-App für macOS und Windows (Tauri 2 + React + TypeScript). Ein Nutzer: der Spielleiter, am
Tisch mit Laptop und zur Vorbereitung.

## Die Idee

Weltwissen, Gruppe, Zeit und das, was tatsächlich am Tisch passiert, hängen zusammen:

- Öffnet man einen **Ort**, sieht man, wer dort eine Rolle spielt, wann die Gruppe dort war und was
  sich seitdem verändert hat.
- Öffnet man eine **Person**, sieht man ihre Haltung zur Gruppe mit Verlauf, ihre Beziehungen,
  offene Abmachungen und wo sie gerade ist.
- Die **Chronik** ist das Rückgrat: Ortswechsel, Notizen, Haltungsänderungen, eingetretene Termine,
  Abmachungen und Veränderungen der Welt. Besuche und „seitdem verändert“ werden daraus abgeleitet.
- Die **Weltzeit** läuft nur, wenn der Spielleiter sie vorstellt; dabei treten Termine ein –
  und die Schritte der **Uhren**: Vorhaben der Welt, die ohne die Gruppe weiterlaufen
  (`domain/clock.ts`). Die Schritte schreibt der Spielleiter, Wayfarer führt Buch. Was
  währenddessen geschah, meldet es nach Gewicht geordnet (`shell/meanwhile.ts`).
- Wayfarers Weltdatenbank ist führend. LegendKeeper wird nur gelesen und verknüpft, nie beschrieben.
  Ziel ist, ohne LegendKeeper auszukommen: Das eigene Wiki (`features/wiki`) hält alle Artikel und
  Karten im Spielstand; übernommen werden sie aus der Exportdatei („.lk“).
- **Geschrieben wird in Wayfarer.** Ein Artikel ist Text (Markdown mit `[[Verweisen]]`, Kästen
  wie `> [!steckbrief]` und `> [!geheim]`), geschrieben in einem Editor mit gesetzter Ansicht
  und Quelltext. Das Ziel dahinter: aus geschriebenem Text eine simulierte Welt machen – der
  Spielleiter schreibt und verbindet, Wayfarer liest daraus, was es wissen muss, statt dass
  Datensätze gepflegt werden.
- Geschichte und Welt schreibt der Spielleiter – nie eine KI und nie Wayfarer. Wayfarer liest,
  was geschrieben ist, rechnet, leitet ab und simuliert nach festen Regeln. Keine mitgelieferten
  Beispielinhalte. In der App steht nur, was der Spielleiter geschrieben, eingetragen, übernommen
  oder ausdrücklich angenommen hat.
- **KI nur als Leser** (Entscheidung des Spielleiters, 11. 11. 2026): Ein Sprachmodell darf die
  Artikel lesen und vorschlagen, was daraus für die Welt folgt (`features/ki`). Es schreibt keine
  Geschichte, ändert nichts von selbst und wird am Tisch nie gebraucht: Jeder Vorschlag nennt
  den Satz, aus dem er stammt, und gilt erst, wenn der Spielleiter ihn annimmt. Zeit, Wetter,
  Reisen und alles Erzeugte rechnen weiter nach festen Regeln, ohne Netz. Der KI-Leser ist
  freiwillig (eigener Claude-Key, Abrechnung nach Textmenge); ohne ihn fehlt Wayfarer nichts.
- **Was erzeugt werden darf:** „Wo andere Spielleiter Zufallstabellen nutzen, nutzen wir
  Wayfarer.“ Alles Prozedurale erzeugt Wayfarer selbst und nach festen, wiederholbaren Regeln:
  Gelände und Hexkarten zwischen zwei Orten (auch ohne vorher angelegte Karte), Wetter,
  Begegnungen und Entdeckungen unterwegs, Beiwerk-NSC. Dabei erkennt es aus der Welt, was für ein
  Gebiet das ist, wie groß es ist und was dort liegt.
- **Was nie erzeugt wird:** alles, was für die Geschichte wichtig ist – Handlung, bedeutende
  Personen und Orte, Geheimnisse, Abmachungen. Das kommt vom Spielleiter.
- Erzeugtes ist als solches erkennbar, lässt sich von Hand übersteuern und bleibt stabil
  (gleicher Ausgangswert → gleiches Ergebnis), damit eine Rückreise dieselbe Welt vorfindet.
- **Nie einschränken, nur Hinweise** (Grundsatz des Spielleiters, 14. 11. 2026: „Wayfarer soll den
  Spielleiter nie einschränken – gerade in der Kreativität. Es soll Hinweise geben, aber nie
  einschränken.“): Arten, Einordnungen und Vorlagen helfen beim Finden und Vorschlagen, filtern
  aber nie etwas weg; am Tisch bleibt immer ein freier Weg (freie Zeile, eigener Wert, trotzdem
  tun).
- **Geschichte zuerst** (Grundsatz des Spielleiters, 14. 11. 2026: „Man sollte nicht vorher
  Worldbuilden müssen, um eine gute Geschichte zu schreiben, eher aus der Geschichte Worldbuilden
  können, so wie man es braucht, und dann später finishen. Es sollte quasi alles von der
  Geschichte ausgehen.“): Die Welt wächst aus der Geschichte. Wo der Spielleiter einen Eintrag
  wählt oder einen Namen schreibt, den es noch nicht gibt, legt er ihn an Ort und Stelle als
  **Platzhalter** an – Name, Art, höchstens ein Satz –, ohne die Seite zu verlassen; fertig
  geschrieben wird später („Noch zu schreiben“). Kein Feld setzt voraus, dass die Welt schon
  steht.
- Leitbild (ausführlich in `docs/FUNKTIONSUMFANG.md`): ein starkes Werkzeug für die Spielleitung,
  das die Welt simuliert, durch die die Gruppe läuft (Zeit, Wetter, Reisen), möglichst viel selbst
  erkennt und ableitet statt abzufragen, und beim Leiten nicht stört.
- Geleitet wird an einem MacBook Air 13" (etwa 1440×900), vorbereitet an einem Windows-PC.
- **Das Repository ist privat** (seit 12. 11. 2026, vorher öffentlich). Namen aus der Kampagne
  dürfen in Beispielen und Unterlagen stehen. Trotzdem nie einen Spielstand, ein Backup oder
  Schlüssel einchecken – auch nicht als Testmaterial: Der Spielstand gehört in den
  Kampagnenordner, und was einmal im Verlauf steht, bleibt dort. Tests nutzen weiter erfundene
  Welten. Die Prüfungen bei GitHub kosten jetzt Freiminuten (Windows doppelt, macOS zehnfach).

Dies ist ein Neubau. Die alte Version (v157) ist nur Ideenquelle; Code, Aufbau und Oberfläche werden
nicht übernommen.

## Aufbau

- Erzeugtes (Hexkarten, Namen, später Wetter) rechnet mit `domain/random.ts` (`rngOf`,
  `seedOf`), nie mit `Math.random`; Hexfelder mit `domain/hex.ts`, Gelände und Reisetage mit
  `domain/terrain.ts`.
- `src/domain/` – reine Fachlogik ohne React: Kalender-Engine (`time/calendar.ts`), Elaris-Kalender
  als Daten (`time/elaris.ts`), Datenmodell (`schema.ts`, zod), Beziehungsarten und Haltungsskala
  (`relations.ts`), abgeleitete Sichten (`derive.ts`). Mit Tests.
- `src/data/` – Ablage und Spielstand: `store.ts` (Kampagnenordner als Schnittstelle), `db.ts`
  (geladener Spielstand, Speichern, Änderungen von außen), `actions.ts` (Befehle über mehrere
  Dokumente: Zeit vorstellen, Ort wechseln, Haltung setzen, festhalten …), `hooks.ts` (React),
  `platform.ts` (Brücke zur Tauri-Seite), `seed.ts` (Elaris-Grundstand). Die erfundene Beispielwelt liegt nur noch als Testmaterial in
  `data/__fixtures__/demoWorld.ts` und darf in der App nicht auftauchen.
- `src/ui/` – Designsystem: `tokens.css`, `base.css`, `ui.css`, Bausteine in `components.tsx`,
  `entity.tsx`, `chronicle.tsx`, `moon.tsx`, `sheet.tsx`, `create.tsx`, `mention.tsx`, `names.tsx`.
  Alles über `import { … } from '../../ui'`.
- `src/shell/` – Gerüst: Navigation, Kopf (`AppBar`), Dialoge. `commands.ts` enthält die Handgriffe, die
  jede Seite auslösen kann (`openQuickLog`, `openAttitude`, `openMoveParty`, `openSearch`,
  `openTimeDialog`). Die Suche (`search.ts`, `searchWorld`) findet alles, was der Spielleiter
  angelegt hat – eine neue Sammlung, die man finden soll, dort eintragen. Soll ein Treffer auf
  einer Seite ohne eigene Adresse etwas öffnen (Karte des Fadenbretts, Uhr, Tag), geht das über
  `focus.ts` (`focusOn`, `useFocus`). Ab drei Zeichen (`TEXT_FROM`) liest die Suche auch im Text –
  nach allen Namenstreffern, je Quelle höchstens sechs, zusammen höchstens zwanzig (`textHits`):
  Einträge der Chronik (nur ihr Text; Sprung über `focusOn({ type: 'entry' })`, der Eintrag
  öffnet sich), Notizen und Geheimnis der Einträge, der Text der Artikel (ein Artikel eines
  Eintrags führt zu dessen Seite) und Sessions (Mitschrift, Notizen aus der Datei, Rückblick;
  `focusOn({ type: 'session' })`). Jeder Treffer zeigt einen Ausschnitt (`snippetAround`, die
  Stelle im Original sucht `locate`); was nur die Spielleitung kennt (Geheimnis, geheimer
  Eintrag, Kasten `> [!geheim]` – `inSecretBox` –, verborgener Artikel oder Seite), trägt
  „geheim“. Was schon über seinen Namen dasteht, steht nicht noch einmal da. Gefaltet wird je
  Sammlung einmal und an ihr gemerkt (`foldedOf`, WeakMap) – eine neue Textquelle dort eintragen.
  **Nachsehen bleibt, wo man ist** (Vision 5.3): Wohin ein Treffer außerhalb der Welt führt, sagt
  `searchOpens` (`shell/searchOpen.ts`) – Einträge ins Seitenblatt, Geschichten zum Lesen ebenfalls
  (`storySheetKey`, gelesen über `storyReading`), Artikel ohne Eintrag als Fenster
  (`openArticlePeek`, Gastgeber `ArticlePeekHost`); „Neu“ aus der Suche bleibt auf der Seite
  (`openNew({ stay })`, `NewDialogHost` hängt am Gerüst). Spieltisch, Kurzblick, Fadenbrett und
  der Ortsname im Kopf öffnen `openSheet(id, { full })` statt die Seite zu wechseln.
- **Weiterarbeiten nach dem Neustart** (`shell/resume.ts`): Die zuletzt offene Adresse steht nur
  in der Konfiguration der App auf diesem Rechner (`lastRoute` neben `campaignDir`,
  `routeMemory`), nie im Spielstand; der Spieltisch bietet sie nach dem Start als ruhige Zeile an
  (`resumeLine`), bis man woanders hingeht. „Weiterarbeiten“ (`recentWork`) kennt auch das offene
  Abend-Blatt und Handouts – angeheftet werden die nicht (`materialChoices`).
- **Vorbereiten (schlank)** (Entscheidung des Spielleiters, 7. 12. 2026: „Leiten bleibt das
  Wayfarer, wie es gerade ist. Vorbereiten wird die ganz schlanke Version.“ – vorher in
  LegendKeeper: „Ich brauchte Text und ein Bild maximal.“; Bauplan `docs/VORBEREITEN-SCHLANK.md`).
  Oben der große Umschalter **„Vorbereiten | Leiten“** (`shell/FaceToggle`, Gesicht der App in
  `shell/face.ts`: `useFace`, `setFace` – gibt vorher offene Editoren und Felder ab; gemerkt je
  Rechner in der Konfiguration `face`, nie im Spielstand; Vorgabe Leiten). `App.tsx` wählt die
  Hülle: **Leiten** = `AppShell`, unverändert; **Vorbereiten** = `features/vorbereiten/PrepShell`:
  links der Baum der Seiten (`vorbereiten/PrepTree`, Wunsch 8. 12.: „Die Ordnerstruktur links ist
  ganz wichtig“ – wie LegendKeeper, jede Seite kann Unterseiten haben, keine Sorte „Ordner“):
  neue Seite an Ort und Stelle („+“ an der Zeile, Rechtsklick „darin“/„daneben“, oben „+ Neue
  Seite“ – eine Zeile zum Tippen, kein Dialog; `createArticleAt`, Titel eines Eintrags verbindet
  über `createArticleOfKind`), umbenennen per Doppelklick oder F2 (`renameArticle`, Verweise ziehen
  mit), ziehen davor/danach/hinein (`placeArticle` mit Rückgängig; Reihenfolge ist `article.order`,
  Schlüssel aus `keyBetween`/`placePlan` in `wiki/treeOrder.ts`, nie in den eigenen Unterbaum),
  Tastatur nur im Baum (Pfeile, Eingabe, F2, Entf oder am Mac die Löschtaste → Papierkorb mit
  Rückgängig; die Unterseiten treten an die Stelle der gelöschten, `deleteArticle`). Escape beim
  Tippen verwirft immer; Umbenennen hat Rückgängig. Hier steht **jede** Seite im Baum, auch die
  Räume eines Ortes (Vorbereiten zeigt sie sonst nirgends). Beim Filtern wird nicht gezogen und
  nicht umbenannt. Beim Ziehen rollt die Liste am Rand (`rollStep`). Gerechnet in
  `vorbereiten/tree.ts` (`visibleRows`, `dropPlacement`, `treeKeyAction`, `filteredNodes` – der
  Filter behält den Weg zu den Treffern); aufgeklappt bleibt bis zum Neustart, nie im Spielstand.
  **Vorlagen sind Seiten** (Wunsch 9. 12. 2026: „Die Wiki soll im Endeffekt Legendkeeper komplett
  nachbauen“): `article.template`, unten im Baum ein zugeklappter Bereich „Vorlagen“ (Baum
  `templateTree`, `wiki/templates.ts`) – öffnen, schreiben, umbenennen, Unterseiten, ziehen,
  Papierkorb wie jede Seite, „+“ legt eine Vorlage an (`createTemplateAt`). Ziehen nie zwischen
  Vorlagen und Seiten (`placePlan`, `dropPlacement`; Platz über `treeParentOf`). Eine neue Seite
  („+“, Rechtsklick, „Neue Seite“) fragt erst „Leere Seite“ oder Vorlage (`TemplatePick`,
  `templateChoices`, zuletzt benutzte vorn, nur im Arbeitsspeicher) und bekommt deren Textseiten
  und Symbol (`createArticleAt(…, { from })`, `copiedPages`; Karten, Titelbild, Eintrag der
  Vorlage und `template` nie). „Als Vorlage merken“ (Rechtsklick) kopiert eine Seite als Vorlage:
  Steckbrief-Felder bleiben, ihre Werte leer, Bilder darin fallen weg – auf jeder Textseite
  (`withBlankFacts`), der Text bleibt zum Kürzen. Eine Vorlage macht den Titel einer Seite nie
  mehrdeutig (`linkIndex`: Verweise führen zur Seite, die Vorlage braucht die Kennung). Eine
  Vorlage wird nie ein Eintrag (kein `linkTwins`, nie in Welt, Suche, „Noch zu schreiben“); der
  Filter oben findet sie (`useTemplateHits`). Die „Vorlagen durch Merken“ für Leiten
  (`campaign.pageTemplates`) bleiben davon getrennt.
  **Der Baum gehört Wayfarer:** Eine erneute Übernahme aus LegendKeeper lässt Platz und
  Reihenfolge schon übernommener Seiten stehen (`planLkImport`), nur neue kommen an ihre Stelle),
  rechts die Seite (`PrepPage`: `ArticlePage slim` – Pfad,
  Titel, Text im vorhandenen Editor, Steckbrief nur als kleiner Kasten, das eine Bild
  `PrepImage`). Nichts sonst: keine Leiste, kein Kopf mit Zeit/Ort/Session, keine Fenster des
  Spieltischs (`PrepRequests` lässt nur die Suche nach Seiten zu), Kürzel nur Strg+K und Strg+E.
  Das Bild ist das des Eintrags, sonst das Titelbild des Artikels (`pageImage`, `setPageImage` in
  `vorbereiten/model.ts`); ein Verweis auf einen Eintrag ohne Artikel öffnet dessen leere Seite
  (`/welt/<id>`, `prepTarget`, `prepLinkTarget`), das erste Wort legt den Artikel an
  (`startEntityPage`). Vorbereiten fragt nie nach Kategorien – Einträge entstehen still über
  `linkTwins` und den Steckbrief. Der frühere Umschalter „Vorbereiten | Spielen“ steht nur noch
  lokal auf Hexkarten und Dungeons (`workView.ts` bleibt ihre Vorgabe). In der Stufe `slim`
  stehen Seiten-Reiter nur, wenn ein Artikel mehrere Seiten hat (Inhalt, etwa eine Karte) – nie
  „+ Seite“ oder „Noch nicht übernommen“. Die Zeichen unten links wechseln nur nach Leiten, wenn
  ein Klick zu den Einstellungen führt (`toSettings` an `SyncSign`/`TestModeSign`); der Baum
  bricht lange Namen um und holt die offene Seite ganz ins Bild. Der übernommene Seitenteil aus
  LegendKeeper zeigt dort sein Bild nicht noch einmal, wenn `PrepImage` eines hat, und nie die
  Überschrift „Properties“ (`slimAside` in `wiki/text.ts`, nur Anzeige).
- **Werkzeuge** (Entscheidung des Spielleiters, 7. 12. 2026: „das Ein- und Ausschalten von
  Werkzeugen find ich mega“ – „Beim ersten Start darf ruhig alles aus sein und ich schalte ein,
  was ich brauche. Ganz modular.“; Bauplan `docs/WERKZEUGE.md`). **Kern**, immer an: Spieltisch
  mit Ort, Wegen und Ortswechsel, Mitschrift/Festhalten/Chronik, Kalender, Termine, Zeit und
  Rasten, Gefährten am Tisch, Welt (Seiten, Einträge, Suche), Einstellungen, Abgleich. Alles
  andere ist ein **Werkzeug**, geschaltet in Einstellungen → „Werkzeuge“
  (`einstellungen/ToolsSection`, Schalter `role="switch"`). Die ganze Rechnung steht in
  `shell/tools.ts` (`TOOLS`, `withTool` – nur Kampf nimmt das Bestiarium mit –, je Fundort eine
  Tabelle: `TOOL_OF_PATH`/`visibleAreas` für Leiste und Reiter, `TOOL_OF_STAGE`, `TOOL_OF_FOLD`,
  `TOOL_OF_AGENDA`, `TOOL_OF_SCENE`, `TOOL_OF_MAIN`/`SIDE`/`ADD` mit `planWithTools`,
  `TOOL_OF_QUICK`, `TOOL_OF_SORT`/`hitsWithTools`, `TOOL_OF_GRIP`/`gripAllowed`,
  `TOOL_OF_SETTINGS`, `toolOfRequest` – Fenster eines ausgeschalteten Werkzeugs öffnen sich nie,
  `commands.ts`; kommt doch ein Aufruf an, sagt ein Satz es mit „Werkzeug einschalten“).
  Listen mit Adressen („Weiterarbeiten“ `recentWork`, die Mappe `materialChoices`/`materialOf`/
  `pinnedIn`) filtern über `pathAllowed`; Knöpfe und Felder, die zu einem Werkzeug gehören, auch
  in Fenstern (Bearbeiten, Termin), fragen `useTool` – nie ein Knopf, der still nichts tut. Gemerkt je Rechner in der Konfiguration (`tools`, neben `face`, `railWide`; eine
  Arbeitsweise, nie im Spielstand, kein Abgleich); ohne Eintrag ist alles aus, dann steht am
  Spieltisch leise „Werkzeuge einschalten“. Ausgeschaltet heißt **nirgends** in der Oberfläche –
  Daten und Rechnungen bleiben (Wege, Zeit, Lichter, Wetter für den Zustand der Wege, Uhren treten
  weiter ein). Eine Adresse auf ein ausgeschaltetes Werkzeug zeigt `ToolOff` („Werkzeug
  einschalten“, `toolPage`), eine laufende Reise ebenso; Bausteine eines Werkzeugs sind mit
  `gated(werkzeug, Baustein)` (`shell/ToolOff.tsx`) umhüllt. **Für künftige Arbeit:** Jedes neue
  Feature gehört zu einem Werkzeug (oder ausdrücklich zum Kern) und fragt `useTool`; neue
  Seiten, Bühnen, Fächer, Abschnitte, Mitschrift-Arten, Sorten der Suche, Handgriffe und
  Abschnitte der Einstellungen bekommen ihren Eintrag in den Tabellen von `shell/tools.ts` (der
  Typ erzwingt es, `tools.test.ts` prüft Adressen und Handgriffe).
- **Navigation** (`features/registry.ts`) folgt den **drei Kernen** (Konzeptbesprechung 16. 11.,
  `docs/KONZEPT-BESPRECHUNG-16-11.md`): oben Spieltisch (Leiten), Fadenbrett (Storyboarding), Welt
  (Worldbuilding); abgesetzt darunter, was sie füttert: Gefährten, Zeit, Bestiarium. Verwandte
  Seiten stehen als Reiter unter einem Eintrag (`shell/AreaTabs`), die Adressen bleiben:
  „Spieltisch“ = Spieltisch, Abend vorbereiten, Chronik, Noch offen, Handouts; „Fadenbrett“ =
  Fadenbrett und Wegenetze; „Welt“ = Welt, Weltkarte (`atlas`), Hexkarten (`erkundung`) – der
  Zeichen-Editor „Karten“ (`karten`) ist vorerst verworfen (17. 11. 2026: „nur noch Hexkarten“;
  Adresse und Daten bleiben, kein Eintrag in der Navigation); „Gefährten“ = Gefährten, Beute-Buch, Fortschritt, Bastion, Spielerbuch; „Zeit“ =
  Kalender, Zeitleiste, Weltgeschehen, Nachtragen (dazu ohne Reiter „Welt an einem Tag“,
  `/damals`); „Bestiarium“ = Wesen, Begegnungen, Bestände; „Dungeons“ steht vorerst als eigener Eintrag
  ohne Reiter (18. 11. 2026), bis die Verbindungen gezogen sind. „Welt“ ist Weltdatenbank und Wiki in einem:
  `features/welt` zeigt die Seite (eine Übersicht mit „Nach Art“, „Ordner“, „Netz“ und „Noch zu
  schreiben“, eine Suche auch im Text), `features/wiki` liefert die Bausteine (`ArticleTree`, `ArticlePage`,
  `WikiStart`). Ein Ding hat eine Seite: `/wiki/<id>` führt zur Seite des Eintrags, wenn der
  Artikel einem gehört – dort steht er als Text auf derselben Seite. Vor einem neuen Eintrag in der
  Navigation prüfen, ob er als Reiter oder als Teil der Welt passt (Entscheidung des
  Spielleiters, 12. 11. 2026: „vieles ist drin, dadurch ist einiges unübersichtlich geworden“).
- `src/features/<bereich>/` – je ein Arbeitsbereich: `tisch`, `welt`, `chronik`, `kalender`,
  `gruppe`, `beute` (das Beute-Buch; die Rechnung steht in `domain/loot.ts`), `erkundung` (Hexkarten), `wiki` (eigene Artikel schreiben und lesen, Editor unter `wiki/editor`, Übernahme des
  LegendKeeper-Exports),
  `wetter` (Anzeige; die Rechnung steht in `domain/weather.ts` und `domain/weatherZone.ts`),
  `unterreich` (unter der Erde zeigt das Feld des Wetters Licht, Sicht und Umgebung; die
  Rechnung steht in `domain/underground.ts`),
  `wege` (Wege zwischen Orten anlegen und gehen – das Wegenetz, Pointcrawl; die Rechnung steht
  in `domain/ways.ts`),
  `karten` (Karten zeichnen und ansehen: Zeichenfläche `MapEditor`, Formen `shapes.ts`,
  Zeichner `draw.ts`; was
  eine Stelle oder Linie bedeutet, steht in `domain/mapDraw.ts`),
  `atlas` (der Planet: Weltkarte, Kugel, Lage der Orte, Landmassen aus Kartenbildern; die
  Rechnung auf der Kugel steht in `domain/geo.ts`, das Lesen von Bildern in `atlas/trace.ts`),
  `ki` (der KI-Leser: Auftrag, Antwort prüfen, Vorschläge am Artikel),
  `bestiarium` (Wesen bauen, als Text übernehmen, finden, am Tisch würfeln; die Rechnung steht
  in `domain/creature.ts`, das Lesen von Text in `bestiarium/parse.ts`),
  `wegenetz` (Strecken und Gegenden vorbereiten: Punkte auf einem Blatt, Wege dazwischen, was
  dort wartet – im Gespräch „Point Crawl“, in der App nie so genannt; die Rechnung steht in
  `domain/net.ts`),
  `faeden` (das Fadenbrett: eine Pinnwand aus Geschichten, losen Fäden und den Namen, an denen
  sie hängen; die Rechnung steht in `domain/story.ts`),
  `abend` (einen Abend vorbereiten; die Rechnung steht in `domain/prep.ts` und
  `domain/prepOffers.ts`),
  `nachtragen` (alte Sessions aus Notizdateien: lesen, trennen, in die Weltzeit legen,
  übernehmen),
  `laden` (Läden und Handelsplätze: Handel am Tisch, Abschnitt „Laden“ auf Seiten, Vorlagen
  für Ladenarten; die Rechnung steht in `domain/shop.ts`, `domain/market.ts` und
  `domain/shopTemplate.ts`, das Lesen von Preislisten in `domain/priceList.ts`),
  `fortbewegung` (Reittiere, Fahrzeuge, Schiffe: Kasten auf der Gefährten-Seite, Umschalter
  `TravelBy`, Überfahrten am Spieltisch; die Rechnung steht in `domain/mounts.ts` und
  `domain/crossing.ts`),
  `abgleich` (der eingebaute Abgleich mit einer privaten Ablage bei GitHub: Ablauf `engine.ts`,
  Bote `port.ts`, Zustand `state.ts`, Worte `model.ts`, Oberfläche in Einstellungen, Leiste und
  Startbildschirm; die Rechnung steht in `domain/sync.ts` und `domain/syncMerge.ts`),
  `dungeons` (Dungeons auf dem Raster bauen: Zeichenfläche `DungeonCanvas`, Zeichner `draw.ts`,
  Zustand `editor.ts`, rechts `Inspector.tsx`; die Rechnung steht in `domain/dungeon.ts`),
  `kampf` (der Kampf am Spieltisch, Reiter „Kampf“ der Bühne; die Rechnung steht in
  `domain/fight.ts`, `domain/fightTurn.ts`, `domain/damage.ts`, `domain/fightLinks.ts`),
  `einstellungen`, `import`, `legendkeeper`. `index.tsx` exportiert die Seite als default.
- `src-tauri/` – Rust-Seite: Dateizugriff auf den Kampagnenordner, Dateiüberwachung,
  LegendKeeper-Abruf, Anfragen an Claude (`ai.rs`), Abgleich (`sync/`), Schlüsselbund (`keys.rs`), Bilder (`media/` im Kampagnenordner, Schema `wfmedia`). Die Befehle stehen als Vertrag in `src/data/platform.ts`.

## Daten

- Eine Kampagne ist ein Ordner mit JSON-Dateien: `campaign.json`, `state.json` und je Dokument eine
  Datei unter `entities/`, `relations/`, `chronicle/`, `events/`, `sessions/`, `timers/` sowie
  (seit der zweiten Welle) `maps/`, `paths/`, `journeys/`, `mounts/`, `climates/`, `weather/`,
  `areas/`, `tables/`, `rests/`, `articles/`, `atlas/`, `clocks/`, `threads/`, `stories/`, `creatures/`, `encounters/`, `stocks/`, `runs/`, `nets/`, `preps/`, `loot/`, `tracks/`, `handouts/`, `bastions/`, `guesses/`, `shops/`, `assortments/`, `versions/`, `dungeons/`. Die Liste der Sammlungen steht einzig in `COLLECTION_SCHEMAS`
  (`src/domain/schema.ts`); leere Sammlungen liefert `emptyCollections()`. Eine neue Sammlung
  gehört außerdem in `LATER_COLLECTIONS` (ältere Sicherungen kennen sie nicht) und bekommt eine
  Bezeichnung in `einstellungen/backup.ts` und `einstellungen/model.ts`.
- **Abgleich über eine Datei im Cloud-Ordner** (der empfohlene Weg seit 30. 11. 2026 – Rückmeldung
  des Spielleiters: der Kampagnenordner direkt in Google Drive war mit rund 2200 kleinen Dateien
  „soooo langsam“; Plan `docs/ABGLEICH-EINE-DATEI.md`, Anleitung `docs/ANLEITUNG-GOOGLE-DRIVE.md`).
  Die Kampagne liegt **lokal** auf jedem Rechner; im Cloud-Ordner (etwa „Meine
  Ablage/Wayfarer-Cloud“) liegt sie als **eine** gepackte Datei `<Kampagne>.wayfarer`, daneben
  `<Kampagne>.rechner/` (Zeichen der Rechner) und `<Kampagne>.bilder/` (Bilder, nur Fehlendes wird
  kopiert, nie überschrieben: `cloud_media_mirror`). Das Netz macht der Cloud-Dienst; Wayfarer
  liest und schreibt nur Dateien. Nie umgehen:
  - **Kein zweites Abgleichwerk:** Die Datei ist ein zweiter Bote hinter denselben Befehlen wie
    GitHub (`SyncLink.kind: 'datei'`, `file`, `fileId`, `machine`; `isFileLink`). Plan,
    Zusammenführen, Widersprüche, `takeRemote`, `useHoldDraft`, Beiseitelegen, Wiederaufnahme und
    alles unter „Abgleich“ gelten unverändert. Eine Kampagne hat genau eine Verbindung; wer den
    Cloud-Ordner einrichtet, löst eine GitHub-Verbindung (`GITHUB_REPLACED`).
  - **Rechnung** in `domain/cloudFile.ts`: Kopf (`readPackageHead`), Namen (`packageName` – bei
    Doppel „-2“, nie „ (2)“), Kennung des Stands (`standOf` = `stand_of` in Rust), Urteil
    (`packageVerdict`), Kette (`chainVerdict`, `lineageAfter`, `descendsFrom`), zweite Fassungen
    (`copiesOf`, `copyAction`), Wahl im Ordner (`packageChoices`, `suggestedCloudDir`), alle Worte.
    Packen, Lesen mit Zeitgrenze, Schreiben über Zwischendatei + Umbenennen, `push` mit Schutz
    gegen gleichzeitiges Schreiben, Basis (`.abgleich/basis.wayfarer`) und eigene Kette in
    `src-tauri/src/sync/cloudfile.rs`.
  - **Nie still zurückdrehen:** Baut der Stand in der Datei nicht auf dem eigenen letzten auf,
    gilt der letzte gemeinsame aus der eigenen Kette als Basis (`follow_chain`); ohne Kette und
    ohne Abstammung vom Gesehenen (`descends_from`) gibt es keinen gemeinsamen Stand mehr – dann
    der erste Abgleich (`FirstSyncDialog`), nie gemischt. Neuere Datenversion in der Datei: nichts
    holen, nichts schreiben (`needs: version`). Fehlt der Cloud-Ordner, ist das „offline“, nie
    „geleert“.
  - **Takt:** 25 s nach der letzten Änderung, alle 45 s und beim Fokus erst nur Größe und
    Änderungszeit (`cloud_peek`, `FILE_TIMING`), beim Schließen der vorhandene Weg (`beforeClose`).
  - **Zweite Fassung** des Cloud-Dienstes („Elaris (1).wayfarer“): nie von selbst gelesen, nur
    gemeldet (`view.copy`, leise Zeile am Zeichen, Einstellungen `CopyNotice`). „Einarbeiten“ =
    `engine.settleCopy(copy, true)`: erst ein Lauf (danach nichts offen: kein Entwurf, nichts
    fällig, kein Widerspruch), dann führt `mergeCopy` die Kopie hier herein – Plan mit ihr als
    „dort“, Basis aus `cloud_copy_scan` (Datei, Basis oder eigene Kette); was sich widerspricht:
    hier gilt, ihre Fassung liegt beiseite. Dann liegt die Kopie unter „Verworfene Kopien“ und ein
    gewöhnlicher Lauf schreibt auf die Datei. **Die Datei wird nie durch eine Kopie ersetzt.** Was
    eingearbeitet ist (die Kopie, bei `follow_chain`/Diverged die eigenen Stände), merkt
    `cloud_note_merged` / `note_merged`; der nächste Stand nennt es in `lineage`
    (`lineage_after(…, merged)` = `lineageAfter`). Ohne bekannten gemeinsamen Stand wird nichts
    eingearbeitet (`COPY_NO_BASE_TEXT`); ohne Neues (`copyAction` = `nothing`) nur beiseite.
    „Verwerfen“ = `cloud_discard_copy`. Gelöscht wird nie. Ein älterer Stand derselben Reihe in
    der Datei wird abgewartet (`reihe.json`, `Look::Behind`), nie als fremd vergessen. Worte für
    „dort“ beim Boten Datei: `thereWords(true)` – nie „Ablage“.
  - **Zeichen der Rechner** (`MachineMarker`, `rechner-<kennung>.json`, Herzschlag,
    `openingVerdict`, `holdIfNewer`) liegen bei einer Verbindung über die Datei neben ihr
    (`marksOfFolder` in `App.tsx`, `openCampaign` – dort mit Zeitgrenze `LOOK_LIMIT_MS`, nie ein
    Hängen beim Öffnen –, beim Ordnerwechsel); ohne sie oben im
    Kampagnenordner. Das Zeichen ist nie Spielstand (`isMachineFile`, nie in `isSyncedPath`,
    Sicherung, Testmodus oder `copy_campaign`); „nicht mehr offen“ erst nach dem Speichern
    (`closingWithMark`). Ein anderer offener Rechner ist nur eine Frage („Trotzdem öffnen“) und ein
    ruhiges Zeichen (`shell/MachineSign`), nie ein Verbot. Bei jedem Schema-Wechsel weiter:
    `DATA_VERSION` erhöhen.
  - **Oberfläche:** Einrichten in Einstellungen → Sichern und Abgleich (Wahl „Über einen
    Cloud-Ordner“ / „Über eine Ablage bei GitHub“; `FileSetup`: Ordner aus `cloud_guess`, neu
    angelegt nur unter Vorhandenem über `cloud_folder`, neue Datei oder die des anderen Rechners,
    dann `compareFirst`/`firstSync`). Zweiter Rechner: Startbildschirm → „Kampagne aus Cloud-Ordner
    holen“ (`FileFetchPanel` über `fetchIntoEmptyFolder`; nie in einen Ordner in der Cloud,
    `localTargetProblem`). Worte nur aus `features/abgleich/model.ts` (`fileNeedsInfo`,
    `copyNotice`, `statusLine`) und `domain/cloudFile.ts`; sichtbar nie „Ablage bei GitHub“,
    „Token“, „Commit“, Dateipfade (außer dem Ordnerort).
  - **Kampagnenordner direkt in einer Cloud** (der Weg vom 29. 11., `docs/CLOUD-ORDNER.md`) bleibt
    erlaubt, aber nur mit Hinweis: ruhiges Zeichen „Liegt in Google Drive“ (`shell/CloudHomeSign`)
    und in den Einstellungen „Auf die Festplatte holen?“ mit „Umziehen …“ (`CloudHome`,
    wegklickbar `SUGGESTION.cloudHome`). Dort startet `App.tsx` keinen Abgleich (`syncRests`,
    `cloudRestText`), der Startbildschirm holt nie hinein (`fetchBlockedText`). Umziehen:
    `einstellungen/MoveCampaign` (`copy_campaign`, der alte Ordner bleibt, `OLD_FOLDER_STAYS`,
    danach `AFTER_MOVE_SETUP`). Nachblick (`watch.rs`) und Konfliktkopien einzelner Dateien
    (`domain/conflictCopy.ts`, `shell/CopySign`, `CopiesSection`, „Verworfene Kopien“) gelten dort
    weiter; Wayfarer selbst legt nie eine Kopie an. Testmodus: siehe „Testmodus“.
- **Abgleich** (über GitHub der ältere Weg, über eine Datei der empfohlene – siehe oben; ruht in einem
  Cloud-Ordner: Mac und Windows teilen sich den
  Spielstand über eine eigene private Ablage bei GitHub – nie das Code-Repository; Entwurf
  `docs/abgleich/abgleich-entwurf-fertig.md`). TypeScript entscheidet, Rust trägt: Plan und
  Zusammenführen stehen rein in `domain/sync.ts` (`planSync`, `isSyncedPath`, `blobSha`) und
  `domain/syncMerge.ts` (`mergeFile`, `STATE_RULES`, `CAMPAIGN_RULES`, `checkIncoming`,
  `fillStripped`), der Ablauf in `features/abgleich/engine.ts` (Bote `port.ts`, Stand `state.ts`,
  Attrappe `fake.ts`), Netz/Schlüsselbund/`.abgleich/` in `src-tauri/src/sync/` und
  `keys.rs`; Vertrag in `data/platform.ts`, Vorlagen beider Seiten in `src-tauri/src/sync/contract/`.
  Nie umgehen:
  - Abgeglichen wird nur nach Muster (`isSyncedPath` = `is_synced_path`); `.abgleich/`, `media/`
    und der Zugangsschlüssel nie.
  - Eine Kampagne öffnet man nur über `openCampaign` – es bringt einen unterbrochenen Abgleich zu
    Ende (`sync_recover`, die einzige Stelle, an der Rust Dateien des Spielstands schreibt).
  - Übernommenes nur über `db.takeRemote` (alles oder nichts); nie Dateien am Programm vorbei in den
    Ordner legen. Angewendet wird nur ohne offenen Entwurf: Ein Feld, Formular, Editor oder Dialog,
    das Eingaben hält, meldet sich über `useHoldDraft`/`holdDraft` (`ui/drafts.ts`) an.
  - Wer den ganzen Stand austauscht (Sicherung, alte Version, Neu beginnen), ruft vorher
    `syncBeforeRestore()`; ohne gemeinsamen Stand wird nie still gelöscht oder gemischt. Was
    `.abgleich/stand.json` von außerhalb eines Laufs ändert, tut es über `engine.hold` – nie
    neben einem laufenden Abgleich.
  - Von selbst (Takt, Speichern, Fokus) fragt der Ablauf GitHub nie vor Ablauf einer Wartezeit
    (kein Netz, Pause) und nach 401/403/404 gar nicht mehr – erst auf ausdrücklichen Wunsch.
  - **Wer das Schema ändert, erhöht `DATA_VERSION` und setzt `DATA_SHAPE`** (der Test erzwingt es);
    ein älteres Programm holt dann weiter, lädt aber erst nach dem Aktualisieren hoch. Ein neues
    Feld in `state.json`/`campaign.json`: Regel in `STATE_RULES`/`CAMPAIGN_RULES` prüfen.
  - Hochladen schaltet nur ohne `force` um; weicht eine Datei vom Plan ab, geht nichts hoch.
  - Ein Widerspruch hält nur seinen Eintrag an; am Tisch nie ein Dialog, nur das Zeichen.
  - Sichtbar nie „Repository“ (außer in der Anleitung), „Token“, „Commit“, Dateipfade.
  - Prüfen nur gegen die Attrappe bzw. den Gegenpart (`sync/testserver.rs`); die Probe gegen
    GitHub (`cargo test probe -- --ignored`) nur von Hand mit einer Wegwerf-Ablage.
  - **Oberfläche:** Worte und Zustände nur aus `features/abgleich/model.ts` (Zeichen `signOf`,
    Störungen `needsInfo`, Karten `conflictCards` mit `FIELD_LABELS`, Frage `firstSyncText`,
    Schlüsselprüfung `probeOutcome`) – Komponenten rechnen nicht. Einstellungen → Abgleich
    (`SyncSection`, Einrichten `Setup`, `AsideList`, Frage bei Kopie), Zeichen unter „Gespeichert“
    und ruhige Zeile (`SyncSign.tsx`, vier Zustände, nie rot), Dialoge `ConflictDialog` (öffnet
    nur über `openDecide` nach frischem Lauf) und `FirstSyncDialog`, Startbildschirm
    (`FetchPanel`, „Fortsetzen“). Nichts davon öffnet sich von selbst. Den laufenden Ablauf gibt
    `activeSync()`, die Umgebung `syncEnv()`. Eine neue Art „braucht dich“ bekommt Titel, Satz
    und Handgriff in `needsInfo`.
- **Testmodus** (Wunsch des Spielleiters, 18. 11. 2026: „ein kleiner Schalter … wo man machen kann,
  was man will, und alles wird gelöscht, wenn man ihn ausmacht“ – in der echten Welt, mit allen
  Artikeln; darf später wieder entfallen): Einstellungen → Sichern und Abgleich → „Testmodus“
  (`einstellungen/TestModeSection`). Einschalten legt den ganzen Stand beiseite
  (`startTestMode`, `data/testMode.ts`; Rechnung in `domain/testMode.ts`: `snapshotFiles`,
  `joinSnapshot`) – als `testmodus.json` und `testmodus-0001.json` … oben im Kampagnenordner,
  Namen, die bewusst nicht auf `isSyncedPath` passen. Ausschalten setzt ihn über `db.replaceAll`
  wieder ein (`endTestMode`; mit `keep` bleibt, was entstand) – erst wenn er auf der Platte steht,
  verschwindet das Zeichen; danach ist jede Datei wie vorher. Ob er läuft, sagt das Zeichen im
  Ordner (`detectTestMode` beim Öffnen, `useTestMode`), nie ein Feld im Spielstand. **Solange er
  läuft, startet `App.tsx` den Abgleich nicht** – über GitHub erreicht nichts davon den anderen
  Rechner. **In einem Cloud-Ordner gilt das nicht:** Die Cloud trägt Testwelt, Zeichen und
  beiseitegelegten Stand hinüber, dort läuft der Testmodus dann auch, und Ausschalten auf einem
  Rechner gilt für beide. Verhindern lässt es sich nicht; die Einstellungen sagen es
  (`testModeReachText` in `einstellungen/model.ts`), nie „ruht“ in einem Cloud-Ordner. Das
  Zeichen steht immer in der Leiste (`shell/TestModeSign`). Kein Schema, keine neue Sammlung.
- Weltzeit = ganze Minuten seit Beginn des absoluten Jahres 1 (bei Elaris: kosmisches Jahr, JF).
  Der Kalender ist Daten (`CalendarDef`), nie fest im Code.
- Änderungen laufen über `db.put / patch / remove / setState` oder die Befehle in `actions.ts`.
  Was mehrere Dokumente betrifft (Zeit, Ort, Haltung), gehört in `actions.ts`, nicht in die Oberfläche.
- Ungültige oder fremde Dateien werden nie überschrieben, nur gemeldet (`db.problems`).
- Lage: Orte tragen `place.geo` (Länge, Breite). Gefragt wird immer über `placeGeo()` – nie
  direkt über `place.geo`: Orte ohne eigene Lage bekommen sie aus einer Wiki-Karte, auf der
  zwei andere Orte eine Lage haben (`geoIndex`), sonst erben sie die des Ortes darüber.
  Ein Ort kann auch eine **Fläche** sein: Ein Kontinent ist die Landmasse gleichen Namens (oder
  die ihm von Hand zugeordnete, `land.placeId`), eine Kontinentalwelt umfasst die Landmassen
  ihrer Kontinente (`landOwners`, `placeLands`). Seine Lage ist dann die Mitte der Fläche –
  ungefähr, nie `exact`. Der Planet zum Fragen (`planetOf`, `terrainAt`,
  `coastKm`, `placeGeo`) steht in `domain/planet.ts`; die Oberfläche nimmt ihn aus
  `atlas/model.ts`, das alles weiterreicht. Aus der Lage folgen Klima (`domain/geoClimate.ts`),
  Sonnenstand (`sunAt`) sowie Strecke und Gelände der Hexkarten (`erkundung/generate.ts`,
  `groundOf`). Der Planet selbst
  (Küsten, Höhen) liegt in der Sammlung `atlas` und stammt aus der Übernahme des alten Atlas;
  seine Daten gehören zur Kampagne und nie ins Repository. Landmassen, die der Spielleiter aus
  einem Kartenbild einliest (`addLand`, Kennung `bild-…`), liegen im selben Dokument, haben
  keine Höhen und bleiben, wenn die Weltdatei neu eingelesen wird. Land zum Zeichnen immer über
  `landPaths()` holen – es kennt Ringe um die Pole und Land, das über anderem liegt.
  Die Seite der Weltkarte zeichnet sich nie bei einer Mausbewegung neu: Der Zeiger über der Karte
  steht in einem eigenen kleinen Speicher (`HoverLine` in `atlas/index.tsx`), nie im Zustand der
  Seite; `landsCenter` merkt sich seine Ergebnisse je Planet (die Küsten sind viele tausend
  Punkte), und die Liste fragt `placeGeo` einmal je Stand (`shownGeo`).
- Verwandtschaft: Eine Beziehung mit `kin` sagt, was `from` für `to` ist (`sibling`, `aunt` …,
  `domain/kin.ts`). Eingetragen wird über `setKin` (`welt/kin.ts`); alles Weitere leitet
  Wayfarer ab: was sicher folgt (`kinClosure`, `derivedKin`, `relativesOf`), Generationen und
  den Stammbaum einer Familie als Genogramm (`domain/kinTree.ts`). Was nur naheliegt, wird
  vorgeschlagen (`kinSuggestions`) und gilt erst, wenn der Spielleiter es annimmt. Nie
  Zwischenpersonen erfinden, um einen Baum zu füllen.
- KI-Leser: Ein offener Punkt ist eine Abmachung (kommt in die Chronik) oder ein Geheimnis
  (`threadSort`) – Wissen und Nichtwissen stehen ohne Datum im Feld „Geheimnis“ des Eintrags,
  nie als heutiger Eintrag der Chronik. Vergangenes kommt nur mit eigenem Datum in den Kalender.
  Eine angenommene Abmachung steht an dem Tag, an dem sie getroffen wurde: aus der Antwort, sonst
  aus dem zitierten Satz, sonst vom Spielleiter in der Karte gesetzt; ohne Tag vor dem Beginn der
  Mitschrift – nie auf „jetzt“, nie in der Zukunft, nie im laufenden Abend (`promiseWhen` in
  `ki/reader.ts`).
- Kalender: Was im Kalender steht, entscheidet `eventWeight()` (`domain/weight.ts`), nie die
  Oberfläche: Tägliches ist Alltag, Wöchentliches zählt nur am Ort der Gruppe, Einmaliges, Feste
  und alles an einem offenen Faden immer. Alltag wird geführt, aber nur am Tag gezeigt. Neue
  Listen von Terminen („Anstehend“, Meldungen) filtern mit `isEveryday()`.
- Jahreszeiten: Der Spielleiter legt sie im Kalender fest (`calendar.seasons`, je Jahreszeit
  Name und Monate, in den Einstellungen je Monat gewählt); leer = vier gleiche Viertel um den
  wärmsten Monat. Gefragt wird immer über `seasonsAt()` (`domain/seasons.ts`) – nie selbst um
  den wärmsten Monat rechnen. Die üblichen Wörter („Herbst“) meinen die eigene Jahreszeit dieses
  Namens, sonst die mit den meisten errechneten Herbstmonaten; im Süden ein halbes Jahr versetzt.
- Geschichten und Fäden (`stories/`, `threads/`): geschrieben vom Spielleiter (oder als
  Vorschlag des KI-Lesers angenommen), nie erzeugt. Eine Geschichte schreibt man auf ihrem
  **Blatt** (`faeden/StoryPage`, `/geschichte/<id>`; die Fächer in `StorySteps`, `StoryCast`,
  `StoryLists`, `StoryThreads`, `StoryPlaces`), an dem man von oben nach unten entlang denkt
  (`STORY_SECTIONS`): wer was will (`ownerId`, `summary`), was ihm noch fehlt (`needs`), wenn
  niemand eingreift (Schritte der Uhr, je Schritt „Woran merkt die Gruppe das?“ – `step.sign`),
  was auf dem Spiel steht, Beteiligte, wen es persönlich betrifft, Einstiege, Fragen und
  Hinweise, Schauplätze und Wege, Szenen (abhakbar, `scene.done` – auch am Spieltisch über
  `setSceneDone`; Gespieltes steht dort nicht mehr), Ende, Merkzettel. Jedes Fach ist freiwillig;
  sein Satz ist eine Leitfrage zur Form, nie ein Inhalt, und Platzhaltertexte nennen nie etwas
  aus einer Welt. Ohne „Speichern“, über `patchStory`, `setStorySteps`, `patchThread`; neue
  Zeilen entstehen erst mit dem ersten Wort (`NewLine`) – nie leere Fragen anlegen.
  **Beteiligte** sind `story.refs` (jede Art der Welt) mit Rolle und „will hier …“ in
  `story.roles` (`setStoryRole`; die Rolle ist ein freies Wort, `ROLE_SUGGESTIONS` nur
  Vorschläge) – gelesen über `castOf()`; die „Verbindungen“ darunter sind die Beziehungen der
  Welt zwischen ihnen (`castTies`, gezogen über `relate`), nie etwas Eigenes. Lose Fäden, die
  passen könnten, schlägt `threadFits()` vor; hereingeholt wird über `moveThread` (auch zum
  Lösen), `threadToHint`, `threadToEntry` – alle mit Rückgängig. Schauplätze sagt
  `storyPlaces()`; Wegenetze hängen über `net.storyId` an der Geschichte (`netsOfStory`,
  `addStoryNet`, `setNetStory`, `addStoryRoute` – die Orte einer dort geschriebenen Strecke
  gehören danach zu ihr, Punkte eines nur angehängten Netzes nicht: `own`). Große Geschichten:
  `story.parentId` (`storyParts`, `parentChoices`, `newSubStory`; nie ein Kreis). Was sonst an
  ihr hängt: `storyHangs()`; in welchen Geschichten ein Eintrag vorkommt: `storiesOf()`
  („Kommt vor in“, `welt/InStories`). Die Mappe zählt überall mit: `storyNodes` liest Einträge aus
  `story.material` und `articleIds` (`materialEntities`), die Karten einer Geschichte (Mappe und
  ihre Orte, `hexSpotsOf`/`dungeonsOfPlace`) sagt `storyMaps`; die Eingabetaste der Mappe nimmt
  nur den genauen Namen oder die markierte Zeile (`materialEnter`). Alles in `domain/storySheet.ts`. Den **Stand** sagt
  `storyStage()` (Keim, Spielbar, Rund – mit höchstens drei Dingen, die als Nächstes fehlen),
  den Rat `storyAdvice()` in der Reihenfolge der Fächer, jeder Punkt abwählbar
  (`story.adviceOff`, `setAdviceOff`) – nie als Pflicht, nie als Zähler („3 von 10“) oder
  Balken; drei Hinweise je Frage (`HINTS_WANTED`, in Worten: `hintsNote`), ein nächster Schritt
  reicht. Der Zurück-Verweis führt dorthin, woher man kam (`shell/trail.ts`: `backLink`); Seiten
  ohne Blatt (Hexkarte, Dungeon, Handouts, Begegnung, Bestand, Wesen) zeigen `PageBack` („Zurück: …“, `pageBack` – nur aus
  einem anderen Bereich). Neues Material entsteht unten in der Auswahl der Mappe („+ Neue
  Hexkarte/Dungeon/Handout“: `pinNewArea`, `newDungeonIn`, `newHandoutIn` in `welt/material.ts`),
  angeheftet und geöffnet, mit Rückgängig; ein Handout gehört über `storyId` zur Geschichte und
  steht so in ihrer Mappe (`materialHandouts`), nie als eigener Verweis.
  **Uhren gehören zu Geschichten** (Entscheidung des Spielleiters, 13. 11. 2026): Im Kalender
  gibt es keine mehr. Eine Uhr entsteht mit dem ersten Schritt auf dem Blatt – sie **steht
  noch**, bis der Spielleiter sie laufen lässt (`runStoryClock`, Schalter auf dem Blatt; wie
  sie steht, sagt `clockStand`) – und geht mit der
  Geschichte; `ClockDialog` ist nur noch zum Eingreifen da. Schritte schreibt nur
  `setStorySteps`: Stand keiner mehr aus, zählt die Frist des ersten neuen ab jetzt – nie ab
  einem Schritt, der lange zurückliegt. Die Marke „Teil von …“ auf dem Brett kommt aus
  `card.partOf` (in der Sicht der Gruppe nur, wenn sie die große Geschichte kennt). Uhren ohne Geschichte aus früheren
  Ständen (`looseClocks`) werden über `storyFromClock` zu einer. Nähe zur Gruppe, Berührungen und Warnungen
  leitet `domain/story.ts` ab (`touches`); daneben kann der Spielleiter Geschichten von Hand
  verbinden (`story.ties`, Wort frei, Entscheidung 16. 11. 2026 – Fadenbrett als Whiteboard):
  gelesen über `storyTiesOf`/`isStoryTied`, geändert über `tieStories`, `untieStories`,
  `setStoryTieWord`.
  Ruf ist keine eigene Angabe: `reputeOf()` liest die Haltungen des Antreibers zur Gruppe und zu
  Gefährten; ob ein Einstieg passt, sagt `entryFit()`, was am Ort der Gruppe bereitliegt
  `storiesHere()`.
  Geändert wird über `features/faeden/actions.ts`.
- Bestiarium (`creatures/`): Vorlage, Variante, Einzelner erben über `parentId`. Gelesen wird
  ein Wesen immer über `resolveCreature()` (`domain/creature.ts`), gerechnet über `statsOf()`,
  `attackMath()`, `saveDcOf()` – nie Werte aus `creature.block` direkt zeigen: Was fehlt, ist
  geerbt. Nichts wird mitgeliefert; Monster aus Büchern liegen nur im Kampagnenordner, Tests
  nutzen erfundene Wesen. Würfe am Tisch sind echter Zufall (`fairDie`), kein fester Ausgangswert.
  Begegnungen (`encounters/`) sind Listen von Exemplaren mit eigenen Trefferpunkten; gelesen
  über `encounterView()`, die Schwierigkeit folgt dem EP-Budget der aktiven Gefährten.
  Am Ende einer Begegnung: „Kampf festhalten“ nur über `recordFight` (Zeile `fight` mit
  `encounterId` am Ort der Begegnung, Geschichte aus `encounterStoryId`, auf Wunsch `bookLosses`;
  Löschen der Zeile lässt die Verluste stehen), „Beute ausgeben“ über `LootDialog` mit `placeId`
  und `storyId` (`giveLoot(…, { placeId })`); ein Fund beim Durchsuchen über `findAsLoot`.
  Ein Einzelner hat seine Trefferpunkte nur an sich (`creature.hpNow`): `setFoeHp` schreibt dort
  hin, sein Exemplar trägt `hp: null`, gelesen über `foeHpOf` – so kommt er verletzt in die
  nächste Begegnung. Steht er schon in einer anderen, meldet `addFoes` das als Hinweis (`hint`).
  Dass er hier getroffen wurde, merkt `foe.struck` (dafür zählt `encounterFought`); Wunden alter
  Stände am Exemplar liest `foeHpOf`, bis `setCreatureHp` sie an ihn holt.
  Bestände (`stocks/`, `domain/stock.ts`) sind Baue und Horte an Orten; Verluste kommen nur
  über `loseFromGroup` oder `bookLosses` hinein, Bewohner nur über `fieldFromStock` in eine
  Begegnung – so wird niemand doppelt gezählt.
  Gebaut wird auf der Seite `bestiarium/CreatureEditor` (nie wieder ein Dialog): Entwurf,
  Vorschau und Rückgängig über `bestiarium/draft.ts`; Regelbegriffe, Abwehr, Sprachen, die
  Bibliothek der Fähigkeiten (`featureLibrary`), Gerüste (`FEATURE_TEMPLATES`) und Platzhalter
  im Text (`fillPlaceholders`, `[SG KON]`) in `domain/creatureParts.ts`. Was in der Welt fehlt
  (Spezies, Sprache, Fähigkeit), legt `keepInWorld` an – gibt es den Namen schon, bleibt es bei
  dem Eintrag. Gerüste sind leere Formen in eigenen Worten, nie Buchtexte. Abbrechen räumt nur
  weg, was dort gerade entstanden ist (`addToWorld` sagt `created`), nie einen Eintrag, den es
  schon gab. Zahlen hält `clampNumber` in den Grenzen des Schemas, `draftProblem` prüft Art
  gegen die Erben; wird eine Variante zur Vorlage, schreibt `switchKind` ihr das Geerbte ein.
- **Kampf** (Station 5, Entscheidungen des Spielleiters 29. 11. 2026, Bauplan `docs/KAMPF.md`,
  Probe `docs/proben/kampf.html`; Regeln D&D 2024 nur als Mechanik): Ein Kampf (`fights/`) ist
  **ein Lauf einer Begegnung** (`fight.encounterId`, immer gesetzt) und hält nur, was im Kampf
  gilt – Reihe, Runde, wer dran ist (`fight.turn`, `acted`, `begun`), Zustände mit Dauer
  (`FightCondition.ends`), Konzentration, Todesrettungswürfe, temporäre TP, legendäre Aktionen,
  Aufladen, Hortaktion (Zeile bei 20, `LAIR`), offene Hinweise (`fight.pending`) und das
  Logbuch. Welcher läuft, sagt `runningFight()` – kein Feld im Spielstand. **Trefferpunkte nie
  doppelt:** Sie bleiben am Exemplar (`setFoeHp`/`foeHpOf`), am Einzelnen (`creature.hpNow`) und
  am Gefährten (`character.hp`); nur wer sonst keinen Platz hat (freie Figur, Gefährte ohne Wert,
  Platzhalter-Wesen – „TP hier führen“, `holdHpHere`), trägt sie im Kampf (`combatant.own` je
  Kopf); gelesen wird jeder Kopf über `headsOf`, genannt überall über `headName` („Duergar-Truppe
  2“ – Logbuch, Meldungen, Ziele, Zustände, Reihe; nie der Name des Exemplars). Ein Gefährte ohne TP
  kämpft trotzdem mit; nach Schaden bietet die Meldung „TP hier führen“ an (`untrackedHeads`,
  `heldAfter`: Höchstwert getippt oder aus dem Werteblock, der Schaden eben abgezogen).
  Gerechnet wird rein in `domain/fight.ts` (Aufstellen `startFight`, Truppen `formTroop`/
  `splitTroop` – ein Zug, TP je Kopf –, Initiative `rollMissing`/`setInit`/`turnOrder`, Schaden
  `planDamage`, Ansicht `fightView`/`turnBlock`/`fightHints`), `domain/fightTurn.ts` (`nextTurn`,
  `delay`, `resumeHere` – die Reihe zählt nach Zügen, nie nach Stelle) und `domain/damage.ts`
  (Abwehr je Schadensart aus dem Werteblock, ½/×2 je Ziel, `concentrationDc` = max(10, halber
  Schaden), höchstens 30, massiver Schaden, `deathSave`); gewürfelt wird mit `fairDie`, im Test
  mit festem Würfel. Geschrieben wird nur über `features/kampf/actions.ts` (je Befehl ein
  `db.batch`: Trefferpunkte dorthin, wo sie stehen, dazu ein `FightStep` mit `before`/`after`);
  „Zurück“ (`undoFightStep`/`undoPlan`) nimmt den jüngsten Schritt nur zurück, solange
  draußen noch steht, was er schrieb – sonst ein Hinweis, nichts geschieht. **Wayfarer entscheidet
  nie:** Aufladen, Todesrettungswurf, massiver Schaden, Tod, Ende eines Zustands sind Meldungen
  mit einem Klick; alles ist von Hand überschreibbar. Die Worte der Oberfläche stehen in
  `kampf/model.ts`, Meldungen in `kampf/report.ts`; die Bühne zeigt `FightStage` (Reiter
  „Kampf“, vorn solange er läuft), rechts das Fach „Kampf“ (`FightLog`).
  **Ein Kampf beginnt immer über `useStartFight`** (`kampf/useStartFight.tsx`: fragt einmal, wenn
  schon ein anderer läuft – `endOtherFight` –, stellt die Bühne auf „Kampf“ und geht zum
  Spieltisch); Bausteine `StartFightButton`, `StartFightLink`, `StartFightIcon` an jeder
  Begegnung (Seite der Begegnung, Abend-Blatt, Blatt der Geschichte, Szenen am Spieltisch, Halt
  unterwegs, Fund auf der Hexkarte). „/kampf 3 Duergar und 1 Basilisk“ in der Mitschrift liest
  `fightLineIn` (`fightLine` mit dem Bestiarium: jede Gruppe braucht eine Anzahl, ein neues
  Wesen heißt höchstens zwei Wörter, das letzte groß – „Ein Wolf greift an“ bleibt Festhalten,
  nie geraten); `fightFromLine` nimmt Wesen über `creatureByName` (auch „Wölfe“ für „Wolf“),
  legt Unbekanntes als Platzhalter-Wesen mit dem Wort der Zeile an (im Kampf erlaubt, ohne Werte)
  und stellt eine Begegnung am Ort der Gruppe auf – mit Rückgängig.
  **Dungeon:** „Kampf am Tisch“ auf dem Brett (`beginDungeonFight`, `fightFromDungeon`:
  Gefährten – auch bei 0 liegend –, freie Figuren, die stehen, und Gegner auf den Ebenen der
  Gruppe, die im Kampf sind – bemerkt oder gesehen und wach –, sonst alle dort; die übrigen bietet
  `BoardFoesLeft` an, `boardFoesLeft`/`addBoardFoes`; `combatant.tokenId`, `fight.board`; die
  leere Begegnung „Kampf in …“ wird beim nächsten Kampf dort wieder genommen); danach **führt der
  Kampf**: Nach jedem Befehl lässt `followBoard` das Brett folgen (`dungeonAfterFight`: wer am
  Zug ist, Runde, Initiative, Trefferpunkte; vor der ersten Runde steht das Brett schon in Runden,
  niemand am Zug; ein beendeter Kampf beendet die Runden), „Zug beenden“ auf dem Brett ist
  `nextFightTurn`. Nie das Brett in den Kampf zurückschreiben: „Zurück“ auf dem Brett nimmt
  während des Kampfes nur Stellung, Sicht und Zeit zurück (`boardBackInFight`), Trefferpunkte
  und Initiative einer Figur im Kampf ändert das Brett über den Kampf (`boardEditInFight` →
  `holdHpHere`, `setFightInit`). Die Runden des Dungeons (`startRounds`) gelten nur ohne Kampf.
  Im Probelauf gibt es keinen Kampf.
  **Ende:** „Kampf beenden …“ ist das Fenster `bestiarium/FightDialog` (`recordFight` mit
  `fightId`, Verluste, Beute); Zustände der Gefährten ohne Ende bietet es an
  (`lingeringConditions` – offen ist, was `activeConditions` sagt –, festgehalten über
  `recordLingering` → `recordEntry`, nie still).
  Die Zeit des Kampfes (6 Sekunden je Runde) kommt nur auf Klick in die Weltzeit
  (`takeFightTime`, `advanceAndReport`). In der Chronik steht nur die eine Zeile „Kampf“; ihr
  Logbuch öffnet `openFightLog` (`FightLogDialog`; `ui/chronicle.tsx` ruft es aus
  `shell/commands` – neben `ui/create.tsx` die zweite Stelle, an der `src/ui` einen Befehl von
  außen holt). Nicht in der Suche. Ein neuer Eingang zum Kampf nimmt `useStartFight`, ein neuer
  Schritt bekommt seinen `FightStep` mit `before`. Das Zeichen für „Kampf beginnen“ ist überall
  die Flamme, „Begegnung öffnen“ das Schwert.
- Hexkarte und Weg (Prüfung 27. 11., `erkundung/wayLink.ts`): Eine Hexkarte zwischen zwei Orten
  ist das Gelände des Weges zwischen ihnen. „Zwischen zwei Orten …“ legt sie über
  `addAreaWithWay` an (ein Schritt, ein Rückgängig): `wayLinkPlan` sagt, was geschieht – ein Weg
  ohne Hexkarte (oder mit einer gelöschten) bekommt sie (`path.areaId`), gibt es keinen, entsteht
  er mit der Länge der Karte (`linkAreaToWay`); hat der Weg schon eine andere Hexkarte, bleibt er
  bei ihr, und die Meldung sagt es nur. Im Kopf der Hexkarte steht ihr Weg („Weg: A – B“, Dauer
  über `waysFrom`, gelesen über `areaWay`/`waysOfArea`), ein Klick öffnet `WayDialog`.
  `removeArea` löst die Wege der Karte (`unlinkAreaWays`), Rückgängig hängt sie wieder an. Nie
  `path.areaId` an diesen Befehlen vorbei setzen oder stehen lassen.
- Wege: Ein Weg (`paths/`) verbindet zwei Orte und hat eine Dauer – fest in Minuten oder aus
  seiner Länge gerechnet (`wayMinutes`). Orte sind die Punkte, Wege die Verbindungen
  (`waysFrom`, `routeBetween`). Die Gruppe bewegt sich über `walk` / `walkRoute`
  (`features/wege/actions.ts`): Erst vergeht die Zeit des Weges, dann kommt sie an – nie den Ort
  wechseln und die Zeit getrennt stellen, wenn ein Weg bekannt ist.
  Das Wetter wirkt auf Wege (`domain/wayState.ts`): verschlammt, verschneit, nicht passierbar –
  nie gespeichert, immer aus dem Wetter der letzten Tage gerechnet (`wayCondition`). Wer eine
  Dauer zeigt oder eine Route sucht, nimmt `waysFrom` / `routeBetween`; `wayMinutes` ist die
  Dauer bei trockenem Wetter. Hat ein Weg eine Hexkarte (`path.areaId`) und keine feste Dauer,
  rechnet `wayMinutes` Feld für Feld über ihre Spur (`trailMinutes` in `domain/hexTrail.ts`, dieselbe
  Rechnung wie `withHexes`; Gegenrichtung über `reverse`) – `path.distanceKm` ist dann nur Ansicht. Wer im Viertel steht, steht auch in der Stadt: `routeBetween`
  nimmt die Wege der Orte darüber, wenn vom Ort selbst keiner zum Ziel führt, und lässt am Ziel
  den Ort gelten, in dem es liegt – angekommen ist die Gruppe bei `route.toId`.
  Gewaltmarsch (`domain/march.ts`): gezählt seit der letzten Nachtruhe (Lange Rast oder Lager über
  Nacht, `lastNightRestEnd`), höchstens über 24
  Stunden, nie ab Mitternacht – Wege (`travel.minutes` am Ortswechsel, gesetzt von `walk`) und
  Schritte der Hexkarten (`area.party.legs`) zusammen: `marchedMinutes`, vorab `marchAfter`, in
  Worten `marchRule`. Nur ein Hinweis (Weg, Dialog, Meldung nach der Ankunft), nie ein Halt.
- **Rasten nach Nimble** (Hausregel des Spielleiters, 29. 11. 2026; Erschöpfung und Sterben nach
  den normalen Regeln): Eine **Lange Rast** gibt es nur an einem Ort, den der Spielleiter als sicher
  bestimmt (`place.safeRest`, Abschnitt „Lange Rast“ auf der Seite des Ortes, `SafeRestSection`,
  `setSafeRest`) – gefragt immer über `safeRestAt()` (`domain/restPlace.ts`). Vererbt wird nur ins
  Haus hinein: Ein Raum oder eine Etage ohne eigene Angabe gilt wie ihr Haus (`safeRestFrom`), von
  Stadt oder Gegend erbt nichts. Klingt ein Ort nach Unterkunft (Gasthaus, Taverne, Herberge …,
  `soundsLikeLodging`), ist das nur ein Vorschlag (`lodgingSuggested`, `SUGGESTION.lodging`, „×“).
  Die **Kurze Rast** dauert mindestens eine Stunde (`restMinutes`), danach Trefferwürfel nach
  Belieben; als **Lager über Nacht** (`rest.camp`, `kind: 'short'`, `planned`; Feuer, mindestens
  sechs Stunden Schlaf) mit Vorteil – je Gefährte, wer nach seinen Wachen sechs Stunden schlief
  (`campEffects`, `watchLimit`). Arten über `restModeOf`/`restKindOf` (`short`, `camp`, `long`).
  Der Dialog wählt vor über `defaultRestMode(data, night)` (sicherer Ort → Lange Rast; auf einer
  Reise nur, wenn die Gruppe an einem Ort steht, `restSpot`); die Lange Rast bleibt überall wählbar,
  sonst mit ruhigem Hinweis. Das Lager löst nichts aus, was an der Langen Rast hängt (Trefferpunkte,
  Erschöpfung, 24-Stunden-Regel `lastLongRestEnd`, Ladungen „nach einer Langen Rast“), beendet aber
  den Reisetag wie sie (`lastNightRestEnd` → Gewaltmarsch, „acht Stunden seit der Rast“). Ein
  gestörtes Lager lässt sich fortsetzen (ohne Strafstunde). Mitschrift: `restKindIn`,
  `restModeOfRecognized`; `recognizeEntry` erkennt „Lager“ als `rest.camp`.
- **Unterwegs** (Station 2, Entscheidungen des Spielleiters 17. 11., `domain/journey.ts`,
  `features/reise`): Eine Reise (`journeys/`, `status: 'underway'`) ist ein Zustand des
  Spieltischs – solange sie läuft, steht links `TravelPanel` statt des Ortes. Angetreten über
  „Reise …“ in den Wegen (`JourneyDialog`, `planJourney`: Wege der Welt über `routeBetween`, sonst
  frei nach der Luftlinie; Dauer und Gelände stehen ab dem Aufbruch fest, `startJourney`).
  „Bis zur nächsten Entscheidung“ (`travelOn` → `nextHalt`) reist voran und hält von selbst: Ort
  am Weg, am Weg Vorbereitetes (`path.onTheWay`), Begegnung oder Entdeckung, Termin (ohne
  Alltag), Schritt einer Uhr, Licht erlischt, acht Stunden seit der Rast; „1 Stunde“ begrenzt.
  Zeit läuft nur über `walk` (am Ende eines Abschnitts) und `advanceTime` (mitten darauf, mit
  `journey.steps` für den Gewaltmarsch). **Gelände bringt Wayfarer nicht mit:** Es steht an den
  Gegenden der Welt (`place.ground`, `place.groundSlow` – „Unterwegs hier“ auf der Seite,
  Steckbrief „Gelände:“/„Tempo:“) und gilt für alles darunter (`groundOf`); schwieriges Gelände
  verdoppelt jede Dauer, die nicht fest am Weg steht. Begegnungen und Entdeckungen würfelt
  Wayfarer alle vier Reisestunden (`CHECK_EVERY`) und einmal im Lager (`campCheck`) auf den
  Tabellen der Gegend (`tables/`, `tablesAt`, als Text `tableText`/`tableFromText`, W20 ab einem
  Wert) – mit `fairDie`, nur als Vorschlag, als Halt und Zeile der Chronik. Vorräte sind eine
  Leiste in Tagen (`journey.supplies`, nach Kalendertagen), nur ein Hinweis.
  **Zeilen der Reise** schreibt Wayfarer mit `auto` (im Rückblick leichter, `recapWeight`; im
  Spielerbuch nie unter den letzten Zeilen eines Ortes) und in die Gegend des Abschnitts
  (`leg.regionId`); Vorbereitetes, Gefahr und Begegnung sind geheim (`SECRET_HALTS`). Was in Sicht
  kommt oder entdeckt wird und ein Ort ist (`halt.placeIds`), wird eine Entdeckung. Wer einen Weg
  geht, gibt ihn `walk` mit (`pathIds`): Ein geheimer Weg ist danach bekannt (`revealPaths`).
  **Regeln unterwegs mit fertig gerechnetem SG** (Wunsch 17. 11.: „Dinge, die mit Hand nervig
  sind, erleichtert Wayfarer – nach den Regeln von D&D“, `domain/travelRules.ts`, SRD 5.2.1):
  weitere Halte in `nextHalt` – `march` (am Ende jeder Stunde nach der achten, SG 10 + Stunden
  darüber), `cold`/`heat` (stündlich aus `weatherAt`; Hitze nur ohne Trinkwasser, SG 5 steigend),
  `dark` (Einbruch der Nacht unter freiem Himmel), `hunger`/`thirst` (Tag zu Ende, Proviant oder
  Wasser aufgebraucht; `shortage`, einmal am Tag über `journey.fedDay` – auch nach einer Nacht im
  Lager), `hazard` (Gefahr am Weg `path.hazard` oder Feld `hex.hazard`: Art, SG, Sturz 1W6 je
  10 Fuß – `hazardLine`; eingetragen über `reise/HazardFields`). Am Halt steht je Gefährte
  „geschafft“/„gescheitert“ (`reise/BodyCheck`), gescheitert trägt eine Stufe Erschöpfung ein; die
  Spieler würfeln am Tisch. Was eine Gegend für die Nahrungssuche hergibt und ob es Trinkwasser
  gibt, steht am Ort und an der Landschaft (`yield`, `water`, gelesen über `bountyOf`; Felder in
  „Unterwegs hier“ und „Landschaft“, `reise/RegionFields`); „Nahrung suchen“ nennt den SG, und was
  gefunden wurde, kommt über `addSupplies` zu den Vorräten. Das Klima eines Ortes steht ebenfalls
  in „Unterwegs hier“ – erkannt, Vorgabe oder eigenes mit Werten je Monat (`ownClimate`,
  `patchClimateMonth`). Reise antreten fragt nach Meilen, Reisetagen oder Stunden, nach dem Tempo
  (`journey.pace`, `PACE_EFFECT`, Tagesstrecke nach `DAY_KM`) und für eine freie Strecke, was
  dazwischen liegt (Landschaft oder Gelände für die Hexkarte, `wayWithHexMap(…, ground)`). Eine
  Begegnung aus einer Tabellenzeile mit Wesen wird gleich eine Begegnung mit Anzahl
  (`halt.foe` → `newEncounter`/`addFoes`, `journey.halt.encounterId`) – immer über
  `encounterFromMeeting` (`bestiarium/encounterActions.ts`): mit Bau (`halt.foe.stockId`, aus
  `meeting.lair`) über `fieldFromStock`, damit die Verluste dort zählen, nie still über `addFoes`
  allein; so auch im Lager (`campCheck` gibt `undo`, „Abbrechen“ der Rast räumt die Begegnung weg,
  `RestDisturbance.onCancel`) und auf der Hexkarte („Begegnung anlegen“ nach Schritt und Durchsuchen,
  `encounterFromHex` mit geheimer Zeile in der Gegend; `rollEncounters` liefert `creatureId`,
  `count`, `stockId`; den Knopf gibt es nur für Wesen mit Werten – `meetingsToField`, einem
  Platzhalter-Wesen nur der Hinweis „Werte fehlen noch“). Vorbereitetes am Weg trägt `path.encounterId` im Halt; der Halt nennt, wer wen
  bemerkt (beste passive Wahrnehmung gegen Heimlichkeit, überrascht = Nachteil auf Initiative).
  Halte zu Beginn eines Abschnitts (Vorbereitetes, Gefahr am Weg) halten genau einmal – gemerkt in
  `journey.legSeen` (`legSeenKey`), nie am gezeigten Halt abgelesen: „Zur Kenntnis“ nimmt ihn weg.
  Eine Prüfung auf Begegnungen, die auf die Minute eines anderen Halts fällt (Gewaltmarsch, Kälte,
  die achte Stunde), bleibt fällig (`halt.sinceCheck`, `journey.sinceCheck` ≥ vier Stunden) und
  wird als Erstes gewürfelt, sobald es weitergeht – nie mit Modulo wegrechnen. Die Nachtprüfung im
  Lager (`campCheck`) würfelt auch die Stunde der Rast und öffnet die Rast mit dieser Störung
  vorgewählt (`openRest(defaultRestMode(data, true), { hour, reason })` – das Lager über Nacht,
  am sicheren Ort die Lange Rast): Die Rast zeigt, wer dann wacht; in die Chronik
  schreibt erst sie. Reist die Gruppe mit Tieren, erinnert `animalFeedText` (Reise antreten, Halt
  bei Hunger und Durst) an Futter und Wasser – nur ein Hinweis. Ein Weg hat eine feste Dauer oder
  eine Länge in Meilen (Fenster „Weg“): Ohne feste Dauer rechnet Wayfarer nach Tempo und Reittier.
  **Wegenetz, Hexkarte, Unterwegs greifen ineinander** (Wunsch 17. 11., `features/reise/hexway.ts`):
  Das Wegenetz ist die Übersicht, eine Hexkarte das Gelände einer Verbindung („Gelände
  dazwischen“, `path.areaId`, `hexMapForWay` – einmal erzeugt mit `seedOf` aus dem Weg; Knopf
  `HexWayButton` im Wegenetz und am Weg). Ein Abschnitt mit Hexkarte geht Feld für Feld
  (`withHexes`, `leg.hexes` mit Minuten; eine feste Dauer am Weg wird auf die Felder verteilt) und
  hält an Vorbereitetem, Orten und noch unentdeckten Besonderheiten der Felder (`feature`); die
  Hexkarte zieht mit (`syncArea`: Stellung, Spur, entdeckt). Eine Reise ohne Weg kann gleich einen
  Weg mit Hexkarte bekommen (`wayWithHexMap`). Liegen beide Orte unter der Erde, ist das Gelände
  dazwischen es auch (`recognizeBiome`); „Grasland“ als Vorgabe eines Weges zählt nicht.
  **Hexkarte beleben** (Rückmeldung 28. 11.: „Ich möchte nicht so viel rumswitchen müssen. Orte
  setzen muss viel leichter sein“; Entwurf und Entscheidungen in `docs/HEXKARTE-BELEBEN.md`) – geht
  vor allem, was weiter unten zu Werkzeugen steht:
  – *Malen und Auswählen getrennt* (Rückmeldung 29. 11.: „Wir brauchen … nur ‚Gelände malen‘ und
  ‚Gelände auswählen‘ … nicht so vermischt“ – das frühere „Klick malt und öffnet“ ist verworfen):
  **Auswählen** (V, die Vorgabe – nur eine leere Karte beginnt mit dem Gelände-Pinsel) öffnet ein
  Feld, Strg-Klick nimmt dazu, Umschalt + Ziehen wählt mehrere in der Pinselgröße (`'mark'`,
  `markSelection`; auf einem gewählten Feld begonnen nimmt es heraus); nur hier lassen sich
  Ortspunkte ziehen, Baue und Namen von Gebieten anklicken. **Ein Pinsel** (Gelände malen B und
  die übrigen) malt nur und öffnet nie ein Feld; Orte, Baue und Gebietsnamen nehmen dann keinen
  Druck (`data-painting` ohne `data-open-only`), rechts steht nur die Tafel des Werkzeugs, die
  Auswahl ist nicht zu sehen. Was ein Druck tut, sagt einzig `pressOf` (`erkundung/press.ts`):
  Strg-/Alt-Klick mit dem Gelände-Pinsel ist die Pipette, Schacht und Größe behalten ihren Klick,
  ein Klick auf eine Linie wählt sie. Tasten liest `keyActionOf`; beim Auswählen nimmt Entf den
  Ort vom Feld (`removePlaceAt`) und die Eingabetaste führt in „Was ist hier?“; N springt zum
  nächsten Vorschlag (`nextProposal`).
  Start und Ziel bleiben auf ihrem Feld (`placeProblem`, Hinweis `EndsHere`). Eine Meldung je
  Handgriff (`noteCreated`/`takeFresh`); alles geht über `editor.record`/`recordAction`.
  – *Was ist hier?* oben in jedem Feld (`HexAddLine.tsx`; Zeilen und Eingabetaste aus `quickAdd.ts`
  – `hexAddRows`, `hexAddAction`, nur genauer Name oder markierte Zeile, nie geraten; ausgeführt
  über `applyHexAdd` in `quickAddActions.ts`): vorhandener Ort (zieht hierher), „neu als Ort“
  (Platzhalter über `addFromWriting` mit `parentId` aus `newPlaceParent` – Gebiet des Feldes,
  sonst Ort der Karte, sonst gemeinsame Gegend von Start und Ziel; sichtbar „liegt in“, änderbar,
  ein vorhandenes bleibt; unter der Erde mit Klima `settleBelow`), Dungeon oder „neu als Dungeon“,
  „3 Wölfe“ als Bau (unbekanntes Wesen entsteht nur mit Namen – `hasStatBlock`, „Werte fehlen
  noch“: nie gewürfelt, nie in Begegnung oder Beleben, keine EP), freier Text nur auf Wahl als
  Fundstelle, Verborgenes, Notiz. Die Eingabetaste bringt den Fokus in die Zeile.
  – *Orte ziehen:* In der Übersicht „Noch nicht auf der Karte“ (`UnplacedPlaces.tsx`,
  `unplacedPlaces`) mit Suche über alle Orte, „Namen eintragen“ (`enterNames`) und „Orte aus der
  Welt“. Orte und Ortspunkte zieht man aufs Feld (`placeDrag.ts`, `PlaceDragGhost`, wer zieht,
  malt nicht); auf einem besetzten Feld fragt das Feld leise Tauschen oder Ersetzen
  (`dropPlaceOnField`). Escape: erst gezogener Ort, dann Frage, dann Auswahl.
  – *Gebiete und lesbare Karte:* Die gewählten Felder bekommen rechts ihr Gebiet
  (`editor.assignRegion`); sichtbar heißt es überall „Gebiet“. Namen stehen in Versalien in ihrer
  Fläche (`regionLabels` in `mapLabels.ts`; Klick wählt alle Felder, `regionCoords`), Baue tragen
  „Wolf · 3“ (`lairLabel`) und öffnen ihr Feld. Striche malen durch Namen hindurch
  (`elementsFromPoint`). Keine Tooltips an Feldern: unter der Karte die ruhige Zeile
  `HexHoverLine` (`hoverText`, eigener Zustand – die Karte zeichnet sich bei einer Mausbewegung nie neu).
  – *Inhalt oben wie unten:* „Karte füllen“ auf jeder Karte (oben `SURFACE_SHARES`, Fundstellen mit
  `SITE_SPACING`); alles nur Vorschlag (`hex.proposal`), Reise, Begegnungen und Spieler sehen es
  vorher nie. Karte „Fundstelle“ (`SiteCard`: was man findet, von fern bzw. von nebenan, verborgen;
  würfeln, selbst schreiben, annehmen, ändern, anderer Vorschlag, ×; `writeSiteText`). Oben gehört
  die Witterung nicht zur Fundstelle (`hasValid`, `writeField`). Leere Tabelle: „Zeile
  dazuschreiben“ (`addGeneratorRow`). Seltenes als Zeile „Hinzufügen: …“ (`AddFields`), auch für
  mehrere Felder.
  – *Bewohner am Feld:* Ein Bau von Hand geht oben wie unten und auf einem Feld mit Ort
  (`handLairSpot`, `handLairPlan`; nie zwei Baue eines Wesens auf einem Feld). „Beleben“ legt auch
  oben nur Vorschläge an (`stock.proposed`); Rückgängig nimmt nur Vorgeschlagenes. „Als Ort anlegen“
  fragt nach dem Namen (`lairPlaceName`) und legt den Ort ins Gebiet. „Wer lebt in …?“
  (`erkundung/dwellers.ts`: Landschaft → `dwellerIds`, Gebiet → Zeile seiner Begegnungstabelle)
  und „Begegnungen in …“ stehen im Feld. Das Feld ist oben wie unten **eine** Komponente aus
  Karten: Was ist hier? · Ort/Dungeon · Fundstelle · Bau/Bewohner · Hinzufügen · Gelände bzw. was
  das Feld unter der Erde ist. Nie wieder zwei Oberflächen für ein Feld.
  **Vorbereiten und Spielen** (Wunsch 17. 11.: „Wir brauchen ne richtige Editor-Ansicht“): Die
  Seite einer Hexkarte hat zwei Ansichten (Umschalter im Kopf). **Vorbereiten** ist der Editor:
  Werkzeugleiste links der Karte in Gruppen (`HexToolbar`, Grundwerkzeug „Auswählen“), alles
  sichtbar (`HexMap fog={false}`), rechts der Feld-Inspektor (`erkundung/HexInspector.tsx`: ein
  Feld nach Gelände und Wege, Was man merkt, Was hier ist, Verborgen, Nur für dich; mehrere Felder
  mit Umschalt- oder Strg-Klick – `toggleSelection`, `marked` – zugleich ändern über
  `patchHexes`/`patchMany`, „Inhalt leeren“ `CLEAR_CONTENT`; ohne Auswahl, was schon vorbereitet
  ist, `prepOverview`, „Zeigen“ wählt die Felder). Rückgängig und Wiederholen über viele Schritte
  (`HexHistory` in `erkundung/prep.ts`, `editor.record` vor jedem Schritt – auch im Inspektor;
  Strg+Z, Strg+Y, Escape hebt die Auswahl auf). **Spielen** zeigt die Reise mit Nebel; Felder nur
  zum Ansehen (`HexFacts`), „Feld vorbereiten“ springt in den Editor. Eine Karte ohne Gruppe
  beginnt beim Vorbereiten. Der Editor ist ein Malprogramm (Wunsch 17. 11.: „verschiedene
  Terrain-Pinsel“): links eine schmale Leiste mit Symbolen und Tastenkürzeln (`HexToolRail`,
  `TOOL_KEY`, `toolOfKey`: V, B, S, F, E, X, unten T, K, H), rechts je Werkzeug seine
  Tafel (`HexToolPanel`; Pinselgröße 1–5, „,“ und „.“), beim Gelände-Pinsel die Palette der
  **Geländearten** (`domain/hexKinds.ts`: `HEX_KINDS` in Gruppen, `hex.kind`; für die Regeln zählt
  das Grundgelände `kind.base` = `hex.terrain` – Tempo, Sicht, Orientierung, Begegnungen; gemalt
  über `paintOfKind`, gelesen über `kindKeyOf`/`kindLabelOf`; Farben `--terrain-<art>`, Zeichen
  `KIND_GLYPH`), Suche, „Zuletzt“, Strg-Klick nimmt die Art eines Feldes auf. Ändert sich das
  Grundgelände von Hand ohne Art, fällt die Art weg (`withChange`). Beim Vorbereiten klappt die
  Kartenliste weg. **Geländearten erzeugen** (`erkundung/kinds.ts`, Wunsch 17. 11.: „Unterreich
  und Oberwelt ist ein massiver Unterschied“) – zwei getrennte Regelwerke, die nur `hex.kind`
  setzen: oben `assignSurfaceKinds`/`surfaceKind` aus Höhe, Feuchte, Flecken (`Field`), Wärme
  (`warmthOf`: Klima des Planeten über `Recognition.climate`/`GenerateInput.climate`, sonst die
  Landschaft) und Nachbarn (Ackerland um Orte, Seen im Land, höchstens ein Vulkan); unten
  `caveKind` aus dem Gepräge der Höhle, der Tiefe und dem Wasser – nie Klima oder Licht. Neu
  würfeln behält von Hand gemalte Arten.
  **Hexkarten bearbeiten** (Wunsch 17. 11.: „Hexkarten perfekt vorbereiten“,
  `erkundung/HexEditor.tsx`): Werkzeuge der Ansicht „Vorbereiten“ – Pinsel für Gelände und für
  Gegenden der Welt (`hex.regionId`; ihr Gelände, Tempo und ihre Tabellen gelten dort), Straße
  und Pfad (`hex.road`), Fluss (`hex.river`), Radierer, Pinselgröße 1–3, Felder am Rand anfügen
  oder wegnehmen (`addHex`, `removeHex`, `edgeSlots` – nie Start, Ziel, Feld der Gruppe). Gemalt
  wird über `paintHexes` (jeder Strich mit Rückgängig, `restoreHexes`); was von Hand gemacht ist
  (`hex.manual`, Gegend, Straße, Vorbereitetes, Notiz, angefügte Felder), behält `rerollArea`.
  Schrittzeiten rechnet `stepMinutes`: auf Straße oder Pfad im Tempo offenen Landes, in einer
  langsamen Gegend doppelt – auf der Hexkarte wie Unterwegs.
  **Der Hexeditor nach der Rückmeldung vom 20. 11. 2026** („Der Hexeditor ist aktuell noch ein
  wenig komisch“): **Größe** – der leere Rand um die Karte ist beim Vorbereiten immer zu sehen
  (`rimSlots(area, rings)`, als durchscheinende Felder mit Plus; nur oberste Ebene, nie auf Karten
  mit Gängen): Ein Klick fügt ein Feld an, der Gelände-Pinsel malt im Strich darüber hinweg
  (`editor.onSlot`, `addHex(…, paint)`), das Werkzeug „Größe“ (X) stellt ein, wie weit der Rand
  reicht (`editor.rim`, nur Ansicht), und füllt ihn auf einen Klick (`fillRim`); `mapExtent` sagt
  die Ausdehnung. Leere Plätze sind nie Felder im Spielstand. **Palette** – jede Gruppe
  (Landschaften, Tiefland, Wälder …) lässt sich einklappen (`foldedGroups`, nur Ansicht); unter
  der Erde steht „Unter der Erde“ vorn und die Oberwelt ist zu, oben umgekehrt
  (`kindsByGroup(query, first)`). **Unterreich-Gelände** – ein Feld ist sechs Meilen weit, deshalb
  heißt das Grundgelände „Ganggeflecht“ (nie „Höhlengang“); dazu Massivfels (`SOLID_ROCK`),
  Offener Höhlenboden, Große Kaverne, Tropfsteinwald, Geröllfeld, Abgrund, Eishöhle, Versunkene
  Ruinen, Bergwerk (`HEX_KINDS`, Farben `--terrain-<art>`); was ein Feld weit ausfüllt, steht in
  `WIDE_CAVE_KINDS`. Eine freie Karte unter der Erde beginnt als Fels ohne Ausgänge
  (`blankArea`: `exits: []`, so gelten dort die Werkzeuge für Gänge), neue Felder dort ebenso;
  Massivfels auf einer Karte mit Gängen macht das Feld zu Fels (`fillRock`). **Der Pinsel gräbt**
  (Rückmeldung 20. 11.: „Die Gänge sollten ein smartes System sein, das sich quasi durch den Fels
  gräbt und dabei mittig bleibt“, `erkundung/dig.ts`: `digCave`): Auf einer Karte mit Gängen folgt
  ein Gang dem Strich von Feld zu Feld (verbunden ist nur, worüber die Maus fuhr – auch Felder,
  die eine schnelle Maus überspringt; beginnt er im Fels neben Offenem, schließt er dort an, am
  liebsten an ein Gangende), eine Höhle (`isWideCave`) wächst mit jeder Höhle nebenan zusammen
  und bleibt Höhle, wenn ein Gang durch sie führt, Massivfels schüttet zu (nie das Feld eines
  Ortes). Was sich dabei ändert, trägt `manual` und `dug`. Nie Ausgänge beim Malen von Hand
  setzen – immer über `digCave`.
  **Gebiet** – siehe „Hexkarte beleben“ (Umschalt + Ziehen wählt, rechts das Gebiet; kein eigenes
  Werkzeug mehr). Gespeichert bleibt `hex.regionId`. **Anlegen an
  Ort und Stelle auf der Hexkarte** (Ort, Gegend, Eintrag einer Linie, Landschaft; Ortswerkzeug,
  Gebiet, Inspektor, Palette): Die Auswahl merkt beim Anlegen den Stand der Felder
  (`create.onCreated` → `editor.noteCreated` → `rememberBeforeCreated`, `erkundung/created.ts`)
  und setzt beim „Rückgängig“ selbst nichts zurück (`onRevert={KEEP_FIELDS}`) –
  `takeFromSheets` holt zurück, was vorher auf den Feldern stand (`revertCreatedOnHexes`: Ort,
  Gegend, Flussname, Landschaft, ein verdrängter Ort), und Strg+Z/Strg+Y nehmen Verweise auf
  gelöschte Einträge heraus (`withoutMissingRefs`). Eine neue Auswahl auf der Hexkarte, die
  anlegt, bekommt beides. **Weg und
  Fluss sind Linien** (`domain/hexLines.ts`): Straße und Pfad sind ein Werkzeug („Weg“, S) mit
  Umschalter; gezogen wird von Feld zu Feld, verbunden ist nur, was gezogen wurde
  (`hex.roadLinks`, `hex.riverLinks`: Seiten 0–5; null = ältere oder erzeugte Karte, dann wie
  früher jeder Nachbar – gelesen immer über `linkSides`, gezogen über `markLine`/`connectLine`,
  radiert über `eraseLine`). Für die Regeln zählen weiter `hex.road` und `hex.river`. Ein Klick
  auf eine Linie wählt sie (`lineRun`, `editor.lineSel`); die gewählte bekommt einen Eintrag der
  Welt – gesucht oder angelegt (`hex.roadId`, `hex.riverId`, `setLineEntity`; ein Fluss heißt
  danach wie sein Eintrag) –, ihr Name steht auf der Karte (`namedLines`). **Gezeichnet** werden
  sie in `erkundung/HexLayers.tsx` (`LineLayer`): Kurven von Feldseite zu Feldseite, die Querung
  fest je Seite ein Stück neben der Mitte (`crossing`, `wobble` – nie `Math.random`); Fluss mit
  Ufer, Wasser und Glanz, Straße mit Rand und Belag, Pfad gestrichelt (`--hex-river*`,
  `--hex-road*`, `--hex-trail`). **Unterreich wie im Zielbild des Spielleiters** (20. 11.: „Gerade
  das Gangnetz und wie der massive Fels gebaut ist“): Unter der Erde (`isUnderground`: Felder mit
  Ausgängen oder Grundgelände Unterreich) sind die Felder nur Raster und Griff für die Maus
  (`polygon[data-under]`, durchsichtig); das Bild malt `CaveLayer` – Fels als durchgehende, gemalte
  Fläche (`#wf-hex-rock`, Textur `hexrock.webp`), darin Gänge und Höhlen als **ein** frei
  geformter Umriss mit klarer Kante (`erkundung/caveOutline.ts`; die erste Fassung aus verwackelten
  Kreisen und Bändern hat der Spielleiter verworfen: „janky“). `cavePlan` legt je Feld Formen in
  Feldgrößen aus – eine weite Höhle ein großer Kreis, der mit weiten Nachbarn zusammenwächst;
  **Gänge laufen mittig**: Sie queren jede Feldseite genau in ihrer Mitte und führen durch die
  Mitte des Feldes, mit zwei Ausgängen als ein glatter Bogen von Seite zu Seite, sonst als Stern
  um eine kleine Kammer (`PASSAGE_RADIUS` nach Art des Durchgangs; nie wieder versetzte Mitten
  oder Knicke) –, `caveOutline` lässt sie weich verschmelzen, schiebt den Rand mit festem
  Rauschen (`smoothNoise`, drei Lagen; bei Gängen schwach, damit sie in ihrer Bahn bleiben und
  nie abreißen) und gibt geschlossene Linienzüge zurück. Gezeichnet: Schatten, heller Rand, Boden
  (`ground.webp`), Schatten der Wand auf dem Boden, Tuschelinie; darauf See, Abgrund (ein Riss),
  Glut, Eis als eigene Umrisse (`POOL_KIND`). Nie wieder ein Filter über die Karte und nie Kreise
  oder gerade Bänder zeigen. **Was dort wächst oder liegt, ist ein eigener Boden, kein Zeichen**
  (Rückmeldung 20. 11.: „Die Zeichen passen auch nicht, es sollte das Gelände verändert werden,
  also eine andere Textur“): Pilzwald, Kristalle, Tropfsteine, Geröll, Ruinen und Bergwerk haben
  eine gemalte Bodenkachel (`CAVE_GROUND`, `ui/assets/hexkarte`), gezeichnet als Fläche aus den
  Formen ihrer Felder (`plan.grounds`), auf den Höhlenboden beschnitten, mit weichem Saum; die
  Palette zeigt dieselbe Kachel (`KindSwatch`). Eine neue Art mit eigenem Boden: Kachel in den
  Ordner, Eintrag in `CAVE_GROUND`. **Unter der Erde: Licht im Dunkeln** (Auftrag 20. 11.: „Das Unterreich
  sieht immer noch nicht so gut aus wie die Oberwelt. Lass dir nochmal was einfallen, du kannst
  völlig entscheiden“ – angesehen: sein Zielbild, heller Höhlenboden im grauen Fels, und
  Höhlenwelten aus Hex-Spielen). Oben ist die Karte schön, weil sie bunt und hell ist; unten ist
  es finster, und schön wird es durch Licht: Über dem Fels liegt Finsternis (`wf-hexcave__dark`),
  nur an den Höhlen ist er zu sehen (derselbe Stein noch einmal, als `Feather` weich
  auslaufend); der Höhlenboden ist hell (`floortint`), damit man das Gangnetz auf einen Blick
  liest; die Wand ist ein Band aus gebrochenem Stein (`#wf-hex-wall` aus der Geröll-Kachel) mit
  schroffer Kante (`caveOutline` mit `crisp`: feine Zacken unabhängig von der Breite, feiner
  `step`); und was leuchtet, wirft seinen Schein auf Boden, Wand und Fels (`CAVE_GLOW`: Pilze,
  Kristalle, Eis, Glut, See, Bergwerk – Verläufe `#wf-hex-glow-<ton>`, Farben `--hex-glow-*`,
  kein Filter). Eine neue leuchtende Art: Eintrag in `CAVE_GLOW`. Nie wieder ein gleichmäßig
  heller, flacher Fels. **Flächen im Höhlenboden** (Rückmeldung 20. 11. mit Bild: „Abgrund
  verbindet sich nicht richtig“, „auch Gluthöhlen sieht noch nicht gut aus“): See und Abgrund
  wachsen über Nachbarfelder zu **einer** Fläche zusammen (`joined`, breite Verbindung – nie
  wieder ein Gitter aus Rissen mit Inseln darin; nur ein einzelner Abgrund ist ein Riss), der
  Abgrund hat eine Kante aus Stein, der See nassen Boden am Ufer (`pool-lip`). Glutspalten und
  Eishöhle sind **Boden** (`CAVE_GROUND`: dunkler Basalt, blankes Eis), nie ein flacher Fleck;
  über dem Basalt liegt ein Netz schmaler, glühender Risse (Ton `magma`, von Feld zu Feld
  verbunden). **Anschließen beim Graben** („Stellen, wo der Gang nicht vernünftig an Höhlen
  anschließt“): Ein Gang, der als Sackgasse vor etwas Offenem endet, führt am Ende des Strichs
  hinein (`joinTunnelEnd` in `dig.ts`, aufgerufen in `onEnd` – geradeaus oder mit leichtem Knick,
  nie als Kehre oder Dreieck); eine Höhle, die neben ein Gangende gemalt wird, nimmt es auf.
  Unterwegs schließt ein Gang nirgends an. **Dasselbe Niveau unter der Erde** (Wunsch 20. 11.: „Genau das
  Qualitätslevel auch fürs Unterreich“): Fels, Höhlenboden, Wasser und Eis sind gemalte Kacheln
  aus derselben Hand (`ui/assets/hexkarte/cave-*.webp`); die Wand hat Stärke – ein Band aus
  hellem Stein mit dunkler Kante (`rim-ink`, `rim`, Muster `#wf-hex-wall`), um jede Höhle wird
  der Fels dunkler (`shade`). Der Boden liegt tiefer, das Licht kommt von oben links wie bei
  allen Zeichen: Die Wand oben links wirft Schatten auf den Boden (`cast`: derselbe Umriss,
  versetzt, auf den Boden beschnitten), die Wand unten rechts steht im Licht (`lit`). In den
  Höhlen stehen gemalte Gruppen (`CAVE_SYMBOLS`, `ui/assets/hexkarte/unten`: Riesenpilze,
  Kristalle, Tropfsteine, Geröll, Ruinen, Bergwerk, `floor` für Kleinigkeiten auf blankem
  Boden) – als zweite Schicht `SymbolLayer where="cave"` über dem Gangnetz, nie auf Fels oder
  in Gängen, beim Spielen nur auf Entdecktem. **Unten wird gestreut, nicht gesetzt**
  (Rückmeldung 20. 11.: „Das hat noch einen komischen Look, gerade mit den einzelnen Pilzen“ –
  eine einzelne Gruppe mitten im Feld wirkt wie ein Aufkleber): `fit.scatter` verteilt viele
  kleine Stücke über das Feld, eines in der Mitte und sechs im Ring (`RING` = ein Drittel des
  Wegs zum Nachbarn, so ergibt sich über Nachbarfelder ein gleichmäßiges Netz; zur Wand hin
  näher, `RING_AT_WALL`), `share` gilt je Platz – ein Pilzwald wächst zusammen wie oben ein
  Wald. Nie wieder ein einzelnes Zeichen in der Mitte einer Höhle. Der eigene Boden der Art bleibt
  darunter. **Die Oberwelt: ruhiger Boden, gemalte Zeichen** (Frage des
  Spielleiters, 20. 11.: „Wie kriegen wir hochqualitative Maps hin? … einen detaillierten,
  schönen, hochqualitativen Stil, mit dem man wirklich schöne Maps bauen kann – aber damit nicht
  viel Arbeit hat“; die Probe hat er angenommen: „Das sieht deutlich besser aus“). Zwei Schichten:
  (1) **Boden** (`erkundung/HexGround.tsx`): `LAND_GROUND` gibt jeder Art der Oberwelt eine
  gemalte Kachel (`ui/assets/hexkarte/oben`) – nur für das, was flach liegt (Gras, Sand, Wasser,
  Felder, Sumpf); was aufragt, trägt einen schlichten Boden in der Farbe seiner Art (`tint`). Die
  Felder sind nur noch Raster und Griff für die Maus (`polygon[data-land]`, durchsichtig),
  Unentdecktes liegt unter einem Schleier. `GroundLayer` malt erst jedes Feld und lässt dann – in
  der Reihenfolge von `LAND_GROUND`, Wasser zuunterst – das höhere Gelände frei geformt über das
  tiefere greifen (derselbe gerechnete Umriss wie unter der Erde, je Art gemerkt) und weich
  auslaufen (`Feather`: Lagen desselben Bodens ohne Filter – „Die Biome sollten … nicer
  blenden“); vor jeder Küste liegt ein Ufersaum (seichtes Wasser und eine helle Linie, `shore`,
  nur auf dem Wasser). (2) **Zeichen** (`erkundung/HexSymbols.tsx`): gemalte, freigestellte
  Gruppen – Bäume, Berge, Hügel, Häuser, Ruinen, Vulkan, Schilf, Dünen, Palmen, Eis – in
  `ui/assets/hexkarte/bild` (`<art>-<nummer>.webp`, geladen über `LAND_SYMBOLS`). Wer „Wald“
  malt, bekommt Bäume: Je Feld steht eine Gruppe, gewählt und versetzt nach fester Regel
  (`fixed`, nie `Math.random`), sie ragt über die Feldkante (`FIT`: Breite, Fuß, `share` für
  Vereinzeltes), gezeichnet von oben nach unten, nie gespiegelt (Licht von oben links). Die
  Palette zeigt Boden und Zeichen (`KindSwatch`). **Nie wieder** Gelände nur als Fläche von oben
  (Baumkronen-Teppich: „verschwommen … die Wälder passen irgendwie nicht“), flache Farbfelder
  oder Strichzeichen auf der Oberwelt. Ein neues Zeichen: Datei in den Ordner; eine neue Art:
  Eintrag in `LAND_GROUND` an der Stelle ihrer Höhe, bei Aufragendem dazu Zeichen (der Test
  verlangt beides).
  **Malen ohne Störung:** Ein Strich ist ein Schritt für „Rückgängig“ (Leiste, Strg+Z), aber
  keine Meldung mehr nach jedem Strich; bei Pinselgröße ab 2 zeigt `BrushGhost` unter dem Zeiger,
  welche Felder ein Strich träfe (`editor.brush`, eigener kleiner Zustand – die Karte zeichnet
  sich bei einer Mausbewegung nie neu). Auf einer Karte ohne Gänge ist offen, was nebeneinander
  liegt und kein Fels ist (`openings`). Beim Spielen ist Unentdecktes nur eine Ahnung
  (`data-dim`). Die Texturen kommen aus `ui/assets/dungeon`; die Regeln rechnen weiter mit Feldern
  und Ausgängen. Zeichen für Kletterei, Abbruch und Verborgenes bleiben an der Seite, Schächte als
  Dreieck (`Passages`).
  **Die Hexkarte wird simuliert, nicht gedruckt** (Entscheidung 17. 11.: keine Feldnummern, kein
  gedruckter Schlüssel – der Schlüssel steht am Feld). **Drei Schichten je Feld** (Wunsch 17. 11.:
  „Wie machen wir die Hexkarte interessant für die Spieler?“ – „nicht jedes Hex darf mit allem
  voll sein“, `domain/afar.ts`): **von fern** (`hex.afar`, nur oben; Reichweite nach dem Feld der
  Gruppe `AFAR_RANGE`: Berge sechs, Hügel vier, offenes Land drei, Wald und Sumpf eins; gesehen
  über `afarFrom`, einmal gemerkt in `hex.sighted` – `newSightings`/`markSighted` beim Schritt,
  in `placeParty` und `syncArea`; Halt `sighted` „In Sicht“ mit Himmelsrichtung `bearing`),
  **beim Betreten** (Besonderheit, Ort, Vorbereitetes, Witterung) und **beim Durchsuchen**
  (`hex.hidden`, `hex.searched`): Durchsuchen dauert so lange wie das Durchqueren zu Fuß
  (`searchMinutes`), auf der Hexkarte über `searchHex` (Begegnungen über `rollEncounters`),
  unterwegs über `searchOnJourney` (eine Prüfung auf den Begegnungen der Gegend, die Reise kommt
  nicht voran, Halt `search`); Gefundenes steht in der Chronik. Leere Felder sind gewollt.
  **Würfeltabellen der Erzeuger** (Wunsch 17. 11.: „Man trägt einfach die Dinge ein, die man dort
  möglich sieht … man muss nicht 2W6 machen, auch 37 Einträge sind fine“): Eine Tabelle ist eine
  Liste, eine Zeile je Möglichkeit, jede gleich oft (`domain/rollTable.ts`: `readTable`,
  `pickFrom`; „3×“ macht häufiger, eingefügte Bereiche „1–3:“ zählen als Häufigkeit). Gespeichert
  als `RollTable` mit `kind: 'generator'` und `slot`; Vorgaben in `erkundung/tables.ts`
  (`DEFAULT_TABLES`: Fundstellen, Fundstellen unter der Erde, Verborgenes, Besonderheiten je
  Gelände, Höhlen, Sackgassen – nur Beiwerk in eigenen Worten); was gilt, sagt `generatorTables`
  (eigene vor Vorgabe), geändert über `erkundung/tableActions.ts` (`saveGeneratorRows`),
  Einstellungen → „Würfeltabellen“ – als echte Tabelle mit Zeilen (Nr., Eintrag, bei Fundstellen
  „Von fern“ und „Verborgen“, Häufigkeit), nie als Textfeld (Wunsch 17. 11.: „Es müssen Tabellen
  sein, keine Textfelder“); neue Zeile über `NewLine`. Ein Eintrag darf sagen, was man von fern (unter der Erde: von nebenan) sieht
  und was verborgen liegt: „Ein Köhlerlager (von fern: eine Rauchsäule) (verborgen: …)“
  (`entryParts`). Der Erzeuger (`placeFindings` in `generate.ts`) legt höchstens eins je Feld:
  Besonderheit (`FEATURE_SHARE`), Fundstelle (`SITE_SHARE`, mindestens drei Felder auseinander)
  oder Verborgenes (`HIDDEN_SHARE`, nie nebeneinander); unter der Erde Fundstellen nur in Gängen
  und Kreuzungen. Erzeugtes hat kein `manual`; Neu würfeln behält nur, was der Spielleiter ans
  Feld geschrieben hat. Neue Erzeuger nehmen ihre Listen über einen neuen Platz in
  `DEFAULT_TABLES`, nie fest im Code. Häufigkeit ist überall ein Wort (`FREQUENCIES` in
  `domain/roaming.ts`: häufig 4, gelegentlich 2, selten 1; Baustein `FrequencySelect`), die
  Vorgaben stehen auf „gelegentlich“ (`defaultTable`).
  **Begegnungstabellen der Gegenden** (Wunsch 17. 11., nach Vorbildern wie dem Alexandrian-
  Hexcrawl, aber schlank: „Das ist fast schon zu viel“): je Zeile nur Was, Häufigkeit, Wann
  (tags, nachts; unter der Erde ohne Wann) – als Tabelle in „Unterwegs hier“
  (`reise/TravelSection`, `saveRegionRows`, `regionRows`; die Prüfung als Wort statt „W20 ab“,
  `setRegionTableDc`). Was zum Wesen gehört, steht im Bestiarium (`creature.roaming`: wie viele
  man trifft, woran man es vorher merkt, wann es unterwegs ist – Abschnitt „Unterwegs“ im
  `CreatureEditor`, geerbt über `roamingOf`) und in den Beständen (der Bau, `lairOf`, mit den
  Bewohnern, die noch übrig sind). Eine Zeile mit genau dem Namen eines Wesens hängt daran
  (`creatureNamed`, `row.creatureId`). Gewählt wird über `pickRow` (Häufigkeit, Tageszeit
  `isNightAt`, „Wann“ der Zeile vor dem des Wesens), beschrieben über `meetingOf`/`meetingLine`
  („Sporenläufer (4) · vorher: … · aus: Brutkammer (noch 7)“) – unterwegs in `rollTables`,
  auf der Hexkarte in `rollEncounters`. Nie Anzahl oder Spuren in die Tabelle schreiben, wenn
  sie zum Wesen gehören. Ein Fluss ohne Straße oder Pfad hält die Reise einmal beim Betreten (Halt
  `river`). Orientierung abseits von Wegen (freie Strecke oder Feld ohne Straße): einmal am Tag
  ein Halt `navigate` (`navigationAt`, SG der Gegend `place.navDc` – leer = Vorschlag nach
  Gelände `SUGGESTED_NAV_DC`, 0 = nie); „Verirrt“ würfelt den Umweg (`getLost`, 1W6 Stunden),
  den die nächste Etappe kostet (`detour`: Zeit vergeht, kein Fortschritt). Sicht nach Gelände
  (`sightRadius`, `seenFrom`: Berge drei Ringe, Hügel zwei, Wald und Sumpf nur das eigene Feld,
  unter der Erde ohne Licht nur das eigene Feld). Orte auf die Karte: „Was ist hier?“ im Feld,
  „Noch nicht auf der Karte“ zum Ziehen und „Orte aus der Welt“ (`placeWorldPlaces`: Orte mit
  Lage auf ihr Feld, besetzte Felder bleiben) – siehe „Hexkarte beleben“. Ein Werkzeug „Ort“
  gibt es nicht mehr.
  Das Mausrad über der Karte vergrößert und verkleinert um die Stelle unter dem Zeiger (Umschalt:
  seitlich rollen); die Karte passt sich beim Wechsel der Ansicht in ihre Fläche ein, bis man
  selbst vergrößert hat (`fitZoom`, `zoomedByHand`). Größe, Rollstelle, Ebene, Auswahl, Werkzeug,
  Pinsel und Verlauf merkt sich jede Karte bis zum Neustart (`mapViews`, `viewMemory` in
  `erkundung/prep.ts`; nur Ansicht, nie Spielstand) – Hineinzoomen und zurück verliert nichts.
  Der gemerkte Verlauf gilt nur für dieselben Felder (`keptHistory`, `historyOf`): Haben Reise
  oder Abgleich sie inzwischen geändert, beginnt er leer. Die gemerkte Ebene weicht der Ebene der
  Gruppe, wenn diese seither gewechselt hat (`keptLevel`).
  **Freie Karten, Landschaften, Beleben, Hineinzoomen** (Wunsch 17. 11.: „Karten in
  verschiedenen Maßstäben … Unsere Gelände funktionieren ähnlich wie Biome … beleben … die
  Hexkarte des Waldes erstellen“, `erkundung/freeMap.ts`, `domain/landscape.ts`): Eine **freie
  Hexkarte** (`blankArea`, „Freie Karte“ im Fenster „Neue Hexkarte“) hat Breite × Höhe, einen
  eigenen Maßstab (`SCALE_PRESETS`, frei in Meilen/km/m; in Worten `scaleWords`) und ein Gelände
  oder eine Landschaft als Grund. Eine **Landschaft** ist eine Kategorie der Welt (`landscape`:
  `base` für die Regeln, `look` eine Geländeart, `slow`, `dwellerIds`), gemalt mit dem
  Gelände-Pinsel (`hex.landscapeId`, `paintOfLandscape`, im Editor `brushPaint`); angelegt an Ort
  und Stelle aus der Palette („+ Neue Landschaft“, über `addFromWriting`, mit Gelände und Aussehen
  der gewählten Art). Die 46 Geländearten bleiben die Palette; eine Landschaft gleichen Namens
  malt sich statt ihrer (`landscapeOfKind`). Wer dort lebt, sagt `dwellersOf` – an der
  Landschaft eingetragen oder am Tier als Lebensraum; nur Wesen mit Werten im Bestiarium.
  **Beleben** (`lairPlan`, `populateArea`) setzt je Landschaft und Bewohner so viele Baue, wie
  Reviere auf die gemalte Fläche passen (`creature.roaming.territoryKm2`, geerbt über
  `territoryOf`, sonst `DEFAULT_TERRITORY_KM2`), fest je Karte, nur was fehlt – als Bestände mit
  Lage auf der Hexkarte (`stock.at`, `stock.generated`), noch ohne Ort; „Als Ort anlegen“
  (`lairToPlace`) macht einen zum Platzhalter-Ort auf seinem Feld. **Hineinzoomen** (`zoomArea`,
  `ZoomButton`): ein Feld als feinere Karte (`zoomFactor`: 6 Meilen → 1 Meile → 100 m), Felder
  erben Gelände, Art, Landschaft und Gegend des groben Feldes unter ihrer Mitte; die Karte
  merkt ihr Feld (`area.parent`, wiedergefunden über `zoomOf`, zurück über `ZoomBack`).
  **Verirren mit Richtung**: Auf der Hexkarte zeigt `Orientation` den SG (`hexNavigation`);
  „Verirrt“ (`setLost`, `area.party.lost`) lässt jeden Schritt eine Seite neben dem gewollten
  Feld ankommen (`veerHeading` in `planStep`, `step.veered`), bis „Zurechtgefunden“. Unterwegs
  würfelt `getLost` Richtung und Umweg (`journey.lostHeading`); der Umweg führt auf der Hexkarte
  sichtbar dorthin und zurück (`wanderOnMap`) und steht mit Himmelsrichtung (`HEADING_LABEL`) in
  der Chronik.
  **Unterreich-Hexkarten** (Wunsch 17. 11.: „Es ist leichter, ein extrem smartes System dumm zu
  machen, als ein dummes smart“; erst nur unter der Erde): sechs Meilen je Feld
  (`SIX_MILES_KM`). Ein Feld hat Ausgänge (`hex.exits`: null = alle sechs offen wie oben, leere
  Liste = Fels; Seiten 0–5, 6 hinauf, 7 hinab; Arten Gang, Engstelle, Kletterei, Wasser,
  verborgen, Abbruch) und eine Ebene (`hex.level`). Gefragt wird immer über `domain/passages.ts`
  (`passagesFrom`, `passageBetween`, `setPassage` – beide Seiten –, `cheapestPath`, `isRock`,
  `isJunction`); Schlüssel mit Ebene über `hexKey`/`sameHex`, nie nur q und r vergleichen. Der
  Erzeuger `generateCaves` (`domain/caves.ts`, gedacht auch für Verliese) folgt dem Jaquaying:
  Knoten, natürliche Nachbarn, Baum plus Schleifen, gewundene Gänge, Höhlen mit vier bis sechs
  Ausgängen, Sackgassen, Schächte an Stellen, die sich nicht decken (einer immer beidseitig), ein
  Fluss durch eine Höhle, verborgene Abkürzungen, Umwege um jede Engstelle (`bypassBridges`);
  dazu Wege mit verschiedenem Charakter (`characterRoutes`: der kürzeste verlangt Kletterei oder
  Wasser, ein zweiter ist länger und leicht) und große Szenen (Schächte lieber in Höhlen, der Fluss
  durch eine Höhle mit Schacht); geprüft wird auf zwei getrennte Wege, Schleifen und diese Wahl
  (`CaveQuality`: `routes`, `loops`, `choice`, `scenes`), sonst nächster Versuch. Erzeugt wird nur Gestalt. Reisen gehen nur durch Gänge (`routeTo`, `stepProblem` →
  `wall`, `passageMinutes`; Unterwegs über `caveTrail`), Orientierung nur an Kreuzungen, Halt
  `passage` an Kletterei, Wasser, Schacht, Abbruch. **Witterung** (`domain/senses.ts`,
  `sensesAt`): was die Gruppe aus den Gängen ringsum bemerkt – das Wort des Spielleiters am
  Feld (`hex.sign`), sonst `FEATURE_SIGNS`, Fluss, Schacht, Art des Durchgangs; dazu für die
  Spielleitung Ort und Vorbereitetes; nie das Feld, aus dem die Gruppe kam. Bearbeiten unter der
  Erde: Werkzeuge Gang (ziehen, `digBetween`), Fels (`fillRock`), Schacht (`toggleShaft`).
  Diese Werkzeuge setzen `hex.dug`: Neu würfeln erzeugt das Netz neu, behält die Ausgänge solcher
  Felder (auf beiden Seiten) und alles, was an Feldern eingetragen ist; Orte auf der Karte gehen
  als feste Knoten in den Erzeuger (`GenerateInput.pinned`), damit Gänge zu ihnen führen.
  **Freie Karte mit Gangnetz** (Wunsch 27. 11.: „sehr simpel Hexkarten machen … erstmal nur die
  Unterreich-Karte“): „Neue Hexkarte → Unter der Erde“ wählt „Mit Gangnetz“ (Vorgabe) oder „Leer
  (nur Fels)“ (`blankArea`), dazu die Dichte leer, spärlich, belebt (`Density`,
  `DENSITY_SHARES` in `freeMap.ts`). `caveArea`/`caveHexes` legen das Netz auf die Fläche
  (`generateCaves` mit zwei fernen Randfeldern als Start und Ziel, eine Ebene, `area.seed`, ohne
  `fromId`/`toId`) und statten es über `furnishCaves` (`generate.ts`) aus – dieselbe Ausstattung
  wie auf der Reise, die dort unverändert bleibt. Jede Höhle hat eine weite Art (`caveKind`:
  Gepräge aus dem Text, sonst Kaverne bei sechs Ausgängen und Rauschen – Pilzwald, Kristalle,
  Abgrund, Eis, Tropfsteine, Geröll, Offener Höhlenboden); **Ruinen und Bergwerk erzeugt Wayfarer
  nie** – sie sind Werke von Leuten und kommen vom Spielleiter. **Vorschläge liegen getrennt**:
  Was eine freie Karte an Besonderheiten, Fundstellen und Verborgenem bekommt, steht nur in
  `hex.proposal` (`placeFindings(…, { propose })`); kein Leser am Tisch (Witterung, von fern,
  Durchsuchen, Halte, `HexFacts`) sieht es, erst Annehmen schreibt es in `feature`, `sign`,
  `afar`, `hidden` und setzt `manual`. Weggeklicktes merkt `hex.declined` (am Feld, nicht in
  `state.dismissed` – es gehört zur Karte). Ein Bau als Vorschlag ist `stock.proposed` (zählt am
  Tisch nicht); ein Dungeon hängt über `dungeon.placeId` an seinem Ort. Neu würfeln geht auf
  freien Karten mit Gangnetz auch (`isFreeCaveMap`, Knopf nur bei `canReroll`): neues Netz auf
  derselben Fläche, Gegrabenes, Angenommenes, Orte, Notizen und `declined` bleiben, alte
  Vorschläge fallen weg.
  **Feld anklicken = alles da** (unter der Erde, `HexInspector` → `CaveOne`): Ein Klick mit
  „Auswählen“ zeigt rechts das ganze Feld – was es ist (`roleOfHex`/`roleWords`: Fels, Gang,
  Sackgasse, Kreuzung, Höhle), Gelände als Kacheln (`CaveKindTiles`; ein Klick gräbt über
  `paintCells`, auch Ruinen und Bergwerk von Hand), „Was hier ist“ mit Fundstelle und
  Verborgenem (`ProposalRow`: leer = Feld zum Schreiben und „Vorschlag“; Vorschlag = gedämpft mit
  „Annehmen“, „Anderer“, „ד; gültig = Feld und „Neu würfeln“), Baue, „Ort hierher“
  (`freeUndergroundPlaces` in `inspect.ts`: Orte unter der Erde ohne Feld, die der Gegenden
  zuerst – nur geordnet, die Auswahl daneben findet jeden Ort), Notiz; Gegend, Witterung von
  Hand, Gefahr, Vorbereitetes unter „Mehr“. Alles Rechnen in `erkundung/proposals.ts`
  (`acceptPart`, `declinePart`, `acceptAll`, `declineAll`, `writeField` – wer selbst schreibt,
  dessen Text gilt –, `proposeFor` aus `generatorTables` mit `seedOf(area.seed, 'vorschlag', …,
  nonce)`, der Anlass aus `freshSeed()`; Tafeln: Höhle `feature:cave`, Sackgasse
  `feature:deadend`, sonst `site:underdark`, Verborgenes `hidden`). Nie Vorschläge an diesen
  Funktionen vorbei schreiben oder am Tisch lesen. Mehrere Felder: „Vorschläge annehmen /
  verwerfen“. Ein gewähltes Feld bleibt gewählt, während ein Pinsel malt, und steht wieder
  rechts, sobald „Auswählen“ gewählt ist. Beim Vorbereiten trägt ein Feld mit Vorschlag einen gestrichelten Rand
  (`data-proposed`, `.wf-erk-proposed`), beim Spielen nie.
  **Bewohner unter der Erde** (`domain/landscape.ts`): Wer hausen kann, sagt `caveDwellers` – die
  Wesen der Begegnungstabellen von Feld, sonst Karte, sonst Gegend (`tablesAt`), sonst Wesen mit
  einem Lebensraum unter der Erde (`habitatsOf`, `livesBelow`/`UNDERGROUND_HABITATS`; nie Einzelne,
  nur Wesen des Bestiariums). Wo, rechnet `cavePlan` (Dichte `LAIR_FACTOR`, Revier `territoryOf`,
  höchstens jedes vierte offene Feld, `caveLairSpot`, nie auf Weggeklicktem); `lairPlan` (Beleben)
  und `cavePlan` teilen sich `planLairs` – Felder immer mit Ebene vergleichen. Angelegt als
  Vorschlag über `proposeDwellers` (`stock.proposed` + `generated`; beim Anlegen mit Gangnetz und
  am Feld „Vorschlag“), angenommen über `acceptLair`, „ד über `declineLair` (`hex.declined`
  'dweller' – bewusst am Feld, nicht in `state.dismissed`), `lairToPlace` nimmt den Vorschlag
  mit an. **Ein Vorschlag zählt am Tisch nie** (`isLairProposal` in `domain/stock.ts`: `lairOf`,
  `stocksHere`, `fieldFromStock`). Der Weg von Hand („Von Hand eintragen“) bleibt immer offen.
  **Verbindungen** (Auftrag 27. 11.: „die ganzen Stellen miteinander vernünftig verbinden“) –
  jede genau einmal gespeichert: Ort ⇄ Feld nur über `hex.placeId`/`hex.regionId`, gelesen über
  `hexSpotsOf` (`domain/hexSpots.ts`; Seite des Ortes „Auf der Hexkarte“, `welt/OnHexMaps`,
  Block `hexmaps` in `pagePlan`); angesprungen über `focusOn({ type: 'hex', areaId, q, r, level })`
  – die Hexkarte öffnet die Ebene und wählt das Feld (auch von Beständen mit `stock.at` und vom
  Dungeon aus). Begegnungen auf der Hexkarte: `fieldTables` (Feld, Karte, Gegend) für
  `rollEncounters` und die Zeile „Begegnungen hier“; `lairOf(…, area)` nennt angenommene Baue auf
  Feldern der Gegend. Dungeon ⇄ Ort ⇄ Feld: nur `dungeon.placeId` (`setDungeonPlace`, „Gehört zu“
  im Kopf des Dungeons) und am Feld `hex.placeId`; `dungeonOnHex` (`dungeons/actions.ts`) legt
  ihn über seinen Ort aufs Feld (fehlt er, Platzhalter über `addFromWriting`), gelesen über
  `dungeonsOfPlace`. Hexkarten stehen in der Suche (`hexmap`).
  **Karte füllen** (Knopf im Kopf beim Vorbereiten, nur auf Karten mit Gängen, `FillMap`; Menü
  spärlich/belebt, danach eine Meldung mit Rückgängig, kein Dialog): `fillPlan` (`proposals.ts`)
  bringt die Karte bis zur gewählten Dichte – je Sorte (Gepräge der Höhlen und Sackgassen,
  Fundstellen in Gängen und Kreuzungen mit `SITE_SPACING`, Verborgenes nie nebeneinander) zählt,
  was schon dasteht, gültig oder vorgeschlagen; gewürfelt wird nur der Rest über `proposeFor`, nie
  auf Feldern mit Ort, eigenem Text, Notiz, Vorbereitetem, `manual` oder `declined`. Gestalt und
  Arten bleiben. `fillArea` (`actions.ts`) macht daraus einen Schritt mit den fehlenden Bewohnern
  (`proposeDwellers`) und räumt vorgeschlagene Baue auf Fels weg. Ohne Auswahl stehen im
  Inspektor „N Vorschläge auf der Karte“ mit „Alle annehmen“, „Alle verwerfen“ (`settleProposals`,
  Baue über `hex.declined` 'dweller') und „Zeigen“ (`mapProposals`).
- **Dungeons** (`dungeons/`, `domain/dungeon.ts`, `features/dungeons`, eigener Eintrag „Dungeons“
  in der Navigation; Wunsch des Spielleiters, 18. 11. 2026): Ein Dungeon ist jeder Ort mit Räumen
  und Ebenen (Haus › Erster Stock › Schlafzimmer, Bucht › Ebene 1 › Lagerhalle), gebaut auf einem
  Raster von fünf Fuß (`dungeon.cellFeet`). Vorbilder: Karten- und Event-Editor von RPG Maker,
  Aussehen wie Dungeonscrawl, später ein Brett wie in den Shadowrun-Spielen (Gruppe ziehen,
  fließend in Runden wechseln). **Schritt 1 ist nur der Editor – er steht für sich:** nichts
  verweist auf Artikel oder das Bestiarium („eventuell brauchen wir keine Artikel für Dungeonräume
  mehr“); mit der Welt verbunden ist ein Dungeon nur über seinen Ort (`dungeon.placeId`, siehe
  „Verbindungen“ bei den Hexkarten). Die Reihenfolge danach:
  Erkunden (Figuren, Sicht, Licht, Zeit), Dinge (Auslöser, Schalter), Bewohner, Runden,
  Spieleransicht. **Das Raster ist nicht nur ein Bild:** Ein Feld ist Boden (`level.tiles`:
  Boden, Geheimgang, Geröll, Wasser, Abgrund) oder Fels (kein Eintrag); ein Raum ist eine Fläche
  (`level.roomOf`, `level.rooms`); auf Kanten sitzen Wand, Durchgang, Tür, Geheimtür, Gitter
  (`level.edges`, Schlüssel über `edgeKey` – „x,y,n“ oben, „x,y,w“ links). Was zwischen zwei
  Feldern liegt, sagt einzig `edgeBetween` – nie selbst über `edges` rechnen: Zwischen Räumen,
  zwischen Raum und Gang und um jeden Geheimgang steht von selbst eine Wand; ob man durchkommt,
  sagt `canPass` (Geheimtüren nur mit `secrets`). Ein Gang, der in einen Raum gezogen wird,
  bekommt dort einen Durchgang, ein Geheimgang eine Geheimtür (`digPath`). Fallen
  (`level.traps`: Auslöser-Felder, „zu bemerken von“ – leer = ringsum, `trapSpots` –, SG zum
  Bemerken und Entschärfen, Rettungswurf, Schaden und Wirkung in den Worten des Spielleiters),
  Etagenwechsel (`level.stairs`: Treppe, Leiter, Schacht, Falltür, Portal; verbunden nur über
  `linkStairs` – das Gegenstück entsteht dort, die Richtung folgt der Lage der Ebenen;
  `healStairs` löst, was kein Gegenstück mehr hat) und Markierungen (`level.markers`). Fels
  nimmt mit, was darauf lag (`paintTiles(…, null)`). Was noch nicht zusammenpasst, sagt
  `dungeonNotes` (Etagenwechsel ohne Ziel, Tür in den Fels, Raum ohne Zugang) – nur Hinweise.
  **Mehr Formen** (Wunsch 18. 11.: „runde Räume, Räume die zwei Etagen spannen“, „Gänge die
  zwei Felder breit sind, Türen die doppelt sind“): Ein runder Raum ist eine Ellipse im Rechteck
  (`room.round`, Felder über `roundCells`) – rund gilt er nur, solange seine Felder genau die der
  Ellipse sind (`roundOf`, nie `room.round` direkt); gezeichnet wird dann die Ellipse statt der
  Feldkanten, die Regeln rechnen weiter mit Feldern. Ein Raum über mehrere Ebenen ist derselbe
  Raum auf jeder (`room.spanId`, `roomSpan`, angelegt über `extendRoom`: darüber Luftraum,
  darunter Boden; Name und Notiz über `patchRoomEverywhere`). **Luftraum** (`air`) ist offen
  nach unten: Man sieht die Ebene darunter, betreten kann man ihn nicht (`isWalkable`); eine
  Galerie malt man als Boden hinein. Dazu Brücke (`bridge`), Fenster, Vorhang, Scheintür,
  Wendeltreppe und Einrichtung mit eigenem Zeichen (`marker.kind`, `DUNGEON_THINGS`: Säule,
  Statue, Altar, Truhe, Hebel, Brunnen, Feuer, Tisch, Bett, Sarg, Kiste, Thron, Notiz). Gänge
  malt der Boden-Pinsel in jeder Breite; `digPath(…, size)` öffnet einen Raum auf ganzer Breite.
  Gleiche Öffnungen nebeneinander in einer Linie sind **eine** (`edgeRun`: zwei Türen = Doppeltür,
  `edgeName`) – geändert und entfernt nur über `patchEdgeRun`/`removeEdgeRun`, gezeichnet einmal.
  Räume zieht man mit „Auswählen“ an eine andere Stelle (`moveRoom`: Türen, Fallen, Einrichtung
  ziehen mit; in fremden Boden hinein geht es nicht). Alle Ebenen eines Dungeons teilen sich eine
  Ansicht – beim Wechsel bleibt alles an seiner Stelle.
  **Spielen** (Schritt 2, Wunsch 18. 11.: „vom Vorbereiten eines Dungeons bis zum Spielen“;
  `domain/dungeonPlay.ts`, `dungeons/usePlay.ts`, `PlayPanel.tsx`; Umschalter „Vorbereiten /
  Spielen“ im Kopf): Der Stand am Tisch liegt in `dungeon.play` neben dem Gebauten und ändert es
  nie – Türen der Gruppe stehen in `play.doors`, gelesen wird die Ebene über `playLevel`, für die
  Spieler über `playerLevel` (nur Gesehenes, unbekannte Geheimtüren als Wand). Der erste Klick
  stellt die Gruppe auf (`startPlay`; Figuren aus den Gefährten in Marschordnung mit
  Bewegungsrate, Dunkelsicht, passiver Wahrnehmung – `heroesOf`; ohne Gefährten vier freie
  Figuren). Ein Klick auf ein Feld bewegt die Gewählten (ohne Auswahl alle; `moveTokens`): Weg
  über `routeBetween` (auch schräg, nie um Mauerecken; bekannte Fallen werden gemieden), die
  anderen folgen auf der Spur, Zeit vergeht mit der Strecke (`play.seconds`, 30 Fuß je sechs
  Sekunden, Geröll und Wasser doppelt), die Sicht wächst mit (`visibleCells`: freie Sicht und
  Dunkelsicht, Licht auf dem Feld – Fackel, Laterne, Zauber der Figuren, Feuer der Karte – oder
  eine helle Ebene `level.lit`; gemerkt in `play.seen`). **Halt** von selbst (`Halt`): geschlossene
  oder verschlossene Tür, Falle bemerkt (passive Wahrnehmung ≥ SG auf einem Feld, von dem sie zu
  bemerken ist) oder ausgelöst, Geheimtür oder verborgener Etagenwechsel bemerkt (zehn Fuß),
  Raum mit Notiz zum ersten Mal betreten, Gegner in Sicht, Licht erlischt, Bewegung aufgebraucht.
  Ohne SG bemerkt niemand etwas von selbst; „Durchsuchen“ (zehn Minuten, `hiddenNear`) nennt, was
  verborgen ist, mit dem SG – gewürfelt wird am Tisch, der Spielleiter klickt „Gefunden“. Eine
  Falle, die ausgelöst hat, löst nicht von selbst wieder aus (`trapArmed`), bis „Wieder scharf“.
  Etagenwechsel über `useStair` (Ankunft am Gegenstück), Türen über `setDoor` (auf ganzer
  Breite). **Runden** (`startRounds`, `nextTurn`, `turnOrder` nach `token.init`): Nur wer am Zug
  ist, bewegt sich, höchstens seine Bewegungsrate; nach dem Letzten vergehen sechs Sekunden.
  **Nie ein Verbot:** Jede Figur lässt sich von Hand ziehen (`placeToken`, ohne Regeln und Zeit),
  alles lässt sich von Hand als gefunden, offen, entschärft setzen; „Zurück“ (Strg+Z) nimmt den
  letzten Schritt am Tisch zurück, „Neu beginnen“ nur den Stand. Die Zeit des Dungeons ist
  eine eigene Uhr – sie stellt die Weltzeit nie von selbst vor.
  **Bewohner und Schalter** (Schritte 3 und 4 in schlanker Form, 18. 11.): Ein Bewohner
  (`level.dwellers`, Werkzeug „Bewohner“, Taste G) steht an seinem Platz, geht eine Runde über
  Wegpunkte (`route`) oder geht auf die Gruppe los, sobald er sie bemerkt (`BEHAVE_LABEL`); dazu
  Bewegung, Trefferpunkte, Initiative-Bonus, Notiz – Werte aus dem Bestiarium folgen. Beim
  Aufstellen wird er eine Figur (`token.dwellerId`). `stirFoes` bewegt die Bewohner, während
  Zeit vergeht (Runde in halber Rate, Jagd in voller; Türen öffnen sie nicht) und lässt sie
  aufmerken, wenn sie einen Gefährten sehen (`token.alert`, Halt `alert`; im Dunkeln 60 Fuß) –
  aufgerufen aus `moveTokens` und `passTime`, nie in Runden; dort geht der Gegner am Zug über
  `foeTurn` auf den Nächsten zu. Ein Ding der Einrichtung kann wirken (`marker.links`, im Editor
  „Wirkt auf … Ziel wählen“, `toggleMarkerLink`, in Worten `linkWords`): „Benutzen“ am Tisch
  (`useMarker`) öffnet oder schließt Türen und Gitter, zeigt und öffnet Geheimtüren, entschärft
  Fallen, entriegelt Etagenwechsel (`play.unlocked`). Figuren führen Trefferpunkte (`token.hp`,
  0 = besiegt, bewegt sich nicht mehr von selbst); „Initiative würfeln“ (`rollInits` mit
  `fairDie`) würfelt nur, wo keine steht. Die Minuten des Dungeons übernimmt „Übernehmen“ in die
  Weltzeit (`unsyncedMinutes`, `markSynced`, über `advanceAndReport`) – nur auf Klick.
  Beim Spielen öffnet die Seite die Ebene der Gruppe (`partyLevelId` in `dungeons/editor.ts`).
  **Der Dungeon erreicht die Welt** (`dungeons/playWorld.ts`): Mitspieler sind die geleitete
  Teilgruppe ohne Ruhende mit `character.hp` und ihren Lichtern (`heroesOf`); das Aufstellen
  versetzt die Gruppe über `moveParty` an `dungeon.placeId` (`enterDungeon`, mit Rückgängig);
  Schaden an einer Figur eines Gefährten schreibt `character.hp` (`writeHeroHp`, in `write`);
  „Übernehmen“ schreibt über `syncDungeon` eine geheime Zeile (`dungeonReport` – nur, was seit
  `play.reported` dazukam). Am Spieltisch steht ruhig, was nicht übernommen ist
  (`unsyncedDungeons`). Ein Probelauf rührt nichts davon an.
  **Gelände, Höhen, Höhlen, Auslöser** (Wunsch 18. 11.: „echte Höhen“, „Höhlen beides“, „alle
  Pakete“; `domain/dungeonTerrain.ts`): Was eine Geländeart für die Regeln heißt, steht einzig in
  `TILE_RULE` (langsam, verdeckt die Sicht, lichtlos, löscht Fackeln, Gefahr mit SG und Schaden –
  tiefes Wasser, Schlamm, Eis, Lava, Säure, Dornen, Spinnweben, Dunst, magische Dunkelheit);
  schwieriges Gelände ist außerdem eine Eigenschaft jedes Feldes (`level.rough`, `isSlow`).
  **Höhen** in Fuß je Feld (`level.heights`, `heightAt`, `climbBetween`: bis `STEP_FEET` eine Stufe,
  darüber Klettern, hinab ab `FALL_FEET` ein Sturz – Halt `climb`/`drop`). Schräge Ecken
  (`level.corners`, `setCorner`), Engstellen (Kante `squeeze`), Türen, die klemmen oder nur in
  eine Richtung aufgehen (`edge.stuck`, `edge.oneWay`). **Höhlen** sind Boden mit `level.cave`:
  von Hand („als Höhle zeichnen“) oder erzeugt (`generateCave(rect, seed)` – fest je Fläche und
  Fassung, nie `Math.random`). **Auslöser** (`level.zones`, Werkzeug Z): ein Bereich, ein „Wann“
  (betreten, zu viele darauf, Tür geht auf, Bewohner besiegt, nach Minuten, nur durch Schalter)
  und was geschieht (Einsturz zu Geröll, Fels, Loch oder Abgrund; Wasser steigt oder sinkt; Brücke
  fährt ein oder aus), dazu Wirkungen auf anderes (`DungeonEffect` mit `mode`: umschalten, an,
  aus) – ausgeführt nur in `fireZone`/`tickWorld`. **Schalter** (`marker.switch`): Hebel, Knopf,
  Druckplatte, Zeitschalter, Schlüsselloch, Rätsel; verborgen bis gefunden (`marker.hidden`). Am
  Tisch: Lärm (`makeNoise` – weckt, lockt an), Schleichen (`token.sneak`, `token.stealth` gegen
  `dweller.passive`), schlafende Bewohner (`dweller.asleep`), Deckung (`coverBetween`),
  Durchbrechen (`breachEdge`, `breachCell`), Lichter der Karte (`setMarkerLit`). Was sich am Tisch
  verändert, liegt in `play.tiles`, `play.breaches`, `play.fired`, `play.switches`, `play.lights`
  – nie im Gebauten. Editor: Ausschnitt (Q) kopieren, drehen, spiegeln, einfügen (`copyRegion`,
  `rotateStamp`, `mirrorStamp`, `pasteStamp`); „Probelauf“ legt den Stand am Tisch beiseite und
  wieder hin (nur im Arbeitsspeicher, endet beim Verlassen der Seite).
  **Darstellung** (Rückmeldung 18. 11.: „Die Darstellung der Räume ist noch nicht schön … gerade
  Höhlen sehen komisch aus“, „Schatten … anstatt einfach Zahlen“): Eine Höhle ist ein
  durchgehender, unregelmäßiger Umriss (`dungeons/caveShape.ts`: `caveLoops` – fest je Stelle,
  gerade und offen, wo sie an gebauten Boden grenzt), nie Kreise je Feld. Die Schraffur im Fels
  sind Bündel kurzer Striche (`spotNoise`), Wände haben einen weichen Schatten am Fuß. Höhen
  zeigen sich als Schatten auf dem Tieferen (Licht von oben links) und als Kante mit Strichen
  hangabwärts; die Zahl steht nur, solange das Höhen-Werkzeug gewählt ist (`heightNumbers`),
  und dann **einmal je zusammenhängender Fläche** in ihrer Mitte (`heightPlateaus`, 19. 11.: „sehen
  komisch aus, durch die +10 auf den einzelnen Feldern“) – nie auf jedem Feld. Wer eine Fläche
  aufzieht (Raum, Rechteck, Ausschnitt), sieht ihre Größe als Schild am Feld unter dem Zeiger
  (`scene.sizeTag`, Worte aus `rectWords`).
  **Gelände ist eine Fläche, kein Feld** (18. 11.: „Hauptpunkt ist die Darstellung“): Erst liegt
  überall blanker Boden, darauf das Gelände als zusammenhängende Flächen mit eigenem Ufer
  (`parsePatches`, `drawPatch` in `draw.ts`, Reihenfolge `PATCH_ORDER`; tiefes Wasser liegt im
  Wasser, eine Brücke über dem, was sie überspannt) – gerade nur am Fels und an der Wand zu einem
  anderen Raum. Dunst und magische Dunkelheit sind weiche Schwaden. Neues Gelände bekommt dort
  seine Fläche, nie ein eckig gefülltes Feld. Alles, was über ein Feld hinausreichen kann, wird auf
  den Boden beschnitten (`floorRegion`: Felder, Höhlenumriss, Ellipsen). Der Boden hat Struktur
  (Platten, Sprünge, Kiesel – fest je Feld über `spotNoise`), Wände werfen einen Schatten nach
  unten rechts. **Höhen** zeigen ihre Vorderseite: Liegt das Höhere oben oder links, steht dort
  eine Wandfläche (`faceOf`) mit Schatten davor, von hinten nur Kante und helle Lippe – so liest
  sich eine Treppe als Treppe. Verläufe laufen über `fade()` aus, nie nach `transparent` (wird
  grau). Wer in einer Höhle Gelände malt, lässt sie Höhle (`caveAfterPaint`); nur blanker Boden
  ohne „als Höhle zeichnen“ macht gebauten Boden daraus.
  **Nie „Vektorpfade“** (Rückmeldung 18. 11.: „sehr low quality … die Form der Höhlen sind sehr
  Vektorpfade“): Fels ist kantig – der Höhlenumriss wird zerklüftet (`caveLoops(…, craggy)`,
  `crag`), Ufer von Wasser und Schlamm bleiben weich. Die Höhlenwand ist Tusche wechselnder
  Stärke (gefüllt zwischen Rand und nach außen versetztem Rand, `outward`), nie ein Strich
  gleicher Breite; an ihrem Fuß liegen Brocken (`caveStones`), zur Wand hin wird der Boden dunkler.
  Über Fels und Boden liegt eine Körnung (`grainOf`: eine einmal nach fester Regel gerechnete
  Kachel, an der Karte verankert) – keine Bilddatei.
  **Gemalte Texturen auf der Karte** (Entscheidung des Spielleiters, 18. 11. 2026: „Texturen
  kannste natürlich nutzen. Also kostenlose ausm Internet oder über Higgsfield“ – „aber es soll
  trotzdem ein gemalter Stil sein“): Steinplatten, Höhlenboden, Fels, Holz, Schlamm, Eis, Wasser,
  Säure, Lava, Abgrund liegen als kleine Kacheln in `src/ui/assets/dungeon` (Poly Haven, CC0,
  Herkunft in `LIESMICH.md`), auf die Farben der Karte abgestimmt und in einen gemalten Stil
  umgerechnet – nie fotografisch. Geladen über `dungeons/textures.ts` (`loadTextures`,
  `textureOf`), gezeichnet als Muster, das an der Karte hängt (`tex(name, felder)` in
  `drawScene`); solange eine fehlt, gilt die Farbe. **Höhlen sind frei geformt** (`freeForm`: die
  Stufen des Rasters verschwinden, der Rand buchtet nach einem weichen Muster `fieldNoise` weit
  in den Fels und nur wenig in den Boden) und tragen **richtige Steine** (`drawStone`: kantiger
  Umriss, Schatten, helle Fläche, Kontur – auch das Geröll), nie Punkte. Flächen füllen zum Fels
  hin nur bis zum Rand der Höhle, nie eckig um einen Felsen herum.
  **Einrichtung als gemalte Einzelbilder** (Übergabe 18. 11.: „gemalte Einzelbilder für
  Einrichtung … größter Abstand zu Inkarnate“): von oben gesehen, freigestellt, in
  `src/ui/assets/dungeon/dinge` (erzeugt mit Higgsfield, Herkunft in `LIESMICH.md`) – bisher
  Truhe, Tisch, Bett, Sarg, Altar, Säule, Statue, Thron. Geladen mit den Texturen
  (`thingImageOf(kind)`); ein Ding mit Bild wird in seine Fläche eingepasst, nie verzerrt, mit
  weichem Schatten, eines ohne Bild zeichnet weiter `drawThing`. Ein neues Bild: Datei in den
  Ordner, Eintrag in `THING_SOURCES` – der Dateiname ist `marker.kind`.
  **Ziel ist das Niveau von Inkarnate** (Spielleiter, 18. 11. 2026): Mauern haben Stärke und
  Stein (`masonry`: dunkler Rand, Textur `wall`, Lichtstreif), der Fels hellt um den Boden herum
  auf, Ufer laufen weich aus (`soft` in `drawPatch`: gefüllt über eine kleine Maske, deren Rand
  beim Vergrößern weich wird – keine harte Kontur; mit `erode` wird Wasser zur Mitte tiefer und
  Lava heller), Feuer und Fackeln werfen warmes Licht. Mit Texturen entfällt die Schraffur. Was noch
  fehlt, sind gemalte Einzelbilder für Einrichtung, Türen und Figuren.
  Der Editor ist ein Malprogramm wie die Hexkarte: Leiste links mit Tasten (`TOOL_KEY`: V, R,
  B, X, A, W, D, F, T, M, E; „S“ = Geheimtür), rechts Werkzeug und Gewähltes, Rückgängig über
  viele Schritte (`editor.apply`; ein Strich ist ein Schritt: `beginStroke`/`endStroke`),
  Umschalt = Rechteck, „Nachbarebene zeigen“ zum Ausrichten. Gezeichnet wird auf einer Leinwand
  (`drawScene`) aus dem, was `edgeSegments` liest; Zeiger und Verschieben stehen nie im Zustand
  der Seite. Geschrieben wird nur über `saveLevels` (`dungeons/actions.ts`).
- Fortbewegung: Ein Fortbewegungsmittel ist ein Eintrag in `mounts` (`domain/mounts.ts`) mit
  den Reisedaten – Art (Reittier, Fahrzeug, Schiff), Besitzer (null = die Gruppe), Tempo in
  Meilen je Stunde oder am Tag, Plätze, Ladung, Besatzung, Unterhalt, Zustand; sein Name und
  Artikel in der Welt hängen optional über `entityId` daran (das Schiff als Gegenstand, das Pferd
  als Tier), Kampfwerte über `creatureId`. Womit die Gruppe reist, steht in `state.travelBy`
  (null = zu Fuß); Wege, Routen und Hexkarten nehmen es über `partyTravel` / `partyMeans` als
  `how` mit (`waysFrom`, `routeBetween`, `hexMinutes`). Feste Minuten eines Weges gelten immer;
  ohne eigenes Tempo reisen Reittiere und Fuhrwerke im Tempo der Gruppe (Regelwerk). Ein
  Wasserweg ist `terrain: 'water'` (Art „Wasserweg“, kein Schlamm und Schnee): Schiffe tragen
  nur dort, alles andere nur an Land, Fliegendes überall – passt es nicht, geht der Abschnitt zu
  Fuß, und `wayFit` gibt einen ruhigen Hinweis, nie ein Verbot. Zustand, Rast und Unterhalt
  („seit dem letzten Abend“, `upkeepSince`) sind nur Hinweise; abgezogen wird nichts. Gekauftes
  aus dem Laden bietet `meansInBasket` zum Eintragen an. Überfahrten mit Abläufen nach Fahrplan
  (`crossingsHere` – vom Ort der Gruppe, darin und darüber; ein Ort ohne Orte darin zählt zum
  Ort, in dem er liegt) bucht `bookCrossing` (`features/wege/actions.ts`): Handel mit freiem
  Preis, dann `walk` bis zur Ankunft der Fahrt – nie Zeit von Hand rechnen. Im Laden angeboten
  wird alles, was ein Mittel sein könnte; vorab angekreuzt nur, was es klar ist (`checked`).
- Nachtragen (`features/nachtragen`, Reiter unter Zeit): Notizdateien werden in Sessions
  getrennt (`splitSessions`) und eingeordnet (`placeSessions` – nie nach „jetzt“, nie nach der
  ersten vorhandenen Session; Zwischenzeiten aus `gaps.ts`). Übernommen wird nur über
  `takeOverSessions`: Die Notizen stehen dann wörtlich in `session.source`, unverändert;
  `session.notes` bleibt die Mitschrift des Spielleiters. Nachgetragenes stellt nie Zeit vor.
  Gelesen wird nur über `readSession` / `storeReading` (der Rückblick nie als Geschehen,
  Entscheidungen hängen an Art + Satz). Angenommen wird nur über
  `nachtragen/reviewActions.ts` (`acceptProposals`, Beute über `giveLootAt`, Fäden über `saveThread`); was
  ein Vorschlag angelegt oder geändert hat, steht an ihm (`created`, `edits`), damit
  `undoAccepted` es auch nach einem Neustart zurücknimmt. In Artikel schreibt Wayfarer dabei nur
  die Zeile im Steckbrief und einen Punkt unter „## Was geschah“ (`wiki/factLines.ts`), nie in
  den Fließtext.
- Abmachungen (Chronik, `kind: 'promise'`): offen, erledigt oder gescheitert – gelesen über
  `promiseOutcome()`, gesetzt über `setPromiseOutcome()`. `promise.done` heißt nur „nicht mehr
  offen“; ob sie eingelöst wurde oder gescheitert ist, sagt `promise.failed`.
- Festhalten (alle Arten der Chronik außer `event`, Namen und fünf Gruppen in
  `domain/chronicleKinds.ts`): immer über `recordEntry` (`data/record.ts`), auch für früher.
  Ein Eintrag ist Geschichte – seine Wirkung (Schicksal, Aufenthalt, Haltung, Ortswechsel,
  Stufe, Beziehung …) gilt nur, wenn er der jüngste seiner Sorte ist (`isNewestOfSort`,
  `domain/history.ts`); sonst steht er nur in der Geschichte. Gelöscht wird über
  `removeRecorded`, das die Wirkung zurücknimmt. Festhalten stellt nie Zeit vor. Wo die Gruppe
  und welche Session zu einer Zeit war, sagen `partyPlaceAt` und `sessionAt`; offene Zustände
  `activeConditions`. Was ein Satz sein dürfte, schlägt `recognizeEntry` (`domain/recognize.ts`)
  vor – nur Art und Dinge, nie Text, und nie geraten.
- Gedächtnis beim Tippen (`domain/memory.ts`, Baustein `NameMemory` in `ui/memory.tsx`): Unter
  Mitschrift und Festhalten steht leise das Wichtigste zu den genannten Namen – höchstens zwei
  Namen, je drei Angaben (`memoryOf`: Schicksal, Haltung, wo, zuletzt, offene Abmachungen, sonst
  `tagline`). Namen findet `namesInText` mit den Regeln des Erkennens (`namesIn` in
  `recognize.ts`), nie mit eigenem Muster. Kein Fenster, kein Fokuswechsel, gleichbleibende
  Höhe; ausgeblendet über `state.nameMemory`. „Zuletzt“ zählt nur, was die Gruppe erlebt hat –
  nie Geheimes, Schicksale, Aufenthalte, Weltwissen oder Beziehungen zwischen anderen; tot ist
  auch, wessen Lebensdaten enden (`entity.ended`). In Dialogen sind die Namen keine Verweise
  (`link={false}`), und die Mitschrift behält eine angefangene Zeile (`draftKey`).
- Wegenetze (`nets/`, `domain/net.ts`): Ein Netz merkt sich nur, welche Orte seine Punkte
  sind und wo sie auf dem Blatt liegen. Die Wege sind die der Welt (`paths`): Zum Netz gehört
  jeder Weg, dessen beide Orte Punkte sind – nie Wege im Netz selbst speichern. Gelesen wird
  über `netView()`, geändert über `features/wegenetz/actions.ts`. Eine Strecke lässt sich
  schreiben („A -> B (4 Std.) -> C“, `parseRoutes`); Orte, die es gibt, werden genommen
  (`placeNamed`), nie doppelt angelegt. Was unterwegs wartet, steht am Weg (`path.onTheWay`,
  `path.encounterId`) und gehört zu `wayNotes()`. Was an einem Punkt hängt, sagt `hangingAt()`.
  Ein Netz kann für eine Geschichte vorbereitet sein (`net.storyId`, `netsOfStory`): Orte, die
  in ihm neu entstehen, sind dann Platzhalter dieser Geschichte; `removeStory` löst nur den
  Bezug. Namen gelten genau (ohne Groß/Klein und doppelte Leerzeichen), nie ähnlich. Heißt ein
  neuer Ort wie ein Eintrag anderer Art, entsteht er trotzdem – `added.twins` / `twinNote()`
  sagen es als Hinweis.
- Blätter zum freien Auslegen (Wegenetz, Fadenbrett) nutzen `useBoard` aus `ui/board.ts`:
  verschieben, vergrößern, Stücke ziehen; mit Schlüssel (`useBoard(ref, start, keep)`, `useKept`)
  behält ein Brett Ausschnitt, Auswahl und Rahmenansicht bis zum Neustart – nie im Spielstand.
  Wo etwas auf dem Fadenbrett liegt, steht in
  `state.board`; was dort fehlt, legt `boardLayout()` aus. Auf dem Fadenbrett sind Schnüre nur
  die freien (`state.boardLinks`, siehe „Das Fadenbrett ist ein Whiteboard“).
- Lose Fäden (`domain/looseThreads.ts`, Liste `faeden/LooseDrawer` im Seitenteil des Bretts):
  Ein Faden ohne Geschichte (`isLooseThread`) steht in der Liste, nicht zwischen den Geschichten.
  Als Karte liegt er nur auf dem Brett, wenn der Spielleiter ihn hinlegt (`thread.onBoard`,
  `setThreadOnBoard`; eine alte Stelle in `state.board` zählt) oder er im Spiel ist – gefragt
  über `threadOnBoard` / `card.onBoard`; `boardCards` liefert weiter alle (der Spieltisch braucht
  sie), `boardLayout` legt nur aus, was liegt. Die Liste liest `looseThreads()`: woran er hängt,
  woher (`threadOrigin`: Sessions aus `thread.sessionIds` und angenommenen Vorschlägen, sonst
  Artikel, sonst Anlagetag), wozu er passen könnte (`storyFits`, zur Wahl `storyChoices` – die
  passenden zuerst), was am Ort der Gruppe hängt zuerst, Ruhendes als Später-Liste; Suche
  `filterLoose`. Doppelte meldet `threadTwins()` – gleicher Schlüssel (`threadKey`) oder nur
  Endungen verschieden, lieber nicht als falsch; „Sind verschieden“ merkt `state.twinsApart` –,
  zusammengelegt wird nur über `mergeThreads`. Sammel-Befehle (`moveThreads`,
  `storyFromThreads` – den Namen schreibt der Spielleiter –, `setThreadsState`, `removeThreads`)
  stehen in `faeden/actions.ts`, alle mit Rückgängig. Wer einen Faden anlegt (Nachtragen,
  KI-Leser), fragt vorher `threadByTitle` – gibt es den Satz schon, entsteht kein zweiter, die
  Session wird nur Quelle (Edit `source`) – und bietet die Geschichte über `StorySelect` an
  („keine“ ist die Vorgabe). Fäden zur Wahl: `threadsInOrder`; am Spieltisch `playChoices`
  (nie eine endlose Liste, Suche). Lose Fäden stehen überall in derselben Reihung (`looseOrder`:
  was ruht zuletzt, sonst am Ort der Gruppe zuerst, aktiv vor offen); Ruhendes bietet der
  Spieltisch nicht von selbst an. Nimmt das Nachtragen einen Faden zurück, den auch andere
  angenommene Notizen nennen, bleibt er (`otherSources`). In der Sicht der Gruppe ist die
  Herkunft nur der Abend. Suche und Auswahl der Liste gehören der Seite (`faeden/index.tsx`),
  damit sie einen Blick auf eine Karte überstehen.
- Einen Abend vorbereiten (`preps/`, `domain/prep.ts`, `domain/prepOffers.ts`, `features/abend`,
  Reiter neben dem Fadenbrett): je Abend ein Blatt, geführt von oben nach unten
  (`PREP_SECTIONS`): Wo wir stehen (`prep.plan`), Die Gefährten, Geschichten im Spiel, Starker
  Einstieg, Mögliche Szenen, Geheimnisse (noch an keinem Ort festgemacht), Orte
  (`prep.placeIds`), Personen (`prep.personIds`, dazu erzeugte „Namen für den Notfall“:
  `spareNames`, stabil je Blatt über `prep.namesRound`, nie mit dem Nachnamen einer Person, die
  es schon gibt – das sähe nach Verwandtschaft aus), Begegnungen, Beute. Jedes Fach ist
  freiwillig, einklappbar (`Fach`) und abwählbar („heute nicht nötig“, `prep.skipped`); wie es
  steht, sagt `prepStand()` – „reicht“ statt Zählern, mitgezählt wird, was bei den Geschichten
  im Spiel bereitliegt (`readyAtStories`); der nächste sinnvolle Schritt ist `prepNext()`
  („Fang hier an“). **Zwei Blätter:** Läuft ein Abend, gibt es seines (`now`) und das offene für
  den nächsten (`next`, `sessionId: null`); `startSession` hängt das offene an. Auf `next` wird
  ins Spiel Nehmen nur vorgemerkt (`prep.inPlayNext` über `setInPlayOnSheet`, gelesen mit
  `storiesInPlay(data, content)`/`inPlayOn`/`plannedWorld`) – am Tisch schaltet erst
  `startSession` um (`plannedSwitches`); nie vom Blatt aus `setInPlay` rufen. Der freie Text
  „Deine Vorbereitung“ (`prep.text`) zählt wie jedes Fach: in `prepTexts` (Suche, Gefährten),
  mit „@“ und `SheetNames`; am Tisch stehen Namen darin als Verweise (`namePieces` in
  `domain/written.ts`, nur eine Sicht). Gelesen wird
  über `prepView(data, which)` – nie `prep.scenes` direkt: Die Haken gelten erst nach
  `resolveContent`. **Abend und Geschichte sind eine Welt:** Eine Szene der Geschichte liegt
  über `takeStoryScene` auf dem Abend (`scene.from`), ein Hinweis über `takeHint`
  (`secret.hint`) – abgehakt oder aufgedeckt wird beides zusammen, in beide Richtungen (auch
  beim Festhalten: `reveal.hint`). Was die Karten der Geschichten, der Einstieg, Szenen, Orte,
  Personen und Begegnungen anbieten, steht in `prepOffers.ts` – immer der Wortlaut des
  Spielleiters, nichts landet ohne Klick auf dem Blatt. **Übriges:** Was nicht gespielt, nicht
  aufgedeckt, nicht ausgetragen wurde (auch Einstieg und Gedanken zur Beute), kommt beim Lesen
  auf das nächste Blatt (`leftOf`, `mergeLeft`, `carriedFrom`) und wartet dort als „Vom letzten
  Abend übrig“ (`prep.pending`, `leftoverLines`), bis der Spielleiter entscheidet (`settleLeftover`:
  weiter, fallen lassen, zurück zur Geschichte; „Rückgängig“ nimmt nur die eine Entscheidung
  zurück, `unsettleLeft`) – nie von Hand kopieren. Fest gespeichert wird es
  mit dem ersten Wort und spätestens, wenn der Abend beginnt (`startSession`, `carriedChange`) –
  ein Blatt mit Session hat das Übrige seines Vorgängers immer schon aufgenommen, sonst risse die
  Kette. Übernommenes behält seine Kennung: ein Geheimnis immer über `findPrepSecret` /
  `allSecrets` suchen; aufgedeckt wird es auf jedem Blatt, auf dem es gerade zählt
  (`secretSheets`: das des laufenden Abends und das offene). Zur Wahl beim Festhalten steht nur,
  was gerade zählt (`liveSecrets`) – nicht, was auf einem früheren Blatt liegen blieb.
  `endSession` schreibt auf das Blatt des Abends, was bis dahin gespielt und aufgedeckt war (auch
  bei der Geschichte Abgehaktes) – so steht es beim Nachlesen. `deleteSession` gibt das Blatt des
  jüngsten Abends wieder frei. Geschrieben wird über `features/abend/actions.ts` (`patchPrep`
  legt das Blatt mit dem ersten Wort an). Frühere Blätter sind von der Session in der Chronik
  aus zu lesen (`PrepSheetDialog`), dasselbe schlichte Blatt wird gedruckt (`PrepPaper`); die Suche findet,
  was auf Blättern steht. Am Spieltisch klappt das Fach „Dieser Abend“ zu, sobald der Einstieg
  gespielt ist (`prep.startDone`; `foldAfterStart`, `defaultFold` öffnet es danach nicht mehr von
  selbst); Szenen mit Ort stehen beim Ort (Bühne oder Fach „Hier“), Szenen einer Geschichte im Spiel und
  Hinweise, die dort als „liegt hier“ stehen, nur bei ihr (`playClaims`). Personen und Orte des
  Blatts zählen als Inhalt (`prepHasContent`) und stehen dort als Verweise in den Kurzblick,
  darunter die Notfall-Namen – ein Klick macht über `spareToTable` (`tisch/commands.ts`) eine
  Platzhalter-Person am Ort der Gruppe, im Blick, mit Rückgängig. „Im Blick“ ist `state.inView`
  plus die Personen des laufenden Blatts (`inViewIds`) – gelesen, nie kopiert. Handouts einer
  Geschichte im Spiel stehen bei ihr zum Übergeben (`playView().handouts`, `readyHandouts`); auf
  dem Blatt zeigt eine Geschichte ihre Mappe und Handouts, ein Ort seine Hexkarten und Dungeons. Eine Szene (Abend
  oder Geschichte) kann an einen Ort geheftet sein (`scene.placeId`); am Spieltisch zeigt
  `scenesHere()` sie unter „Was hier passieren kann“, sobald die Gruppe dort ist. Unter „Starker
  Einstieg“ stehen die letzten Einträge der vorigen Session zum Übernehmen (`lastSessionLines`)
  und eben eingetretene Schritte und Termine (`startOffers`) –
  Wayfarer bietet nur die eigenen Zeilen des Spielleiters an, es formuliert nichts. Darüber steht
  „Letztes Mal“ (`recap()` in `domain/recap.ts`, gezeigt mit `RecapBox`): die gewichtigsten
  Einträge der vorigen Session (`RECAP_WEIGHT`, Alltag fällt weg), wo die Gruppe steht, was offen
  hängt, was ansteht – am Spieltisch über `tableRecap()` (kürzer, `RECAP_TABLE_LINES`), bis der
  Spielleiter im Abend etwas festgehalten oder es weggeklickt hat (`state.recapDismissed`,
  `dismissRecap`); eingetretene Termine und Schritte von Uhren zählen dabei nie. Was ein
  Gefährte will, steht bei ihm (`character.goal`). Welche Geschichte einen Gefährten persönlich
  betrifft, steht an der Geschichte (`story.heroes`, mit seinem Grund; gesetzt über `tieHero` /
  `untieHero`) – gelesen über `heroesOf()` und `storiesOfHero()`. Solche Gefährten zählen zu
  den Knoten der Geschichte (`storyNodes`): Auf dem Brett verbindet sie ein Faden.
- Beute (`loot/`, `domain/loot.ts`, Seite `features/beute`, Reiter „Beute-Buch“ unter
  Gefährten): Wayfarer führt kein Inventar – das tun die Spieler –, sondern ein Beute-Buch. Ein
  Eintrag liegt bereit (vorbereitet, auf dem Abend-Blatt oder an einer Geschichte) oder ist
  ausgegeben – mit Abend, Ort, Herkunft und Empfänger (ein Gefährte oder die Gruppe). Ausgegeben
  wird nur über `giveLoot` (`features/beute/actions.ts`, in der Oberfläche `useGiveLoot`):
  Dabei entsteht die Zeile der Chronik, und ein Gegenstand der Welt gehört danach dem
  Empfänger; `takeBackLoot` und `removeLoot` nehmen beides zurück. Am Spieltisch steht
  bereitliegende Beute bei ihrer Geschichte im Spiel (`playView`), sonst unter „Dieser Abend“
  (`eveningLoot`). Was ein Gefährte bekommen hat, sagt `receivedBy()`, das ganze Buch
  `lootBook()`, den Text für die Spieler `receivedText()`.
- Läden und Preise (`shops/`, `domain/shop.ts`, `features/laden`): Gegenstände, Pflanzen, Tiere
  und Gesteine haben einen Listenpreis (`listPrice()`; Gegenstand: `item.price`). Ein Laden steht
  an einem Ort oder geht mit seinem Händler (`shopPlaceId`), hat Preisstufe (`priceFactor`),
  Ankauf (`buyFactor`), was er gern ankauft (`buys` – nur ein Hinweis) und einen Bestand
  (`stock`: Eintrag der Welt jeder Art, Wesen des Bestiariums `creatureId`, Regelwerk oder Worte;
  eigener Preis oder Listenpreis × Stufe, Einheit `unit` wie „je Pfund“, Menge oder unbegrenzt)
  – gelesen über `stockRows()`. **Läden schränken nie ein:** Gewählt wird aus allem
  (`wareGroups`, nach Art gruppiert als Hilfe, nie als Filter; `WarePicker` – die Eingabetaste
  nimmt nur den genauen Namen oder Handelsübliches, `enterWare`; „als Gegenstand anlegen“ nimmt
  einen Eintrag gleichen Namens, `wareItem`), am Tisch kauft und verkauft jeder Laden alles mit
  eigenem Preis; `planTrade` nimmt jeden Eintrag. Gehandelt wird nur über `tradeAt` (`laden/actions.ts`): ein Eintrag der Art
  „Handel“ (`kind: 'trade'`, `entry.trade`, über `recordEntry`); Bestand und Besitzer eines
  einzelnen Stücks (`isSingleItem`: Lebenslauf, Besitzer oder bei der Gruppe) ziehen mit,
  `removeRecorded` nimmt beides zurück. Handel ist keine Beute; „Gold der Gruppe“ im Kasten
  „Unterwegs“ ist Beute plus Handel (`tradeTotals`). Was ein Laden verkauft hat, steht nur in der
  Chronik (`shopTrades`). Preislisten liest `parsePriceLines`, `planPriceLines` sucht Einträge nach
  Namen (nie einen Namen doppelt; ein Name einer Person bleibt Wort), übernommen wird nur
  Bestätigtes (`takePriceList`, danach `linkTwins`); ein neuer Name wird nach fester Regel als
  Pflanze, Gestein, Tier oder Gegenstand angelegt (`newKindOf`: erst der Name, dann die
  Überschrift, ein Tier nur nach der Überschrift) – der Spielleiter bestätigt die Art in der
  Vorschau. Ein einzelnes Stück, das die Gruppe schon hat (`partyHolder`), ist im Laden
  ausverkauft, auch wenn der Bestand keine Menge zählt. Die Art eines Ladens ist ein freies Wort;
  „Liste vorschlagen“ zeigt zum Ankreuzen die eigene **Vorlage** des Spielleiters für die Art
  (`assortments/`, Text wie eine Preisliste, `templateProposals`; passende zuerst über
  `templateFit`/`kindKey`, jede andere wählbar) und „Wayfarer schlägt vor“ (`wayfarerProposals`:
  `shopSuggestions` – Natur am Ort, Einordnung, Name passend zu `SHOP_KIND_RULES` –,
  `creatureSuggestions` bei Tierhändlern, Regelwerk); in den Bestand nur über `addProposedLines`.
  „Als Vorlage für <Art> merken“ (`rememberAsTemplate`, `templateTextOf`). **Handelsplätze**
  (`shop.market`, `domain/market.ts`): Markt, Hafen, Auktionshaus, Hehler – dort steht
  „Verkaufen“ vorn, „Gesucht“/„Nicht gefragt“ (`shop.demand`, Wort + Faktor) sind Hinweise, die
  beim Ankauf auf- oder abschlagen (`buyShare`, `demandOf`: das Wort passt aufs Ende eines
  Wortes – „Salz“ auf „Steinsalz“, nie auf „Salzdistel“); Handelsgüter (Pflanze, Tier, Gestein,
  Tiere des Bestiariums) bringen dort ihren vollen Wert. Versteigern würfelt das Höchstgebot mit `fairDie`
  nach fester Regel (`auctionBid`: 4 W6, 50–150 %, Seltenes 25–175 %, in Schritten) – nur ein
  Vorschlag. Am Spieltisch „Läden hier“ bzw. „Läden und Handelsplätze hier“ (`shopsHere`,
  `shopsHereTitle`), überall `openShop`; im Festhalten öffnet „Handel“ den Laden.
- Regelwerk-Ausrüstung (Entscheidung des Spielleiters, 14. 11. 2026): Die Ausrüstung des SRD
  5.2.1 (CC BY 4.0) liegt als **Nachschlagewerk** in `src/domain/srd` (`equipment.ts`: Name
  deutsch und englisch, Gruppe, Preis wie im SRD und in Gold, Gewicht; nachschlagen über
  `srdMatch`, `srdSearch`, Ladenarten in `SHOP_KIND_RULES`). Nichts davon wird von selbst
  angelegt: In einen Laden kommt es nur auf Wahl des Spielleiters („Aus dem Regelwerk“,
  `addRuleItems` – Zeilen mit `stock.srdId`, keine Einträge der Welt; einzeln „Als Gegenstand
  anlegen“, `stockLineToItem` – nimmt einen Eintrag gleichen Namens, trägt eine Person oder ein
  Ort den Namen, entsteht nichts). Ohne eigenen und ohne Listenpreis gilt der Preis des Regelwerks
  mal Preisstufe (`stockRuleItem`, `listOrRulePrice`, angezeigt als „Preis nach dem Regelwerk“);
  am Tisch findet die Suche auch, was nicht im Bestand ist (`ruleHits`). Die Namensnennung
  (`SRD_ATTRIBUTION`, Einstellungen „Quellen“ und unter dem Nachschlagewerk) nie entfernen.
  Monster-Werteblöcke aus dem SRD gehören nicht dazu; nie Preise raten oder Beschreibungen
  übernehmen.
- Bücher in der Welt (`item.book`, `domain/book.ts`, Abschnitt „Buch“ am Gegenstand): Ein Buch
  ist ein Gegenstand mit Verfasser; seine Seiten stellt `bookPages()` aus den Artikeln zusammen
  (`bookEntries()`: alles aus seinen Themen `selection.rules` – Art, Einordnung, Schlagwort,
  Gegend über `scopeMembers`, Ordner des Wikis, nie Räume –, dazu `include`, ohne `exclude`; die
  ältere Regel aus `kinds`/`regionIds`/`categories` liest `legacyRules`). „Was darin steht“ ist
  ein Thema zum Durchsehen mit Kästchen (`bookTopics`, `topicEntries` in `domain/bookTopics.ts`,
  `topicListing`); angekreuzt wird nur über `setInBook`, ein Thema an- und abgeschaltet über
  `setBookRule` (abschalten behält, was angekreuzt ist). Gegend ist jeder Ort außer Räumen.
  Das gewählte Thema ist Ansicht, nie Spielstand. Eine Seite ist Steckbrief und Wortlaut des Artikels ohne Geheimes
  (`withoutSecrets`, `articleParts` in `domain/articleText.ts` – nie selbst Kästen zerlegen);
  überschrieben steht sie in den Worten des Verfassers (`book.pages`) und wächst nicht mehr mit.
  Wayfarer formuliert nie. Ein Eintrag mit verborgenem Artikel steht für die Leser nicht darin
  (`isReadable`, `readablePages`; `bookView().groups` für Lesen und Druck, `allGroups` für die
  Spielleitung). Hat die Gruppe oder ein Gefährte das Buch, zählt es im Spielerbuch in
  seiner Fassung (`booksAbout`, `knowledgeOf().books`). Geändert über `welt/book.ts`, gelesen
  und gedruckt über `BookPaper`.
- Lebenslauf eines Gegenstands (`item.history`, „Lebenslauf führen“, aus als Vorgabe): gelesen
  über `itemHistory()` und `holdersOf()` (`domain/itemHistory.ts`) – aus Lebensdaten, Beute-Buch
  und Chronik, nie gespeichert; eingeschaltet gilt alles schon Vorhandene. Setzt der Spielleiter
  den Besitzer von Hand, hält `noteHolderChange` (`welt/actions.ts`) das als geheime Veränderung
  mit `entry.holder` fest – wer den Besitzer anderswo setzt, ruft es mit auf; `giveLoot` hat
  schon seine Zeile und braucht es nicht. Zeiten nie genauer zeigen, als sie bekannt sind
  (`itemEventWhen`, `holdingSpan` mit `fromPrecision` / `toPrecision`).
- Magische Gegenstände (`item.magic`, null = nicht magisch; `domain/magicItem.ts`): Seltenheit
  (mit Artefakt), Art, Einstimmung, eingestimmt auf, Ladungen, Verbrauchsgut, verbraucht,
  verflucht, erkannt. Die Seltenheit steht nur dort – Herstellung liest sie über `craftPlan(…,
  magic)`, alte `recipe.rarity` bleibt lesbar (`itemRarity`). Wert immer über `valueOf()` bzw.
  `listOrRulePrice()` (eigener Preis, sonst „Richtwert nach Seltenheit“, `rarityRuleItem`).
  Ob er magisch ist, sagt `isMagicItem()` (auch ein altes Rezept mit Seltenheit); wird er es,
  zieht die Seltenheit über `becomeMagic()` um (Schalter und Steckbrief).
  Für Spieler nur `playerMagicLine()` / `playerFacts()` / `playerBox()`: nie der Fluch,
  Seltenheit, Art und Ladungen nur, wenn erkannt; die Bezeichnungen im Steckbrief stehen einmal
  in `MAGIC_FACT_LABELS`. Einstimmungen zählt `attunementOf()` – über drei nur ein Hinweis.
  Ladungen ändern über `welt/magic.ts`; `rechargesDue()` bietet nach Morgengrauen oder Rast
  (Kurze nur, wenn der Text sie nennt) das Auffrischen an, gewürfelt wird mit `fairDie` und erst nach Bestätigung geschrieben.
- Blätter zum Schreiben (Geschichte, Abend) nutzen die Bausteine aus `ui/sheet.tsx`
  (`SheetSection`, `useDraftList`, `SheetAdvice`, `Written`, `NewLine`): Geschrieben wird beim
  Verlassen eines Feldes, ein „Speichern“ gibt es dort nicht. `Written` mit `grow` (mehrzeilig)
  oder `wrap` (ein Satz, der umbricht; die Eingabetaste schreibt) ist so hoch wie sein Inhalt –
  leere Fächer bleiben eine Zeile. `NewLine` ist die leere Zeile am Ende einer Liste: Der
  Eintrag entsteht mit dem ersten Wort. Ein Fach mit `id` lässt sich anspringen
  (`focusSheetSection`, mit der Beschriftung eines Feldes genau dorthin) – so führen Stand und
  Rat zum Feld. Die beiden Spalten eines Blatts sind `position: relative`: Unsichtbare
  Beschriftungen (`wf-sheet-list__sr`) machten sonst die ganze Seite rollbar.
- Anlegen beim Schreiben (Geschichte zuerst): Angelegt wird nur über `addFromWriting`
  (`features/welt/writing.ts`) – gibt es den Namen schon (`entryForTitle`: Name, Zweitname,
  Titel des Artikels), wird der vorhandene Eintrag genommen (`created: false`, `otherKind`), nie
  ein zweiter; sonst entsteht ein **Platzhalter** (`entity.stub`, `entity.fromStoryId`, der eine
  Satz als `tagline`). Gefragt wird immer über `isStub()` (`domain/stub.ts`), nie über
  `entity.stub`: Sobald Notizen, ein Geheimnis oder ein Artikel über ein leeres Gerüst hinaus
  dastehen, gilt er von selbst als fertig; von Hand über `finishStub` („Fertig – kein Platzhalter
  mehr“ auf der Seite). `stubRows()` speist die Gruppe „Platzhalter aus Geschichten“ in „Noch zu
  schreiben“, `StubMark` ist das Zeichen in Listen. „Rückgängig“ (`undo` des Ergebnisses) nimmt
  den neuen Eintrag auch aus den Blättern, in die er seither gewählt wurde (Geschichte, Faden,
  Abend) – ein neues Feld auf einem Blatt, das Einträge wählt, dort in `takeFromSheets` eintragen.
  Die Auswahl (`EntityPicker`, `EntityRefsEditor`; `create={{ storyId, onlyKinds }}`): Welche
  Zeilen dastehen und was die Eingabetaste tut, entscheidet `domain/pick.ts` (`pickRows`,
  `enterAction`) – ohne genauen Treffer „„X“ neu als …“, erst die Arten des Feldes, dann
  „andere Art …“ mit allen übrigen (`CREATE_KINDS`, nie Gefährten); wer genau so heißt, steht
  auch mit fremder Art zur Wahl, außer das Feld verträgt nur seine Arten (`onlyKinds`, etwa
  „Wo?“ – dann nur ein Hinweis). Die Eingabetaste nimmt nur den genauen Namen oder die mit den
  Pfeiltasten markierte Zeile, nie einen ähnlichen Treffer; Escape führt aus dem Formular zurück
  zur Liste (`Popover` mit `onEscape`), erst dann schließt es. Das kleine Formular (`CreateForm`)
  und die Meldung mit „Rückgängig“ (`useWriting`) stehen in `ui/create.tsx` – die eine Stelle,
  an der `src/ui` einen Befehl aus `features` ruft (dazu `openFightLog` aus `shell/commands` in
  `ui/chronicle.tsx`, siehe „Kampf“). **Jedes Auswahlfeld legt an** (Vision 5.2):
  jedes `EntityPicker`/`EntityRefsEditor`/`Picker` bekommt `create` – mit festen Arten
  `{ onlyKinds: true }` bzw. `fieldCreate(kinds)` (nur Gefährten: nichts); den alten Weg
  `onCreate` gibt es nicht mehr. Wer Angelegtes beim Abbrechen wegräumt, nimmt nur, was
  `onCreated(entity, created)` als neu meldet – ebenso, wer ihm etwas einschreibt (eine Rolle); wer
  ihn in `onChange` liest, nimmt `db.getSnapshot()`, `data` kennt ihn noch nicht. Der Test prüft
  auch jedes `<Picker`. Ausnahmen (reine Filter) stehen in `FILTERS` von
  `ui/pickerCreate.test.ts`. In der Mitschrift bietet `quickSuggestions` für eindeutig neue Namen
  (`unknownNames` mit `clear`) „„X“ neu anlegen als Begegnung“ an (`newName`, `meetNewName`).
  „@“ im Text: `useMention` (`ui/mention.tsx`, Regeln in `domain/mention.ts`) – genutzt von der
  Mitschrift und von `Written` (`mention={{ storyId, near, onMention }}`); der Name steht danach
  als gewöhnlicher Text da, das Blatt nimmt den Eintrag über `attachToStory` dazu. Auf Blättern
  legt die Eingabetaste ohne Treffer an (`createOnEnter`), in der Mitschrift hält sie fest;
  verlässt der Fokus Feld und Auswahl, klappt sie zu und das Feld schreibt (`leave`, `onLeave`).
  Verknüpft wird nur, wen es noch gibt (`keptMentions` mit `exists`). Namen im
  geschriebenen Text: `writtenNames()` (`domain/written.ts`; bekannte über `namesIn`, unbekannte
  über `unknownNames` in `domain/readNames.ts`, mit `clear` auch einmal Genanntes, wenn es
  eindeutig ein Name ist) und der Baustein `NamesHint` – „Im Text genannt“ / „Noch unbekannt“,
  je Name wegklickbar (`story.notMeant`, `markNotMeant`); nichts geschieht von selbst. Was auf
  dem Blatt steht und wer dazugehört, sagen `storyTexts()` und `storyAttached()`.
- Häuser (Entscheidung des Spielleiters, 16. 11. 2026: „Das Haus Orvyndra ist die Familie
  Orvyndra. Angestellte gehören da ja irgendwie zu.“): Ein Adelshaus ist **ein** Eintrag der Art
  Familie – sie kann alles, was eine Fraktion kann (Sitz, Haltung, Vorhaben, Netz, Händler, Ruf).
  Die Seite trennt die Leute über `houseMembers` (`welt/house.ts`) in „Familie“ (Name des Hauses,
  „verwandt mit“, verwandt mit jemandem aus der Familie) und „Im Dienst des Hauses“ (dient,
  angestellt, arbeitet dort, ohne Verwandtschaft) – erkannt, nie gespeichert. Fraktion und
  Familie gleichen Namens („Haus Orvyndra“ / „Orvyndra“) meldet `houseTwins` als Vorschlag
  (`SUGGESTION.house`, „×“); zusammengelegt wird nur auf Klick über `mergeHouse` (es bleibt die
  Familie unter dem Namen des Hauses, alle Verweise ziehen über `rewireId` mit, mit Rückgängig).
  Wo bisher nur `faction` stand (Händler, Ruf, Besitzer), gehört `family` dazu.
- Beziehungen als Befehl: `relate(db, { from, to, type, … })` und `unrelate`
  (`features/welt/actions.ts`) – je Richtung höchstens eine Beziehung (die vorhandene bekommt
  die neue Art), die Haltung zur Gruppe läuft dabei über `setAttitude`. Der Dialog nutzt
  denselben Befehl; nie Beziehungen an ihm vorbei anlegen. Neben einer beendeten kann eine laufende
  derselben Richtung stehen (Steckbrief, angenommener Satz – die Haltung geht mit über);
  `findRelation` und `relationPairs` nehmen dann immer die laufende. Auch der Steckbrief (`syncFacts`, danach
  `articleId`) und angenommene Sätze (`acceptHint`, Verwandtschaft über `setKin`) gehen über
  `relate`. Ändert der Spielleiter die Art einer Beziehung aus dem Steckbrief, setzt `relate`
  `articleId: null` – sie gehört dann ihm, das Neulesen des Artikels nimmt sie nicht weg. Eine von Hand angelegte
  Beziehung (`articleId: null`) übernimmt der Steckbrief nie; eine beendete ist Geschichte – sie
  wird nie umgeschrieben, die neue entsteht daneben (`activeRelation`; `relate` ändert die
  laufende vor der beendeten). „Ort ist Sitz von“ setzt bei leerem
  Feld den Sitz der Fraktion/Familie statt einer Beziehung (`seatInstead`) – ein weiterer Sitz
  bleibt Beziehung.
- Beziehungen nach Art (`domain/relations.ts`): Wer eine Haltung haben kann, sagt einzig
  `holdsAttitude` (Person, Fraktion, Familie, Gefährte, Gruppe); ob eine dasteht,
  `showsAttitude` / `shownAttitude` (sonst nur, wenn eingetragen); offen im Dialog nur zwischen
  zweien, die eine haben können (`attitudeOpen`), sonst „Haltung trotzdem eintragen“. Nie selbst
  nach Art entscheiden – auch nicht am Spieltisch. Was zu einem Paar passt, sagt
  `relationChoices` (Passend zuerst, die erste ist die Vorgabe – nie „Ort kennt Person“; alles
  Übrige unter „Weitere“, dazu die eigene Bezeichnung; rückwärts Gelesenes wie „wird beherrscht
  von“ wird in seiner Richtung gespeichert). „+ Beziehung“ und „+ Mitglied“ öffnen
  `welt/RelationQuick`; „liegt in“ ist das Feld „Liegt in“, keine Beziehung. Die Gruppe steht
  bei einem Ding ohne Haltung nur zur Wahl, wenn man nach ihr sucht (`allowParty: 'named'`).
- Das eine „Neu“ der Welt (`welt/NewDialog`, `openNew`, Befehl `newEntry` in
  `welt/writing.ts`): Name und Art, gibt es den Namen schon (`entryForTitle`), wird der
  vorhandene geöffnet; auf Wunsch gleich der Text mit Gerüst. Kein zweiter Weg zum Anlegen in
  der Welt. Die Liste links ordnet Arten als Gruppen (`kindSections`, seltene unter „Mehr“) –
  nie als Filter; Liste und Ansicht wechseln, ohne die offene Seite zu verlassen. Verweise im
  Text zeigen beim Darüberfahren den Kurzblick (`HoverCard`, `tisch/PeekCard` aus `peekView`).
- Vorschläge wegklicken (Rückmeldung des Spielleiters, 15. 11. 2026: „Man muss im Generellen
  Vorschläge dismissen und ausblenden können“): Jeder Vorschlag hat ein „×“ (`DismissButton`,
  `ui/dismiss.tsx`); sein Schlüssel kommt aus `SUGGESTION` (`domain/dismiss.ts`) und steht in
  `state.dismissed` (`dismissSuggestion`, mit Rückgängig). Gefiltert wird in der Rechnung, die
  den Vorschlag macht (`withoutDismissed`, `isDismissed` – etwa `threadFits`, `storyFits`,
  `playView().offered`, die Angebote in `prepOffers.ts`, `roomCandidates`,
  `worldProfessionSuggestions`, `familyPlanKey`), nie nur in der Oberfläche. Zurückgeholt wird in
  den Einstellungen („Ausgeblendete Vorschläge“, `restoreSuggestions`). Ein neuer Vorschlag
  bekommt Schlüssel, Filter und „×“; eine neue Sorte ihre Worte in `SUGGESTION_SORTS`.
- **Das Fadenbrett ist ein Whiteboard** (Entscheidung des Spielleiters, 16. 11. 2026: „ein
  Whiteboard, das mehr Optionen bietet, wenn man sie braucht“ – vorher „viel zu verkopft“).
  Darauf liegt, was der Spielleiter hinlegt (`whiteboardCards` in `domain/whiteboard.ts`):
  Geschichten (von selbst, bis er sie wegnimmt – `state.boardHidden`), lose Fäden (hingelegt),
  Fäden einer Geschichte als eigene Karte (`thread:<id>` mit Stelle, `card.of`), Namen und
  Artikel (`node:`/`article:` mit Stelle). **Nichts hängt von selbst** an einer Karte, Wayfarer
  zeichnet keine Schnüre aus den Daten. **Jede Schnur ist frei** (`state.boardLinks`,
  `connectOnBoard` = `addBoardLink`) – sie ändert nichts in der Welt. Ein Klick auf sie
  (`LinkMenu`): Wort, und nur auf Wunsch, was sie bedeuten könnte (`linkOffers` →
  `applyLinkOffer`: Beteiligte einer Geschichte, am Faden angeheftet, Beziehung (Fenster schon
  ausgefüllt), Frage einer Geschichte, Teil von (nie im Kreis), Fäden verbunden, Artikel
  zugeordnet – mit Haken, wenn es schon gilt, abwählbar), „Schnur lösen“ nimmt nur die Schnur.
  Hinlegen: Suche oben links (`BoardSearch` – Geschichten, Fäden, Einträge, Artikel;
  `bringOntoBoard`), Doppelklick ins Leere schreibt einen losen Faden (`writeOnBoard`), lose
  Fäden aus der Liste herüberziehen, eine Schnur ins Leere öffnet dort eine Suche (`DropSearch`,
  `dropSuggestions`; neu anlegen über `addFromWriting`, „als neuen Faden“ über
  `writeLinkedThread`). Wegnehmen: Löschtaste (`takeOffWhiteboard` – nie aus der Welt;
  weggelegte Geschichten holt das Auge unten zurück). Ordnen: ziehen, Umschalt-Klick/Rahmen für
  mehrere (`insideOnBoard`, `placeManyOnBoard`), Bereiche (`state.boardAreas`,
  `domain/boardAreas.ts`), „Aufräumen“ legt nur die Geschichten neu aus. Nie wieder Bedeutung
  durch bloßes Ziehen oder Ablegen – sie kommt nur über das Menü an der Schnur oder die Seiten.
  Jede Geschichte hat einen freien Schreibteil (`story.text`, oben auf dem Blatt und im
  Seitenteil).
  **Storyboard** (Entscheidung des Spielleiters, 16. 11. 2026: „Faden ist halt alles, was man zu
  einer Geschichte zieht“; geschrieben wird vorab – „Die Spieler kommen nach …“ –, gespielt wird,
  was die Spieler daraus machen): Eine Karte ist ein Stück Geschichte mit Überschrift und eigenem
  Text (`thread.text`, `story.text`; Doppelklick schreibt auf der Karte, `CardWriter`). Namen im
  Text erkennt `cardNames` (weggeklickt: `thread.notMeant`). Schnüre haben eine Richtung
  (`link.dir`: `to` = Pfeil „führt zu“ von `a` nach `b`, `none`; `setBoardLinkDir`), sie enden am
  Rand der Karten (`stringPath`, `edgePoint`). „Hier steht die Gruppe“ ist `state.boardNow`
  (`setBoardNow`); am Spieltisch zeigt `BoardNowBox` die Karte und wohin ihre Pfeile führen
  (`boardNowView`), „Hierhin“ rückt über `moveBoardNow` weiter und legt die alte Karte auf den
  gespielten Weg (`state.boardPlayed`, `setBoardPlayed`). Alles in `domain/whiteboard.ts`.
  **Pinnwand eines Ermittlers** (Konzeptbesprechung 16. 11.): Auf dem Brett liegen die Dinge
  selbst – Personen, Orte, Gegenstände als Karten (`ThingCard`, gelesen über `thingFace`: Name,
  Kategorie · eigenes Wort `ownWord`, leiser Zustand), nie als „Frage“ oder „Hinweis“; das wird
  ein Ding erst durch seinen Faden. **Die Notiz gehört zur Karte, nicht zum Ding**
  (`state.boardNotes`, `setBoardNote`, Doppelklick `NoteWriter`; auf Wunsch das Bild). Ein
  Doppelklick ins Leere fragt die Art (`BoardDraft`: Notiz, Person, Ort, Gegenstand, Fraktion,
  andere; `writeThingOnBoard` über `addFromWriting` – nie ein zweiter Eintrag) und sucht beim Tippen, was es schon gibt
  (`faeden/finds.ts`: `boardFinds` – Einträge, Artikel, Geschichten, Fäden; die Eingabetaste nimmt
  nur den genauen Namen, `exactFind`). Hingelegtes landet
  nie übereinander (`freeSpot`), Meldungen des Bretts stapeln sich nicht (`toast` mit `slot`).
  **Ein Rahmen kann eine Geschichte sein** (`area.storyId`, `setAreaStory`; neu mit dem Namen des
  Rahmens): Was darin liegt, gehört zu ihr (`frameKeys`, `frameMembers` – aus den gespeicherten
  Stellen, nie zugeordnet), zählt in `storyNodes`, `storiesOfHero`, „Kommt vor in“ und steht am
  Spieltisch als „Brett“ (`playView().onBoard`). „Nur diesen Rahmen zeigen“ ist Ansicht
  (`onlyArea`), nie Spielstand. „Hier steht die Gruppe“ darf mehrfach stehen (`state.boardNow`
  ist eine Liste; `setBoardNow(…, on)`, `moveBoardNow(from, to)`, `boardNowViews`). Text aufs
  Brett holen (Absatz einer Backstory, Ereignis der Bastion): `pinTextToBoard` – Notizkarte mit
  Faden und Wort zum Ding, von dem es kommt. Eine Idee ohne Hinweise trägt keine Warnung.
  **Was die Fäden sagen** (`domain/boardFacts.ts`, Wunsch 17. 11.: vom Brett zur spielbaren
  Geschichte): Wayfarer versteht drei Sorten von Wörtern – „liegt in“ (`located`, der Ort steht
  am Ende), „weiß von“ (`knows`), „führt zu“ (`leads`, auch ein Pfeil ohne Wort) –, sonst bleibt
  ein Faden eine Schnur (`factKindOf`, `boardFacts`). Am Spieltisch steht am Ort der Gruppe „Vom
  Fadenbrett“ (`tisch/BoardHere`: `foundAt`, `knownBy` für Anwesende). Karten lassen sich als
  **Einstieg** markieren (`state.boardStarts`, `setBoardStart`). Der Rahmen einer Geschichte sagt,
  ob sie spielbar ist (`frameReadiness`: Einstieg, Ort, etwas „liegt in“, drei Fäden zum Kern –
  Antreiber im Rahmen, sonst die Karte der Geschichte, `leadsInto`), und `storyAdvice` zählt das
  Brett mit (Einstieg, Frage mit drei Hinweisen, Szene). Die Daten dahinter bleiben: Fäden verbinden sich (`thread.ties`, `tiesOf`), ein
  Hinweis kann zu einem Faden führen (`hint.leadsTo`, `leadNote`/`findHint`), am Spieltisch
  zeigt `neighboursOf` bei Fäden am Ort einen Schritt weiter (`PlayThread.next`); Vorschläge zum
  Verbinden (`tieFits`, `SUGGESTION.tie`) auf dem Blatt (`ThreadWeb`). `boardWeb` (Knoten,
  abgeleitete Schnüre) wird vom Brett nicht mehr benutzt.
- Lose Fäden gehören zu Geschichten, wie sie gemeint sind – nie still als Frage (`ThreadTake`,
  am Fadenbrett und auf dem Blatt): als Ort, Person … (`threadToCast`: vorhandener Eintrag über
  `threadNames`, sonst Platzhalter über `addFromWriting`, „Was dahintersteckt“ wird sein
  Geheimnis), als Szene (`threadToScene`), als Frage, Hinweis oder Einstieg. Hat ein Faden
  Hinweise, bleibt er zusätzlich als Frage stehen; alles mit Rückgängig.
- Wen die Gruppe kennt (Rückmeldung des Spielleiters, 16. 11. 2026: „Wenn eine Person eine
  Haltung gegenüber der Gruppe hat, kennt die Gruppe diese Person natürlich“): getroffen
  (`person.met`) oder mit einer Haltung zur Gruppe oder zu einem Gefährten. Gefragt wird immer
  über `knowsPerson` / `isUnmetPerson` / `hasStance` (`domain/known.ts`), nie über `person.met`
  direkt; mit Haltung ist „bekannt“ nicht abwählbar, nur angezeigt.
- Haltung festlegen oder ändern (Rückmeldung des Spielleiters, 15. 11. 2026: nicht jede
  gesetzte Haltung ist Geschichte): `setAttitude(…, mode)` – `'change'` steht mit Datum in der
  Chronik, `'given'` („War schon so“) trägt nur ein. „War schon so“ geht nur, solange die
  Chronik zu dem Paar nichts erzählt; vorgewählt ist es ohne bisherige Haltung
  (`attitudeModeChoice`, `domain/attitudeSetting.ts`, Baustein `AttitudeModePick` in allen drei
  Fenstern, die Haltungen setzen). Bloße Festlegungen alter Stände (`attitudeSettings`) nimmt
  „Festgelegte Haltungen“ in der Chronik heraus (`dropAttitudeSettings`: die Haltung bleibt,
  ein späterer Eintrag beginnt bei ihr; mit Rückgängig) – nie von selbst.
- Aufgedeckt am Tisch (Prüfung 27. 11.): Der Haken „aufgedeckt“ an einem Geheimnis (am
  Spieltisch unter „Dieser Abend“ und auf dem Blatt) geht über `setSecretRevealed`
  (`abend/actions.ts`) und schreibt dieselbe Zeile wie „Festhalten → Aufgedeckt“: `recordEntry`
  mit Art `reveal` und `prepSecretId` – still, ohne Fenster –, so wissen Chronik, Spielerbuch und
  Rückblick davon. Steht das Geheimnis schon als aufgedeckt da, entsteht keine zweite Zeile; eine
  frühere Zeile, die nicht mehr gilt, gilt wieder (`revealEntriesOf` in `data/record.ts`); hakt
  eine Zeile das Blatt nicht ab, wird sie wieder herausgenommen und nur das Blatt geändert. Den
  Haken zurücknehmen nimmt über `removeRecorded` nur die Zeile, die der Haken geschrieben hat
  (Wortlaut des Geheimnisses) – was der Spielleiter im Festhalten selbst schrieb, bleibt; dann
  ändert sich nur das Blatt. Nie ein Geheimnis an `setSecretRevealed` vorbei abhaken. Gespielte
  Szenen schreiben keine Zeile; „Letztes Mal“ nennt sie unter „Gespielt“ aus dem Blatt des Abends
  (`playedScenes`, `recap().played` in `domain/recap.ts`, höchstens so viele wie Einträge).
- Vom Spieltisch zu Hexkarte und Dungeon (Prüfung 27. 11.): Im Kopf des Ortes stehen „Hexkarte“
  und „Dungeon“ (`tisch/PlaceJumps.tsx`), nur wenn es sie gibt, als gewöhnliche Knöpfe.
  „Hexkarte“ springt über `focusOn({ type: 'hex' })` zum Feld, das `tableHexSpot` sagt: das Feld
  des Ortes, sonst das des nächsten Ortes darüber auf einer Hexkarte; das Feld zählt vor dem
  Gebiet. „Dungeon“ öffnet, was `tableDungeons` sagt: die Dungeons des Ortes, aus einem Raum oder
  einer Etage die des Hauses darüber, nie die einer Stadt für eine Schänke darin; bei mehreren
  eine kleine Wahl. Beides steht in `domain/hexSpots.ts`. Unterwegs springt „Auf der Hexkarte“
  (`reise/TravelPanel`) zum Feld der Gruppe (`hexAtProgress`), wenn der Abschnitt eine Hexkarte hat.
- Spieltisch (`features/tisch`, Bauplan `docs/SPIELTISCH-MACBOOK.md`): in der Mitte die
  **Bühne** (`Stage.tsx`) – Reiter Ort (bei einer Reise „Unterwegs“), Hexkarte, Wegenetz,
  Fadenbrett, Dungeon auf einer großen Fläche; was jeder zeigt, sagt `stagePlan()`, was von selbst
  vorn liegt `stageFront()` (der Dungeon nur, solange Zeit in ihm offen ist; ob ein Dungeon der
  auf der Bühne ist, `dungeonOnStage`), was gezeigt wird `stageShown()` (eigene Wahl, bis sich die Front
  ändert; gemerkt nur im Arbeitsspeicher, `stageView.ts`). Nur der gewählte Reiter ist gemountet;
  die Seiten sind mit `stage` eingebettet (`AreaView`, `NetSheet`, `FaedenPage`) und merken ihre
  Lage unter `tisch:buehne:*`. Kurzblick und das Schild „hier“ (`hereSummary`, öffnet das Fach
  „Hier“) liegen über der Bühne. **Rechts eine Spalte** (`TableSide`): oben die Mitschrift (Zeile
  und die letzten zwei Einträge, `JournalPanel`), darunter Fächer – **„Im Spiel“** (`PlayFold`),
  „Hier“ (`HereFold`: `CastList`, Szenen, Brett, Wege; was es zeigt, sagt `hereMode` – steht der
  Ort auf der Bühne, nur der Hinweis, nie doppelt; unterwegs nie den Ort, von dem die Gruppe
  aufbrach, auch wenn `state.placeId` noch auf ihn zeigt – ebenso `hereSummary`), „Dieser Abend“, „Sonst noch“ (`AgendaList`, `sideAgenda`), „Verlauf“
  (`JournalLog`). Höchstens eines offen, die anderen sagen eine Zeile (`folds.ts`: `foldLines`,
  `defaultFold`, `toggleFold`; offen und aufgeklappte Geschichte nur im Arbeitsspeicher,
  `foldView.ts`). Eine Geschichte steht zugeklappt mit „Als Nächstes“ (`nextUp`) und einer Zeile
  (`playLine`, beide `domain/play.ts`; die Nähe steht im Kopf, bei „hier“ in Gold); aufgeklappt
  höchstens eine. Die Spalte ist eine Fläche (`wf-panel`). Im Spiel ist, was
  der Spielleiter hereinnimmt (`story.inPlay`, bei losen Fäden `thread.inPlay`, gesetzt über
  `setInPlay`) – nie von selbst. Was an einer Geschichte hängt (Uhr, was am Ort bereitliegt,
  wer hier ist, Fäden, Abmachungen, Termine, Notizen, Merkzettel `story.memo`), sammelt
  `playView()` in `domain/play.ts`; neue Arten von „hängt daran“ dort eintragen, nicht in der
  Oberfläche. Eine Notiz kann zu einer Geschichte gehören (`chronicle.storyId`). Was bei einer
  Geschichte im Spiel steht, steht unter „Sonst noch“ nicht noch einmal (`playClaims`).
  Die Regeln des Tisches (Hausregeln und Absprachen, `campaign.tableRules`, Markdown, nur vom
  Spielleiter) öffnet das Zeichen in der Mitschrift (`TableRulesButton`, auch über die Suche,
  `focusOn({ type: 'rules' })`); dasselbe Blatt steht in den Einstellungen.
  **Die Mitschrift kann alles, was die Chronik kann** (`tisch/quick.ts`): „/“ am Zeilenanfang
  wählt die Art (`QUICK_OPTIONS`, `quickMatches`; dazu „Zauber“), was `recognizeEntry` im Satz
  erkennt, steht als Knopf darunter (Tab springt hin). Ortswechsel, Rast, freie Zeit, Handel,
  Beute und Zauber öffnen ihren Handgriff (`routeOf` – der Ortswechsel geht über
  `openMoveParty`, nie an der Zeit des Weges vorbei); alles andere hält `quickPlan` ohne
  Rückfrage fest, wenn nichts fehlt, sonst öffnet „Festhalten“ mit Art und Text. Die Zeile
  leert sich erst, wenn festgehalten ist (`onSaved`). Eine Notiz lässt sich nachträglich
  umwandeln („Als andere Art …“, `replaces`). Ein Klick auf die Feder eines Gefährten setzt
  seinen Namen in die Zeile (`nameIntoJournal`). Die Knöpfe unter der Zeile liefert
  `quickSuggestions` – was `recognizeEntry` erkennt und „Begegnung: …“ für genannte Personen,
  die die Gruppe noch nicht kennt; bei Haltung, Schicksal … ist ein Gefährte nur „Wer“, wenn
  sonst niemand passt. „/beute“ füllt Gold und Empfänger vor (`lootPreset`), „/ort“ lässt die
  Anmerkung leer, wenn nur der Ort dasteht (`moveNote`). Zauber sind Wirkungen der Art `spell`
  (`castSpell`, `SpellDialog`, `tisch/spells.ts`): ein neuer Konzentrationszauber beendet die
  Konzentration desselben Wirkers. **Kurzblick** (`tisch/peek.ts`, `PeekPanel`): Ein Klick in
  „Wer hier ist“ zeigt die Person über der Bühne, ↑ ↓ blättert, Escape schließt.
  „Im Blick“ (`state.inView`, `toggleInView`) steht über „Wer hier ist“; ab `CAST_SEARCH_FROM`
  Personen bekommt die Liste ein Suchfeld und Abschnitte nach den Orten darin
  (`castMatches`, `castSections`) – beides ordnet nur. „Seit eurem letzten Besuch“ steht
  eingeklappt als eine Zeile mit dem Neuesten (aufklappen gilt für den Aufenthalt), damit „Wer
  hier ist“ ohne Rollen zu sehen ist.
  **Rahmen fürs MacBook** (Bauplan `docs/SPIELTISCH-MACBOOK.md`, S1–S3 gebaut; Kopf und Leiste
  nach der Rückmeldung vom 30. 11. 2026 für alle Seiten): Die Leiste links ist **überall schmal**
  (`shell/railView.ts`: `railModeFor`, Vorgabe schmal) mit den Reitern des Bereichs als
  Unterzeichen darunter; „Leiste breit“ (Knopf im Fuß der Leiste, feste Beschriftung,
  `aria-pressed` = breit, auch am Spieltisch) zeigt alle Namen und Hinweise, dann steht die Reiterzeile von `AreaTabs` über der
  Seite. Die Wahl ist eine Einstellung dieses Rechners (`railWide` in der Konfiguration,
  `config.rs`/`platform.ts`, `railMemory`, geladen beim Start über `loadRailMode`) – nie im
  Spielstand. **Ein Kopf für alle Seiten** (`shell/AppBar.tsx`, `--bar-height` 62 px): links Zeit
  und Datum wie in der früheren Weltleiste (große Uhrzeit, daneben Datum, darunter klein
  Wochentag · zweite Zeitrechnung, `dateAside`, dahinter klein die Monde) – ein Klick öffnet das Menü „Zeit“ (`TimeMenu`:
  vorstellen, Rast, zurücknehmen; oben Monde); in der Mitte, so viel passt (`@container`): Ort der
  Gruppe mit Wetter/Licht (`PartyPlace`, `placeLine`, leise Ziel oder Ort darüber), Session
  (`sessionPiece`: „Session 13 · seit 19:00“ bzw. „Session beginnen“, Menü `SessionMenu`), das
  Nächste (`nextPiece` aus `recapAhead`: Termin ohne Alltag oder Schritt einer laufenden Uhr;
  Klick: Tag im Kalender bzw. Blatt der Geschichte; gibt als Erstes nach), das Wetter nie mitten
  im Wort gekürzt – Rechnung in
  `barModel.ts`; rechts „Vorbereiten | Spielen“ (beschriftet, `aria-pressed`, auf allen Seiten),
  Suche, Festhalten (Messing nur am Spieltisch). **Die Gefährten stehen
  unten** (Rückmeldung 30. 11. 2026: „Die Leiste oben mit den Spielern gefällt mir … nicht so gut
  wie die vorherige, wo sie unten waren“): `tisch/Companions` (`CompanionStrip`) ist eine flache
  Reihe (~64 px) unten über die Breite der Bühne – je Gefährte Bild (Charakterbogen), Name (Klick:
  Kurzblick, `openPeek` mit allen Gefährten zum Blättern; Titel aus `markOf`), Feder
  (`nameIntoJournal`), darunter Erschöpfung und passive Wahrnehmung, nur wenn etwas dasteht eine
  dritte Zeile mit Schicksal/abseits/Zustände und Körperwechsel; in der engen Reihe (1280 Breite)
  rücken Bild und Abstände zusammen, Bild, Name und Feder bleiben; am Ende „Wer macht was …“ bzw. „Teilgruppen“ (`GroupsButton`, Popover).
  Meldungen rücken über die Reihe (`useToastsAbove`, `--wf-toast-lift` in `ui.css`). Nie wieder
  Marken der Gefährten im Kopf.
- Bastion (`bastions/`, `domain/bastion.ts`, Reiter „Bastion“ unter Gefährten; Regeln von 2024):
  Einrichtungen (`facilities`) mit Besitzer, Befehlen, Gefolgsleuten und Stand (bereit, beschädigt,
  wird repariert – Reparatur als Fortschrittsleiste über `startRepair`). Alle `turnDays` Tage ist
  ein Zug fällig (`turnsDue`); er steht am Spieltisch unter „Sonst noch“, ausgeführt wird er nur
  über `runTurn` (`features/bastion/actions.ts`) – nie von selbst. Ereignisse würfelt `fairDie`
  auf der Tabelle des Spielleiters (`bastion.events`, Zeilen „1–50: …“). Keine Buchinhalte.
  **Der geschriebene Artikel ist die Seite der Einrichtung** (Wunsch des Spielleiters, 18. 11. 2026:
  „dass meine geschriebenen Artikel zu den Bastionsräumen zu den richtigen Bastionsräumen werden
  können“): „Aus Räumen und Artikeln …“ (`bastion/RoomsDialog`) bietet zum Ankreuzen an, was unter
  dem Ort der Bastion steht (`facilityCandidates`: Räume und Orte darin in jeder Tiefe, dazu
  Artikel unter seinem Artikel, die noch keinen Eintrag haben); übernommen wird nur über
  `facilitiesFromRooms` – je Vorschlag eine Einrichtung mit `roomId`, ein Artikel ohne Eintrag wird
  dabei ein Raum der Bastion (`adoptArticle`), eine Einrichtung gleichen Namens ohne Raum bekommt
  nur ihren Raum (`candidate.joins`, nie eine zweite); mit Rückgängig. Auf der Seite des Raums
  steht die Einrichtung gleich nach dem Steckbrief (`facilityInRoom`, Block `facility` in
  `pagePlan`, `bastion/RoomFacility` – „Ändern“ öffnet denselben Dialog wie in der Bastion).
- Pflanzen, Tiere, Gesteine, Berufe (Arten `plant`, `animal`, `mineral`, `profession`): Arten der
  Welt, kein eigenes Lexikon. Faustregel, damit nie Zweifel bleibt: gewachsen = Pflanze (auch
  Pilze, Moose), lebt = Tier, aus dem Boden = Gestein, von Hand gemacht = Gegenstand (auch Trank,
  Gift, Buch), Tätigkeit = Beruf; ein Tier mit Namen und eigener Geschichte ist eine Person. Die
  drei der Natur tragen Lebensraum (Wörter), Vorkommen (`regionIds`, Orte mit allem darunter),
  Zeit (Jahreszeiten oder Monate des Kalenders), Seltenheit und Wert – gelesen über `natureOf()`.
  Was an einer Stelle vorkommt, sagt `natureAt()` / `natureHere()` / `natureOnHex()`
  (`domain/nature.ts`): Wer Gegenden hat, kommt nur dort vor; sonst zählt der Lebensraum (Ort,
  Klima, Lage, Gelände des Feldes). Steht das Gelände fest (Feld der Hexkarte), muss ein
  bekannter Lebensraum auch in der eigenen Gegend passen. Ein Tier ist im Festhalten ein Gegner
  wie eine Spezies (ohne Schicksal). Jahreszeiten folgen aus dem wärmsten Monat, nie fest im Code.
  Unter „Nach Art“ zeigen sie ein Lexikon (`welt/lexicon.ts`, `LexiconView.tsx`). Ein Tier
  verweist auf seine Kampfwerte (`animal.creatureId`, `linkAnimalCreature`); wer einen Beruf
  ausübt, steht in Beziehungen der Art `practises`.
- Handwerk und freie Zeit: Berufe schlägt Wayfarer vor, angelegt wird nur Angenommenes
  (`domain/professions.ts`: Liste mittelalterlicher Berufe mit Einordnung und Werkzeug,
  `professionSuggestions` liest Rolle, Steckbrief-Zeile „Beruf“ und feste Wendungen wie „Brann,
  der Schmied“; Kasten „Vorschläge“ im Lexikon der Berufe, `welt/professions.ts`). Was hergestellt
  wird, ist ein Gegenstand mit Rezept (`item.recipe`: Beruf, Werkzeug, Zutaten aus Pflanzen,
  Gesteinen, Tieren, Gegenständen, Preis, Seltenheit, Verbrauchsgut). Dauer und Kosten nach den
  Regeln von 2024 rechnet `craftPlan()` (`domain/crafting.ts`, Regelwerte in `CRAFTING_RULES`),
  ein Rezept kann sie übersteuern; gelesen über `recipeView`, `madeBy`, `usedIn`. Freie Zeit
  (`domain/downtime.ts`, Dialog über `openDowntime`): ein Vorhaben ist eine Fortschrittsleiste mit
  `track.downtime` (zählt Arbeitstage, je Helfer einer pro Tag); verbracht wird nur über
  `spendDowntime` (`gruppe/downtime.ts`): Zeit über `advanceTime`, Leisten, ein Eintrag
  „Zwischenzeit“ (`kind: 'downtime'`, am Beginn, je Gefährte seine Tätigkeit) nur aus den
  gewählten Tätigkeiten, Fertiges gehört auf Wunsch dem Gefährten – einem anderen nimmt es ihn
  nur ausdrücklich (`keepByDefault`), Rückgängig.
- **Kategorie ändern – alles anpassbar** (Rückmeldung des Spielleiters, 18. 11. 2026: „Jana Becker
  wird als Ort angezeigt und ist offensichtlich eine Person“ – „Man muss *alles* anpassen
  können“): Die Kategorie eines Eintrags lässt sich im Fenster „Bearbeiten“ ganz oben ändern (auch
  per Klick auf die Kategorie im Kopf der Seite). Es bleibt derselbe Eintrag (`entityFromDraft`:
  Kennung, Artikel, Platzhalter; `draftWithKind` nimmt das eigene Wort und das „Wo“ mit –
  Aufenthalt ↔ liegt in ↔ Sitz); `fromArticle` wird leer, damit der Steckbrief mit den Feldern der
  neuen Kategorie neu gelesen wird. Danach löst `settleKindChange` (`welt/actions.ts`) über
  `repairReferences` nur Verweise, die nicht mehr passen und den Eintrag nennen – mit Rückgängig.
  Nie eine Angabe so bauen, dass Wayfarer sie festlegt und der Spielleiter sie nicht ändern kann.
  **Himmelskörper** (`celestial`: Planet, Mond, Stern – „Planeten sollten keine Orte sein“) ist
  eine eigene Kategorie; die Rechnung des Planeten bleibt in `atlas`.
  **Vergangen von Hand:** `entity.past` (Häkchen „Gehört der Vergangenheit an“) – gefragt über
  `isPast()`; so steht etwas ohne Datum unter „Geschichte“. Größe eines Ortes: dazu `world`
  („Kontinent und Welt“) über „Land und Gegend“; der Filter heißt „Was für ein Ort“. Räume stehen
  nie in den Kacheln der Orte; raum-artige Orte (`roomLikes`) schlägt die Galerie auf einen Klick
  zum Umwandeln vor (`SUGGESTION.room(ALL_ROOMS)`). Wo Räume geblieben sind, sagt eine Zeile
  über den Kacheln der Orte („37 Räume stehen bei ihren Orten – Räume zeigen“). Über den Kacheln
  jeder Kategorie führt „← Übersicht“ zurück zur Übersicht der Welt (`setKindFilter('all')`).
- **Dimensionen und Himmelskörper – „liegt in“ läuft durch** (Rückmeldung des Spielleiters,
  18. 11. 2026: „Wir haben ja Himmelskörper und wir haben Dimensionen. Feenreich. Äther. Materielle
  Welt“ – und: sind Planeten keine Orte mehr, „stottert das ganze ‚Liegt in‘“; `domain/worlds.ts`).
  Zwei Kategorien: **Dimension** (`dimension`, eine Ebene des Daseins) und **Himmelskörper**
  (`celestial`). Die Kette von innen nach außen: Ort › Orte darüber (`place.parentId`) ›
  Himmelskörper oder Dimension (`place.worldId` – nur am **obersten** Ort, alles darunter erbt es;
  eine Dimension ohne Himmelskörper wie der Äther trägt ihre Orte direkt) › Dimension
  (`celestial.dimensionId`). Gefragt wird immer über `liesIn()` (der Pfad über dem Namen),
  `worldOfPlace()`, `worldContents()` – nie über `worldId` direkt: Unter einem Ort gilt es nicht.
  Das Feld „Liegt in“ eines Ortes nimmt Orte, Himmelskörper und Dimensionen (`EntityDialog`); der
  Steckbrief versteht „Liegt in:“ ebenso (`facts.ts`). Auf der Seite einer Dimension oder eines
  Himmelskörpers steht „Darin“ (`welt/WorldInside`), mit „Hierher legen“ für oberste Orte, die
  noch nirgends liegen (`unplacedRoots`). Wird ein Ort zum Himmelskörper oder zur Dimension, liegt
  weiter darin, was darin lag (`settleKindChange`). Das ist nur Ordnung: Lage auf der Weltkarte
  (ein Planet in `atlas`), Klima und Gelände hängen weiter an den Orten; Kalender und Weltzeit
  gibt es einmal für alles.
- **Zusammenlegen** (Rückmeldung 18. 11.: „Bspw. gibt es zweimal Elaris“ – Altlast aus dem
  Ordnerbaum von LegendKeeper; `welt/merge.ts`): `mergeEntities(db, keepId, dropId)` – einer
  bleibt, der andere geht in ihm auf. Alles, was auf den anderen zeigte, zeigt danach auf den
  Bleibenden (`rewireId` über alle Sammlungen und den Spielstand); Satz, Notizen, Geheimnis,
  Schlagworte und Beinamen kommen zusammen, Fehlendes nimmt der Bleibende vom anderen
  (`mergedEntity`); haben beide einen Artikel, steht der Text des anderen darunter, seine
  Unterartikel hängen um, der alte Artikel liegt im Papierkorb; doppelte Beziehungen werden eine,
  nichts zeigt auf sich selbst. Geht über Kategorien hinweg (es bleibt die des Bleibenden), mit
  Rückgängig. Geöffnet über das Zeichen neben dem Papierkorb im Kopf der Seite (`openMerge`,
  `MergeDialog`: mit wem, welcher bleibt, was geschieht). Namen, die es doppelt gibt, stehen auf
  der Übersicht der Welt (`nameTwins`, `NameTwinsNote`; „×“ = sind verschieden,
  `SUGGESTION.sameName`) – nur ein Hinweis, zusammengelegt wird auf Klick. Nie zwei Einträge
  still vereinen.
- **Unterkategorien** – sichtbar heißt eine eigene Kategorie immer **Unterkategorie** und steht nie
  neben oder über der Kategorie von Wayfarer (Rückmeldung 18. 11.: „Dungeonraum … ist ja aber eine
  Subkategorie von Ort“; „Ort – und dann bei Subkategorie ‚Stadt‘ sehen oder eine neue
  Subkategorie von Ort anlegen“): Gewählt wird in zwei Schritten (`KindSelect`: Kategorie, daneben
  `SubKindSelect` mit „keine“, den eigenen und „+ Neue Unterkategorie von Ort …“); im Kopf der
  Seite, in der Suche und im Kurzblick steht „Ort · Stadt“ (`kindPathOf`). **Die Liste einer
  Kategorie ist nach Unterkategorien gegliedert** („Hier sollten diese Kategorien sein. Aktuell
  wirkt das alles noch extrem willkürlich“): Zeigt die Liste links nur eine Kategorie, stehen dort
  die Gruppen untereinander – erst die Unterkategorien, dann jedes eigene Wort, das mindestens
  zwei Einträge tragen („Planet“, „Region“), der Rest unter „Weitere“ (`categoryGroups`), zu
  Beginn zugeklappt; an einer Wort-Gruppe macht „als Unterkategorie“ sie auf einen Klick dazu.
  Bei Orten wählt ein Umschalter „Nach Kategorie“ (Vorgabe) oder „Nach Lage“ (der Baum).
  Der Filter „Unterkategorie“ der Kacheln kennt „ohne Unterkategorie“ (`NO_OWN`) – was noch nicht
  einsortiert ist.
  Entfernen steht sichtbar da, wo die Unterkategorie steht (Papierkorb an ihrer Kachel auf der
  Übersicht und an ihrer Gruppe in der Liste; Worte aus `removedOwnKindText`) – nie nur versteckt.
- **Eigene Kategorien** (Wunsch des Spielleiters, 18. 11. 2026: „feste Kategorien, die man
  anlegen kann“ – in LegendKeeper hatte er dafür Vorlagen: Stadt, Distrikt, Dungeon, Major NPC …;
  `domain/ownKind.ts`): eine benannte Gruppe **innerhalb** einer Kategorie von Wayfarer, die sich
  „wie“ diese verhält (`campaign.ownKinds`: Name, Mehrzahl, `base`; am Eintrag `ownKindId`). Eine
  „Stadt“ ist ein Ort und kann alles, was ein Ort kann – sie steht nur unter ihrem Namen: als
  Gruppe direkt unter ihrer Kategorie in der Liste (`Sidebar`, „nur diese“ über
  `setKindFilter(kind, ownKindId)`), mit eigenen Kacheln (`Gallery ownKindId`), als Filter „Deine
  Kategorie“, bei „Neu“ und „Bearbeiten“ (`KindSelect` – dort auch „+ Eigene Kategorie anlegen …“
  an Ort und Stelle, `OwnKindForm`), im Kopf der Seite und in der Suche. Gefragt wird immer über
  `ownKindOf()` / `kindLabelOf()` – nie über `ownKindId` direkt: Passt die Grundkategorie nicht
  (mehr), gilt sie nicht. Geändert über `welt/ownKinds.ts` (`addOwnKind` – nie zwei gleichen
  Namens je Grundkategorie –, `patchOwnKind`, `removeOwnKind` – die Einträge bleiben –,
  `setOwnKind`, `ownKindFromWord`), alles mit Rückgängig. **Nie in den Einstellungen**
  (Rückmeldung 18. 11.: „Warum in den Einstellungen?“): Angelegt wird auf der Übersicht der Welt
  unter den Kacheln der Kategorien (`welt/OwnKindsPanel`: Kacheln, „+ Eigene Kategorie“, darunter
  Vorschläge aus den Vorlagen des Wikis – `templateSuggestions`, in LegendKeeper waren das seine
  Kategorien; `guessBase` wählt nur vor – und aus häufigen eigenen Wörtern, bei Personen der
  Rolle: `allOwnKindSuggestions`); umbenannt und entfernt wird unter dem Titel ihrer Kacheln
  (`OwnKindEdit`). Ein eigenes Wort, das oft vorkommt (`ownKindSuggestions`, ab `OWN_KIND_FROM`),
  schlägt die Galerie als Kategorie vor (`SUGGESTION.ownKind`, „×“). Wayfarer liefert keine mit;
  fest eingebaut wird nur, was eigene Mechanik braucht.
- Kategorien und eigenes Wort (Konzeptbesprechung 16. 11., nach dem Vorbild der Läden): Die Art
  eines Eintrags heißt sichtbar **Kategorie** (dazu Gottheit `deity`, Reich `realm`, Ereignis
  `happening`; „Thema“ heißt Überlieferung), darunter steht frei das **eigene Wort** („Genauer“,
  gespeichert als `category`, bei Personen die Rolle) – Vorschläge aus den eigenen Wörtern zuerst
  (`wordChoices`, `categoryOptions`). Neue Kategorien lesen ihren Steckbrief über `VOCABULARY`
  (Domänen, Tempel, Hauptstadt, Gebiet, Herrscher als Beziehung `rules`, Beginn/Ende als
  Lebensdaten, Ort). Die **Größe eines Ortes** (Gegend, Siedlung, Gebäude; Raum über
  `place.room`) steht in `place.scale` oder wird aus dem Wort gelesen – gefragt immer über
  `placeScale()` (`domain/placeScale.ts`). **Vorlagen durch Merken** (`domain/pageTemplate.ts`,
  `campaign.pageTemplates`): „Als Vorlage für <Wort> merken“ (`rememberPageTemplate`) behält die
  Form einer Seite (`templateOfText`: Steckbrief-Zeilen ohne Wert, Überschriften, eigene Fragen),
  „Neu“ bietet sie beim nächsten Ding mit Kategorie und Wort an (`templateFor`). Leitfragen je
  Kategorie (`KIND_QUESTIONS`, `pageQuestions`) stehen leise am Rand, wegklickbar
  (`SUGGESTION.question`), und schweigen, sobald die Seite eigene Fragen hat. Nie eine Vorlage
  mitliefern, nie ein Feld zur Pflicht.
- Räume: Ein Ort mit `place.room` gehört zum Ort darüber (Festung, Verlies, Haus) und steht nicht
  einzeln in der Welt-Liste und im Wiki-Baum, sondern auf dessen Seite unter „Räume“ (`roomsOf`,
  `domain/rooms.ts`; Befehle in `welt/rooms.ts`). Orte der Art „Dungeonraum“ o. ä. schlägt
  `roomCandidates` einmal zum Umwandeln vor. Ein Raum bleibt ein Ort (Gruppe, Chronik, Karten).
  **Etagen** (Rückmeldung des Spielleiters, 18. 11. 2026: „Dungeonräume, Haus-Räume, Etagen …
  müssen ihren Platz finden“): Haus › Etage › Raum. Eine Etage ist ein Raum, der Räume enthält
  (`place.floor`, gilt nur mit `place.room`; Lage `place.level`, größer = weiter oben) – gefragt
  über `isFloor`, `floorsOf` (von oben nach unten), `houseOf` (Etagen mit ihren Räumen, zuletzt
  die ohne Etage), `allRoomsOf`; `roomsOf` sind nur die Räume unmittelbar am Ort oder auf der
  Etage, `isRoom` gilt auch für Etagen. Gewählt wird bei „Was für ein Ort“ (… Gebäude, Etage,
  Raum; `draft.room`/`draft.floor`, `placeScale` → `'floor'`/`'room'`). **Was für ein Raum** es ist
  (Dungeonraum, Wohnraum), sagt seine Unterkategorie – nie ein eigenes Feld; Räume mit
  Unterkategorie stehen in deren Gruppe und Kacheln, alle Räume in der Liste „Nach Lage“ unter
  ihrem Ort (`placeTreeRows(…, withRooms)`). Ein ganzes Haus auf einmal: `parseRoomPlan`
  („Keller:“ und darunter die Räume, Leerzeile beendet; oder Eingerücktes), angelegt über
  `addRooms` (eine Etage gleichen Namens wird genommen). Ordnen `moveFloor`, umhängen `moveRoom`,
  zu Etagen machen `setFloors` (Vorschlag `floorCandidates`, `SUGGESTION.floor`; die erste Lage
  rät `guessLevel` aus dem Namen). **Geschriebenes wird Raum und Etage** („Auch hier brauchen wir
  die Artikel der einzelnen Räume, der Etagen“): „Aus Artikeln …“ (`welt/RoomSourcesDialog`)
  zeigt, was unter dem Ort schon steht (`roomSources`: Orte darin, die noch keine Räume sind, und
  Artikel unter seinem Artikel ohne Eintrag, in ihrer Ordnung; Vorwahl Etage/Raum, Siedlungen und
  Gegenden nie vorgewählt); übernommen wird nur über `takeRoomSources` (ein Artikel ohne Eintrag
  wird ein Ort unter dem, was aus dem Artikel über ihm wurde; mit Rückgängig) – am Text ändert
  sich nichts.
- Handouts (`handouts/`, `domain/handout.ts`, Reiter „Handouts“ neben Fadenbrett und Abend):
  Brief, Notiz, Erlass, Hinweiskarte – geschrieben vom Spielleiter, auf Pergament gezeigt und
  gedruckt (`usePrint` in `handouts/print.tsx`: eine eigene Ebene nur für den Druck). Wortlaut
  aus Schriftstücken übernehmen (`handoutSources`), Hinweiskarten aus den Geheimnissen des
  Abend-Blatts (`prepHintCards`). „Übergeben“ hält es in der Mitschrift fest. Kein Vollbild-Zeigen.
- Fortschrittsleisten (`tracks/`, `domain/track.ts`, Reiter „Fortschritt“ unter Gefährten): benannte
  Stufen, eine Zahl bis zu einem Ziel oder Abschnitte; sie gehören einem Eintrag oder der Gruppe.
  Geändert über `features/fortschritt/actions.ts` (`moveTrack` hält jeden Schritt als Veränderung
  beim Besitzer fest). Bastion-Reparaturen und Studien sollen diese Leisten nutzen.
- Spielerbuch (`domain/playerBook.ts`, Reiter „Spielerbuch“ unter Gefährten): was die Gruppe
  weiß und vermutet – nie gespeichert, abgeleitet (`playerBook`, für eine Seite `knowledgeOf`:
  weiß, vermutet, nur du). Was die Spieler sehen dürfen, entscheidet einzig `isKnownLine` /
  `isForPlayers` – nie `secret`, `notes`, geheime Zeilen, Termine oder Schritte von Uhren, Stand
  von Gerüchten. Vermutungen (`guesses/`) legen nur `features/spielerbuch/actions.ts` an
  (`saveGuess`, `setGuessTruth`, `removeGuess`); ihr Stand gilt nur „Für dich“. Im Festhalten
  ist „Vermutung“ ein zweiter Eingang wie „Beute“ (`isOwnDialogChoice`), keine Art der Chronik.
  Ein Treffer der Suche öffnet die Vermutung zum Ändern (`focusOn`, Art `guess`).
- Noch offen (`domain/looseEnds.ts`, Reiter „Noch offen“ neben Fadenbrett, Abend und Handouts):
  was die Gruppe angestoßen und nie beendet hat – nie gespeichert, aus der Chronik abgeleitet
  (`looseEnds`): offene Abmachungen, ungeprüfte Gerüchte, Wünsche der Spieler, entdeckte Orte ohne
  Besuch, Entscheidungen mit einem Ort, an dem die Gruppe nie ankam, und Angeheftetes
  (`entry.loose = 'open'`, die Nadel an jedem Eintrag). „Erledigt“ setzt `loose = 'settled'`.
  Am Spieltisch steht unter „Was hier passieren kann“, was am Ort der Gruppe offen hängt
  (`looseEndsHere`, ohne Abmachungen). Neue Arten offener Punkte dort eintragen (`looseReason`).
- **Eine Stellung der Gruppe** (Prüfung 27. 11., `domain/partyMap.ts`): Ort der Gruppe, Figur auf
  der Hexkarte und laufende Reise sagen dasselbe. `moveParty` stellt die Figur auf das Feld des
  neuen Ortes, wenn er auf der Hexkarte liegt, auf der die Gruppe steht (`partyArea`,
  `followOnMap` – ohne Zeit); `undoMove` stellt sie zurück, solange sie noch dort steht. Betritt
  die Gruppe auf der Hexkarte ein Feld mit Ort (`travelTo`, `step.arrivedAt`), kommt sie dort an:
  ein Ortswechsel über `moveParty`, ohne weitere Zeit, mit Rückgängig; zieht sie weiter, ist sie
  wieder unterwegs (`partyBetween` kennt auch Karten, auf denen ihr Ort liegt). Läuft am
  Spieltisch eine Reise der geleiteten Gruppe über die Karte (`journeyOnMap`), sagt die Hexkarte
  das ruhig mit „Zum Spieltisch“; Schritte von Hand bleiben möglich – ein Feld am Weg des
  Abschnitts stellt die Reise dorthin (`progress.minutes` = Minute des Feldes), abseits davon
  bleibt sie, wo sie war, und das nächste „Weiter“ stellt die Figur wieder auf den Weg und sagt es
  in der Meldung (`TravelResult.backOnWay`) – nie still. „Gruppe hierher“ auf der Seite öffnet
  `openMoveParty` mit dem Ort vorgewählt – nie mehr ein Ortswechsel an Weg, Reise und Zeit
  vorbei. **Eine Reise gehört der Teilgruppe, die aufbrach** (`journey.groupId`, null = alle
  zusammen; gelesen über `journeyGroup`, eine Teilgruppe, die es nicht mehr gibt, zählt wie
  null): `journeyUnderway` liefert nur die Reise der geleiteten Teilgruppe, `travelOn` gibt ihr
  `who` an `walk`; trennt sich die Gruppe während einer gemeinsamen Reise, geht sie mit denen,
  die bei der geleiteten bleiben (`claimJourneys` in `splitParty`/`sendOff`).
- Getrennte Wege (`domain/party.ts`, Befehle in `data/actions.ts`): Die Gruppe teilt sich in
  Teilgruppen (`state.groups`: Mitglieder, Ort, eigene Uhr `now`, woran sie ist `doing`);
  geleitet wird eine (`state.leadId`), für sie gelten `state.placeId` und `state.now` – so
  rechnen alle Leser für sie zu ihrer Zeit. Leer = alle zusammen, wie bisher. Der häufigste Fall
  ist eine Tätigkeit mit Dauer in der Stadt: `splitParty` („Wer macht was?“: wer, wo, was in den
  Worten des Spielleiters, wie lange – eine Zeile „Freie Zeit“ mit `downtime.minutes`); dazu
  `sendOff` / `walk(…, who)` / `moveParty(…, who)`, `leadGroup` (Umschalten, schreibt nichts),
  `catchUp` (Nachholen, nur auf Klick), `mergeGroups` (nur auf Klick). Die wichtigste Regel:
  **die vorderste Uhr** (`frontOf`, `fireFrom`) – Termine, Schritte der Uhren und Lichter treten
  genau einmal ein, wenn sie erreicht wird; nie doppelt, nie beim Vorrücken einer
  zurückliegenden Teilgruppe, nie rückgängig beim Umschalten. Was erst angelegt wird, nachdem
  die vorderste Uhr seine Zeit überholt hat (Termin, Fackel, Uhr), tritt ein, wenn die vorrückende
  Teilgruppe es erreicht (`fireWorld`: nur, was noch aussteht). Nie `state.now` an `advanceTime`
  bzw. diesen Befehlen vorbei vorstellen. Wer zu welcher Teilgruppe gehört, sagt
  `presentGroups` (Ruhende und Inaktive fehlen, wer in keiner steht, geht mit der geleiteten). Im
  Abgleich gelten Weltzeit und Teilgruppen nur zusammen, sobald eine Fassung getrennt ist
  (`joins` in `STATE_RULES`); `settleTime` öffnet erst hinter der vordersten Uhr. Ortswechsel tragen `travel.who`, alle Einträge
  `entry.party` (von selbst in `db.put`, `partyStamp`); welcher Ortswechsel zählt, sagt
  `touches` (in `neighboursOfSort`, `partyPlaceAt(…, who)`, `memberPlaceAt`), den Ort setzt
  `withPlace`. „Abseits“ ist eine Teilgruppe aus einer Person. **Wo ein Gefährte ist, sagt nur seine
  Teilgruppe:** Dialog („Aufenthaltsort“, `saveCharacter`), Festhalten → Aufenthalt (zur
  Weltzeit, `memberStay` in `record.ts`) und die Feder gehen über `placeMember` (`sendOff`,
  weiterziehen, `mergeGroups`); wird dabei der Ortswechsel der Eintrag, nimmt er Text, „Nur für
  dich“, Geschichte und Namen des Aufenthalts mit; gelesen über `awayPlaceOf`. `character.placeId` wird nie gesetzt –
  alte Werte macht `adoptOldStays` beim Öffnen (App, vor dem Abgleich; feste Kennung
  `abseits-<id>`) zu Teilgruppen. `deleteEntity` leert auch den Ort von Teilgruppen. Wie andere zur Zeit der
  geleiteten stehen (beschäftigt bis, voraus, zurück, fertig seit): `groupStanding`,
  `partyOverview`. Leser über alle Teilgruppen (Abend, Rückblick, Zeitleiste, `worldAt`, Karten,
  Besuche) sind Schritt 2 (`docs/getrennte-wege-entwurf.md`).
  **Figur auf der Hexkarte** (Vision 2.1): Sie gehört einer Teilgruppe (`area.party.groupId`,
  null = alle; gelesen über `figureGroup`/`isLedFigure` in `domain/partyMap.ts`). Nur die
  geleitete zieht sie (`planStep` → `'other-group'`), andere stehen leise da (`data-quiet`);
  `partyArea` und `marchedMinutes` zählen nur Figuren und Reisen (`journeyGroup`) der geleiteten.
  „Gruppe hierher setzen“ auf ein Feld mit Ort geht über `moveParty` ohne Zeit, behält `legs` und
  gibt `undo` zurück (`placeParty`). Steht dort die Figur einer anderen Teilgruppe, geht sie mit
  ihren Schritten von der Karte – nie still: `Placed.replaced` nennt sie, die Oberfläche meldet
  es immer mit Rückgängig (`replacedFigureText`), auch beim „Von der Karte nehmen“.
- Gefährten (Konzeptbesprechung 16. 11.): Unter Gefährten steht alles, was die Charaktere der
  Spieler betrifft; ihr Wiki-Artikel ist unwichtig, solange sie Gefährten sind. Die Backstory
  trägt der Spielleiter als Text ein (`character.backstory`, `gruppe/Backstory.tsx`): genannte
  Namen erkannt, jeder Absatz (`backstoryParts`, Überschrift `cardTitleOf` – immer seine Worte)
  auf Klick aufs Fadenbrett. Seine Einrichtungen der Bastion stehen auf seiner Seite
  (`facilitiesOf`); ein Bastionsereignis lässt sich im Zug aufs Brett legen.
- Zwei Gefährten, ein Körper (`domain/body.ts`, `character.bodyWith` / `character.resting`):
  zwei eigene Gefährten, immer genau einer hat die Kontrolle; wer ruht, fehlt in `activeParty`.
  Schaden, Zustände, Erschöpfung, Teilgruppe, Marsch und Wirkungen gehören dem Körper und ziehen
  beim Wechsel mit (`switchPlan`); gewechselt wird nur über `switchBody` – nie in der Chronik.
- Marschordnung: Reihen von vorn nach hinten in `state.march`; gelesen über `marchRows()`
  (`gruppe/march.ts`) – wer nicht dabei ist, fällt weg, Neue gehen hinten mit. Der Kasten
  „Unterwegs“ auf der Gefährten-Seite zeigt dazu Dunkelsicht, Lichter (`timer.refs`) und das Gold.
- Heldenbogen und Rampenlicht (`domain/heroArc.ts`): Was die Geschichte eines Gefährten
  ausmacht, sammelt `heroArc()` – Ziel, offene Wünsche (`openWishes`), Wandlungen, Meilensteine,
  Lehrer und Schüler (`mentorsOf`, Art `mentor` in beiden Richtungen), Geschichten
  (`storiesOfHero`), Leisten, offene Zustände; gezeigt im Kasten „Heldenbogen“ der Seite (dort
  auch die Leisten). `spotlight()` zählt, in wie vielen Einträgen der letzten begonnenen Abende
  jeder aktive Gefährte vorkommt (über `entryEntityIds`, je Eintrag einmal, ohne Termine und
  Uhren); `spotlightHint()` gibt höchstens einen ruhigen Satz – erst ab zwei Abenden, an denen
  ein Eintrag einen Gefährten nennt, und unter der Hälfte des Schnitts – und steht als Rat in
  `prepAdvice`; wer schon gezählt hat, nimmt `spotlightHintOf(view)`. Nie bewerten.
- Lebensdaten: `entity.born` / `entity.ended` (Tag, Monat oder Jahr, `DatePoint`). Alter, Gründung
  und „vor N Jahren“ rechnet `lifeFacts()` (`domain/lifespan.ts`) – nie ein Alter speichern. Gelesen
  wird über `readDatePoint` („3. Tauwind 667“, „667“, „vor 300 Jahren“, „Alter 34“), auch aus dem
  Steckbrief (Geboren, Alter, Gegründet, Gestorben …). Ein Tod aus der Chronik zählt ohne Tag.
- Wer an einem Ort ist, sagt `placeCast()` (`domain/derive.ts`): Tote und Verschollene sind nie
  anwesend, sie stehen für sich in `lost`. Wo eine Person gerade ist, sagt `personPlace()` – nie
  `person.placeId` direkt: Wer die Gruppe oder einen Gefährten begleitet (Beziehung `companion`,
  `followedBy`), ist dort, wo die Gruppe ist; das wird nie gespeichert.
- Kontinuität („Passt nicht zusammen“, `domain/continuity.ts`): `continuityIssues()` meldet
  Widersprüche leise – auf „Noch offen“ und als Hinweis auf der Seite eines Eintrags, nie als
  Rückfrage oder Toast. Geprüft wird nach Eintrag (id), nie nach Namen; gleiche Namen sind nur ein
  Hinweis. Jeder Punkt hat einen stabilen `key`; „Passt so“ (`markContinuityOk`,
  `features/offen/actions.ts`) merkt ihn in `state.continuityOk`. Neue Prüfungen dort eintragen,
  nie in der Oberfläche; Nachgetragenes und Ungefähres taugt nicht für einen Widerspruch, und was
  in derselben Minute (bei nur bekanntem Tag: am selben Tag) festgehalten ist, gilt als gleichzeitig.
- Lebendige Welt: Was eindeutig folgt, geschieht von selbst und still (Zustand statt Meldung);
  alles, was Geschichte ist, bleibt Vorschlag. Was abseits der Gruppe geschieht, sammelt
  `worldTurn()` (`domain/worldTurn.ts`) für die Seite „Weltgeschehen“ – nach Gewicht
  (`turnWeight`), Beobachtetes (`state.watch`) zuerst. Neue Quellen dort eintragen, nicht in
  der Oberfläche. Regelmäßige Abläufe (`runs/`, `domain/runs.ts`) laufen nach Fahrplan von
  selbst; ob eine fragliche Fahrt ausfällt, ist ein Vorschlag (`suggestions`) und wird nur über
  `decideTrip` entschieden. Eine Uhr, deren Schritt an einem ausgebliebenen Ablauf hängt,
  bleibt beim Zeitsprung blockiert stehen (`clock.blocked`) – sie plant nie von selbst um.
  Zeit vorstellen fragt nie nach und bleibt nie hängen: Eine stehende Uhr wird nur leise
  gemeldet (`hasNews` in `shell/meanwhile.ts`), entschieden wird danach im Weltgeschehen.
- Vorhaben von Fraktionen: Ein Vorhaben ist eine Geschichte mit der Fraktion (Familie, Person)
  als Antreiber (`story.ownerId`, sonst der der Uhr: `driverOf`) – kein zweites Uhrenwerk.
  Gelesen über `schemesOf()` und `deedsOf()` (`domain/schemes.ts`), angelegt über `newScheme`
  (`faeden/actions.ts`), gezeigt im Abschnitt „Vorhaben“ (`welt/Schemes.tsx`). Das
  Weltgeschehen „nach Fraktion“ (`factionTurn`, seit dem letzten Abend: `lastEvening`) sagt, was
  jede getan hat; mit „Alles“ der weite Zeitraum. Die Spanne gibt einzig `factionWindow()` –
  in der ersten Session gilt der Überblick, nie eine leere Spanne ab „jetzt“.
- Fraktionsnetz (Ansicht „Netz“ in Welt, `welt/FactionNet.tsx`): Fraktionen als Siegel, Familien
  als Wappen, Personen um ihre Fraktion, die Gruppe als Kompassrose; Fäden nach Art und Haltung
  (`relationTone`, `attitudeTone`). Gerechnet in `domain/factionNet.ts` (`factionNet`,
  `filterNet`, `netIndex`) – nur aus eingetragenen Beziehungen, Verwandtschaft zeigt der
  Stammbaum. Die Anordnung ist ein festes Kräfte-Verfahren mit `rngOf(seedOf(…))`; was der
  Spielleiter hinlegt, steht in `state.netBoard` (`welt/netActions.ts`: `placeInNet`, `tidyNet`).
  Welche Übersicht gilt, sagt `useWorldLayout()` (`welt/overview.ts`). „Alles zeigen“ zeigt
  wirklich alles; die Schrift bleibt dabei auf dem Schirm gleich groß (`LABELS_FLOOR`).
- Zeitleiste (Reiter unter Zeit, `/zeitleiste`, `features/zeitleiste`): Bahnen untereinander –
  die Gruppe (Aufenthalte, Meilensteine), Geschichten mit Uhr, Fraktionen (Vorhaben,
  Veränderungen), Personen und Orte (Lebensdaten, Besuche, Einträge), Termine nach
  `eventWeight` (Alltag nie). Gerechnet in `domain/timeline.ts`: `timelineLanes`/`laneOf`,
  Abende als Bänder (`evenings`), Achse je Zoomstufe aus der Kalender-Engine (`axisTicks`,
  `zoomPreset`, `axisContext`), Auslegen mit weichender Schrift und Bündeln (`layoutLane`, nur
  Sichtbares). Jedes Stück trägt nur Titel oder Text des Spielleiters und nie eine genauere Zeit
  als bekannt (`spreadOf`, `pieceWhen`). Welche Bahnen stehen, steht in `state.timelineLanes`
  (null = `defaultLaneKeys`); geändert über `zeitleiste/actions.ts`. Neue Arten von Stücken dort
  eintragen, nie in der Oberfläche. Wiederkehrende Termine rechnen im Fenster `repeatWindow`;
  ob einer zu oft im Bild stünde, zählt am Bild (`span`). Ein Bündel, das Heranzoomen nicht
  trennt (`clusterSpreads`), öffnet seine Stücke als Liste.
  Die Bahn „Geschichte der Welt“ (`history`) sammelt, was ohne die Gruppe ein Datum hat:
  Lebensdaten, Daten im Text der Artikel – nur mit Jahr, ohne Steckbrief, als ihr Satz wörtlich
  (`worldTextDates`, `sentenceAround` in `domain/worldHistory.ts`) – und Termine und Einträge vor
  dem ersten Abend (`campaignStart`). Weit herausgezoomt dünnt sie nach Gewicht aus
  (`thinPieces`); der Zoom reicht bis Jahrtausende. Zeitalter (`campaign.ages`, `domain/ages.ts`:
  `agesSorted`, `agesAt`, `readAge`) liegen als Bänder über allen Bahnen und werden in der
  Zeitleiste angelegt (`saveAge`, `removeAge` mit Rückgängig) – Wayfarer erfindet keine.
- Welt an einem Tag (`/damals/<Weltzeit>`, `zeitleiste/WorldAtPage.tsx`, auch per Klick auf die
  Achse der Zeitleiste): nur lesen. `worldAt(data, at)` (`domain/worldAt.ts`) gibt den
  Spielstand zu einem Zeitpunkt – Chronik bis dahin, `state.now`, Ort der Gruppe
  (`partyPlaceAt`), laufender Abend (`sessionAt`) – und rechnet gespeicherte Wirkungen zurück:
  der jüngste Eintrag seiner Sorte bis dahin, sonst das `before` des ersten späteren (Schicksal,
  Aufenthalt, Haltung, Stufe, Ziel, Beziehungen, Besitzer, erstes Treffen, Hinweise, aufgedeckte
  Geheimnisse und Namen, Beute, Handouts, Vermutungen, Schritte der Uhren). Alle Ableitungen
  rechnen darauf unverändert; neue gespeicherte Wirkungen dort zurückrechnen. `worldOn` fasst für
  die Seite zusammen; ein Tag zählt bis zu seinem Ende (`dayEnd`). Von Hand Gesetztes ohne
  Eintrag hat keine Zeit: Vor dem ersten Abend zeigt die Seite nur, was die Chronik belegt
  (auch den Ort der Gruppe – nie den heutigen).
- Gezeichnete Karten: Eine Karte mit `kind: 'drawn'` ist kein Bild, sondern Formen –
  Pinselstriche Gelände (`strokes`, der spätere liegt oben), Linien (`lines`: Straße, Pfad,
  Fluss, Grenze) und Punkte (`markers`). Was an einer Stelle ist, fragt man über `groundAt()`,
  wie lange eine Linie zu Fuß dauert über `walkAlong()` – nie selbst über die Striche rechnen.
  Verbindet eine Straße oder ein Pfad zwei Orte der Welt, legt `drawLine`
  (`features/karten/actions.ts`) den Weg dazu an; seine Dauer bleibt offen (`minutes: null`)
  und folgt der Karte. Gezeichnet wird nur über diese Befehle, damit Wege und Rückgängig
  mitziehen. Farben der Karte: nur `--map-*`. Jede Ebene hat ihr Gelände (`LEVEL_GROUNDS`):
  unter der Erde ist Fels der Grund, die Straße heißt „Gang“ (`lineLabel`) und gräbt sich durch
  den Fels; ein Raum ist ein Strich mit stumpfen Enden (`paintRect`). Wasser, Fels und Abgrund
  zeichnet `draw.ts` als Flächen mit Rand (`SOLID`) – neues Gelände dieser Art dort eintragen.
  Türen und Fallen sind Zeichen (`map.signs`): Sitzen sie auf einer Straße, einem Gang oder
  einem Pfad, gelten sie für den Weg darüber – eine verschlossene Tür versperrt ihn
  (`way.barred`; `routeBetween` weicht aus), Fallen und Geheimtüren meldet `routeNotes()`.
  Ein Geheimgang ist eine Linie mit `secret`; geändert wird über `setLineSecret`, damit der
  Weg mitzieht.
  Gezeichnet werden nie die Striche selbst, sondern die Formen daraus (`karten/shapes.ts`:
  Raster, bewegter Rand, Umrisse, Stellen der Zeichen) – runde Pinselkleckse hat der
  Spielleiter als hässlich verworfen. Zeichenfläche (`MapEditor`) und Ansicht am Spieltisch
  (`MapPeek`) teilen sich die Bühne `useMapStage`; wo die Gruppe auf einer Karte steht, sagt
  `markerOfPlace()`.
- Unter der Erde: Ob ein Ort unten liegt, fragt man über `isUnderground()` (Klima „Unter der
  Erde“: festgelegt, von einer gezeichneten Unterreich-Karte abgelesen – `placesBelow` – oder
  aus den Namen gelesen). Dort gibt es keinen Himmel: statt Wetter zählen
  die Helligkeit des Ortes (`place.light`, sonst errechnet), die Lichter der Gruppe (Wirkungen
  der Art `light`) und die Dunkelsicht der Gefährten – alles über `lightStatus()`.
- Bilder: Im Spielstand steht die Adresse des Ursprungs; zum Anzeigen immer `useMediaSrc()` aus
  `data/media.ts` nehmen – dann kommt die Datei vom Rechner, wenn sie geholt wurde.
- Artikel: Der Text jeder Seite (`ArticleDoc.text`) ist die Quelle; die Anzeige liest ihn mit
  `pageNodes()` aus `wiki/text.ts`. Den Dialekt (beide Richtungen) beschreibt
  `wiki/markdown.ts`. Verweise gehen über den Titel (`linkIndex`); Umbenennen, Anlegen und
  Löschen laufen über `wiki/actions.ts`, damit Verweise mitziehen. Vor solchen Handgriffen
  `flushEdits()` aus `wiki/editing.ts` aufrufen – ein offener Editor speichert dann zuerst.
  Ein Artikel und ein Eintrag gleichen Namens sind dasselbe Ding: `linkTwins()` verbindet sie
  von selbst (nur wenn eindeutig) – nie einen zweiten Eintrag für einen Namen anlegen, den es
  schon gibt.
- Die Seite eines Dings (`welt/Dossier.tsx`, KONZEPT-WIKI Schritt 1): eine Seite zum Verstehen,
  ohne Reiter – Reiter nur noch für Seltenes (Beziehungen ändern, Stammbaum, Verlauf). Kopf mit
  Pfad (Orte darüber), Name, Art, dem einen Satz (direkt beschreibbar) und Platzhalter-Marke;
  links breit Steckbrief-Kasten (`FactBox`), was darin oder dazu gehört, Notizen/Geheimnis und
  der Text gleich unter dem Steckbrief (`ArticlePage embedded`: gesetzt, „Schreiben“ oder ein
  Doppelklick öffnet den Editor an Ort und Stelle);
  rechts schmal, was jetzt gilt (wo sie ist, Haltung zur Gruppe und abweichend zu Gefährten,
  wer hier ist, die Gruppe hier), Beziehungen knapp, „Zuletzt“ mit „Verlauf ansehen“. Was wo
  steht, sagt einzig `pagePlan()` (`welt/page.ts`) je Art – als Reihenfolge, nie als Filter:
  Leere Abschnitte (Laden, Magie, Rezept, Buch, Räume, Vorhaben …) stehen nicht da, sondern als
  eine Zeile „Hinzufügen: …“ (`AddKey`); neue Abschnitte dort eintragen, nicht in der
  Oberfläche. Notizen und Geheimnis stehen neben einem Text nur, wenn schon etwas darin steht.
  Bausteine in `welt/PageParts.tsx`. **Schreiben zuerst** (Rückmeldung 20. 11. 2026: „Gerade die
  Arbeitsflächen wirken nicht wirklich verbessert“): Wo noch kein Text steht – Seite eines Dings,
  leerer Artikel, Startseite der Welt –, steht eine leere Seite (`BlankPage`, `ui/blank.tsx`), kein
  Knopf: Mit dem ersten Zeichen entsteht der Text (`startEntityText`, `startFreeText` +
  `continueWriting`), der Editor öffnet sich und schreibt hinter dem Getippten weiter
  (`requestFocusEnd`; was während des Ladens getippt wird, fängt `takeTypedAhead` auf). Ein
  Steckbrief ohne Inhalt ist eine Zeile, eine leere Mappe nur ein leiser Griff; leere Hinweise
  ohne Handlung (leere Liste, leere Unterkategorien) stehen nicht da. Das Abendblatt ist ein
  Blatt zum Schreiben, die Fächer holt man rechts dazu. **Ein Laden ist ein Laden:** Ist der Ort selbst der Laden
  (ein einzelner Ort, keine Gegend) oder die Person der Händler, ist der Laden der Hauptteil –
  über beiden Spalten, der Knopf zum Handeln trägt das Messing (`pageShops`, `ShopSection lead`).
  Nie der Hauptteil eines Ortes darüber: Steht ein Laden direkt an einer Stadt, einem Viertel,
  einer Gegend (Orte darin oder die Art endet auf „Stadt“, „Viertel“ …), ist er dort nur genannt,
  mit „als eigenen Ort anlegen“ (`shopToOwnPlace`, nur auf Klick, mit Rückgängig).
- Frühere Fassungen (`versions/`, `domain/versions.ts`): `savePageText` legt den Wortlaut vor
  einer Änderung ab – höchstens eine je Seite und zehn Minuten (die erste bleibt: der Stand vor
  dem Ansetzen); ausgedünnt über `pruneVersions` (die jüngsten 20, ältere eine je Seite und Tag,
  höchstens 60 je Artikel). `deleteArticle` legt den ganzen Artikel als Fassung `delete` in den
  Papierkorb (`trashOf`, Einstellungen); zurück nur über `restoreVersion` / `restoreArticle`
  (gleiche Kennung, Unterartikel, Einträge und Verweise ziehen mit; ein vergebener Titel ist nur
  ein Hinweis, `titleTaken` – nie ein Hindernis), weg nur über `purgeArticle`. Nie Text
  an diesen Befehlen vorbei in `articles` schreiben, sonst fehlt die Fassung. Vergleich:
  `lineDiff` / `foldDiff`. Nicht in der Suche.
- Steckbrief und Welt: Die Zeilen „Feld: Wert“ im Steckbrief eines Artikels speisen den Eintrag
  der Welt, der zu ihm gehört (`wiki/facts.ts`, `syncFacts`). Der Artikel gilt, wenn sich sein
  Wortlaut ändert; sonst bleibt, was von Hand geändert wurde (`entity.fromArticle`). Neue
  Bezeichnungen für Felder gehören in `VOCABULARY`, nicht in die Oberfläche.
  **Mehrdeutige Namen** werden gemeldet, nie still entschieden: `resolveEntities` liefert
  `ambiguous` (neben einem Zwilling meint ein Steckbrief nie sich selbst), `planFacts` setzt dann
  nichts (Beziehungen der Kandidaten bleiben, ebenso ihre Merkzeichen in `fromArticle` und die der
  Einzelangabe, `SINGLE_KEYS` – sonst gingen Änderungen von Hand nach der Wahl verloren),
  `pendingFacts().ambiguous` speist die Frage in
  `FactsHint`; die Wahl schreibt über `chooseMeant` einen Verweis in die Zeile (`linkNameInFact`,
  `linkIndex.linkTo`; ein Kandidat ohne Artikel bekommt einen leeren), mit Rückgängig. Im Text eines
  Blatts steht „Mehrdeutig“ (`writtenNames().ambiguous`, `ambiguousIn`). `createNamedEntity` legt
  nie einen zweiten gleicher Art an und gibt bei fremder Art `otherKind` zurück – erst `anyway`
  („Trotzdem anlegen“) legt daneben an; wer ausdrücklich „anlegen als …“ gewählt hat (Fragen im
  Nachtragen, `answerQuestion`), gibt `anyway` mit, gleiche Art gilt dort als verknüpft.
  Steckbrief-Gerüst (`wiki/scaffold.ts`): je Art leere Felder („> Geboren: “), Vorgabe oder
  `campaign.factScaffolds` aus den Einstellungen (eigene Felder erlaubt, nur nicht ausgewertet).
  Angelegt wird über `createArticleOfKind` (Art und Gerüst wählbar, abwählbar; gehört der Titel
  schon einem Eintrag, sagt `entryForTitle`, ob er verbunden wird – nie ein zweiter), nachgetragen über
  `addScaffoldFields`; was fehlt, sagt `articleScaffoldGap` leise am Artikel. Ein leeres Feld
  sagt nichts: nie gelesen (`articleFacts`, `articleParts`), nie gezeigt, löscht nie einen Wert.
  **Der Kasten auf der Seite** (`welt/FactBox.tsx`) ist der eine Weg, den Steckbrief zu
  ändern: Felder (`boxRows`: erst was im ersten Steckbrief steht, dann die fehlenden Felder des
  Gerüsts, gedämpft und ausblendbar; „+ Feld“ für eigene), geschrieben beim Verlassen über
  `writeBoxField` (`welt/pageActions.ts`) – in den Text über `savePageText`, danach liest
  `applyFacts` ihn in die Welt. Ohne Artikel entsteht er erst mit dem ersten Wort
  (`createArticleOfKind` mit Gerüst, verbunden mit diesem Eintrag); hat der Text noch keinen
  Steckbrief, bekommt er mit dem ersten Wort das Gerüst (`writeBoxText`). Zeilen nur über
  `steckbriefFields` / `setSteckbriefField` (`wiki/factLines.ts`) – nie Kästen selbst zerlegen.
  Ein leeres Feld zeigt gedämpft, was die Welt schon weiß (`worldValue`), geschrieben wird es
  erst auf Klick.
  **Woher ein Wert stammt** (`facts.ts`): Ein Name ohne Eintrag wird mit `UNRESOLVED` gemerkt und
  später nur übernommen, wenn das Feld in der Welt leer ist. Wo Welt und Steckbrief verschieden
  stehen, sagt `boxDrift` (an der Zeile „anders in der Welt: … – übernehmen / so lassen“,
  `takeDrift`, `SUGGESTION.drift`); „aus dem Steckbrief“ sagt `fromBox`. Nach Beginn der
  Mitschrift (`campaignRunning`) setzt `planFacts` Zustand und Aufenthalt einer Person nie still –
  `FactsHint` bietet sie zum Festhalten an (`pendingFacts().held`, über `recordEntry`, oder „War
  schon so“). Auf der Seite zeigt der Text die Felder des ersten Steckbriefs nicht noch
  einmal (`splitPage(…, { boxShownAbove })`).
- Ohne Kategorie (Wunsch des Spielleiters, 18. 11. 2026: „ein Platz, um alle Artikel, die noch
  keiner Art zugewiesen wurden, anzuzeigen“ – „Nicht alles ist ja ein Wiki-Artikel“): Ansicht der
  Welt (`WorldLayout` `'unsorted'`, `welt/UnsortedView.tsx`; Reiter in der Liste links und Zeile
  auf der Übersicht, nur wenn es welche gibt). Zeigt `unsortedRows()` (`welt/unsorted.ts`:
  dieselben Artikel wie `textsWithoutEntry`, mit Ordnern darüber, Wörtern, Artikeln darunter und
  der Kategorie, die Ordner oder Steckbrief nahelegen), Suche und „Nur leere“ (`filterUnsorted`).
  Eine Kategorie gibt `sortArticles` (über `adoptArticle`, nie ein zweiter Eintrag), gelöscht wird
  über `dropArticles` in den Papierkorb – einzeln oder für mehrere, beides mit Rückgängig. Ein
  Artikel darf ohne Kategorie bleiben; nichts geschieht von selbst.
  „Art festlegen“ am Artikel (`wiki/index.tsx`, `AdoptButton`) bietet **jede** Kategorie der Welt
  an (`CREATE_KINDS`, die häufigen zuerst, der Vorschlag oben) – nie eine eigene, kürzere Liste.
- Noch zu schreiben (`wikiGaps`, `wiki/gaps.ts`, Sicht in „Welt“): Verweise ins Leere je Titel
  mit Stellen und Art aus dem Feld, Einträge ohne Artikel, kurze Artikel (`STUB_WORDS`) und
  Artikel ohne Verweis – ohne Ordnerseiten, Vorlagen und Räume. Nur gezählt und gezeigt;
  „Noch zu schreiben: N“ (`gapCount`) steht auf der Übersicht.
- Erkennen ohne Klammern: Namen anderer Artikel im Text werden beim Lesen zu Verweisen
  (`wiki/names.ts`), Daten des Kalenders anklickbar (`domain/time/textDates.ts`), Sätze wie
  „Schwester von X“ zu Vorschlägen für Beziehungen (`wiki/sentences.ts`). Das sind Sichten auf
  den Text – der Text bleibt, wie er geschrieben wurde, und Vorschläge trägt nur der Spielleiter
  ein.
- **Ablage ohne Datenverlust** (Vision, Punkt 0, `docs/VISION-UMSETZUNG.md`): `db.batch` ist
  alles oder nichts – wirft etwas, steht der Stand von vorher wieder da; Befehle über mehrere
  Dokumente laufen darin (`recordFiled`, `reviseRecorded`, `walkAndReport`), Fehler werden zum
  Satz (`failedWrite`). Ohne `state.json` öffnet keine Kampagne (`STATE_MISSING`), beschädigte
  `campaign.json`/`state.json` sind ein Problem in `db.problems` und werden nicht überschrieben.
  Eine Datei, die sich nicht schreiben lässt, hält nur sich selbst an (`failedText`). Schließen
  und Neuladen verlassen zuerst das Feld mit der Schreibmarke (`settleOpenWork`,
  `saveBeforeClosing` in `shell/closing.ts`); `Written` schreibt auch beim Abbau. Felder mit
  `defaultValue` immer als `BlurInput`/`BlurTextArea` (`ui/blurField.tsx`): schreiben nur
  Geändertes, zeigen eine Fassung von außen. Rückgängig im Dungeon nur auf dem Stand, den der
  Verlauf hinterließ (`dungeons/history.ts`); die LegendKeeper-Übernahme rechnet neu, wenn
  seither etwas geschrieben wurde (`plan.base`). Seitenwechsel per Taste: Alt+Ziffer, am Mac
  Ctrl+Ziffer, nie aus einem Textfeld (`handleAreaKey`).
- **Regeln aus der Prüfung vom 27. 11. 2026** (`docs/PRUEFUNG-27-11.md`, alle behoben):
  - Daten und Abgleich: Wer den ganzen Stand austauscht, nimmt `replaceAllForSync(db, data)`
    (erst `db.checkReplace`, dann `syncBeforeRestore`, dann `replaceAll`) – nie getrennt. Der
    Testmodus wird nur über `pauseSyncFor` eingeschaltet (exklusiv); nach `engine.stop()` startet
    kein weiterer Versuch. Im Testmodus merkt sich das Zeichen einen Austausch (`restored`);
    „Behalten“ verwirft dann den gemeinsamen Stand (`dropSyncBase`). Die vollständige Kopie nimmt
    den beiseitegelegten Stand mit, die JSON-Sicherung sichert im Testmodus den echten
    (`realSnapshot`). Was die Ablage nicht lesen kann (über 16 MB, kein UTF-8), kommt als
    `StoredFile.problem` an und steht in `db.problems`; `put`/`patch`/`remove` auf einen gemeldeten
    Pfad werfen (`assertWritable`), `replaceAll` löscht ihn nicht.
  - Zeit: Wetter von Hand gilt je Gegend (`zoneWeatherId`, gelesen nur über `zoneWeather`). Ein
    Termin ohne Uhrzeit, der erst nach Beginn seines Tages entsteht, tritt beim nächsten Sprung
    ein. `setTime` zurück öffnet wieder, was bis zur alten vordersten Uhr eingetreten war;
    `settleStep` macht den letzten Sprung unumkehrbar. „Währenddessen“ ordnet nach `eventWeight`.
  - Reisen: Eine feste Dauer in Tagen meint Reisetage (`travelMinutesOf`, acht Stunden je Tag);
    für den Gewaltmarsch zählt nur der letzte Tag (`marchOfWay`), Überfahrten und Abschnitte an
    Bord nie (`walk(…, { march: 0 })`, `legAboard`). Schwieriges Gelände zählt einmal
    (`groundCounted`). Eine freie Strecke reist mit dem Mittel der Gruppe, wenn es über Land trägt.
    Ein Halt auf der Minute der Ankunft kommt vor ihr. Die Dauer eines einzelnen Weges zeigt
    `wayMinutesNow` (mit Wetter und Mittel).
  - Hexkarten: Neu würfeln behält eine eigene Art nur, wo die Gestalt bleibt, behält Gefahr und
    Landschaft, schlägt nur vor, wo „Karte füllen“ es täte, und steht als ein Schritt im Verlauf.
    Ein Rückgängig, das in Meldung und Verlauf steht, wirkt nur einmal (`once`) und nimmt nur die
    Felder des Schritts zurück (`revertStep`). Zuschütten nimmt den Vorschlag mit; Vorschläge auf
    Fels zählen nie. Hineinzoomen unter der Erde ergibt eine Karte mit Gängen. Das letzte Feld bleibt.
  - Dungeons: Der Stand am Tisch liegt während eines Probelaufs gespeichert in `dungeon.aside`
    (`beginTrial`/`finishTrial`), mit eigenem Verlauf (`dungeons/pasts.ts`), nie an der Weltzeit.
    „Zurück“ nur über `backTo`. Helligkeit am Tisch in `play.lit`, gelesen über `levelLit`.
    Räume verschieben nur über `moveRoomIn`, einfügen nur über `pasteStampIn` (nach Ausschneiden
    verlegt das erste Einfügen, jedes weitere kopiert). In Runden zieht, wen `turnTakers` nennt;
    die Sicht der Spieler zeigt Wege nur über `playerRoute`.
  - Welt und Wiki: Ein Artikel wird nur über `takeArticle` zum Eintrag (fragt `entryForTitle`;
    `adoptArticle` nur, wo der Name schon geprüft ist). Verweise ziehen auch in
    `campaign.tableRules` mit (`relinkedText`). Beim Zusammenlegen werden Titel und Zweitnamen des
    alten Artikels Zweitnamen des bleibenden. `removePage` legt die Seite als Fassung ab.
    `scaleOfWord`: die längste passende Endung gewinnt.
  - Fadenbrett: `mergeThreads` zieht Hinweise auf Abend-Blättern, Aufgedecktes und alles am
    Schlüssel `thread:` auf dem Brett mit (`rekeyBoard`). „Was dahintersteckt“ kommt nie in den
    Text eines Hinweises (`threadKeepsAsHint`). `boardFacts` überspringt Schnüre an Gelöschtem.
    Die Sicht der Gruppe zeigt nur Namen, die sie kennen kann (`pinForParty`), ohne Notizen und Text.
  - Spieltisch und Chronik: Ein nachgetragener Eintrag ohne früheren seiner Sorte übernimmt das
    „vorher“ des späteren. „Für die Spieler“ einer Session filtert über `isKnownLine`. Schritte
    einer Leiste, die nicht der Gruppe oder einem Gefährten gehört, sind nur für die Spielleitung
    (`trackForPlayers`). Wird die Übergabezeile gelöscht, gilt das Handout nicht mehr als
    übergeben. Rast, freie Zeit und Handel lassen die getippte Zeile stehen
    (`lineAfterHandgrip`); „Als andere Art …“ behält Geheimnis, Geschichte, Genauigkeit.
  - Gefährten und Bestiarium: Wer rastet, sagt `restingParty` (geleitete Teilgruppe, ohne ruhenden
    Körperpartner). Frei in einem Bestand ist, wer in keiner Begegnung unverbucht steht
    (`fieldedAnywhere`). Handouts aus Artikeln immer ohne Geheimes und Steckbrief
    (`withoutSecrets`, `articleParts`, `plainMarkdown`). Ein Laden, der auf der Seite eines
    Händlers entsteht, hat keinen festen Ort (`newShopOf`); wo er steht, sagt `shopPlaceId` über
    `personPlace`.
  - Weltkarte, Karten, KI-Leser: Ein Weg, den eine gezeichnete Linie anlegt, trägt ihre Kennung
    (`lineMadePath`) und nur er geht mit ihr. Der KI-Leser legt Beziehungen nur über `relate` an;
    ein genannter Tag nach heute zählt wie ohne Tag. `weatherZone` fragt die Lage über `placeGeo`.
  - Gerüst: Tastenkürzel öffnen ein Fenster nur über `shortcutMayOpen()`. `Written` gilt als
    geschrieben, sobald es übergeben hat (`isUnwritten`).

## Regeln für Code

- TypeScript strikt, keine `any`. Bezeichner englisch, alle sichtbaren Texte deutsch.
- Sichtbare Texte: klare, ganze Wörter, kein Fachjargon der Entwicklung, keine englischen
  Regelbegriffe, wenn es ein deutsches Wort gibt („Kurze Rast“, nicht „Short Rest“).
- Fachlogik als reine Funktion in `src/domain/` oder im eigenen Bereich (`features/x/model.ts`),
  mit Test. Komponenten rechnen nicht selbst.
- Nur Farben, Schriften und Abstände aus `tokens.css`. Erst die Bausteine aus `src/ui` verwenden;
  eigenes CSS je Bereich in `features/x/x.css` mit Klassenpräfix `wf-<bereich>-`.
- Keine weiteren Abhängigkeiten ohne guten Grund. (Der Editor nutzt CodeMirror 6; er wird erst
  geladen, wenn geschrieben wird.)
- Kein Zustand im Browser-Speicher außer über `BrowserStore` (Vorschau).
- Platzhalter und Hinweise nennen nie Namen – weder aus Elaris noch aus den Testwelten
  (`features/visibleTexts.test.ts` prüft es). Sichtbar heißt es „Schlüssel“, nie „Key“.

## Gestaltung

**Ruhig** (Entscheidung des Spielleiters, 8. 12. 2026: „Ein großer Punkt ist, wie überdesigned
Wayfarer ist. Erstmal deutlich simpler gestalten. Die ursprüngliche Idee war ja auch LegendKeeper
mit mehr Funktionen.“ – angenommene Probe `docs/proben/ruhig.html`: „Sie ist deutlich besser“).
Ersetzt die frühere Dark-Fantasy-Gestaltung mit Holz, Leder und Messingecken.

- **Flächen statt Kästen:** kein Leder, kein Holz, keine Messingbeschläge, keine Zierlinien, keine
  Rahmen um alles. Bereiche trennen sich durch Abstand, eine leicht hellere oder dunklere Fläche
  (`--bg-0` … `--bg-3`) und eine feine Linie (`--line`). Kleine Radien (`--radius` 6 px,
  `--radius-lg` 8 px). `Panel` ist eine Fläche, `Divider` eine feine Linie.
- **Eine Schrift für alles:** Inter (`--font-body`). Cormorant Garamond (`--font-display`) nur für
  den Titel einer Seite (`h1`, `.wf-page__title`) und Namen von Orten und Personen in großen
  Überschriften – so bleibt der Charakter. Schrift im Inhalt etwa 15–16 px, nie unter `--text-2xs`.
- **Keine Versalien mit Sperrung:** Etiketten und Abschnittstitel in normaler Schreibung, klein,
  halbfett, gedämpft (`.wf-caps`, `.wf-section-title`, `.wf-field__label`).
- **Farbe sparsam:** Gold (`--gold`) nur für Gewähltes, Verweise und den einen Hauptknopf; Rot
  (`--blood-*`) nur für Gefahr und Überfälliges. Gewähltes ist eine leise getönte Fläche
  (`--gold-glow`), nie ein Leuchten.
- **Zwei Fassungen:** dunkel ist die Vorgabe, hell setzt `data-theme='light'` am Wurzelelement und
  belegt dieselben Variablen neu (`ui/tokens.css`). Die Wahl ist eine Ansicht dieses Rechners
  (Konfiguration `theme`, `shell/theme.ts`; Einstellungen → Darstellung). Text hat in beiden
  Fassungen mindestens 4,5 : 1 Kontrast; gedämpfte Schrift nur über `--ink-mute` und
  `--ink-faint`. Feste Farben im Drumherum gibt es nicht – sonst bricht die helle Fassung.
- **Knöpfe:** ruhige Flächen ohne Rahmen (`.wf-btn`). Der eine Hauptknopf einer Ansicht
  (`variant="primary"`) ist gefüllt im Akzent – höchstens einer je Ansicht, sonst verliert er
  seinen Sinn. „Festhalten“ im Kopf ist deshalb nur am Spieltisch der Hauptknopf; Knöpfe in
  Leerzuständen, Listen und Reitern sind gewöhnliche, wenn die Seite schon einen hat. Ein Dialog
  ist eine eigene Ansicht.
- **Umschalter** sind ein Segment: eine `wf-btn-group` mit `aria-pressed` – der gewählte Teil ist
  eine hellere Taste in der Fläche (`ui.css`); nie einen Umschalter ohne `aria-pressed` bauen.
- **Die Karten selbst** (Hexkarte, Dungeon, Weltkarte, Fläche des Fadenbretts) behalten ihre
  gemalten Texturen und Farben (`--terrain-*`, `--map-*`, `--hex-*`) – nur das Drumherum ist
  schlicht. Gemalt sind sonst nur das Startbild und das App-Symbol. **Keine Bilder als Schmuck in
  Arbeitsflächen** (11. 11. 2026). Bildmaterial liegt in `src/ui/assets`, ist mit Higgsfield
  erzeugt und zeigt nie etwas aus der Welt des Spielleiters.
- Dichte: am Tisch muss man mit einem Blick finden, was man sucht. Lieber wenige, klar gegliederte
  Flächen als viele Kästen. Keine leeren Flächen ohne Hinweis, was hier hingehört.
- Für Desktop gebaut: 1280 × 800 bis 1920 × 1080. Kein Mobil-Layout.

## Weitere Dokumente

- `docs/FUNKTIONSUMFANG.md` – was Wayfarer können soll (vom Spielleiter).
- `docs/WEITERARBEIT.md` – Stand, Plan der zweiten Welle, offene Fragen, Aufräumliste.
- `docs/KONZEPT-WELT-UND-KARTEN.md` – lebendige Welt („Die Welt dreht sich weiter“, Uhren mit
  Bedingungen, Abläufe, Wissen) und intelligente Karten aus Vektoren; dazu Leiten in der Sandbox
  (Fadenbrett), Bestiarium, „Alles ist ein Artikel“ und Beute. Probe in `docs/proben/`.
- `docs/KONZEPT-BESPRECHUNG-16-11.md` – Konzeptbesprechung vom 16. 11. 2026: drei Kerne (Wiki,
  Fadenbrett, Spieltisch) und Aufräumen, Gefährten, Fadenbrett als Pinnwand eines Ermittlers,
  Worldbuilding nach dem Vorbild der Läden (Kategorien, eigenes Wort, Bausteine, Vorlagen durch
  Merken). Entschiedenes, Vorschläge und Offenes sind dort gekennzeichnet.

## Befehle

- `npm run dev` – Vorschau im Browser auf Port 1420 (Elaris-Grundstand, Speicherung im Browser;
  `?reset` vor dem `#` setzt die Vorschau zurück). Probe des Abgleichs gegen die Attrappe, nur im
  Arbeitsspeicher: `?abgleich` (leere Ablage), `?abgleich=eingerichtet`, `?abgleich&welcome`
  (Startbildschirm des zweiten Rechners); eine Tafel unten links spielt den anderen Rechner.
- `cd src-tauri && cargo test probe -- --ignored` – Probe des Abgleichs gegen GitHub, nur von Hand
  und nur mit einer Wegwerf-Ablage (Schlüssel in `WAYFARER_PROBE_KEY`, Ablage in
  `WAYFARER_PROBE_REPO`).
- `npm run typecheck`, `npm test`, `npm run build`.
- `npm run tauri dev` / `npm run tauri build` – installierte App.
