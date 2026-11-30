# Abgleich über eine Datei im Cloud-Ordner – Plan

Rückmeldung des Spielleiters, 30. 11. 2026: Der Kampagnenordner direkt in Google Drive ist „soooo
langsam“. Google Drive kommt mit rund 2200 kleinen JSON-Dateien nicht zurecht (Hoch- und
Herunterladen dauert ewig, Öffnen ist langsam, am Mac hing Wayfarer beim Öffnen an Dateien, die noch
nicht heruntergeladen waren). Den GitHub-Abgleich mag er nicht (Schlüssel, Ablage, zu viel
Technik).

**Neuer Weg (empfohlen, angenommen):** Die Kampagne liegt wieder **lokal** auf jedem Rechner. Der
Abgleich läuft über **eine** gepackte Datei in einem Cloud-Ordner (etwa
`G:\Meine Ablage\Wayfarer-Cloud\Elaris.wayfarer`). Eine Datei von 1–2 MB überträgt Google Drive in
Sekunden. Wayfarer liest und schreibt nur Dateien – das Netz macht Google Drive.

Löst `docs/CLOUD-ORDNER.md` (Kampagnenordner in der Cloud) als empfohlenen Weg ab. Was dort gebaut
wurde, bleibt und wird weiterverwendet (Rechner-Zeichen, Datenversion, Konfliktkopien, `cloudOf`,
Umziehen).

## Die Grundentscheidung: dieselbe Maschine, ein zweiter Bote

Der GitHub-Abgleich ist zweigeteilt: Was transportunabhängig ist, liegt schon getrennt vor –
Plan (`planSync`, `domain/sync.ts`), Zusammenführen (`mergeFile`, `STATE_RULES`, `CAMPAIGN_RULES`),
Ablauf (`features/abgleich/engine.ts`), gemeinsamer Stand, Merkzettel, Wiederaufnahme nach
Absturz, Beiseitelegen, Anwenden über `db.takeRemote` (alles in `src-tauri/src/sync/local.rs` und
`.abgleich/`). Nur der Bote ist GitHub (`sync/github.rs`: `scan` – was liegt dort, `fetch` – Inhalte
holen, `push` – mit Schutz gegen gleichzeitiges Schreiben ablegen).

**Entscheidung:** Kein zweites Abgleichwerk. Die Ablage-Datei wird ein **zweiter Bote** hinter
denselben Befehlen (`sync_scan`, `sync_fetch`, `sync_push`, `sync_link`, `sync_state`); welcher Bote
gilt, sagt die Verbindung (`SyncLink.kind: 'github' | 'datei'`). Damit gilt alles, was CLAUDE.md
unter „Abgleich“ verlangt, ohne Neubau: Widersprüche halten nur ihren Eintrag an, am Tisch nie ein
Dialog, nie still löschen ohne gemeinsamen Stand, sehr viel auf einmal wird gefragt
(`MASS_DELETE`), angewendet wird nur ohne offenen Entwurf (`useHoldDraft`), übernommen nur über
`db.takeRemote`, Wiederaufnahme über `openCampaign`/`sync_recover`.

Warum `takeRemote` und nicht `db.replaceAll`: `takeRemote` übernimmt je Datei, wörtlich (Felder,
die dieses Programm nicht kennt, bleiben), alles oder nichts, und weigert sich, wenn für einen Pfad
gerade etwas wartet. `replaceAll` (mit `syncBeforeRestore`) bleibt für Sicherung, alte Version,
Neu beginnen.

**Nie beide zugleich:** Eine Kampagne hat genau eine Verbindung (`.abgleich/verbindung`). Wer den
Cloud-Ordner einrichtet, löst eine GitHub-Verbindung (mit Satz in den Einstellungen); GitHub ruht
damit von selbst. Liegt der Kampagnenordner selbst in einer Cloud (`cloudOf`), lässt sich kein
Abgleich einrichten (Hinweis „erst auf die Festplatte holen“, siehe Umzug).

## Was im Cloud-Ordner liegt

```
Wayfarer-Cloud/
  Elaris.wayfarer              die Kampagne, gepackt (eine Datei)
  Elaris.rechner/              ein kleines Zeichen je Rechner (vorhanden, nur verlegt)
    rechner-<kennung>.json
  Elaris.bilder/               Bilder aus media/, je Bild eine Datei, nur Neues kommt dazu
  Elaris/                      (der alte Kampagnenordner aus dem 29. 11. – bleibt, bis er gelöscht wird)
```

Der Dateiname kommt aus dem Namen der Kampagne (bereinigt, `packageName` in `domain/cloudFile.ts`);
gibt es ihn schon für eine andere Kampagne, kommt „-2“ dazu („Elaris-2.wayfarer“) – nie
überschreiben.

### Format der Datei `<Kampagne>.wayfarer`

Gzip (in Rust über `flate2`, schon Abhängigkeit des Abgleichs), darin Zeilen:

1. **Kopf** (erste Zeile, JSON) – lesbar, ohne den Rest auszupacken (Rust entpackt bis zum ersten
   Zeilenende):
   ```json
   { "format": "wayfarer-ablage", "version": 1,
     "fileId": "<zufällig, beim Einrichten>",
     "campaign": "Elaris",
     "machine": { "id": "<kennung>", "name": "PC" },
     "dataVersion": 55, "dataShape": "1fffa0fa…",
     "savedAt": "2026-11-30T20:14:03Z",
     "stand": "<Kennung dieses Stands>",
     "basedOn": "<Kennung des Stands, auf dem er aufbaut>" | null,
     "lineage": ["<ältere Stände>", …, "<basedOn>"],
     "files": 2214, "bytes": 1834221 }
   ```
2. **Verzeichnis** (zweite Zeile): `{ "<pfad>": "<blobSha>" , … }` – genau das, was der Plan als
   `remote` braucht.
3. **Inhalte** (je Zeile eine Datei): `{ "p": "<pfad>", "t": "<text wörtlich>" }`.

- Inhalt sind **alle Dateien, die `isSyncedPath` nennt** – dieselben, die die Sicherung umfasst, aber
  **wörtlich als Text** statt als geparste Dokumente: nur so geht `mergeFile` je Datei, stimmen die
  Kennungen (`blobSha`) mit `.abgleich/stand.json` überein und bleiben unbekannte Felder erhalten.
  Nie darin: `.abgleich/`, `media/`, Rechner-Zeichen, Konfliktkopien, `Verworfene Kopien`,
  Testmodus-Dateien.
- **Kennung des Stands** = Prüfsumme über die sortierten Zeilen „pfad sha“ (wie ein Baum bei Git) –
  gleicher Inhalt, gleiche Kennung. Sie ersetzt beim Boten Datei, was bei GitHub `head`/`tree` ist.
- `fileId` verhindert, dass ein Rechner eine fremde Kampagne mit gleichem Namen einarbeitet
  („Diese Datei gehört zu einer anderen Kampagne“).
- Ohne Schemaänderung: kein neues Feld im Spielstand, kein `DATA_VERSION`-Sprung nötig.

### Bilder: mit, als eigene Dateien

**Entscheidung: gleich in A1, als einzelne Dateien in `<Kampagne>.bilder/`, nicht in der gepackten
Datei.** Begründung: Bilder sind wenige große Dateien (damit kommt Google Drive gut zurecht), sie
ändern sich nie (einmal geholt, gleicher Name = gleiches Bild), und ohne sie fehlten auf dem Mac
eingelesene Kartenbilder und Porträts, deren Quelle nicht mehr erreichbar ist (LegendKeeper wird
gekündigt). In die Datei gepackt würde jede kleine Änderung Megabytes neu hochladen.
Abgleich der Bilder: nur **fehlende** kopieren, in beide Richtungen, nach Name und Größe; nie löschen,
nie überschreiben. Rust-Befehl `cloud_media_mirror(root, dir)` nach jedem erfolgreichen Lauf,
höchstens alle paar Minuten, im Hintergrund. Angezeigt wird weiter über `useMediaSrc`.

## Ablauf

### Gemeinsamer Stand (lokal, nie Spielstand)

Wie beim GitHub-Abgleich in `.abgleich/` (versteckt, nie in `isSyncedPath`, nie in Sicherung,
Testmodus-Stand oder Kopie – das gilt dort schon):

- `stand.json`: Kennungen je Pfad (vorhanden) – dazu beim Boten Datei die Kennung des Stands.
- **neu** `basis.wayfarer`: die Inhalte des gemeinsamen Stands im selben Format. GitHub kann alte
  Inhalte nach Kennung nachholen; eine einzelne Datei in der Cloud kennt nur den neuesten Stand.
  Deshalb holt `sync_fetch` beim Boten Datei Inhalte erst aus der Ablage-Datei, sonst aus
  `basis.wayfarer`. Nach jedem Lauf schreibt `sync_mark` die Basis neu (nur Inhalte, deren Kennung
  `stand.json` nennt).

### Schreiben (hochladen)

- **Ruhig nach dem Speichern:** Der Takt des Ablaufs wartet **25 s nach der letzten Änderung**
  (entprellt; jede neue Änderung schiebt), dann ein Lauf. Ändert sich nichts, wird nie geschrieben.
- **Beim Schließen sicher:** Im Schließen-Weg (`WindowEvent::CloseRequested` in `lib.rs`, nach dem
  Speichern, wie `closingWithMark`) ein letzter Lauf, höchstens 10 s – gelingt er nicht, schließt
  Wayfarer trotzdem, und der nächste Start lädt hoch (der Stand steht lokal sicher).
- **Nie eine halbe Datei:** Rust schreibt `Elaris.wayfarer.<kennung>.tmp` im selben Ordner, ruft
  `sync_all`, benennt dann um (`rename` ersetzt unter Windows und macOS in einem Schritt). Eine
  liegengebliebene `.tmp` wird nie gelesen und beim nächsten Lauf weggeräumt (nur eigene Kennung).
- **Schutz gegen gleichzeitiges Schreiben:** `push` liest direkt davor den Kopf: Ist `stand` nicht
  mehr der erwartete (ein anderer Rechner hat geschrieben), wird nicht geschrieben – der Ablauf
  beginnt von vorn (wie bei GitHub nach einem Wettlauf). Der neue Kopf trägt `basedOn` = den
  übernommenen Stand. Das reicht nicht: Der Schutz sieht nur die Kopie der Datei auf diesem
  Rechner. Ist der andere ohne Netz (MacBook am Tisch) oder lädt der Dienst noch, schreiben beide
  gültig auf denselben Stand – siehe „Auseinandergelaufen“.
- **Nicht im Testmodus** (`App.tsx` startet den Abgleich dann nicht – gilt schon).

### Lesen (holen)

- **Wann:** beim Öffnen, beim Zurückkehren ins Fenster und alle **45 s**. Erst nur Änderungszeit und
  Größe der Datei (`cloud_peek`, kostet nichts), bei Abweichung nur den Kopf. Erst wenn `stand`
  vom gemeinsamen Stand abweicht, ein ganzer Lauf.
- **Dort neuer, hier seit dem gemeinsamen Stand nichts geändert:** übernehmen über den vorhandenen
  Ablauf (`takeRemote`, nur ohne offenen Entwurf – sonst wartet es). Am Tisch still: eine ruhige
  Zeile im Zeichen („Vom MacBook übernommen, 20:14“), kein Dialog. Was hier ersetzt wird, ist der
  gemeinsame Stand und liegt damit in `basis.wayfarer`; zusätzlich legt der Ablauf Ersetztes
  beiseite wie bisher (`asidePut`, Einstellungen → „Beiseitegelegt“) – das ist der Weg zurück.
- **Beide Seiten geändert:** je Datei der vorhandene Plan (`planSync`: holen, hochladen,
  zusammenführen mit `mergeFile`, Widerspruch). Echte Widersprüche halten nur ihre Datei an und
  zeigen sich leise im Zeichen; entschieden wird außerhalb des Tisches über `ConflictDialog`
  (`conflictCards`, `FIELD_LABELS`). Nie still verwerfen.
- **Neuere Datenversion dort** (`head.dataVersion > DATA_VERSION`): nichts übernehmen, nichts
  schreiben, ruhiges Zeichen „Auf dem PC wurde mit einer neueren Wayfarer-Version gespeichert –
  bitte erst aktualisieren“ (`newerText`). Abweichend vom GitHub-Boten (dort holt ein älteres
  Programm weiter, `fillStripped`): bei der Datei bewusst gar nicht – einfacher und sicher.
- **Ohne gemeinsamen Stand** (Datei da, hier eine Kampagne, nie verbunden): der vorhandene erste
  Abgleich (`compareWithoutBase`, `FirstSyncDialog`) – nie still mischen.

### Anderer Rechner offen

Die Rechner-Zeichen (`MachineMarker`, `rechner-<kennung>.json`) wandern bei einer Verbindung über
den Cloud-Ordner aus dem Kampagnenordner in `<Kampagne>.rechner/` (`MachineMarker` bekommt den
Ordner der Zeichen als Angabe statt des Kampagnenordners). Herzschlag, `openingVerdict`,
„Trotzdem öffnen“, `MachineSign` bleiben unverändert. Die Datenversion im Zeichen und im Kopf
sagen dasselbe; `holdIfNewer` gilt weiter.

### Auseinandergelaufen (Nachbesserung A1, 30. 11.)

Das Fenster für gleichzeitiges Schreiben ist die ganze Laufzeit des Cloud-Dienstes (Minuten bis
Tage), nicht eine Sekunde. Behält der Dienst danach die Fassung des anderen, sähe dieser Rechner
„dort geändert, hier nicht“ und drehte das Eigene still zurück. Deshalb:

- Der Kopf nennt seine Vorgänger (`lineage`, höchstens `LINEAGE_MAX` = 1000).
- Jeder Rechner merkt sich, was er seit dem letzten fremden Stand selbst geschrieben hat: die
  **eigene Kette** (`.abgleich/kette.json.gz`: je eigener Stand die geänderten Texte; der Anfang
  als `kette-anfang.wayfarer`; höchstens 300 Stände, dann rückt der Anfang nach).
- Beim Blick (`follow_chain` in Rust, `chainVerdict` in `domain/cloudFile.ts`): Steht dort ein
  Stand, der den eigenen letzten nicht unter seinen Vorgängern hat, gilt der **letzte gemeinsame**
  (der jüngste Vorgänger, den die Kette kennt) als gemeinsamer Stand – mit seinen Inhalten als
  Basis. Der vorhandene Plan führt dann beide Seiten zusammen; Widersprüche halten nur ihren
  Eintrag an. Ist kein gemeinsamer bekannt, gibt es keinen gemeinsamen Stand mehr: der erste
  Abgleich, nie still gemischt. Baut der Stand dort auf dem eigenen auf, ist die Kette erledigt.
- Fehlt eine Fassung der Basis trotzdem (Schreibfehler, Absturz), sucht `sync_fetch` auch in der
  Kette und in den Dateien hier; was nirgends liegt, kommt leer zurück – nur dieser Eintrag wartet
  als Widerspruch, nie der ganze Abgleich. Ist die Basis unvollständig, bleibt der Eingang.
- Wechselt die Verbindung (GitHub ↔ Datei, andere Kennung der Datei), gilt der alte gemeinsame
  Stand nicht mehr (`sync_link` löst ihn wie „Verbindung lösen“; `stand.repo` sagt, wozu ein Stand
  gehört, `stand_fits`).
- Holen in einen leeren Ordner verweigert eine Datei einer neueren Datenversion.

### Konfliktkopien der einen Datei

Legt Google Drive `Elaris (1).wayfarer` an, erkennt `domain/conflictCopy.ts` sie (Muster auch für
die Endung `.wayfarer`, `packageCopyOf`). Nie gelesen von selbst, nur gemeldet: ruhiges Zeichen
(`CopySign`) und in Einstellungen → Abgleich „Eine zweite Fassung liegt im Cloud-Ordner (vom
MacBook, 20:14)“ mit **„Einarbeiten“** (ein Lauf mit der Kopie als „dort“ – derselbe Plan,
dieselben Widersprüche) und **„Verwerfen“**; beides legt die Kopie danach nach
`Wayfarer-Cloud/Verworfene Kopien/` (`DISCARD_FOLDER`), gelöscht wird nie.

## Einrichten

- **Erster Rechner:** Einstellungen → Sichern und Abgleich → **„Abgleich über einen Cloud-Ordner“**:
  Ordner wählen – vorgeschlagen ist der erkannte Google-Drive-Ordner (`cloud_guess`: unter Windows
  Laufwerke mit „Meine Ablage“/„My Drive“, am Mac `~/Library/CloudStorage/GoogleDrive-*/…`, dazu
  „Wayfarer-Cloud“). Danach legt der erste Lauf die Datei an und es läuft. Ein Satz, wann zuletzt
  geschrieben und von wem gelesen wurde; „Verbindung lösen“.
- **Zweiter Rechner:** Startbildschirm → **„Kampagne aus Cloud-Ordner holen“**: Datei wählen (der
  erkannte Ordner wird vorgeschlagen, `.wayfarer`-Dateien darin aufgelistet mit Name, Rechner,
  „zuletzt gespeichert“), lokalen Ordner wählen (Vorschlag `Dokumente/Wayfarer/<Kampagne>`, muss
  leer sein), auspacken, Basis und Verbindung schreiben, Bilder holen, öffnen über `openCampaign`.
  Gebaut wie der vorhandene `FetchPanel` – nur mit Datei statt Ablage bei GitHub.

## Umzug des Spielleiters

Seine Kampagne liegt jetzt in `G:\Meine Ablage\Wayfarer-Cloud\Elaris` (rund 2200 Dateien).

1. Wird eine Kampagne direkt in einem Cloud-Ordner geöffnet (`cloudOf`), steht ein **ruhiger
   Hinweis** in der Leiste und in den Einstellungen: „Die Kampagne liegt in Google Drive – das ist
   langsam. Auf die Festplatte holen?“ mit Knopf. Wegklickbar (`SUGGESTION`), nie ein Dialog.
2. Der Knopf öffnet das vorhandene **Umziehen** (`MoveCampaign`, `copy_campaign`) mit einem lokalen
   Vorschlag (`Dokumente/Wayfarer`). Danach arbeitet Wayfarer dort.
3. Gleich danach bietet Wayfarer an: **„Abgleich über den Cloud-Ordner einrichten“** – vorbelegt mit
   dem Ordner, aus dem die Kampagne kam (`Wayfarer-Cloud`).
4. Der alte Ordner in Drive bleibt unverändert. Satz dazu: „Der alte Ordner in Google Drive bleibt
   liegen. Wenn auf beiden Rechnern alles läuft, kannst du ihn löschen.“ Wayfarer löscht ihn nie.
5. Am MacBook: den alten Ordner nicht mehr öffnen, sondern „Kampagne aus Cloud-Ordner holen“.

## Prüfen ohne echte Cloud

- **Rein (Vitest):** drei Ordner als Abbild im Arbeitsspeicher – „Rechner A“, „Rechner B“,
  „Cloud-Ordner“ – mit der Attrappe des Boten (`features/abgleich/fake.ts` um `kind: 'datei'`
  erweitert). Fälle: A schreibt, B holt; beide ändern verschiedene Dateien; beide ändern dieselbe
  Angabe (Widerspruch hält nur sie an); B löscht viel (Frage); neuere Datenversion (nichts
  passiert); Wettlauf beim Schreiben (von vorn); Konfliktkopie (gemeldet, Einarbeiten);
  `fileId` fremd; halbe Datei/Temp liegt da (nie gelesen); Testmodus (nichts).
- **Rust (`cargo test`, `tempfile`):** Packen/Entpacken hin und zurück, Kopf ohne Auspacken,
  Kennung des Stands stabil, Schreiben über Temp + Umbenennen, `push` verweigert bei fremdem
  Stand, `fetch` aus Datei und aus Basis, Bilder nur fehlende, nie überschreiben.
- **Sichtprobe (Anleitung für die Hauptsitzung):** Zwei Prüffassungen mit verschiedenem
  Konfigurationsordner (wie in der Erinnerung „Desktop-App prüfen“), je ein erfundener
  Kampagnenordner unter `%TEMP%\wf-probe\A` und `…\B`, Cloud-Ordner `%TEMP%\wf-probe\Cloud`.
  A einrichten → Datei entsteht; B „aus Cloud-Ordner holen“ → gleiche Welt; in A etwas festhalten,
  25 s warten → in B nach dem Zurückkehren ins Fenster da; beide ändern dieselbe Person →
  Zeichen, Entscheiden; Datei von Hand als „Elaris (1).wayfarer“ kopieren → Meldung. Nie die echte
  Kampagne oder `%APPDATA%\app.wayfarer.desktop`.

## Bauschritte

### A1 – Rechnung und Ablauf (rein, getestet; Rust) – **gebaut (30. 11.)**

Stand nach dem Bau (Abweichungen vom Plan und Entscheidungen):

- `domain/cloudFile.ts` (Tests `domain/__tests__/cloudFile.test.ts`): Kopf (`readPackageHead`),
  Namen (`packageStem`, `packageName`, `machinesDirOf`, `mediaDirOf`, `tempNameOf`,
  `isTempName`), Kopien (`packageCopyOf` über `copiedName` in `conflictCopy.ts`, `sortPackages`),
  Kennung (`standText`, `standOf` – gleicher Prüfwert in Rust), `packageVerdict` (none,
  unreadable, foreign, newerVersion, same, changed), `peekChanged`, `FILE_TIMING`, `newFileId`,
  Worte (`takenText`, `newerVersionText`, `copyText`, `lastWrittenText`, `FOREIGN_TEXT`,
  `UNREADABLE_TEXT`).
- **Name bei Doppel: „Elaris-2.wayfarer“**, nicht „Elaris (2)“ – so benennen Cloud-Dienste ihre
  Kopien (Google Drive „(1)“, iCloud „ 2“), und die Datei sähe aus wie eine Konfliktkopie.
- Rust `sync/cloudfile.rs`: Packen/Auspacken (jede Kennung geprüft, Kennung des Stands im Kopf
  geprüft), Lesen mit Zeitgrenze (20 s, Liste und Nachsehen 5 s), Schreiben über
  `<datei>.<rechner>.tmp` + `sync_all` + Umbenennen, `push` mit doppelter Prüfung des Stands
  (vor dem Packen und unmittelbar vor dem Schreiben → `moved`), fremde Kampagne und neuere
  Version nie überschrieben, Basis (`refresh_basis`: aus eben Geschriebenem, alter Basis,
  Eingang, Dateien hier, zuletzt der Datei; in `sync_mark` vor dem Leeren des Eingangs und nach
  jedem `push`). **Fehlt der Cloud-Ordner selbst (Laufwerk nicht verbunden), ist das „offline“ –
  nie „die Datei ist weg“** (sonst hielte der Ablauf die Ablage für geleert).
- `SyncLink` um `kind`, `file`, `fileId`, `machine` (Kennung des Rechners für die
  Zwischendatei); `verbindung.json` Version 2, Version 1 gilt als GitHub. Beim Boten Datei meldet
  `sync_state` den Schlüssel als vorhanden – der Schlüsselbund wird nie gefragt. `unlink` räumt
  `basis.wayfarer` mit weg.
- Neue Befehle (mit Berechtigungen): `cloud_peek`, `cloud_guess`, `cloud_list`,
  `cloud_media_mirror`. **`cloud_unpack` entfällt:** Der zweite Rechner holt über das
  vorhandene `fetchIntoEmptyFolder` mit einer Verbindung `kind: 'datei'` (geprüft in Rust und
  Vitest) – kein zweiter Weg.
- Ablauf (`engine.ts`): Wartezeiten des Boten (`FILE_TIMING`; der Takt folgt dem Boten, sobald
  die Verbindung gelesen ist), Takt und Fokus erst `port.peek` (unverändert und nichts offen →
  kein Lauf), neuere Datenversion dort → `needs: version`, weder holen noch schreiben; nach einem
  Lauf Bilder spiegeln (höchstens alle 5 Minuten, im Hintergrund). **Lauf beim Schließen:** der
  vorhandene Weg (`beforeClose`, nur hochladen, Frist `CLOSE_SYNC_MS` = 12 s) – kein eigener
  Weg in `lib.rs`.
- Zeichen der Rechner: `MarkStore` (`read`, `write`, `readMarks`), `markMachine(…, marks)` und
  `cloudMarkStore(file)` (über `FolderStore` auf `<Kampagne>.rechner/`). **Offen für A2:** in
  `App.tsx` bei einer Verbindung `kind: 'datei'` diesen Ort übergeben (auch an `lookAtFolder`).
- Attrappe: `FakeCloud` und der Bote Datei in `MemoryPort` (`peek`, `mirrorMedia`, Basis);
  Abläufe in `features/abgleich/__tests__/engineFile.test.ts` (holen, zusammenführen über die
  Basis, Widerspruch hält nur seinen Eintrag, Wettlauf, neuere Version, fremde Kampagne, Cloud
  nicht erreichbar, Takt 25 s / 45 s mit Nachsehen). Vorlagen `link_file.input.json`,
  `cloud_list.output.json`. Die Probe der Vorschau (`?abgleich`) spielt weiter nur GitHub.
- **Offen für A2:** Worte für `foreign`/`version`/`emptied` beim Boten Datei in `model.ts`
  (heute „Ablage“); „Einarbeiten“ einer Konfliktkopie braucht einen Lauf mit der Kopie als
  „dort“ (etwa `link.file` der Kopie für einen Lauf) und danach das Verlegen nach
  `Verworfene Kopien/`; Einrichten, Startbildschirm, Umzug.

- `src/domain/cloudFile.ts`: Kopf lesen/prüfen (`readPackageHead`), Dateiname (`packageName`),
  Kennung des Stands (`standOf`), Urteil über den Kopf (`packageVerdict`: gleich, dort neuer, fremde
  Kampagne, neuere Version), Worte für Zeichen und Einstellungen, Erkennen der Kopie
  (`packageCopyOf`, über `conflictCopy.ts`), Pfade der Zeichen und Bilder. Viele Tests.
- Rust `src-tauri/src/sync/cloudfile.rs`: Bote Datei – packen, Kopf lesen, entpacken, schreiben
  über Temp + Umbenennen, `scan`/`fetch`/`push` für `kind: 'datei'`, `basis.wayfarer` in `mark`;
  dazu `cloud_peek`, `cloud_guess`, `cloud_list` (Dateien und Kopien im Ordner),
  `cloud_media_mirror`, `cloud_unpack` (zweiter Rechner). `SyncLink` um `kind`, Pfad der Datei und
  `fileId` (Verbindungsdatei bekommt Version 2, liest Version 1 als GitHub). Vorlagen beider Seiten
  in `sync/contract/`, Vertrag in `data/platform.ts`; neue Befehle mit autogenerierten
  Berechtigungen.
- `engine.ts`: Takt für den Boten Datei (25 s nach dem Speichern, 45 s, Fokus), kein Zugriff vor
  Wartezeiten wie bisher, Neuere-Version-Regel, Lauf beim Schließen. `MachineMarker` mit Ordner der
  Zeichen. Attrappe `fake.ts` um den Boten Datei.

### A2 – Oberfläche, Anleitung, CLAUDE.md – **gebaut (30. 11.)**

Stand nach dem Bau (Abweichungen vom Plan und Entscheidungen):

- **Einrichten** (`features/abgleich/FileSetup.tsx`): „Abgleich einrichten“ fragt erst den Weg –
  „Über einen Cloud-Ordner (Google Drive)“ (empfohlen, zuerst) oder „Über eine Ablage bei GitHub“
  (der bisherige `Setup`). Ordner aus `cloud_guess` (`suggestedCloudDir`), anlegen nur unter einem
  vorhandenen Ordner (neuer Befehl `cloud_folder`). Gewählt wird „Neu anlegen: Elaris.wayfarer“
  oder eine Datei, die schon dort liegt (`packageChoices`, die eigene Kampagne vorgewählt) – so
  verbindet sich auch ein zweiter Rechner mit vorhandener Kampagne. Danach derselbe erste Abgleich
  wie bei GitHub (`compareFirst`, `firstSync`, `FirstSyncDialog`). Name und Kennung des Rechners
  aus `machineIdentity`.
- **Startbildschirm** (`FileFetchPanel`): „Kampagne aus Cloud-Ordner holen“ – am Anfang und bei
  einem leeren Ordner (dann gilt dieser als Ziel). Ziel nie in einer Cloud
  (`localTargetProblem`), nie ein Ordner mit Inhalt. **Kein Vorschlag `Dokumente/Wayfarer/…`:**
  Wayfarer kennt den Ordner „Dokumente“ nicht ohne neuen Befehl; der Dialog des Systems genügt.
- **Einstellungen, verbunden über die Datei:** Zustand („über den Cloud-Ordner (Elaris.wayfarer)“),
  eigene Worte für „braucht dich“ (`fileNeedsInfo`: fremde Kampagne, Datei fehlt, Ordner fehlt,
  ältere Version, Kopie des Ordners, erster Abgleich), „Jetzt abgleichen“, „Beiseitegelegte
  Fassungen“, Bilder als eine Zeile (`FILE_PICTURES`), „Abgleich trennen“ ohne Schlüssel. Kein
  „Zugangsschlüssel ersetzen“.
- **Zweite Fassung:** Der Ablauf sieht nach jedem Lauf (und höchstens alle 5 Minuten beim
  Nachsehen) in den Ordner (`cloudList` am Boten, `copiesOf`) und meldet sie in `view.copy` –
  leise Zeile am Zeichen („Zweite Fassung im Cloud-Ordner“, Klick → Einstellungen), dort
  `CopyNotice` mit „Einarbeiten“/„Verwerfen“ (`engine.settleCopy`). Einarbeiten (nach der
  Nachbesserung zu A2): erst ein Lauf (nur, wenn danach nichts offen ist – kein Entwurf, nichts
  fällig, kein Widerspruch), dann führt `mergeCopy` die Kopie **hier** herein – Plan mit ihr als
  „dort“ und dem gemeinsamen Stand, den `cloud_copy_scan` findet (die Datei, die Basis oder die
  eigene Kette, je der jüngste unter den Vorgängern der Kopie). Was sich widerspricht: hier gilt,
  ihre Fassung liegt unter „Beiseitegelegte Fassungen“. Danach liegt die Kopie unter „Verworfene
  Kopien“, und ein gewöhnlicher Lauf schreibt auf die Datei – sie wird **nie ersetzt** (kein
  Wettlauf mit dem anderen Rechner, kein fremder Stand im Kopf). `cloud_note_merged` merkt die
  Kopie und ihre Vorgänger (`.abgleich/eingearbeitet.json`); der nächste geschriebene Stand nennt
  sie unter seinen Vorgängern (`lineage_after(…, merged)`). Kennt dieser Rechner keinen
  gemeinsamen Stand, arbeitet er nichts ein (`COPY_NO_BASE_TEXT`) – nie die Frage nach dem
  ganzen Stand. Enthält sie nichts Neues (`copyAction`: derselbe oder ein älterer Stand der
  Reihe), wird sie nur beiseitegelegt (`cloud_discard_copy`).
- **Auseinandergelaufen (`follow_chain`, Diverged):** Die eigenen Stände der Kette gehen in die
  Liste „eingearbeitet“ – der zusammengeführte Stand nennt sie. So ist die Kopie, die der
  Cloud-Dienst aus dem eigenen Stand von damals gemacht hat, danach `nothing`.
- **Ein älterer Stand derselben Reihe** (Zwischenstand des Dienstes, Versionsverlauf): Der Blick
  merkt die Reihe des Gesehenen (`.abgleich/reihe.json`); steht dort ein Vorgänger davon, wartet
  der Ablauf (`Look::Behind`, `behind`, `FILE_BEHIND_TEXT`) statt den gemeinsamen Stand zu
  vergessen.
- **Öffnen mit Zeitgrenze:** `openCampaign` wartet höchstens `LOOK_LIMIT_MS` auf die Zeichen der
  Rechner im Cloud-Ordner, dann öffnet es ohne sie.
- **Schutz dazu (Rust und Attrappe):** Ohne eigene Kette und wenn der Stand dort nicht vom
  zuletzt gesehenen abstammt (`descends_from` / `descendsFrom`), gibt es keinen gemeinsamen Stand
  mehr – erster Abgleich statt stillem Zurückdrehen. Das gilt für jede Datei, nicht nur beim
  Einarbeiten.
- **Zeichen der Rechner:** bei einer Verbindung über die Datei neben ihr (`marksOfFolder`:
  `App.tsx`, `openCampaign`, Ordnerwechsel in den Einstellungen).
- **Umzug:** Zeichen „Liegt in Google Drive“ in der Leiste (`shell/CloudHomeSign`), in den
  Einstellungen der Hinweis mit „Umziehen …“ (`CloudHome`, wegklickbar `SUGGESTION.cloudHome`).
  „Umziehen“ spricht aus einer Cloud heraus von der Festplatte und sagt danach
  `AFTER_MOVE_SETUP` und `OLD_FOLDER_STAYS`. **Abweichung:** Das Angebot zum Einrichten steht im
  Dialog nach dem Umzug als Satz; nach dem Neuladen schlägt `FileSetup` denselben Ordner vor
  (`cloud_guess` findet „Wayfarer-Cloud“) – kein eigener Merker in der Konfiguration.
- Anleitung `docs/ANLEITUNG-GOOGLE-DRIVE.md` neu, `CLAUDE.md` Abschnitt „Abgleich über eine Datei
  im Cloud-Ordner“.

**Offen (nicht blockierend):**
- Einarbeiten ohne bekannten gemeinsamen Stand (der Vorgänger der Kopie liegt weder in der Datei
  noch in der Basis noch in der eigenen Kette – etwa wenn der andere Rechner inzwischen darauf
  geschrieben hat) arbeitet nichts ein und sagt es. Auf dem Rechner, der die Kopie geschrieben
  hat, geht es meist (er kennt ihren Vorgänger); sonst bleibt „Verwerfen“. Abhilfe wäre, ältere
  Stände der Reihe als Inhalte aufzubewahren.
- Die Probe der Vorschau (`?abgleich`) spielt weiter nur GitHub; der Bote Datei ist nur in Tests
  und in der installierten App zu sehen.
- ~~Sichtprobe mit zwei Prüffassungen~~ – **echte Probe am 30. 11.** mit einer Kopie des
  Spielstands (2238 Dateien, 7,3 MB): Datei `Elaris.wayfarer` 1,8 MB, erstes Schreiben 2,2 s
  (Lauf 3,7 s), Lauf ohne Änderung schreibt nichts (rund 1,4 s Nachsehen), Schreiben 25 s nach der
  letzten Änderung. Holen in einen leeren Ordner 18 s (Auspacken in den Eingang 7,8 s, Ablegen
  8,3 s – je Datei mit `sync_all`), danach Datei für Datei gleich. Änderungen kamen an, Verschiedenes
  wurde zusammengeführt, derselbe Satz hielt nur die eine Person an („Das entscheidest du“), eine
  zweite Fassung mit Neuem ließ sich einarbeiten. Behoben: Zeichen → Einstellungen öffnete die Gruppe
  „Kampagne“ statt „Sichern und Abgleich“ (Abgleich und „Liegt in Google Drive“); Worte, die nur
  GitHub kannten.

Ursprünglicher Plan:

- Einstellungen → Sichern und Abgleich: „Abgleich über einen Cloud-Ordner“ (Einrichten, Stand,
  Lösen, zweite Fassung). Worte nur aus `features/abgleich/model.ts` bzw. `domain/cloudFile.ts`.
- Startbildschirm: „Kampagne aus Cloud-Ordner holen“.
- Leiste: dasselbe ruhige Zeichen wie bisher (`SyncSign`, vier Zustände, nie rot) – dazu „neuere
  Version“ und „zweite Fassung“; Hinweis „liegt in der Cloud – auf die Festplatte holen?“.
- Umziehen mit lokalem Vorschlag und Angebot zum Einrichten danach.
- `docs/ANLEITUNG-GOOGLE-DRIVE.md` neu fassen (Umzug zurück auf die Festplatte, Einrichten an
  beiden Rechnern, „offline verfügbar“ nur noch für `Wayfarer-Cloud`, alter Ordner löschbar).
- `CLAUDE.md`: Abschnitt „Spielstand in Google Drive“ umschreiben zu „Abgleich über eine Datei im
  Cloud-Ordner“ (Bote Datei, Format, Basis, nie beide zugleich, Bilder, Konfliktkopie); der
  Ordner-in-der-Cloud-Weg bleibt erlaubt, aber nur mit Hinweis.

## Offene Punkte (nicht blockierend)

- „Offline verfügbar“ braucht künftig nur der Ordner `Wayfarer-Cloud` (eine Datei, ein paar
  Bilder) – Streaming genügt eigentlich, weil Wayfarer die Datei nur liest, wenn sie da ist; ein
  noch nicht geladener Kopf ist für Wayfarer „noch nichts Neues“, nie ein Hängen (Lesen in Rust mit
  Zeitgrenze).
- Weitere Cloud-Dienste (OneDrive, iCloud, Dropbox) gehen genauso; vorgeschlagen wird nur Google
  Drive.
