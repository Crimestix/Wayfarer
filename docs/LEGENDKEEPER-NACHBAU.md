# LegendKeeper nachbauen – was fehlt

Ziel des Spielleiters (9. 12. 2026): „Die Wiki soll im Endeffekt Legendkeeper komplett
nachbauen.“ Davor: „Wichtig ist struktur“ und LegendKeepers Seiten „sind deswegen so einfach,
weil sie einfach nur seiten [sind]“. Maßstab: „Es ist so schnell eine neue Seite zu machen, es ist
alles so einfach.“ Gemeint ist **Vorbereiten** (`features/vorbereiten`). Leiten bleibt, wie es
ist. Es gelten „nie einschränken“ und „nie überladen“.

Quellen zu LegendKeeper: die öffentliche Seite legendkeeper.com, „LegendKeeper 101“, das
Changelog bis 0.22.1 (7. 12. 2026), besonders 0.7 (Eigenschaften), 0.15 (Zweitnamen,
Rückverweise), 0.16.1 (Export und Import), 0.18 (Kartenwerkzeug), 0.19.1 (Infobox und Felder),
0.20.1 (Textfarbe, Ausrichtung), 0.21 (Versionsverlauf). Eine Hilfe mit Schritt-für-Schritt-
Anleitungen gibt es öffentlich nicht. Wo die Tabelle „?“ sagt, ist der Umfang dort unklar.

Stand Wayfarer: Commit `cdb301b` (Vorlagen in Vorbereiten fertig).

## Vergleich

| Funktion in LegendKeeper | in Wayfarer heute | was fehlt |
|---|---|---|
| **Seiten im Baum**, jede kann Unterseiten haben; anlegen, umbenennen, ziehen, Mehrfachauswahl, Filter | Vorbereiten: `PrepTree` mit „+“, Rechtsklick, F2, Ziehen, Tastatur, Papierkorb mit Rückgängig, Filter | Mehrere Seiten auf einmal wählen, um sie zu verschieben oder zu löschen. Kurzwege oben im Baum („Angeheftet“, „Zuletzt offen“) |
| **Vorlagen** (selbst Seiten) | Fertig: Bereich „Vorlagen“ im Baum, „Leere Seite“ oder Vorlage, „Als Vorlage merken“ | – (offen nur, ob die Suche Vorlagen findet) |
| **Reiter auf einer Seite** (mehrere Text-, Karten-, Board-Reiter je Seite) | `article.docs`; in `slim` sind Reiter nur zu sehen, wenn es schon mehrere gibt; „+ Seite“ steht nur in Leiten | In Vorbereiten einen Reiter hinzufügen, umbenennen, ordnen und löschen |
| **Eigenschaften / Infobox** (Kasten rechts: Bild, „Feld: Wert“, Tags) | `> [!steckbrief]` im Text; in Vorbereiten ein kleiner Kasten, der nur liest; in Leiten der bearbeitbare `FactBox` | Im Kasten selbst schreiben (wie `FactBox`, aber schlicht), damit niemand das Markdown kennen muss |
| **Verweise**: `@`, `[[ ]]` legt eine neue Unterseite an, Auto-Link unterstreicht bekannte Namen | `[[ ]]` und `@` mit Vorschlägen, Namenserkennung beim Lesen, ein Verweis ins Leere bietet Anlegen an | Ein Verweis ins Leere legt mit einem Klick eine **Platzhalterseite unter der aktuellen** an, ohne Fenster |
| **Rückverweise** („Backlinks“) | `backlinks()` gibt es; in Leiten heißt es „Wird erwähnt in“, in `slim` ist es ausgeblendet | In Vorbereiten ruhig unter dem Text zeigen |
| **Zweitnamen** (wirken in Verweisen, Auto-Link, Suche) | `article.aliases`, wirken ebenso; geändert über „Mehr → Zweitnamen und Schlagworte“ | Ist schon da; nur leichter auffindbar machen (im Kasten) |
| **Tags** mit Filter, Tag-Index-Block, Tags für das ganze Projekt verwalten | `article.tags` (aus LK übernommen, im Dialog änderbar), zeigt sie als Marken | Nach Schlagwort filtern (im Baum-Filter), ein Klick auf ein Schlagwort zeigt alle Seiten damit |
| **Geheimnisse** (`/secret`-Block, verborgene Seiten und Reiter) | `> [!geheim]`, `article.hidden`, `doc.hidden`; die Suche markiert Geheimes | Einen Block einfügen ohne Markdown zu kennen (siehe Schrägstrich-Menü) |
| **Schrägstrich-Menü** `/` für alle Blöcke, `/help` mit allen Kürzeln | Kein Schrägstrich-Menü; Strg+B, Strg+I, Strg+K | `/` am Zeilenanfang: Überschrift, Liste, Tabelle, Geheim, Hinweis, Aufklappen, Steckbrief, Bild, Trennlinie |
| **Spalten** (`/layout`) | Spalten aus LK werden beim Übernehmen hintereinander gelegt | Später, nur wenn er es vermisst (selten gebraucht, macht den Text schwer) |
| **Tabellen, Hinweiskästen, Aufklappen, Markieren** | Markdown-Tabellen, `[!info]`/`[!warnung]`, `[!aufklappen]`, `==markiert==` | Tabellen bequem bearbeiten (Zeile/Spalte hinzu) |
| **Textfarbe, Ausrichtung** (0.20.1) | nein | Nicht nötig (ruhige Gestaltung) |
| **Bilder** im Text und als Bild der Seite, Bilder-Verwaltung | Bild der Seite (`PrepImage`, hineinziehen); Bilder im Text als `![…](…)` | Bild **in den Text** ziehen oder einfügen (Strg+V), gespeichert unter `media/` |
| **Karten** mit Pins, Gebieten, Wegen, Ebenen, verschachtelt, Messen | Übernommene LK-Karten als Reiter (`MapView`: Punkte, Wege, Gebiete, nur ansehen); dazu in Leiten Weltkarte, Hexkarten, Dungeons | Eine **Bildkarte als Reiter** anlegen: Bild hineinziehen, Rechtsklick setzt einen Pin auf eine Seite, Seite aus dem Baum auf die Karte ziehen |
| **Boards / Whiteboards** | Fadenbrett in Leiten; LK-Boards werden nicht übernommen (`missingDocs`) | Ein Brett je Seite ist nicht nötig, solange das Fadenbrett reicht; später als Reiter „Brett“ denkbar |
| **Zeitleisten, Zeitalter, Fantasy-Kalender, Mondphasen** | Kalender-Engine mit Monden, Zeitleiste mit Zeitaltern und „Geschichte der Welt“ in Leiten; LK-Ereignisse werden zu Terminen | In Vorbereiten nichts davon; ein Datum im Text ist schon anklickbar. Vorerst so lassen |
| **Suche** (unscharf; Titel, Zweitnamen, Reiter, Tags, Text) | Strg+K: Titel, Zweitnamen, Text | Tippfehler verzeihen, Schlagworte mitsuchen |
| **Versionsverlauf** (0.21 überarbeitet) | `versions/`: frühere Fassungen und Papierkorb, über „Mehr“ | – |
| **Spieleransicht, Teilen, im Netz veröffentlichen, Mitspieler** | Spielerbuch und Handouts in Leiten; Geheimes ist überall gekennzeichnet | Bewusst nicht: Wayfarer ist für den Spielleiter allein, ohne Netz |
| **Export** (LK, JSON, HTML, Markdown mit Ordnern) | Sicherung als JSON; kein Export der Seiten als Text | Seiten als Markdown-Ordner ausgeben (siehe „Später“) |
| **Import** (Markdown, Obsidian, HTML, World Anvil) | LegendKeeper-Export (`lkexport.ts`), Notizdateien (Nachtragen) | Markdown-/Obsidian-Ordner einlesen (siehe „Später“) |
| **Würfelnotation im Text**, Meter-Block, Spotify, Chat, Aktivität, Programmierschnittstelle | nein (Würfeln am Tisch gibt es in Leiten) | Nicht nötig |

## Die nächsten Schritte (größter Nutzen zuerst)

1. **Schrägstrich-Menü im Editor.** `/` am Zeilenanfang bietet die Blöcke an (Überschrift, Liste,
   Tabelle, Geheim, Hinweis, Aufklappen, Steckbrief, Bild, Trennlinie). Dann muss der Spielleiter
   kein Zeichen der Textsprache mehr kennen; geschrieben wird weiter Markdown.
2. **Neue Seite aus einem Verweis, ohne Fenster.** Ein `[[Name]]`, den es noch nicht gibt, wird
   mit einem Klick eine leere Unterseite der aktuellen Seite (auf Wunsch aus einer Vorlage).
   Danach steht sie im Baum, und man schreibt weiter, wo man war.
3. **Steckbrief-Kasten zum Schreiben.** Felder direkt im Kasten rechts ändern und hinzufügen,
   dazu Zweitnamen und Schlagworte. Geschrieben wird weiter in den Text (`setSteckbriefField`),
   der Kasten in Leiten bleibt, wie er ist.
4. **Bilder in den Text ziehen oder einfügen.** Ziehen oder Strg+V legt das Bild in `media/` und
   setzt die Zeile an die Stelle der Schreibmarke.
5. **Reiter einer Seite in Vorbereiten.** Ein leiser „+“ hinter den Reitern legt eine weitere
   Textseite oder eine Bildkarte an; umbenennen und löschen über den Reiter. Ohne Reiter bleibt die
   Seite, wie sie ist.
6. **Bildkarte mit Pins.** Eine Karte als Reiter: Bild hinein, Rechtsklick setzt einen Pin auf eine
   Seite, eine Seite aus dem Baum auf die Karte ziehen setzt ihn ebenso. Pins öffnen die Seite. Die
   Weltkarte und die Hexkarten bleiben in Leiten.
7. **Rückverweise und Schlagworte.** Unter dem Text steht ruhig „Erwähnt in“. Ein Klick auf ein
   Schlagwort filtert den Baum, und der Filter oben versteht Schlagworte.
8. **Mehrere Seiten auf einmal.** Mit Strg- oder Umschalt-Klick im Baum wählen, dann ziehen oder
   in den Papierkorb legen, mit Rückgängig.

## Später

- **Seiten als .md-Dateien wie Obsidian.** Jede Seite eine Markdown-Datei in Ordnern nach dem Baum,
  Zweitnamen und Schlagworte als Kopfzeilen. Erst als Export und Import, danach vielleicht als
  eigentliche Ablage. Der Abgleich ist dabei zu bedenken: Es wären viele kleine Dateien, was im
  Cloud-Ordner langsam war.
- Ein Brett je Seite (LK-Boards), Spalten, Zeitleiste in Vorbereiten – nur, wenn der Spielleiter
  sie vermisst.
