# Spielstand in Google Drive – Plan

> **Abgelöst am 30. 11. 2026** durch `docs/ABGLEICH-EINE-DATEI.md` (Kampagne lokal, Abgleich über
> eine Datei im Cloud-Ordner) – der Ordner direkt in Google Drive war zu langsam. Was hier gebaut
> wurde (Rechner-Zeichen, Datenversion, Konfliktkopien, Umziehen), gilt weiter.

Wunsch des Spielleiters, 29. 11. 2026: „Das Cloud ding was wir aktuell haben stört mich am meisten …
so das ich einfach flüssig von Macbook zu PC und wieder zurück.“ Gewählt: **der Kampagnenordner liegt
in Google Drive** (Ordner „Wayfarer-Cloud“ in „Meine Ablage“). Das Hin und Her macht Google Drive für
Desktop auf beiden Rechnern; Wayfarer sorgt dafür, dass dabei nichts verloren geht.

Früher galt „kein Cloud-Laufwerk“ (deshalb der GitHub-Abgleich). Das ist hiermit aufgehoben; der
GitHub-Abgleich bleibt im Code, ruht aber in einem Ordner, der in einer Cloud liegt.

## Was Wayfarer dafür braucht

Ein Cloud-Laufwerk kennt nur Dateien. Drei Gefahren muss Wayfarer selbst abfangen:

1. **Beide Rechner schreiben gleichzeitig** → Konfliktkopien, ein Stand gewinnt still.
2. **Ein älteres Wayfarer öffnet einen neueren Stand** (der Mac bekommt Pakete später) → es kennt
   neue Felder nicht und schriebe sie beim Speichern weg.
3. **Änderungen kommen spät oder halb an** → Wayfarer muss sie zuverlässig einlesen, auch wenn die
   Dateiüberwachung auf einem Cloud-Laufwerk etwas verpasst.

## Schritte

**C1 – Zeichen je Rechner im Ordner.** Jeder Rechner führt eine eigene kleine Datei oben im
Kampagnenordner (`rechner-<kennung>.json`: Name des Rechners, Datenversion, offen seit, letzter
Herzschlag, zuletzt gespeichert). Eine Datei je Rechner, damit sich nie zwei Rechner dieselbe Datei
teilen (sonst Konfliktkopien). Der Name des Rechners steht in der Konfiguration dieses Rechners
(Vorgabe „PC“ unter Windows, „MacBook“ am Mac, änderbar unter Einstellungen → Kampagne → „Name
dieses Rechners“). Nie Teil des Spielstands, nie im
GitHub-Abgleich (`isSyncedPath`), nie in Sicherung, Kopie oder Testmodus-Stand, nie als Ladeproblem
gemeldet. Rechnung rein in `domain/cloudFolder.ts`, Lesen/Schreiben in `data/cloudFolder.ts`.

**C2 – Beim Öffnen und währenddessen.**
- Hat ein anderer Rechner diesen Stand mit einer **neueren Datenversion** geschrieben: nicht öffnen,
  sondern im Startbildschirm sagen „Auf dem PC wurde mit einer neueren Wayfarer-Version gespeichert
  – bitte erst Wayfarer aktualisieren.“ (Datensicherheit, keine Einschränkung der Kreativität.)
- Ist ein **anderer Rechner noch offen** (Herzschlag jünger als einige Minuten): Frage vor dem Öffnen
  „Auf dem MacBook ist Wayfarer noch geöffnet (seit 20:14). Schließ es dort, sonst überschreibt ihr
  euch gegenseitig.“ – „Trotzdem öffnen“ / „Zurück“. Nie ein Verbot.
- Herzschlag etwa jede Minute, beim Schließen „nicht mehr offen“ (nur, wenn gespeichert ist; wer
  nach „Zurück zu Wayfarer“ weiterarbeitet, schlägt weiter). Ein verdecktes oder minimiertes
  Fenster drosselt den Takt (am Mac stark), zurück im Fenster schlägt es sofort (`beat`) – die
  Schwelle für „noch offen“ deshalb großzügig wählen (eher 10 als 3 Minuten) oder den Herzschlag
  vorher in Rust schreiben lassen. Öffnet ein anderer Rechner den
  Ordner, während dieser offen ist: ruhiges Zeichen in der Leiste, kein Dialog.
- Im Startbildschirm und in den Einstellungen: „Zuletzt gespeichert auf dem PC, heute 23:14“ – so
  sieht man, ob der neueste Stand schon angekommen ist.

**C3 – Cloud erkennen, GitHub-Abgleich ruht.** `cloudOf(pfad)` erkennt Google Drive (auch „Meine
Ablage“/„My Drive“, `GoogleDrive-…` unter `Library/CloudStorage`), OneDrive, iCloud Drive, Dropbox.
Liegt der Ordner dort, startet der GitHub-Abgleich nicht; Einstellungen → Abgleich sagt in einem
Satz, dass Google Drive die Rechner gleich hält.

**C4 – Umziehen.** Einstellungen: „Kampagne in einen anderen Ordner umziehen …“ – Ordner wählen
(etwa „Wayfarer-Cloud“), vollständige Kopie mit Bildern (vorhandenes `copy_campaign`), prüfen, dann
dort weiterarbeiten. Der alte Ordner bleibt unverändert als Rückfall. Auf dem zweiten Rechner öffnet
man den Ordner über „Kampagne öffnen“.

**C5 – Zuverlässig einlesen.** Neben der Dateiüberwachung ein leiser Nachblick: beim Zurückkehren in
das Fenster und etwa alle 30 Sekunden vergleicht die Rust-Seite Größe und Änderungszeit der Dateien
und meldet Abweichungen über denselben Weg wie die Überwachung. Halb angekommene Dateien bleiben
Ladeprobleme und werden beim nächsten Nachblick erneut gelesen.
Gebaut in `src-tauri/src/watch.rs` (`Ledger`, `start_lookout`): Überwachung und Nachblick teilen
sich ein Gedächtnis, damit nichts doppelt kommt; zurück im Fenster (`WindowEvent::Focused`) wird
sofort nachgesehen. Unlesbares (kein gültiges JSON, leer, gesperrt) kommt bei jedem Nachblick erneut,
auch bei gleicher Größe und Zeit, höchstens 20-mal – danach erst wieder, wenn es sich ändert.

**C6 – Konfliktkopien sichtbar.** Was Google Drive bei Gleichzeitigem anlegt (`… (1).json` u. Ä.),
wird nie geladen, sondern gemeldet (vorhanden) – dazu ein ruhiges Zeichen, solange es welche gibt,
und in den Einstellungen „Welche Fassung gilt?“ zum Ansehen.

**C7 – Texte und Anleitung.** Kommentare „nie über ein Cloud-Laufwerk“ anpassen, `CLAUDE.md`,
Anleitung für den Spielleiter (`docs/ANLEITUNG-GOOGLE-DRIVE.md`). Testmodus in einem Cloud-Ordner:
Die Cloud trägt Testwelt und beiseitegelegten Stand zum anderen Rechner; dort läuft er dann auch.
Das lässt sich nicht verhindern, nur sagen (`testModeReachText`, Anleitung).

## Was der Spielleiter selbst tun muss

- Google Drive für Desktop auf beiden Rechnern installieren und anmelden (am PC ist es installiert,
  lief am 29. 11. aber nicht).
- Für den Ordner „Wayfarer-Cloud“ „Offline verfügbar“ einstellen (oder „Dateien spiegeln“), damit
  alle Dateien wirklich auf dem Rechner liegen.
- Einmal in Wayfarer „Umziehen“ in diesen Ordner; am anderen Rechner den Ordner öffnen.
- Immer nur auf einem Rechner gleichzeitig arbeiten; vor dem Wechsel Wayfarer schließen und Google
  Drive kurz fertig hochladen lassen.
