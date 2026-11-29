# Wayfarer auf PC und MacBook – mit Google Drive

So liegt deine Kampagne in Google Drive, und du wechselst einfach zwischen PC und MacBook hin und
her. Google Drive bringt die Dateien von einem Rechner zum anderen, Wayfarer passt auf, dass dabei
nichts verloren geht.

## Einmal vorbereiten

**1. Google Drive für Desktop auf beiden Rechnern**

- Auf dem PC und auf dem MacBook „Google Drive für Desktop“ installieren (falls noch nicht da) und
  mit demselben Google-Konto anmelden.
- Es muss laufen: Am PC sitzt das Zeichen unten rechts neben der Uhr, am Mac oben in der Leiste.
  Läuft es nicht, einmal aus dem Startmenü bzw. aus „Programme“ starten.

**2. Der Ordner „Wayfarer-Cloud“ muss ganz auf dem Rechner liegen**

Google Drive legt Dateien sonst nur „in der Cloud“ ab und holt sie erst, wenn man sie öffnet. Für
Wayfarer sollen sie immer vollständig auf dem Rechner sein. Eine der beiden Möglichkeiten genügt:

- **Offline verfügbar:** Rechtsklick auf den Ordner „Wayfarer-Cloud“ (in „Meine Ablage“) →
  „Offlinezugriff“ → „Offline verfügbar“. Das auf beiden Rechnern einstellen. Am PC steht der
  Eintrag unter Windows 11 eventuell erst unter „Weitere Optionen anzeigen“; je nach Fassung von
  Google Drive kann er auch etwas anders heißen – gemeint ist immer „offline verfügbar machen“.
- **Oder Dateien spiegeln:** In den Einstellungen von Google Drive bei „Meine Ablage“ „Dateien
  spiegeln“ wählen. Dann liegt alles aus Google Drive auf dem Rechner.

**3. Einmal umziehen (am Rechner mit dem aktuellen Stand)**

1. Wayfarer öffnen, auf dem anderen Rechner Wayfarer geschlossen lassen.
2. Einstellungen → Kampagne → „Kampagne in einen anderen Ordner umziehen“ → „Umziehen …“.
3. Den Ordner „Wayfarer-Cloud“ wählen.
4. Wayfarer legt darin einen Ordner mit dem Namen deiner Kampagne an, kopiert alles samt Bildern
   hinein, prüft die Kopie und arbeitet danach dort weiter.

Der bisherige Ordner bleibt unverändert liegen – als Rückfall, falls einmal etwas schiefgeht.
Was du ab jetzt schreibst, steht nur noch im neuen Ordner.

Den Abgleich über GitHub brauchst du danach nicht mehr: Liegt die Kampagne in Google Drive, ruht
er von selbst.

**4. Am anderen Rechner öffnen**

1. Warten, bis Google Drive dort den neuen Ordner ganz abgelegt hat (das Zeichen von Google Drive
   zeigt, wenn nichts mehr ansteht).
2. Wayfarer öffnen → Einstellungen → Kampagne → „Anderen Kampagnenordner öffnen“. Ist dort noch
   keine Kampagne offen, geht es beim Start über „Kampagnenordner wählen“.
3. Den Ordner **mit dem Namen deiner Kampagne** in „Wayfarer-Cloud“ wählen – nicht
   „Wayfarer-Cloud“ selbst.

Das war's. Ab jetzt öffnet Wayfarer auf beiden Rechnern diesen Ordner.

## Jeden Tag

- **Immer nur auf einem Rechner zugleich.** Arbeitest du auf beiden gleichzeitig, überschreibt ihr
  euch gegenseitig.
- **Vor dem Wechsel:** Wayfarer auf dem einen Rechner schließen und Google Drive kurz fertig
  hochladen lassen (meist nur ein paar Sekunden). Erst dann Wayfarer am anderen Rechner öffnen.
- **Ist der neueste Stand schon da?** Unter Einstellungen → Kampagne steht etwa „Zuletzt
  gespeichert auf dem PC, heute 23:14“ (im Startbildschirm nur, wenn Wayfarer vor dem Öffnen
  nachfragt). Passt die Zeit, ist alles angekommen. Wenn nicht: Wayfarer schließen, warten, bis
  das Zeichen von Google Drive nichts mehr anzeigt, und Wayfarer wieder öffnen.
- **Testmodus:** Google Drive bringt auch die Testwelt zum anderen Rechner – dort läuft der
  Testmodus dann ebenfalls. Probier deshalb nur auf einem Rechner und schalte den Testmodus dort
  wieder aus, bevor du wechselst.

## Was Wayfarer dir sagt

Wie dieser Rechner dabei heißt („PC“, „MacBook“), stellst du unter Einstellungen → Kampagne →
„Name dieses Rechners“ ein – wichtig, wenn beide Rechner Windows haben.

- **„Auf dem MacBook ist Wayfarer noch geöffnet“** – du hast es dort nicht geschlossen. Am besten
  dort schließen und hier noch einmal öffnen. „Trotzdem öffnen“ geht auch, dann aber dort nichts
  mehr ändern.
- **Zeichen in der Leiste links: anderer Rechner offen** – während du arbeitest, hat jemand die
  Kampagne auch auf dem anderen Rechner geöffnet. Einen der beiden schließen.
- **„Auf dem PC wurde mit einer neueren Wayfarer-Version gespeichert – bitte erst Wayfarer
  aktualisieren.“** – auf diesem Rechner ist Wayfarer älter. Erst die neue Version installieren,
  dann öffnen. So gehen keine neuen Angaben verloren.
- **Zeichen „Konfliktkopie“ in der Leiste** – Google Drive hat von einer Datei zwei Fassungen
  angelegt, weil beide Rechner sie zugleich geändert haben. Wayfarer lädt die Kopie nicht. Ein
  Klick führt zu Einstellungen → „Welche Fassung gilt?“: dort siehst du, was verschieden ist, und
  wählst „Diese Fassung nehmen“ oder „Kopie verwerfen“. Gelöscht wird dabei nichts; Verworfenes
  liegt im Ordner „Verworfene Kopien“.

## Wenn etwas nicht stimmt

- **Die Kampagne wirkt leer oder alt:** Google Drive ist noch nicht fertig. Warten, bis das
  Zeichen von Google Drive nichts mehr anzeigt, dann Wayfarer schließen und wieder öffnen.
- **Google Drive läuft nicht:** Wayfarer arbeitet trotzdem – nur kommt nichts beim anderen Rechner
  an, bis Google Drive wieder läuft.
- **Ganz schiefgegangen:** Der alte Ordner von vor dem Umzug liegt noch unverändert da, und unter
  Einstellungen → Sicherung kannst du jederzeit eine Sicherung anlegen oder einspielen.
