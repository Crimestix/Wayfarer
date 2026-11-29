# Hexkarte beleben – Entwurf und Entscheidungen (28. 11. 2026)

Rückmeldung des Spielleiters: „Ich möchte nicht so viel rumswitchen müssen. Orte setzen muss viel leichter sein. … die Karte zeichnen ist super. Aber da richtig Sachen machen ist zu komisch.“

## Entscheidungen des Spielleiters

1. *(Am 29. 11. verworfen: Malen und Auswählen sind wieder getrennt – ein Pinsel malt nur, „Auswählen“ (V) öffnet Felder und setzt Orte; siehe CLAUDE.md.)* ~~**Klick mit Mal-Pinsel malt UND öffnet das Feld** (rechts steht das zuletzt berührte Feld). Ohne Pinsel („Auswählen“) öffnet der Klick nur. Damit Tastenkürzel weiter gehen, bekommt die Zeile „Was ist hier?“ den Fokus nur ohne Pinsel; mit Pinsel bringt die Eingabetaste oder ein Klick in die Zeile den Fokus dorthin.~~
2. **Neuer Ort liegt von selbst im Gebiet** des Feldes bzw. der Karte – sichtbar und änderbar, ein vorhandenes „Liegt in“ wird nie überschrieben.
3. **Unbekanntes Wesen wird Platzhalter-Wesen** nur mit Namen („Werte fehlen noch“); gewürfelt und in Begegnungen gezählt erst mit Werten.
4. **Vorschläge auch oben** – „Karte füllen“ auf jeder Karte, gestrichelt bis zum Annehmen.

(Frage 5 – wo der Name geschrieben wird – nicht gestellt: die Zeile oben in der rechten Spalte, wie empfohlen.)

## 2. Empfohlener Entwurf: „Klick aufs Feld, hinschreiben“

### Kernidee
1. **Ein Klick auf ein Feld öffnet es, mit jedem Werkzeug. Gemalt wird im Ziehen.** Das Werkzeug bleibt dabei gewählt. Malen und Füllen wechseln sich ohne Taste ab.
2. **Oben im Feld steht eine Zeile „Was ist hier?“, die gleich den Fokus hat.** Ein Name wird zum Ort (vorhanden oder als Platzhalter), „3 Wölfe“ zum Bau, ein Dungeon zum Dungeon. Freier Text wird zu Fundstelle, Verborgenem oder Notiz, aber nur, wenn der Spielleiter diese Zeile wählt. Wayfarer rät nie.
3. **Darunter steht nur, was auf dem Feld wirklich da ist, als Karten.** Was fehlt, ist eine leise Zeile „Hinzufügen: …“. Oberwelt und Unterreich bekommen dieselbe Form und dieselben Vorschläge. Gewürfeltes ist immer gestrichelt, bis es angenommen ist.

### Grundregeln
- **Klick malt (mit Pinsel) und öffnet das Feld zugleich** (Entscheidung 1). Ohne Pinsel öffnet er nur. Strg-Klick bleibt die Pipette. (Der ursprüngliche Vorschlag „Klick öffnet, Ziehen malt, Alt-Klick tupft“ ist verworfen.)
  - Ausnahmen, bei denen der Klick weiter wirkt: Plus am Rand, Linie anklicken, Schacht (H), Größe (X).
- **Umschalt + Ziehen wählt mehrere Felder** in der Pinselgröße. Umschalt- und Strg-Klick bleiben. Es gibt nur noch eine Auswahl (`picked`); `regionSel` entfällt.
- **Escape** nimmt die Auswahl weg, das Werkzeug bleibt. **V** heißt „Auswählen“ und ist die Vorgabe.
- **Nichts geschieht still.** Ersetzt ein Ort einen anderen, sagt das die Meldung („Mühle ersetzt Turm – Rückgängig“). Start und Ziel bekommen auch im Feld einen Hinweis statt eines stillen Überschreibens.
- **Eine Meldung je Handgriff** (Platz `hexkarte`). Jeder Handgriff geht über `editor.record`, also auch mit Strg+Z – Beleben eingeschlossen, das heute fehlt.
- **Ein neuer Ort liegt dort, wo er gesetzt wurde.** Er liegt im Gebiet des Feldes, sonst im Ort der Karte (`area.parent`), sonst in der gemeinsamen Gegend von Start und Ziel. Das steht sichtbar in der Zeile („liegt in: Grauforst“) und lässt sich mit einem Klick ändern. Ein vorhandenes „Liegt in“ wird nie überschrieben.

### Abläufe im Vergleich (Mindestfall)

| Fall | Heute | Neu |
|---|---|---|
| Malen, dann ein Feld ansehen oder füllen | B, V, Klick, rollen; zum Weitermalen B: **2 Wechsel** | Klick aufs Feld, weitermalen durch Ziehen: **0 Wechsel** |
| a) Vorhandener Ort aufs Feld | O, Suche öffnen, tippen, Eingabe, Klick: **3 Klicks + 1 Wechsel** | Klick, tippen, Eingabe (**1 Klick**). Oder in „Noch nicht auf der Karte“ einen Knopf anklicken (**2 Klicks**). Oder aus der Liste aufs Feld ziehen (**1 Zug**). |
| b) Neuer Ort (Platzhalter) | O, Suche, tippen, Eingabe, Formular, Eingabe, Klick: **2 Klicks + 2 Eingaben + 1 Wechsel + 2 Meldungen**; der Ort liegt nirgends | Klick, tippen, Eingabe: angelegt und gesetzt, **1 Klick + 1 Eingabe + 1 Meldung**. Unterkategorie (Dorf, Ruine) und der eine Satz sind freiwillig (Tab). Der Ort liegt im Gebiet. |
| c) Zehn Orte | 20 Klicks, 10–20 Eingaben, jedes Mal neu suchen; vergisst man es, wird der vorige Ort still versetzt | Zehnmal Klick, Name, Eingabe: **10 Klicks**, ohne „gewählten Ort“, also ohne stilles Versetzen. Oder in der Übersicht „Namen eintragen“ (ein Name je Zeile, Vorhandenes wird genommen), dann der Reihe nach ziehen. Wahlweise Zeile anklicken und Feld anklicken; danach springt die Markierung zur nächsten Zeile. |
| d) Ort versetzen | O, Suche, Namen neu tippen, Eingabe, Klick: **3 Klicks + Tippen** | **Ortspunkt ziehen: 1 Zug.** Auf einem besetzten Ziel fragt eine Zeile im Feld leise: Tauschen oder Ersetzen. |
| e) Ort wegnehmen | V, Klick, rollen, kleines × (14 px) im Auswahlfeld | Klick aufs Feld, **Entf**. Oder „Vom Feld nehmen“ an der Karte des Ortes, oben wie unten gleich. Der Ort bleibt in der Welt und steht wieder in „Noch nicht auf der Karte“. |
| f) Gebiet über viele Felder | G, Strich, Suche, tippen, Eingabe; Name nur im Tooltip | **Umschalt + Ziehen, tippen, Eingabe.** Der Name steht danach groß auf der Karte. Klick auf den Namen wählt alle Felder des Gebiets. Überall heißt es „Gebiet“. |
| g) Dungeon oben | Seite verlassen, beim Dungeon „Gehört zu“ setzen, zurück, Ort setzen: **rund 6 Klicks + 2 Seitenwechsel** | Klick, „Gruftkeller“ tippen, Eingabe, **1 Klick**, oben wie unten. Gibt es den Dungeon nicht, steht „neu als Dungeon“ zur Wahl. Auch ein Feld mit Ort kann einen Dungeon bekommen. „Öffnen“ ist der einzige gewollte Seitenwechsel. |
| h) Bau oben | Am Feld nicht möglich. Nur über „Beleben“, und das braucht die Seite der Landschaft. | Klick, „3 Wölfe“, Eingabe: **1 Klick**. Das geht auch auf einem Feld mit Ort (Lager im Dorf). |
| i) Fundstelle oben | Drei freie Felder in drei Abschnitten, kein Vorschlag | **Eine Karte „Fundstelle“**: was man findet, von fern (oben) bzw. von nebenan (unten), verborgen. „Vorschlag würfeln“ (**1 Klick**), dann Annehmen, Ändern, Anderer Vorschlag oder ×. „Köhlerlager (von fern: Rauchsäule)“ füllt beides (`entryParts`). |
| j) Nach „Karte füllen“ abarbeiten | Felder mit Vorschlag selbst suchen oder blind „Alle annehmen“ | **N oder „Nächster Vorschlag ›“**: Die Karte zentriert das Feld, die Eingabetaste nimmt an. |
| k) Würfeltabelle zu dünn | Meldung schickt zu Einstellungen → Würfeltabellen | „Zeile dazuschreiben“ direkt im Feld (`NewLine` → `saveGeneratorRows`) |
| l) Wer lebt in der Landschaft, Begegnungen | Seite der Landschaft bzw. des Ortes, hin und zurück | „Wer lebt in Grauforst?“ mit Kästchen und „+ Wesen“; schreibt `dwellerIds`. Darunter die Karte „Begegnungen in Grauforst“ (`regionRows`/`saveRegionRows`). Gibt es keine Tabelle: „Begegnungen anlegen“. |

### Was auf der Karte neu ist
- Ortspunkte lassen sich ziehen.
- Baue tragen eine Beschriftung („Wolf · 3“) und sind anklickbar. Heute ist ein Klick auf das Dreieck tot.
- Gebietsnamen stehen in Versalien in der Mitte ihrer Fläche (`regionLabels`, wie `namedLines`).
- Unter der Karte steht eine ruhige Zeile für das Feld unter dem Zeiger („Wald · Grauforst · Köhlerlager · Wolf 3“), als eigener kleiner Speicher wie `HoverLine`. Sie ersetzt die Tooltips. Die Karte zeichnet sich bei einer Mausbewegung nie neu.

### Was wegfällt
- Das Werkzeug „Ort“ (O) mit `PlaceTool`, dem dauerhaft gewählten `editor.placeId`, „Erst einen Ort wählen“ und der nativen Liste „… oder ein Ort aus der Gegend“.
- Das Werkzeug „Gebiet“ (G) als eigener Modus mit `RegionTool` und `regionSel`.
- Die Regel „Ein Klick wählt nur mit V“.
- Das Fach „Mehr“ unter der Erde: Witterung, Gefahr und „Was hier wartet“ sind dann Karten oder Hinzufügen-Zeilen.
- Die feste, lange Spalte oben. Gelände rückt nach unten in eine Zeile.
- „Beleben“ nur aus der Übersicht. „Karte füllen“ nur auf Karten mit Gängen.
- Doppelte Meldungen beim Anlegen und Setzen.
- Sätze, die auf eine andere Seite schicken, um dort etwas zu erledigen. Verweise zum Lesen bleiben.
- Das Wort „Gegend“ für `hex.regionId` in der Hexkarte.

### Was bleibt
- Alle Mal-Pinsel und Tasten (B, S, F, E, X, T, K, H), Pinselgröße, Palette, Pipette, Rand, Graben.
- `HexHistory`, Vorbereiten/Spielen, die Übersicht mit „Zeigen“.
- Das Datenmodell: kein neues Schema, siehe die geprüften Punkte oben.

### Skizze bei 1440 × 900 (Vorbereiten, ein Feld gewählt)
```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Weltleiste                                                                                   │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Grauforst ▾   [Vorbereiten|Spielen]               Karte füllen ▾   Neu würfeln   …           │
├────┬───────────────────────────────────────────────────────────┬─────────────────────────────┤
│ ↶↷ │        ⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡                                    │ FELD · Wald · Grauforst  ✕  │
│ V  │      ⬡⬡⬡⬡   G R A U F O R S T   ⬡⬡⬡⬡                      │ ┌─────────────────────────┐ │
│ B ●│     ⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡                                │ │ Was ist hier? Mühl▌     │ │
│ S  │      ⬡⬡ ◉Salzturm ⬡⬡⬡⬡ ▲Wolf·3 ⬡⬡⬡   ◉ ziehbar             │ │ ↵ „Mühlbach“ neu als Ort│ │
│ F  │     ⬡⬡⬡⬡⬡⬡⬡[▣]⬡⬡⬡⬡⬡⬡⬡⬡⬡  ← gewähltes Feld                 │ │   liegt in: Grauforst ▾ │ │
│ E  │      ⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡                                 │ │   als Fundstelle · Notiz│ │
│ X  │     ⬡⬡⬡ ┄◆┄ ⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡   ┄ = Vorschlag                 │ └─────────────────────────┘ │
│ ── │      ⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡                                  │ NOCH NICHT AUF DER KARTE    │
│ T  │     ⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡⬡                                    │ [Brunnenhof] [Alte Mühle] … │
│ K  │                                                           │ ─────────────────────────── │
│ H  │                                                           │ ◆ FUNDSTELLE · Vorschlag    │
│    │                                                           │   Köhlerlager               │
│    │                                                           │   von fern: Rauchsäule      │
│    │                                                           │   [Annehmen] Ändern ↻  ×    │
│    │                                                           │ ▲ BAU  Wolf (3)             │
│    │                                                           │   Als Ort anlegen · ×       │
│    │                                                           │ Hinzufügen: Gefahr · Was    │
│    │                                                           │  hier wartet · Notiz        │
│    │                                                           │ Gelände: Wald ▾ · Straße ·  │
│    │                                                           │  Fluss                      │
│    │ Wald · Grauforst · Köhlerlager (Vorschlag) · Wolf 3       │ Nächster Vorschlag ›     N  │
└────┴───────────────────────────────────────────────────────────┴─────────────────────────────┘
 Leiste 48 | Karte ~860 | Spalte 330
 Klick = Feld öffnen · Ziehen = malen · Umschalt+Ziehen = mehrere · Alt-Klick = ein Feld malen · Entf · Esc
```
**Ohne gewähltes Feld** zeigt die Spalte die Übersicht:
- „Noch nicht auf der Karte“ als Liste zum Ziehen, mit Suche über alle Orte der Welt;
- „Namen eintragen“;
- „Alle mit Lage setzen“, nur wenn es solche Orte gibt, als Vorschlag;
- Vorschläge: N offen, „Nächster“, „Alle annehmen“;
- „Gebiete auf dieser Karte“;
- „Beleben“;
- die Zählungen mit „Zeigen“.

**Mehrere Felder** bekommen dieselbe Zeile, dann mit Gebiet, Gelände, Gefahr, Witterung und „Bewohner vorschlagen“ für alle.

---

## 3. Bauplan

1. **Klick öffnet immer.** Erst als Probe für den Spielleiter, weil „Karte zeichnen ist super“ nicht kippen darf.
   - In `HexMap` Klick und Ziehen über eine kleine Schwelle unterscheiden; Alt-Klick malt; die Ausnahmen X, H, Rand und Linie bleiben.
   - Die rechte Spalte zeigt das gewählte Feld vor der Tafel des Werkzeugs.
   - Dazu sofort die kleinen Fehler: Entf nimmt den Ort vom Feld; Start und Ziel bekommen auch im Feld einen Hinweis; eine Meldung statt zwei; „Beleben“ in `editor.recordAction`.
   - Schon dieser Schritt nimmt das meiste Hin und Her.
2. **Orte.**
   - `erkundung/quickAdd.ts` mit `hexAddRows` und `hexAddAction`, rein und mit Test, nach dem Muster von `pickRows`/`enterAction`; zunächst nur Orte und Dungeons.
   - `unplacedPlaces(data, area)` mit Test.
   - `addFromWriting` bekommt `parentId`; ein neuer Ort unter der Erde bekommt das Klima „Unter der Erde“.
   - Ziehbare Ortspunkte (Speicher fürs Ziehen wie `BrushGhost`, Tauschen oder Ersetzen).
   - Die Liste „Noch nicht auf der Karte“ mit Ziehen und „Namen eintragen“.
   - Dungeon oben, auch auf einem Feld mit Ort, dazu „neu als Dungeon“ auf Grundlage von `dungeonOnHex`.
   - Werkzeug O entfernen.
3. **Gebiete und Karte lesbar.**
   - Umschalt + Ziehen mit Pinselgröße.
   - Werkzeug G und `regionSel` entfernen.
   - `regionLabels`, das Wort „Gebiet“ überall.
   - Baue mit Beschriftung und anklickbar.
   - Die ruhige Zeile unter der Karte statt der Tooltips.
4. **Inhalt oben wie unten.**
   - `ProposalRow`, `proposeFor`, `fillPlan` und „Karte füllen“ auf jeder Karte. `hex.proposal` trägt `afar` schon.
   - Die Karte „Fundstelle“.
   - `nextProposal` mit N und Zentrieren.
   - „Zeile dazuschreiben“ für die Würfeltabellen.
   - Hinzufügen-Zeilen statt des Fachs „Mehr“.
   - Das Feld für mehrere bekommt Text und Gefahr.
5. **Bewohner, und ein Feld statt zwei Oberflächen.**
   - „3 Wölfe“ in der Zeile.
   - `addLairByHand` oben und auf einem Feld mit Ort, mit eigener Prüfung statt `caveLairSpot`. Dabei prüfen, dass `fieldFromStock` nichts doppelt zählt.
   - `populateArea` legt oben Vorschläge an (`stock.proposed`); schon gültige Baue bleiben gültig.
   - „Wer lebt hier?“ und die Begegnungen des Gebiets im Feld.
   - „Als Ort anlegen“ fragt nach dem Namen.
   - Zuletzt `One` und `CaveOne` zu einem Feld aus Karten zusammenführen.

---

