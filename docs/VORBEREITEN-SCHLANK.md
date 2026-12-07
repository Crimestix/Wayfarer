# Vorbereiten (schlank) – Bauplan

Entscheidung des Spielleiters, 7. 12. 2026: „Leiten bleibt das Wayfarer, wie es gerade ist.
Vorbereiten wird die ganz schlanke Version.“ Vorher, in LegendKeeper: „Ich brauchte Text und ein
Bild maximal.“ Angenommene Probe: `docs/proben/wayfarer-schlank.html` (Teil „Vorbereiten“).

## Was entsteht

- Oben ein großer Umschalter **„Vorbereiten | Leiten“** (`wf-btn-group`, `aria-pressed`).
- **Leiten** = das ganze heutige Wayfarer, unverändert (`AppShell` mit Leiste, Kopf, allen
  Bereichen).
- **Vorbereiten** = eine eigene, schlanke Schreib-Ansicht: links der Baum der Seiten mit Suche
  und „+ Neue Seite“, rechts die Seite: Pfad, Titel, ein Bild, der Text im vorhandenen Editor,
  der Steckbrief nur als kleiner Kasten, wenn einer im Text steht. Sonst nichts.

## Wie die App umschaltet – zwei Gesichter, eine Kampagne

- `src/shell/face.ts` (neu, rein, mit Test): `Face = 'prep' | 'lead'`, kleiner Speicher wie
  `railView.ts` (`loadFace`, `setFace`, `useFace`, `faceMemory(port)`), Vorgabe ohne Wahl:
  `'lead'`. Gemerkt in der Konfiguration dieses Rechners (`AppConfig.face`, neben `railWide`;
  Rust `config.rs`: Feld optional, fehlt = bleibt) – nie im Spielstand. Geladen in `boot()`
  neben `loadRailMode`. Im Browser nur im Arbeitsspeicher.
- `App.tsx` wählt die Hülle: `face === 'prep' ? <PrepShell /> : <AppShell />` – beide innerhalb
  desselben `DbContext` und `Router`. Abgleich, Zeichen im Ordner, Speichern, `beforeunload` und
  Schließen bleiben in `App.tsx` und laufen in beiden Gesichtern gleich.
- `src/features/vorbereiten/` (neu): `PrepShell.tsx` (Hülle), `PrepPage.tsx` (Seite),
  `PrepImage.tsx` (Bild), `model.ts` (+ Test), `vorbereiten.css` (`wf-vorbereiten-`).
- Adressen in Vorbereiten: `/wiki/<id>` = eine Seite (kein Umleiten zur Welt-Seite),
  `/wiki` = Start ohne Seite. Beim Wechsel nach Leiten bleibt die Adresse, `WikiRoute` leitet wie
  bisher zur Seite des Eintrags. Beim Wechsel nach Vorbereiten führt `prepRouteOf(location, data)`
  (model.ts) zur passenden Seite: `/welt/<id>` → Artikel des Eintrags, sonst `/wiki`.

## Die Hülle `PrepShell`

- Kopf (eine Zeile): Wayfarer-Zeichen, der große Umschalter in der Mitte, rechts Suche
  (`IconButton`, Strg+K) und ein Zahnrad zu den Einstellungen (wechselt nach Leiten und öffnet
  `/einstellungen` – Einstellungen bleiben erreichbar, ohne sie doppelt zu bauen).
- Unten links, ruhig: „Gespeichert“ (`useSaveStatus`) und `SyncSign compact` – dasselbe Zeichen
  wie in der Leiste, vier Zustände, nie rot. `TestModeSign` ebenso, wenn er läuft.
- Nicht in Vorbereiten: `NavRail`, `AppBar` (Zeit, Ort, Session, Wetter, Festhalten),
  `AreaTabs`, `ShellDialogs`, `SideSheet`, `ArticlePeekHost`, `IncomingLine`. Bleiben:
  `ConfirmHost`, `Toaster`, `ConflictDialog` (öffnet sich nie von selbst), `TwinSync`,
  `LkNameSync`, `ClosingPanel`.
- Tastenkürzel: eigenes `usePrepShortcuts` – nur Strg+K (Suche nach Seiten) und Strg+E, das der
  offene Artikel über `useShortcut('e')` beansprucht (Lesen/Schreiben). Ohne Besitzer tut Strg+E
  nichts (nie Festhalten). Alt+Ziffer wirkt nicht.

## Die Seite `PrepPage`

Wiederverwendet, nie doppelt gebaut:

- **Baum:** `ArticleTree` (`features/wiki`) mit Suche darüber über `useArticleHits` (Treffer als
  Liste statt Baum, wie in der Welt). „+ Neue Seite“ öffnet `NewArticleDialog` (Titel, optional
  Ordner = gewählte Seite) → `createArticle`.
- **Text:** `ArticlePage` bekommt eine Stufe `slim` (statt einer Kopie): ohne `AdoptButton`,
  `WideToggle`, „In der Welt:“, `ScaffoldHint`, `FactsHint`, `MaterialBox`, `AiPanel`. Bleiben:
  `LocalArticle` (gesetzte Ansicht, „Schreiben“ öffnet den Editor an Ort und Stelle, `[[ ]]`, „@“,
  Namenserkennung), `ModeSwitch`, `ArticleMenu` (Umbenennen, Unterseite, Löschen in den
  Papierkorb). Ein Verweis ins Leere bietet wie bisher `NewArticleDialog` an.
- **Pfad und Titel:** aus `articlePath` (Ordner darüber, anklickbar), Titel wie in `LocalArticle`.
- **Bild:** `PrepImage` zeigt, was schon da ist – Bild des Eintrags (`entity.image`), sonst
  `article.banner` – über `useMediaSrc`. Neues Bild: hineinziehen oder „Bild wählen“, gelesen mit
  `fileToImage` (`welt/image.ts`, verkleinert); geschrieben über einen Befehl
  `setPageImage(db, articleId, image)` in `vorbereiten/model.ts` bzw. `actions.ts`: gehört der
  Artikel einem Eintrag → `entity.image`, sonst `article.banner`. Kein neues Feld, kein Schema.
- **Steckbrief:** nur, wenn der Text einen hat (`articleParts`), als kleiner Kasten rechts –
  gelesen und gezeigt, geändert wird im Text. Der Text zeigt ihn dann nicht noch einmal
  (`splitPage(…, { boxShownAbove })`).
- **Verweis auf einen Eintrag ohne Artikel:** `prepTarget(data, id)` (model.ts) – Artikel des
  Eintrags oder „leer“; dann eine leere Seite mit seinem Namen, „Schreiben“ legt den Artikel über
  `createArticleOfKind(…)` ohne Gerüst, verbunden mit diesem Eintrag, an (vorhandener Weg).
- Einträge der Welt entstehen weiter still über `linkTwins` und den Steckbrief; Vorbereiten fragt
  nie nach Kategorien.

## Suche

`openSearch` in Vorbereiten öffnet eine Suche nur nach Seiten: `searchPages(data, query)`
(model.ts, über `useArticleHits`/`searchArticles` des Wikis – Titel und Text), Treffer öffnen
`/wiki/<id>`. Kein Weg in Leiten-Seiten.

## Der alte Umschalter „Vorbereiten | Spielen“

Verwechslungsgefahr: Er verschwindet aus dem Kopf (`AppBar` → `WorkViewToggle` entfällt). Hexkarte
und Dungeon haben ihren lokalen Umschalter schon; er heißt dort weiter „Vorbereiten | Spielen“
(lokal, nur für die Karte). `workView.ts` bleibt als Vorgabe nach dem Abend
(`defaultWorkView`, `localWorkView`); `setWorkView` hat keinen Knopf mehr im Kopf.

## Risiken

- **Offene Editoren beim Umschalten:** `setFace` ruft vorher `flushEdits()` und
  `saveOpenDrafts()` – sonst ginge der letzte Satz verloren. Ebenso beim Wechsel der Seite im Baum
  (macht `ArticlePage` schon).
- **Abgleich:** läuft in `App.tsx` unabhängig vom Gesicht; ein offener Editor meldet sich wie
  bisher als Entwurf. `ConflictDialog` bleibt montiert, öffnet sich nur auf Wunsch.
- **„Gespeichert“ und Zeichen** bleiben in Vorbereiten ruhig sichtbar (unten links).
- **Einstellungen** erreichbar über das Zahnrad (wechselt nach Leiten).
- **Weiterarbeiten nach Neustart:** `noteResumeLocation` auch in `PrepShell`, damit die offene
  Seite wiederkommt.
- **Räume im Baum:** `ArticleTree` blendet Raum-Artikel aus – in Vorbereiten ebenso (sie stehen
  unter ihrem Ort); die Suche findet sie.
- Schrift im Inhalt nicht unter ca. 15 px; nur Tokens und Bausteine aus `src/ui`.

## Prüfen

`npm run typecheck`, `npx vitest run` (Tests für `face.ts`, `vorbereiten/model.ts`),
`cargo check` (Konfiguration), Sichtprüfung in der Prüffassung mit einer Kopie des Spielstands
(1440 × 900): Umschalten mit offenem Editor, Bild hineinziehen, Verweis ins Leere, Suche, Neustart
merkt das Gesicht.
