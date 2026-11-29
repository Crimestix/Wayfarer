# Kampf – Bauplan

Stand: 29. 11. 2026. Angenommene Probe: `docs/proben/kampf.html`. Station 5 aus `docs/VERSION-1.md`.

## Was der Spielleiter entschieden hat (29. 11. 2026)

- Regeln D&D 2024 (SRD 5.2.1) – nur Mechanik, keine Buchtexte.
- „Wayfarer darf alle Trefferpunkte führen, muss davon aber nicht abhängig sein“: Ein Gefährte
  ohne TP-Wert kämpft trotzdem mit (ohne Balken, Schaden steht nur im Logbuch).
- Initiative: Wayfarer würfelt (`fairDie`) **oder** der Spielleiter tippt ein – je Zeile.
- Mit und ohne Karte; Figuren auf Dungeon-Raster (und Hexkarte) sind ein Zusatz.
- Gegner gleicher Art als **Truppe**: ein Zug, Trefferpunkte je Kopf.
- Vorbild Shieldmaiden, besser bei: Konzentration mit fertigem SG, Zustände mit Dauer, Hortaktion
  bei 20, Verzögern, Rückgängig für jeden Schritt, legendäre Aktionen füllen sich, Aufladen
  gewürfelt, Todesrettungswürfe, Abwehr je Schadensart, temporäre TP, ½/×2 je Ziel, Nachzügler
  warten bis zur nächsten Runde, Logbuch.
- **Nie einschränken, nur Hinweise** (alles von Hand überschreibbar), **Buchführung abnehmen**
  (im Moment des Auslösers ein kleiner Hinweis mit fertigem Wert und einem Klick).

## 1. Datenmodell

### Entscheidung: eigene Sammlung `fights/`, je Kampf ein Dokument – immer an einer Begegnung

Ein Kampf ist **ein Lauf einer Begegnung**, nicht die Begegnung selbst. Die Begegnung
(`encounters/`) bleibt, was sie ist: die vorbereitete Liste der Exemplare mit ihren Trefferpunkten.
Der Kampf hält, was nur während des Kampfes gilt: Reihe, Runde, wer dran ist, Zustände mit Dauer,
Konzentration, Todesrettungswürfe, temporäre TP, legendäre Aktionen, Aufladen, Logbuch und die
Schritte zum Zurücknehmen.

Gründe gegen ein Feld an der Begegnung:
- Das Dokument ändert sich bei jedem Klick und wächst mit dem Logbuch; die Begegnung bliebe sonst
  nie ruhig (Abgleich, Bestiarium-Liste, Vorbereitung auf dem Abend-Blatt lesen sie).
- Eine Begegnung lässt sich mehrmals spielen (`resetEncounter`); jeder Lauf behält sein Logbuch,
  nachlesbar aus der Zeile der Chronik.
- Vorbild `journeys/`: ein laufender Zustand als eigenes Dokument mit `status`.

Gründe gegen nur Arbeitsspeicher: Neustart und Abgleich – der Kampf muss beides überstehen.

**Trefferpunkte werden nie doppelt geführt.** Sie bleiben, wo sie heute stehen: Exemplar
`foe.hp` bzw. `creature.hpNow` beim Einzelnen (über `setFoeHp`, gelesen über `foeHpOf`),
Gefährte `character.hp`. Nur wer sonst keinen Platz hat (freie Figur, Gefährte ohne TP-Wert, für
den der Spielleiter „TP hier führen“ wählt), trägt sie im Kampf. So funktioniert „Begegnung
beenden“ (`FightDialog`, `recordFight`, `bookLosses`) unverändert.

**Welcher Kampf läuft**, sagt `runningFight(data)` (`status: 'running'`, jüngster zuerst) – kein
Feld in `state.json`, also keine neue Regel in `STATE_RULES`.

### Schema (`src/domain/schema.ts`)

```ts
FightSchema = {
  ...base,
  encounterId: id,                    // immer gesetzt – auch „/kampf 3 Duergar“ legt eine an
  status: 'running' | 'ended',
  placeId: id | null, storyId: id | null, sessionId: id | null,
  startedAt: worldTime,               // Weltzeit beim Beginn
  round: int ≥ 0,                     // 0 = Initiative wird noch festgelegt
  turn: id | null,                    // Kennung der Zeile, die dran ist (Kämpfer oder 'lair')
  syncedSeconds: int ≥ 0,             // schon in die Weltzeit übernommen (nur auf Klick)
  combatants: Combatant[],
  lair: { text: string, usedRound: int | null } | null,   // Hortaktion, Zeile bei 20
  board: { kind: 'dungeon' | 'hex', id: id } | null,      // optionale Karte
  log: FightStep[],
}

Combatant = {
  id, side: 'party' | 'foe' | 'ally',
  ref: { kind: 'character', id }            // Gefährte (Körper: `bodyPartner`)
     | { kind: 'foes', foeIds: id[] }       // ein Exemplar – oder eine Truppe (mehrere, gleiches Wesen)
     | { kind: 'free', name: string },      // freie Figur ohne Werteblock
  name: string,                             // „Duergar-Truppe A“ – frei änderbar
  init: int | null, initBonus: int,         // null = noch nicht festgelegt
  joinedRound: int,                         // wer mitten in der Runde kommt: Runde + 1
  delayed: boolean,                         // hat verzögert
  hp: int | null, hpMax: int | null,        // nur ‚free‘ bzw. „TP hier führen“
  temp: Record<string, int>,                // temporäre TP je Kopf (Schlüssel: foeId oder 'self')
  conditions: FightCondition[],
  concentration: { label: string, timerId: id | null } | null,  // Gefährte: Zauber-Timer (castSpell)
  death: { ok: 0–3, fail: 0–3, stable: boolean } | null,        // nur Gefährten bei 0 TP
  legendary: { max: int, left: int } | null,
  recharge: Record<featureId, { ready: boolean, roll: int | null }>,
  reaction: boolean,                        // Reaktion verbraucht (Hinweis, bis Zugbeginn)
  note: string,
}

FightCondition = {
  id, label: string,                // freies Wort; Vorschläge aus der Liste der 2024-Zustände
  who: string | null,               // je Kopf einer Truppe (foeId), sonst null
  ends: { at: 'start' | 'end', of: combatantId, after: int ≥ 1 }   // „am Ende von Neils nächstem Zug“
      | null,                       // bis von Hand entfernt
  since: int,                       // Runde
}

FightStep = {
  id, round: int, at: int (Sekunden seit Beginn),
  kind: 'damage' | 'heal' | 'temp' | 'condition' | 'turn' | 'init' | 'death' | 'concentration'
      | 'legendary' | 'recharge' | 'join' | 'note' | 'edit',
  text: string,                     // fertige Zeile fürs Logbuch, deutsch
  before: StepBefore | null,        // was der Schritt überschrieb – null, wenn zu alt (ausgedünnt)
  undone: boolean,
}
StepBefore = {
  fight?: Partial<Fight>-Teile (combatants, round, turn, lair),
  foes?: Record<foeId, int | null>, creatures?: Record<id, int | null>,
  characters?: Record<id, { hp: int | null }>, timers?: Record<id, { done: boolean }>,
}
```

Dazu: `ChronicleEntry.fight.fightId: id | null` (die Zeile der Chronik führt zum Logbuch).

Schemaarbeit nach CLAUDE.md: `DATA_VERSION` 52 → 53, `DATA_SHAPE` neu; `fights` in
`COLLECTION_SCHEMAS`, `LATER_COLLECTIONS`, Bezeichnung „Kämpfe“ in `einstellungen/backup.ts` und
`einstellungen/model.ts`. Nicht in der Suche (wie `versions/`). Keine Felder in
`state.json`/`campaign.json`.

## 2. Reine Rechnung (`src/domain/fight.ts`, `src/domain/damage.ts`, `src/domain/fightTurn.ts`)

Jede Funktion rein, nimmt `Fight` (und, wo nötig, `CampaignData`) und gibt einen neuen `Fight`
plus Meldungen zurück; gewürfelt wird über einen übergebenen `Die` (`fairDie` aus
`features/bestiarium/model.ts`, im Test fest). Komponenten rechnen nicht.

**Aufstellen**
- `startFight(data, encounterId, opts: { partyIds?, placeId?, at }): Fight` – Gefährten aus
  `activeParty` (wer ruht, fehlt), Exemplare je Wesen; ab zwei gleichen Wesen als Truppe
  vorgeschlagen (`opts.troops`), stehende (Besiegte nicht) zuerst.
- `combatantOfFoes(data, encounter, foeIds)`, `combatantOfCharacter(data, id)`, `freeCombatant(name)`.
- `formTroop(fight, ids)` (nur gleiches `creatureId`; sonst Problem), `splitTroop(fight, id, foeIds)`.
- `joinFight(fight, combatant)` – `joinedRound = round + 1` in der laufenden Runde; in Runde 0 gleich.
- `initBonusOf(data, c)` – Gefährte `character.initiative`, Wesen `statsOf(...).initiative`, frei 0.

**Initiative**
- `rollMissing<T extends { init: number | null }>(items, die, bonusOf)` – würfelt nur, wo nichts
  steht (Truppe ein Wurf). `rollInits` in `dungeonPlay.ts` nutzt danach dieselbe Funktion.
- `setInit(fight, id, value)` – getippt, jederzeit.
- `turnOrder(fight): Row[]` – absteigend nach `init`, Gleichstand nach `initBonus`, dann Name;
  **Hortaktion als Zeile bei 20, verliert jeden Gleichstand**; Verzögernde stehen gedämpft an
  ihrer alten Stelle. Wartende (`joinedRound > round`) am Ende mit „wartet“.

**Zug und Runde** (`fightTurn.ts`)
- `nextTurn(data, fight, die): { fight, notes: TurnNote[] }` – in dieser Reihenfolge:
  1. Ende des Zuges von X: `endingConditions(fight, 'end', X)`.
  2. Nächste Zeile (Verzögernde und Besiegte überspringen; nach der letzten: `round + 1`,
     Wartende werden fällig, `lair.usedRound` frei).
  3. Anfang des Zuges von Y: Zustände `'start'`; `legendary.left = max`; Reaktion frei;
     Aufladen: für jede Fähigkeit mit `rechargeMin(feature.uses)` (liest „Aufladung 5–6“,
     „Recharge 5–6“, „Aufladen 6“) und `ready: false` ein Wurf – `TurnNote` „gewürfelt: 3 – noch
     nicht bereit“ bzw. „bereit“ (nur Meldung, von Hand umstellbar); Gefährte bei 0 TP, nicht stabil:
     Hinweis Todesrettungswurf.
- `delay(fight, id)` / `resumeHere(fight, id)` – setzt `init` knapp hinter die aktuelle Zeile.
- `endingConditions(fight, at, of): FightCondition[]` und `tickConditions` – `after` zählt Züge von
  `of` herunter; bei 0 endet er (Meldung „Vergiftet endet am Ende ihres Zuges“, ein Klick
  „Trotzdem behalten“).
- **Reihe nach Zügen, nie nach Stelle** (Nachbesserung K1): `fight.acted` sagt, wessen Zug in der
  Runde vorbei ist, `fight.begun`, wessen Zugbeginn schon lief. Dran ist die erste Zeile der Reihe,
  die noch nicht gehandelt hat – so verliert niemand seinen Zug und keiner handelt doppelt, wenn
  mitten im Zug eine Zeile entfernt oder eine Initiative korrigiert wird. Wer verzögert, beginnt
  seinen Zug nicht zweimal (Zähler, Aufladen, Reaktion); handelt er nicht mehr, endet sein Zug am
  Ende der Runde.
- **Offene Hinweise** (`fight.pending`, `addPending`, `dropPending`, `dismissPending`): Rettungswurf
  auf Konzentration mit SG (erledigt über `concentrationCheck`) und eben geendete Zustände
  (`keepCondition`, beim nächsten Zug entschieden) stehen im Kampf – sie überstehen Neustart und
  Reiterwechsel und kommen mit „Zurück“ zurück.
- `fightSeconds(fight) = (round - 1) * 6` + Bruchteil; `unsyncedFightMinutes(fight)` aufgerundet.

**Schaden** (`damage.ts`)
- `DAMAGE_TYPES` – 13 Arten deutsch mit englischen Wörtern zum Lesen (Säure, Wucht, Kälte, Feuer,
  Energie, Blitz, Nekrotisch, Stich, Gift, Psychisch, Gleißend, Hieb, Schall); `damageTypeOf(word)`.
- `defenseOf(block, type): 'immune' | 'resistant' | 'vulnerable' | null` – aus `block.immune`,
  `resistant`, `vulnerable` (Text, Komma/„und“); Wendungen wie „nichtmagisch“ ergeben nur einen
  Hinweis (`defenseNote`), nie eine Rechnung.
- `damageAfter(amount, { factor: 0.5 | 1 | 2, defense }): number` – Reihenfolge der Regeln 2024:
  erst je Ziel ½ oder ×2 (Rettungswurf geschafft …), dann Resistenz (½), dann Verwundbarkeit (×2),
  Immunität 0; abgerundet. Immer von Hand übersteuerbar (`override`).
- `applyDamage(target: HpState, n): { next: HpState, dropped: boolean, overflow: number }` –
  temporäre TP zuerst, dann TP, nie unter 0.
- `damageOutcome(c, hpState, n, crit)` – Gefährte schon bei 0: Fehlschlag (kritisch zwei);
  **massiver Schaden**: Rest ≥ Maximum → tot (Meldung, ein Klick bestätigt – Schicksal schreibt erst
  der Spielleiter über `recordEntry`); Wesen bei 0: besiegt.
- `concentrationDc(damage) = min(30, max(10, floor(damage / 2)))` – je Schadensereignis; bei 0 TP
  endet die Konzentration (eindeutige Regel: still, im Logbuch, zurücknehmbar).
- `heal(state, n)` – nie über das Maximum; aus 0 TP wach, Todesrettungswürfe zurück. Ein toter
  Gefährte (drei Fehlschläge) wird nur mit `force` geheilt („Trotzdem heilen“), sonst ein Hinweis.
- Mehrere Ziele in einem Schritt rechnen mit dem, was der Schritt schon schrieb (`headsOf(…,
  written)`); nennt er dieselbe Truppe mehrmals ohne Kopf, trifft es jedes Mal einen anderen.
- `setTemp(state, n)` – kein Stapeln, der höhere Wert bleibt (Hinweis, wenn niedriger).
- `deathSave(death, roll)` – 1 = zwei Fehlschläge, 20 = 1 TP und wach, ≥ 10 Erfolg; drei Erfolge
  stabil, drei Fehlschläge tot (nur Meldung + Klick).

**Ansicht**
- `fightView(data, fight): FightView` – Reihe mit je Zeile Name, Seite, Lebensbalken (oder „TP
  nicht geführt“), RK, Zustände, Konzentration, Köpfe der Truppe (`HeadView`: Nr., TP, liegt),
  wer dran ist, danach, Runde, Gefallene, Wartende.
- `turnBlock(data, c)` – Werteblock des Wesens (`resolveCreature`, `statsOf`, `attackMath`,
  `saveDcOf`, `fillPlaceholders`), Angriffe mit „× N“ für die Köpfe einer Truppe, legendäre
  Aktionen als Rauten, Aufladen mit letztem Wurf. Platzhalter-Wesen: „Werte fehlen noch“, TP frei.
- `fightHints(data, fight): Hint[]` – die stehenden Hinweise (offene aus `fight.pending` mit
  `hint.pending`, Todesrettungswurf, Hortaktion noch frei, Nachzügler, legendäre Aktionen, Zustände,
  deren Dauer am Zug von jemandem hängt, der fiel oder fehlt), jeder mit Schlüssel und „×“.
- `suggestedOutcome(view)` – für das vorhandene „Begegnung beenden“.

**Rückgängig**
- `step(fight, kind, text, before)` hängt einen Schritt an; `undoStep(data, fight)` gibt das
  Zurückzuschreibende des jüngsten nicht zurückgenommenen Schritts – nur, wenn die Werte noch die
  von danach sind (sonst Hinweis „inzwischen geändert“, nichts geschieht). `pruneSteps` behält
  `before` an den letzten 30 Schritten (`UNDO_DEPTH`, klein gehalten für Tempo und Abgleich), das
  Logbuch höchstens 500 Zeilen.
- Eine Truppe hat einen Stand fürs Aufladen, eine Konzentration, eine Leiste legendärer Aktionen
  (bewusst: ein Zug); wer es je Kopf braucht, teilt die Truppe. Zusammenfassen meldet, was wegfällt.

## 3. Oberfläche (K2, `src/features/kampf/`, CSS `kampf.css`, Präfix `wf-kampf-`)

Stellen im Spieltisch:
- **Reiter „Kampf“ auf der Bühne**: `STAGE_KEYS` + `'fight'`; `stagePlan().fight` = laufender Kampf
  (Name, Runde); `stageFront` legt ihn nach vorn, solange er läuft; Titel „Kampf · Runde 3“.
- **Rechte Spalte**: neues Fach `fight` in `folds.ts` („Kampf“, Kopfzeile „Runde 3 · 2 gefallen“),
  offen, solange der Kampf läuft – das Logbuch. Mitschrift oben bleibt.

Bausteine:
- `FightStage.tsx` – Kopf: große Rundenzahl, „‹ Zug zurück“ (= `undoStep`), „dran: … · danach …“,
  „Auf der Karte“ (nur mit `board`), „Nächster Zug ›“ (Messing – die eine Handlung), „Kampf
  beenden …“ öffnet den vorhandenen `FightDialog` (aus `Encounters.tsx` herausgelöst nach
  `bestiarium/FightDialog.tsx`), danach „Zeit übernehmen“.
- `InitiativeRail.tsx` – links die Reihe (Probe): Zahl tippbar, „Würfeln“ für alle ohne Wert,
  „+ Dazu“ (Gefährte, Wesen, freie Figur; kommt in die nächste Runde), Truppe aufklappbar mit Köpfen.
- `TurnPanel.tsx` – Mitte: wer dran ist mit Werteblock und Würfeln (Angriff und Schaden mit
  `fairDie`, Ergebnis nur angezeigt und als Zahl in die Schaden-Leiste), oben die Hinweise
  (`FightHints.tsx`: Konzentration „KON SG 10 – Gehalten / Verloren“, Zugbeginn).
- `DamageDock.tsx` – unten: Zahl, Schadensart, Ziele (Klick in der Reihe, je Ziel ½ / ×2, Abwehr
  aus dem Werteblock gilt von selbst und steht am Ziel), Kritisch, „Schaden“, „Heilen“,
  „Temporäre TP“, „Zustand …“ (mit Dauer: bis Anfang/Ende des Zuges von …, nach N Runden, bis
  entfernt).
- `FightLog.tsx` – Fach rechts: Zeilen „R3 Veres trifft Duergar 4 – 12 Hieb“, zurückgenommene
  durchgestrichen.
- Befehle in `features/kampf/actions.ts` (`beginFight`, `applyDamageTo`, `healTo`, `nextFightTurn`,
  `undoFightStep`, `addCombatant`, `setCondition`, `takeFightTime`, `endFight`) – je ein
  `db.batch`, schreiben TP über `setFoeHp`/`setCreatureHp`/`character.hp` und einen `FightStep`.
- Tastenkürzel nur zusätzlich: Eingabe = Schaden, Umschalt+Eingabe = Heilen, Strg+Z = Zug zurück,
  „N“ außerhalb von Feldern = Nächster Zug, Escape hebt die Ziele auf.
- Eingaben, die Text halten (Zahl der Leiste, Notiz), melden sich über `useHoldDraft`.
- Schrift im Inhalt ≥ 15 px, Blutrot nur für TP-Balken unter einem Viertel und Gefahr.

## 4. Anschlüsse (K3)

- **Begegnung** (Bestiarium, Abend-Blatt, Geschichte): „Kampf beginnen“ → `beginFight`, Bühne
  wechselt auf „Kampf“.
- **Unterwegs**: am Halt mit `halt.foe` / `journey.halt.encounterId` „Kampf beginnen“; die Reise
  bleibt angehalten, bis der Kampf endet.
- **Hexkarte**: Ergebnis von `rollEncounters`/`searchHex` mit Begegnung – „Kampf beginnen“.
- **Dungeon**: „Runden“ im Dungeon beginnt einen Kampf mit `board: { kind: 'dungeon' }`; Figuren
  (`DungeonToken`, `token.dwellerId`) und Kämpfer werden über `combatant.tokenId` verbunden; der
  Zug des Kampfes bestimmt, wer im Dungeon zieht (`play.turn` folgt `fight.turn`); Trefferpunkte
  der Bewohner (`token.hp`) gehen in den Kampf. `startRounds`/`nextTurn` des Dungeons bleiben für
  Dungeons ohne Kampf.
- **Mitschrift** „/kampf 3 Duergar und 1 Basilisk“: `fightLine(text, creatures)` (rein) liest
  Anzahl + Name; vorhandenes Wesen über `creatureByName`, sonst ein Platzhalter-Wesen wie bei
  `addDwellerByName`; daraus eine Begegnung am Ort der Gruppe und der Kampf. Ohne Anzahl und Namen
  bleibt „/kampf“ das bisherige Festhalten.
- **Ende**: „Kampf beenden“ = vorhandenes `FightDialog` (`recordFight` mit `fightId`, Verluste,
  Beute); offene Zustände ohne Ende werden angeboten („Neil bleibt vergiftet – festhalten?“ über
  `recordEntry`), Konzentrationen enden nicht von selbst; „Zeit übernehmen (1 Minute)“ über
  `advanceAndReport` – nur auf Klick, wie `unsyncedMinutes` beim Dungeon.
- **Chronik**: nur die eine Zeile „Kampf“; das Logbuch liest man von dort (`FightLogDialog`).
- **Gefährten**: TP über `character.hp`; ohne Wert „TP hier führen“ (setzt `hp = hpMax`) oder
  ohne TP spielen. Körper: `ref.id` folgt `bodyPartner`, wer die Kontrolle hat. Konzentration über
  `concentrationOf`/`castSpell` (Zauber-Timer), Verlust beendet den Timer.
- **CLAUDE.md**: Abschnitt „Kampf“ (Sammlung, Funktionen, „TP nie doppelt“, Rückgängig über
  `FightStep.before`, Zeit nur auf Klick, nie entscheiden).

## 5. Aufteilung

**K1 – Rechnung und Daten (rein, getestet, mit Schema).** Schema `fights` + `fight.fightId`,
`DATA_VERSION` 53/`DATA_SHAPE`, Sammlungslisten und Bezeichnungen; `domain/fight.ts`,
`domain/fightTurn.ts`, `domain/damage.ts` mit Tests (Reihenfolge, Gleichstand, Hortaktion bei 20,
Nachzügler, Verzögern, Zustände Anfang/Ende/N Züge, legendär, Aufladen mit festem Würfel,
Resistenz/Verwundbarkeit/Immunität, ½/×2, temporäre TP, Konzentrations-SG 10/12/30, massiver
Schaden, Todesrettungswürfe 1/20, Truppe je Kopf, Rückgängig mit geänderten Werten);
`features/kampf/actions.ts` mit Tests gegen eine erfundene Welt.

**K2 – Oberfläche.** Reiter „Kampf“ auf der Bühne, Initiative-Reihe, wer dran ist mit Werteblock
und Würfeln, Hinweise, Schaden-Leiste, Logbuch-Fach rechts; `FightDialog` herausgelöst.

**K3 – Anschlüsse und CLAUDE.md.** Begegnung, Halt unterwegs, Hexkarte, Dungeon, „/kampf …“,
Ende mit Zuständen und Zeit, Chronik-Logbuch, Abschnitt in CLAUDE.md.

## Stand nach K1 (29. 11. 2026) – Abweichungen vom Plan oben

Gebaut: Sammlung `fights/` (`FightSchema`, `createFight`, `DATA_VERSION` 53), `fight.fightId` an der
Zeile der Chronik (auch `recordFight(…, { fightId })`), `domain/damage.ts`, `domain/fight.ts`,
`domain/fightTurn.ts`, `features/kampf/actions.ts`; `rollInits` des Dungeons würfelt über
`rollMissing`. Abweichend vom Entwurf oben:

- **Trefferpunkte im Kampf je Kopf**: statt `hp`/`hpMax` an der Zeile `combatant.own`
  (`{ [kopf]: { hp, max } }`, Kopf = `'self'` oder Kennung des Exemplars) – so gehen auch eine
  freie Figur, ein Gefährte ohne TP-Wert und eine Truppe aus Platzhalter-Wesen („TP frei“).
  Gelesen wird jeder Kopf über `headsOf` (`where`: `foe`, `character`, `own`, `none`).
- `ref.kind = 'free'` trägt keinen Namen (der Name steht an der Zeile). Neu an der Zeile: `tie`
  (Rang bei gleicher Initiative, nur nach Verzögern gesetzt) und `out` (von Hand aus dem Kampf).
- Ein Schritt (`FightStep`) hält `before = { fight: Kern, world }` und `after` (was er draußen
  schrieb); `undoPlan` vergleicht `worldNow` mit `after`.
- Abwehr ist ein Objekt (`Defense`: immun, resistent, verwundbar, Hinweis) – Resistenz und
  Verwundbarkeit zugleich gelten beide (½, dann ×2).
- Dauer „bis zum Ende des nächsten Zuges von X“: `endsAtNext` zählt den laufenden Zug nicht mit.
- Wer verzögert und in der Runde nicht mehr handelt, hat sie ausgelassen (Meldung
  `delayed-missed`); in der neuen Runde ist er wieder an seinem Platz.
- `takeFightTime` merkt die Minuten und gibt sie zurück; die Weltzeit stellt die Oberfläche über
  `advanceAndReport` vor (wie beim Dungeon). `fightView`, `turnBlock`, `fightHints`,
  `suggestedOutcome` stehen in `domain/fight.ts`.
- Platzhalter-Wesen (Risiko oben): im Kampf erlaubt, ohne EP, TP frei über „TP hier führen“
  (`holdHpHere`) – Bestätigung des Spielleiters steht noch aus.

## Stand nach K2 (29. 11. 2026) – Abweichungen vom Plan oben

Gebaut: Reiter „Kampf“ auf der Bühne (`STAGE_KEYS` + `'fight'`, `stagePlan().fight`, vorn solange
er läuft, Titel „Kampf · Runde 3“, vor Runde 1 nur „Kampf“; blutrot), Fach „Kampf“ rechts zuoberst
(nur solange einer läuft, von selbst offen – auch wenn vorher ein anderes Fach gewählt war;
`shownFold` fällt nach dem Ende auf `defaultFold` zurück). `features/kampf/`: `FightStage`,
`InitiativeRail`, `TurnPanel`, `FightHints`, `DamageDock` (mit Fenster „Zustand“), `FightLog`,
`model.ts` (alle Worte und Rechnungen der Oberfläche, getestet), `report.ts` (Meldungen an einer
Stelle). `FightDialog` steht jetzt in `bestiarium/FightDialog.tsx` (mit `fightId`, `onSaved`,
Platz für Zusatzangaben). Abweichend bzw. dazu:

- **Ein Eingang schon in K2**: „Kampf am Tisch“ auf der Seite der Begegnung (`beginFight`,
  Bühne auf „Kampf“, zum Spieltisch) – sonst wäre die Oberfläche nicht zu erreichen. Die übrigen
  Eingänge (Abend-Blatt, Geschichte, Halt unterwegs, Hexkarte, Dungeon, „/kampf …“) bleiben K3.
- **Kampf beenden**: das vorhandene Fenster mit Haken „Die Zeit des Kampfes übernehmen“
  (vorgewählt) und „Ohne Zeile beenden“; danach `endFight`, „Rückgängig“ nimmt Zeile und Ende
  zurück. Daneben im Kopf „Zeit übernehmen“, sobald eine Minute offen ist.
- **Ziele**: Klick auf Zeile oder Kopf einer Truppe; Truppe und einzelne Köpfe derselben Truppe
  schließen sich aus (`toggleTarget`). Zwei gleiche Wesen gewählt → „Zur Truppe fassen“;
  herauslösen je Kopf im Menü der Zeile.
- **Angriffe würfeln** (`rollAttackOf`): je stehendem Kopf Treffer und Schaden, ein Patzer zählt
  nicht zur Summe, „N in die Leiste“ setzt Zahl und Art – getroffen wird nie von selbst.
- **Todesrettungswurf**: im Hinweis „Würfeln“ (`fairDie`), am Zug ein Feld für den Wurf vom Tisch
  und „Stabil“.
- **Hinweise ohne Entscheidung** (legendär, Nachzügler, verwaiste Dauer) lassen sich nur für die
  Ansicht wegklicken (ihr Schlüssel trägt Runde und Zug) – kein `SUGGESTION`-Schlüssel nötig.
- „Auf der Karte“ steht nur mit `fight.board` (kommt mit K3).
- Tasten: N, Strg+Z, Escape außerhalb von Feldern (`fightKey`), Eingabe/Umschalt+Eingabe in der
  Zahl der Leiste; nicht, solange ein Fenster offen ist.

## Stand nach K3 (30. 11. 2026) – Abweichungen vom Plan oben

Gebaut: `domain/fightLinks.ts` (`fightLine`, `fightLineTitle`, `fightFromDungeon`,
`dungeonAfterFight`, `fightOnBoard`, `lingeringConditions`) mit Tests; in `kampf/actions.ts`
`followBoard`, `beginDungeonFight`, `fightFromLine`, `recordLingering`; `kampf/useStartFight.tsx`
(der eine Weg zum Kampf, Bausteine `StartFightButton`/`StartFightLink`/`StartFightIcon`),
`kampf/DungeonFight.tsx`, `kampf/FightLogDialog.tsx` (über `openFightLog` aus der Chronik).
Schema: `combatant.tokenId` (`DATA_VERSION` 55). Abschnitt „Kampf“ in `CLAUDE.md`.

- **Eingänge**: Seite der Begegnung (jetzt über `StartFightButton`), Abend-Blatt (bereitgelegte
  Begegnung und Szene), Blatt der Geschichte (Szene), Spieltisch (Abend-Block, Szenen einer
  Geschichte im Spiel, „Was hier passieren kann“), Halt unterwegs mit Begegnung, Fund auf der
  Hexkarte (sobald die Begegnung angelegt ist), Dungeon, „/kampf …“.
- **Unterwegs**: Der Halt bleibt stehen, bis der Spielleiter ihn wegnimmt – kein eigenes Sperren
  der Reise während des Kampfes (nie einschränken).
- **Hexkarte**: nur „Kampf beginnen“ am Fund; keine Figuren auf der Hexkarte (`board.kind = 'hex'`
  bleibt im Schema, wird nicht gesetzt).
- **Dungeon**: Der Kampf entsteht mit einer eigenen, leeren Begegnung „Kampf in …“; die Figuren
  sind freie Zeilen (Gegner mit den TP ihrer Figur) bzw. Gefährten. Während des Kampfes läuft die
  Uhr des Dungeons nicht mit (die Zeit hat der Kampf, übernommen nur auf Klick) – Lichter auf dem
  Brett brennen so lange nicht herunter. Wer im Kampf dran ist, zieht auf dem Brett; „Zug
  beenden“ (auch die Eingabetaste) ist der nächste Zug des Kampfes. Ein Ebenenwechsel zum Zug
  folgt nicht von selbst.
- **Ende**: Zustände ohne Ende stehen im Fenster „Kampf beenden“ als Kästchen (vorgewählt, je
  einer abwählbar), festgehalten als Eintrag „Zustand“; Rückgängig der Meldung nimmt sie mit.
- **Gefährten / Konzentration**: wie in K1 (`concentration.timerId`); kein weiterer Anschluss.

Nachbesserung K3 (30. 11.):

- „Zurück“ auf dem Brett nimmt während eines Kampfes nur Stellung, Sicht und Zeit zurück
  (`boardBackInFight`) – Trefferpunkte, Initiative, Runde und Zug bleiben die des Kampfes, sonst
  verschwände Schaden still vom Gefährten. Trefferpunkte und Initiative, die auf dem Brett von Hand
  geändert werden, gehen über den Kampf (`boardEditInFight`).
- Gefährten bei 0 Trefferpunkten kommen liegend in den Kampf (Todesrettungswürfe). Gegner nur,
  wenn sie im Kampf sind (bemerkt, oder gesehen und wach); die übrigen auf einen Klick dazu
  (`BoardFoesLeft`, `addBoardFoes`, ein Schritt im Logbuch, mit Figur).
- Vor der ersten Runde steht das Brett schon in Runden (niemand am Zug), damit dort nichts von
  selbst zieht; „Kampf beginnen“ steht auch auf dem Brett.
- Die leere Begegnung „Kampf in …“ wird beim nächsten Kampf im selben Dungeon wieder genommen.
- „/kampf …“: Ein neues Wesen heißt höchstens zwei Wörter, das letzte groß („Ein Wolf greift an“
  bleibt Festhalten). Ein Wesen „Wölfe“ aus einer früheren Zeile findet „1 Wolf“
  (`creatureIsPluralOf`).

## 6. Risiken und offene Fragen

- **Platzhalter-Wesen in Begegnungen**: Entscheidung vom 28. 11. – ein Platzhalter wird „nie in
  eine Begegnung gestellt“ (`encounterFromMeeting`, `stockActions`). „/kampf 3 Duergar“ braucht die
  Ausnahme: Am Tisch hat der Spielleiter den Kampf selbst ausgerufen. Vorschlag: im Kampf erlaubt,
  ohne EP, TP frei einzutippen. **Bitte bestätigen.**
- **Zwei Rundensysteme** (Dungeon und Kampf): Ohne saubere Kopplung zieht im Dungeon ein anderer
  als im Kampf. Darum Kopplung erst in K3 und nur in eine Richtung (Kampf führt).
- **Hexkarte**: Ein Feld ist meist sechs Meilen – Figuren darauf sind wenig sinnvoll; dort nur
  „Kampf hier“ am Feld, Figuren nur auf feinen Karten (100 m) oder im Dungeon.
- **Abgleich**: Das Dokument ändert sich bei jedem Klick; zwei Rechner im selben Kampf geben einen
  Widerspruch nur für diesen Eintrag (am Tisch nur das Zeichen). Größe begrenzt `pruneSteps`.
- **Rückgängig nach Änderungen anderswo** (TP im Bestiarium geändert): `undoStep` prüft die Werte
  von danach und lässt sonst alles stehen.
- **Begegnung während des Kampfes geändert** (Exemplar entfernt): Zeile „nicht mehr in der
  Begegnung“, neue Exemplare werden zum „Dazu“ angeboten.
- **Schadensarten als Text** im Werteblock: Englische oder freie Wörter werden nicht immer
  erkannt – dann gilt keine Abwehr, mit Hinweis am Ziel; nie raten.
- **Zustände der Gefährten** stehen heute in `character.conditions` und in der Chronik
  (`activeConditions`); im Kampf eigene `FightCondition` mit Dauer – beim Ende nur angeboten,
  nie still übertragen.
