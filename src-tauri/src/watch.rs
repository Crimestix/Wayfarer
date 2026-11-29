//! Überwachung des Kampagnenordners: meldet der Oberfläche, wenn sich JSON-Dateien ändern –
//! etwa weil ein anderes Programm dort schreibt. (Was der Abgleich holt, schreibt die Datenbank
//! selbst; `.abgleich/` übergeht die Überwachung, wie alles mit Punkt.)
//!
//! Die Meldungen werden entprellt: viele Änderungen kurz hintereinander ergeben eine Meldung
//! mit allen betroffenen Pfaden. Eigene Schreibvorgänge werden mitgemeldet; die Oberfläche
//! erkennt sie am unveränderten Inhalt.
//!
//! Daneben läuft ein leiser **Nachblick** (Cloud-Ordner, Schritt C5): Auf einem Cloud-Laufwerk
//! verpasst die Überwachung manchmal etwas, und Dateien kommen spät oder halb an. Etwa alle
//! 30 Sekunden und beim Zurückkehren ins Fenster (`FolderWatch::recheck`) vergleicht er Größe und
//! Änderungszeit aller Dateien der Ablage (wie die Überwachung: ohne Verstecktes, ohne `media/`)
//! mit dem letzten Stand und meldet Abweichungen über denselben Weg. Eine Datei, die noch kein
//! lesbares JSON ist (halb angekommen, leer, gesperrt), meldet er bei den nächsten Nachblicken
//! erneut – auch wenn Größe und Zeit gleich bleiben, wie bei Platzhaltern mancher Cloud-Laufwerke –,
//! höchstens `MAX_RETRIES`-mal; ändert sie sich danach, zählt es von vorn.
//!
//! Der Nachblick ist das Verlässliche, die Überwachung des Betriebssystems nur Zusatz: Lässt sich
//! der Ordner nicht überwachen (manche Cloud-Laufwerke können das nicht), läuft er allein und
//! öfter (`LOOK_ALONE`). Sein erster Stand ist der, den die Oberfläche beim Öffnen eingelesen hat
//! (`ReadSnapshot`, gemerkt von `store_read_all`): Was sich bis zum Start der Überwachung
//! geändert hat und was beim Einlesen nicht lesbar war, meldet schon der erste Blick. Dateien
//! liest er nur außerhalb seines Gedächtnisses, damit Meldungen der Überwachung nie warten.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};

use crate::store::{self, StoredFile};

/// So lange muss Ruhe herrschen, bevor gemeldet wird.
const QUIET: Duration = Duration::from_millis(300);
/// Spätestens nach dieser Zeit wird gemeldet, auch wenn laufend weitere Änderungen eintreffen.
const MAX_WAIT: Duration = Duration::from_secs(2);

/// So oft blickt der Nachblick von selbst nach.
const LOOK_EVERY: Duration = Duration::from_secs(30);
/// So oft, wenn er allein ist, weil sich der Ordner nicht überwachen lässt.
const LOOK_ALONE: Duration = Duration::from_secs(10);
/// So oft wird eine unlesbare Datei mit gleichbleibender Größe und Zeit erneut gemeldet
/// (bei 30 Sekunden gut zehn Minuten); danach erst wieder, wenn sie sich ändert.
const MAX_RETRIES: u32 = 20;

/// Die laufende Überwachung. Wird sie fallen gelassen, endet sie – mit ihr der Nachblick.
pub struct FolderWatch {
    /// Die Überwachung des Betriebssystems; fehlt, wenn sich der Ordner nicht überwachen lässt.
    _watcher: Option<RecommendedWatcher>,
    look: Sender<()>,
}

impl FolderWatch {
    /// Lässt den Nachblick sofort nachsehen (etwa beim Zurückkehren ins Fenster).
    pub fn recheck(&self) {
        let _ = self.look.send(());
    }
}

/// Hält die eine aktive Überwachung der App (ein neuer Aufruf ersetzt die bisherige) und den
/// Stand des letzten Einlesens, aus dem die nächste Überwachung ihren ersten Stand nimmt.
#[derive(Default)]
pub struct WatchState {
    active: Mutex<Option<(u64, FolderWatch)>>,
    read: Mutex<Option<ReadSnapshot>>,
    next_id: AtomicU64,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl WatchState {
    /// Merkt sich, was beim Einlesen eines Ordners zu sehen war.
    pub fn remember_read(&self, snapshot: ReadSnapshot) {
        *locked(&self.read) = Some(snapshot);
    }

    /// Nimmt den gemerkten Stand, wenn er zu diesem Ordner gehört.
    pub fn take_read(&self, root: &str) -> Option<ReadSnapshot> {
        let mut read = locked(&self.read);
        if read.as_ref().is_some_and(|snapshot| snapshot.root == root) {
            read.take()
        } else {
            None
        }
    }

    /// Ersetzt die bisherige Überwachung; gibt die Kennung der neuen zurück.
    pub fn replace(&self, watch: FolderWatch) -> u64 {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        *locked(&self.active) = Some((id, watch));
        id
    }

    /// Beendet die Überwachung mit dieser Kennung – eine neuere, die sie ersetzt hat, bleibt.
    pub fn stop(&self, id: u64) {
        let mut active = locked(&self.active);
        if active.as_ref().is_some_and(|(current, _)| *current == id) {
            *active = None;
        }
    }

    /// Lässt die laufende Überwachung sofort nachsehen.
    pub fn recheck(&self) {
        if let Some((_, watch)) = locked(&self.active).as_ref() {
            watch.recheck();
        }
    }

    #[cfg(test)]
    fn is_watching(&self) -> bool {
        locked(&self.active).is_some()
    }
}

/// Was sich seit der letzten Meldung angesammelt hat.
#[derive(Default)]
struct Batch {
    files: BTreeSet<String>,
    /// Ordner, die neu aufgetaucht sind; ihr Inhalt wird erst beim Melden aufgelistet.
    folders: BTreeSet<String>,
    /// Das Betriebssystem hat Ereignisse verworfen: alles als geändert melden.
    everything: bool,
}

impl Batch {
    fn add(&mut self, root: &Path, event: &Event) {
        if matches!(event.kind, EventKind::Access(_)) {
            return;
        }
        if event.need_rescan() {
            self.everything = true;
            return;
        }
        for path in &event.paths {
            if let Some(rel) = store::to_rel_path(root, path) {
                self.files.insert(rel);
            } else if let Some(folder) = folder_rel_path(root, path) {
                self.folders.insert(folder);
            }
        }
    }

    fn into_paths(mut self, root: &Path) -> Vec<String> {
        if self.everything || !self.folders.is_empty() {
            if let Ok(all) = store::list(root) {
                let everything = self.everything;
                let folders = std::mem::take(&mut self.folders);
                self.files.extend(
                    all.into_iter()
                        .filter(|p| everything || folders.iter().any(|f| p.starts_with(&format!("{f}/")))),
                );
            }
        }
        self.files.into_iter().collect()
    }
}

/// Relativer Pfad eines sichtbaren Unterordners der Ablage (ohne Endung, „/“ als Trenner).
fn folder_rel_path(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let parts: Vec<&str> = rel
        .components()
        .map(|c| c.as_os_str().to_str())
        .collect::<Option<_>>()?;
    if parts.is_empty() || parts.len() >= store::MAX_DEPTH {
        return None;
    }
    // Als Ordner gilt, was keine Endung trägt und nicht versteckt ist; geprüft wird beim Melden.
    if parts.iter().any(|p| p.starts_with('.') || p.contains('.')) {
        return None;
    }
    Some(parts.join("/"))
}

/// Größe und Änderungszeit einer Datei beim letzten Blick.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Seen {
    size: u64,
    modified: Option<SystemTime>,
}

/// Größe und Zeit aller Dateien der Ablage; `None`, wenn der Ordner gerade nicht lesbar ist.
fn survey(root: &Path) -> Option<BTreeMap<String, Seen>> {
    let paths = store::list(root).ok()?;
    Some(
        paths
            .into_iter()
            .filter(|path| !path.starts_with("media/"))
            .filter_map(|path| {
                let seen = seen_at(&root.join(&path))?;
                Some((path, seen))
            })
            .collect(),
    )
}

fn seen_at(full: &Path) -> Option<Seen> {
    let meta = fs::metadata(full).ok()?;
    meta.is_file().then(|| Seen {
        size: meta.len(),
        modified: meta.modified().ok(),
    })
}

/// Ob ein gelesener Text vollständiges JSON ist.
fn readable_json(text: &str) -> bool {
    !text.is_empty() && serde_json::from_str::<serde::de::IgnoredAny>(text).is_ok()
}

/// Ob die Datei vollständig angekommen aussieht: lesbar, UTF-8 und gültiges JSON. Eine zu große
/// Datei bleibt so und zählt als angekommen; eine verschwundene ebenso.
fn settled(full: &Path) -> bool {
    let Some(seen) = seen_at(full) else {
        return true;
    };
    if seen.size > store::MAX_FILE_BYTES {
        return true;
    }
    if seen.size == 0 {
        return false;
    }
    let Ok(bytes) = fs::read(full) else {
        return false;
    };
    store::decode(bytes).ok().is_some_and(|text| readable_json(&text))
}

/// Größe und Zeit der Dateien, kurz bevor `store_read_all` sie einliest.
pub struct Survey(BTreeMap<String, Seen>);

impl Survey {
    pub fn of(root: &str) -> Option<Survey> {
        let root = store::check_root(root).ok()?;
        survey(&root).map(Survey)
    }
}

/// Was die Oberfläche beim Einlesen gesehen hat: Größe und Zeit von vorher, dazu welche Dateien
/// dabei kein lesbares JSON waren. Daraus nimmt der Nachblick seinen ersten Stand.
pub struct ReadSnapshot {
    root: String,
    files: BTreeMap<String, Seen>,
    unsettled: BTreeSet<String>,
}

impl ReadSnapshot {
    pub fn new(root: &str, before: Survey, read: &[StoredFile]) -> ReadSnapshot {
        let files = before.0;
        let unsettled = read
            .iter()
            .filter(|file| {
                // Zu groß bleibt zu groß – das meldet die Oberfläche schon selbst.
                files.get(&file.path).is_some_and(|seen| seen.size <= store::MAX_FILE_BYTES)
                    && (file.problem.is_some() || !readable_json(&file.content))
            })
            .map(|file| file.path.clone())
            .collect();
        ReadSnapshot {
            root: root.to_string(),
            files,
            unsettled,
        }
    }
}

/// Was ein Blick auf eine einzelne Datei ergab – gelesen, ohne das Gedächtnis zu sperren.
struct Inspected {
    path: String,
    seen: Option<Seen>,
    settled: bool,
}

fn inspect(root: &Path, paths: &[String]) -> Vec<Inspected> {
    paths
        .iter()
        .filter(|path| !path.starts_with("media/"))
        .map(|path| {
            let full = root.join(path);
            Inspected {
                path: path.clone(),
                seen: seen_at(&full),
                settled: settled(&full),
            }
        })
        .collect()
}

/// Was ein Nachblick melden will: Geändertes und Unlesbares, das noch einmal drankommt.
struct Pending {
    changed: BTreeSet<String>,
    retry: Vec<String>,
}

impl Pending {
    fn paths(&self) -> Vec<String> {
        let mut all = self.changed.clone();
        all.extend(self.retry.iter().cloned());
        all.into_iter().collect()
    }
}

/// Was Überwachung und Nachblick zuletzt gesehen haben – gemeinsam, damit eine Änderung, die die
/// Überwachung schon gemeldet hat, der Nachblick nicht noch einmal meldet.
#[derive(Default)]
struct Ledger {
    files: BTreeMap<String, Seen>,
    /// Dateien, die beim letzten Blick kein lesbares JSON waren, mit der Zahl der Wiederholungen.
    unsettled: BTreeMap<String, u32>,
}

impl Ledger {
    /// Erster Stand aus dem Einlesen: Was seither anders ist oder damals unlesbar war, meldet
    /// der erste Blick.
    fn from_read(snapshot: ReadSnapshot) -> Ledger {
        Ledger {
            files: snapshot.files,
            unsettled: snapshot.unsettled.into_iter().map(|path| (path, 0)).collect(),
        }
    }

    /// Erster Stand ohne Einlesen davor: Unlesbares wird beim nächsten Blick erneut gemeldet.
    fn baseline(&mut self, root: &Path) {
        let Some(files) = survey(root) else { return };
        self.unsettled = files
            .keys()
            .filter(|path| !settled(&root.join(path)))
            .map(|path| (path.clone(), 0))
            .collect();
        self.files = files;
    }

    /// Die Überwachung hat diese Pfade gemeldet: ihren neuen Stand merken (für Tests in einem Zug).
    #[cfg(test)]
    fn note(&mut self, root: &Path, paths: &[String]) {
        self.noted(inspect(root, paths));
    }

    fn noted(&mut self, found: Vec<Inspected>) {
        for file in found {
            match file.seen {
                Some(seen) => {
                    self.files.insert(file.path.clone(), seen);
                }
                None => {
                    self.files.remove(&file.path);
                }
            }
            self.settle_one(&file, true);
        }
    }

    /// Vergleicht einen neuen Überblick mit dem letzten Stand und übernimmt ihn.
    fn diff(&mut self, now: BTreeMap<String, Seen>) -> Pending {
        let mut changed = BTreeSet::new();
        for (path, seen) in &now {
            if self.files.get(path) != Some(seen) {
                changed.insert(path.clone());
            }
        }
        for path in self.files.keys() {
            if !now.contains_key(path) {
                changed.insert(path.clone());
            }
        }
        let retry = self
            .unsettled
            .iter()
            .filter(|(path, tries)| **tries < MAX_RETRIES && !changed.contains(*path))
            .map(|(path, _)| path.clone())
            .collect();
        self.files = now;
        Pending { changed, retry }
    }

    /// Nach dem Blick auf die Dateien: merken, was noch nicht lesbar ist.
    fn settle(&mut self, pending: &Pending, found: Vec<Inspected>) {
        for file in found {
            let changed = pending.changed.contains(&file.path);
            self.settle_one(&file, changed);
        }
    }

    fn settle_one(&mut self, file: &Inspected, changed: bool) {
        if file.seen.is_none() || file.settled {
            self.unsettled.remove(&file.path);
            return;
        }
        let tries = self.unsettled.entry(file.path.clone()).or_insert(0);
        *tries = if changed { 0 } else { *tries + 1 };
    }

    /// Ein Nachblick in einem Zug (für Tests): Geändertes, dazu Unlesbares noch einmal.
    #[cfg(test)]
    fn look(&mut self, root: &Path) -> Vec<String> {
        let Some(now) = survey(root) else {
            return Vec::new();
        };
        let pending = self.diff(now);
        let paths = pending.paths();
        let found = inspect(root, &paths);
        self.settle(&pending, found);
        paths
    }
}

/// Ein Nachblick neben der Überwachung: Dateien werden nur ohne Sperre angesehen, damit die
/// Meldungen der Überwachung nie auf das Lesen warten.
fn look_shared(root: &Path, ledger: &Mutex<Ledger>) -> Option<Vec<String>> {
    let now = survey(root)?;
    let pending = ledger.lock().ok()?.diff(now);
    let paths = pending.paths();
    if paths.is_empty() {
        return Some(paths);
    }
    let found = inspect(root, &paths);
    ledger.lock().ok()?.settle(&pending, found);
    Some(paths)
}

type OnChange = Arc<dyn Fn(Vec<String>) + Send + Sync>;

/// Startet den Nachblick: gleich ein erster Blick, dann alle `every` und auf jeden Wink über den
/// Sender. Endet, sobald der Sender fallen gelassen wird.
fn start_lookout(
    root: PathBuf,
    ledger: Arc<Mutex<Ledger>>,
    every: Duration,
    on_change: OnChange,
) -> Result<Sender<()>, String> {
    let (look, wake) = mpsc::channel::<()>();
    std::thread::Builder::new()
        .name("wayfarer-nachblick".into())
        .spawn(move || {
            let mut first = true;
            loop {
                if !first {
                    match wake.recv_timeout(every) {
                        Ok(()) | Err(RecvTimeoutError::Timeout) => {}
                        Err(RecvTimeoutError::Disconnected) => break,
                    }
                }
                first = false;
                // Mehrere Winke kurz hintereinander (Fenster mehrmals betreten) ergeben einen Blick.
                while wake.try_recv().is_ok() {}
                if ledger.is_poisoned() {
                    break;
                }
                if let Some(paths) = look_shared(&root, &ledger) {
                    if !paths.is_empty() {
                        on_change(paths);
                    }
                }
            }
        })
        .map_err(|err| format!("Der Nachblick im Kampagnenordner ließ sich nicht starten: {err}"))?;
    Ok(look)
}

type EventSender = Sender<notify::Result<Event>>;

/// Die Überwachung des Betriebssystems.
fn os_watch(root: &Path, tx: EventSender) -> Result<RecommendedWatcher, String> {
    let failed = |err: notify::Error| format!("Der Kampagnenordner lässt sich nicht überwachen: {err}");
    let mut watcher = notify::recommended_watcher(move |result| {
        let _ = tx.send(result);
    })
    .map_err(failed)?;
    watcher.watch(root, RecursiveMode::Recursive).map_err(failed)?;
    Ok(watcher)
}

/// Startet die Überwachung von `root` und ruft `on_change` mit den relativen Pfaden auf. `read`
/// ist der Stand beim Einlesen (`WatchState::take_read`); fehlt er, entsteht ein eigener.
pub fn start(
    root: &str,
    read: Option<ReadSnapshot>,
    on_change: impl Fn(Vec<String>) + Send + Sync + 'static,
) -> Result<FolderWatch, String> {
    start_with(root, read, LOOK_EVERY, LOOK_ALONE, os_watch, on_change)
}

fn start_with(
    root: &str,
    read: Option<ReadSnapshot>,
    every: Duration,
    alone: Duration,
    make_watcher: fn(&Path, EventSender) -> Result<RecommendedWatcher, String>,
    on_change: impl Fn(Vec<String>) + Send + Sync + 'static,
) -> Result<FolderWatch, String> {
    let root: PathBuf = store::check_root(root)?;
    let on_change: OnChange = Arc::new(on_change);
    // Der erste Stand steht, bevor irgendetwas meldet – ohne Lücke und ohne Wettlauf.
    let ledger = match read {
        Some(snapshot) => Ledger::from_read(snapshot),
        None => {
            let mut ledger = Ledger::default();
            ledger.baseline(&root);
            ledger
        }
    };
    let ledger = Arc::new(Mutex::new(ledger));
    let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
    // Lässt sich der Ordner nicht überwachen, schaut der Nachblick allein und öfter nach.
    let watcher = match make_watcher(&root, tx) {
        Ok(watcher) => Some(watcher),
        Err(err) => {
            eprintln!("{err} – es bleibt beim Nachblick.");
            None
        }
    };
    let every = if watcher.is_some() { every } else { alone };
    let look = start_lookout(root.clone(), ledger.clone(), every, on_change.clone())?;
    if watcher.is_some() {
        spawn_events(root, rx, ledger, on_change)?;
    }
    Ok(FolderWatch {
        _watcher: watcher,
        look,
    })
}

/// Entprellt die Ereignisse der Überwachung und meldet sie.
fn spawn_events(
    root: PathBuf,
    rx: mpsc::Receiver<notify::Result<Event>>,
    ledger: Arc<Mutex<Ledger>>,
    on_change: OnChange,
) -> Result<(), String> {
    std::thread::Builder::new()
        .name("wayfarer-ordnerwache".into())
        .spawn(move || {
            // Endet, sobald die Überwachung fallen gelassen wird (der Sender verschwindet).
            while let Ok(first) = rx.recv() {
                let mut batch = Batch::default();
                if let Ok(event) = first {
                    batch.add(&root, &event);
                }
                let started = Instant::now();
                let mut open = true;
                while started.elapsed() < MAX_WAIT {
                    match rx.recv_timeout(QUIET) {
                        Ok(Ok(event)) => batch.add(&root, &event),
                        Ok(Err(_)) => {}
                        Err(RecvTimeoutError::Timeout) => break,
                        Err(RecvTimeoutError::Disconnected) => {
                            open = false;
                            break;
                        }
                    }
                }
                let paths = batch.into_paths(&root);
                if !paths.is_empty() {
                    // Erst melden, dann ansehen: Die Meldung wartet nie auf das Lesen der Dateien.
                    on_change(paths.clone());
                    let found = inspect(&root, &paths);
                    if let Ok(mut ledger) = ledger.lock() {
                        ledger.noted(found);
                    }
                }
                if !open {
                    break;
                }
            }
        })
        .map_err(|err| format!("Die Überwachung des Kampagnenordners ließ sich nicht starten: {err}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::mpsc::{channel, Receiver};
    use tempfile::TempDir;

    fn watch(dir: &TempDir) -> (FolderWatch, Receiver<Vec<String>>) {
        let (tx, rx) = channel();
        let watch = start(dir.path().to_str().unwrap(), None, move |paths| {
            let _ = tx.send(paths);
        })
        .unwrap();
        // Dem Betriebssystem einen Moment geben, die Überwachung einzurichten.
        std::thread::sleep(Duration::from_millis(150));
        (watch, rx)
    }

    /// Sammelt Meldungen, bis alle erwarteten Pfade gemeldet wurden.
    fn gather(rx: &Receiver<Vec<String>>, expected: &[&str]) -> BTreeSet<String> {
        let mut seen = BTreeSet::new();
        let deadline = Instant::now() + Duration::from_secs(10);
        while !expected.iter().all(|p| seen.contains(*p)) {
            let left = deadline.saturating_duration_since(Instant::now());
            match rx.recv_timeout(left) {
                Ok(paths) => seen.extend(paths),
                Err(_) => panic!("Erwartet {expected:?}, gemeldet nur {seen:?}"),
            }
        }
        seen
    }

    #[test]
    fn reports_changed_json_files_with_relative_paths() {
        let dir = TempDir::new().unwrap();
        fs::create_dir(dir.path().join("entities")).unwrap();
        let (_watch, rx) = watch(&dir);
        let root = dir.path().to_str().unwrap();

        store::write(root, "entities/abc.json", "{}").unwrap();
        store::write(root, "state.json", "{}").unwrap();
        fs::write(dir.path().join("notiz.txt"), "fremd").unwrap();
        let seen = gather(&rx, &["entities/abc.json", "state.json"]);
        assert_eq!(
            seen.into_iter().collect::<Vec<_>>(),
            vec!["entities/abc.json", "state.json"]
        );

        store::remove(root, "entities/abc.json").unwrap();
        let seen = gather(&rx, &["entities/abc.json"]);
        assert!(seen
            .iter()
            .all(|p| p.ends_with(".json") && !p.contains('\\') && !p.contains(".wayfarer-")));
    }

    #[test]
    fn many_quick_changes_become_few_messages() {
        let dir = TempDir::new().unwrap();
        fs::create_dir(dir.path().join("chronicle")).unwrap();
        let (_watch, rx) = watch(&dir);
        let root = dir.path().to_str().unwrap();
        for i in 0..40 {
            store::write(root, &format!("chronicle/e{i}.json"), "{}").unwrap();
        }
        let mut messages = 0;
        let mut seen = BTreeSet::new();
        while seen.len() < 40 {
            let paths = rx
                .recv_timeout(Duration::from_secs(10))
                .expect("Meldung erwartet");
            messages += 1;
            seen.extend(paths);
        }
        // Jede Änderung löst mehrere Ereignisse aus; ohne Entprellen wären es weit über 40 Meldungen.
        assert!(messages <= 10, "{messages} Meldungen für 40 schnelle Änderungen");
    }

    #[test]
    fn reports_files_of_a_folder_that_appears_at_once() {
        let dir = TempDir::new().unwrap();
        let (_watch, rx) = watch(&dir);
        // So legen manche Programme Dateien ab: Ordner und Dateien erscheinen in einem Zug.
        let staging = TempDir::new().unwrap();
        fs::create_dir(staging.path().join("entities")).unwrap();
        fs::write(staging.path().join("entities/a.json"), "{}").unwrap();
        fs::write(staging.path().join("entities/b.json"), "{}").unwrap();
        fs::rename(staging.path().join("entities"), dir.path().join("entities")).unwrap();
        gather(&rx, &["entities/a.json", "entities/b.json"]);
    }

    #[test]
    fn stops_when_dropped() {
        let dir = TempDir::new().unwrap();
        let (watch, rx) = watch(&dir);
        drop(watch);
        std::thread::sleep(Duration::from_millis(100));
        fs::write(dir.path().join("state.json"), "{}").unwrap();
        // Der Sender verschwindet mit dem Wächter-Thread: kein Ereignis, Kanal geschlossen.
        assert!(rx.recv_timeout(Duration::from_secs(2)).is_err());
    }

    // ── Nachblick ────────────────────────────────────────────────────────────

    fn set_time(full: &Path, time: SystemTime) {
        fs::OpenOptions::new()
            .write(true)
            .open(full)
            .unwrap()
            .set_modified(time)
            .unwrap();
    }

    #[test]
    fn look_reports_what_changed_since_the_last_look() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("entities")).unwrap();
        fs::create_dir_all(root.join("media")).unwrap();
        fs::create_dir_all(root.join(".abgleich")).unwrap();
        fs::write(root.join("state.json"), "{}").unwrap();
        fs::write(root.join("entities/a.json"), "{}").unwrap();
        fs::write(root.join("entities/b.json"), "{}").unwrap();
        let mut ledger = Ledger::default();
        ledger.baseline(root);
        assert!(ledger.look(root).is_empty(), "Ohne Änderung meldet der Nachblick nichts");

        let past = SystemTime::now() - Duration::from_secs(3600);
        // Gleiche Größe, andere Zeit; andere Größe; neu; entfernt; Verstecktes und Bilder nie.
        fs::write(root.join("state.json"), "[]").unwrap();
        set_time(&root.join("state.json"), past);
        fs::write(root.join("entities/a.json"), "{\"x\":1}").unwrap();
        fs::write(root.join("entities/c.json"), "{}").unwrap();
        fs::remove_file(root.join("entities/b.json")).unwrap();
        fs::write(root.join(".abgleich/stand.json"), "{}").unwrap();
        fs::write(root.join("media/liste.json"), "{}").unwrap();
        assert_eq!(
            ledger.look(root),
            vec!["entities/a.json", "entities/b.json", "entities/c.json", "state.json"]
        );
        assert!(ledger.look(root).is_empty(), "Gemeldetes zählt als gesehen");
    }

    #[test]
    fn half_arrived_files_are_reported_again_until_readable() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        let full = root.join("state.json");
        // Ein Platzhalter mit richtiger Größe und Zeit, aber noch ohne Inhalt.
        fs::write(&full, "\0\0\0\0\0\0\0\0\0\0\0").unwrap();
        let time = SystemTime::now() - Duration::from_secs(60);
        set_time(&full, time);
        let mut ledger = Ledger::default();
        ledger.baseline(root);
        assert_eq!(ledger.look(root), vec!["state.json"]);
        assert_eq!(ledger.look(root), vec!["state.json"]);

        // Der Inhalt kommt an, Größe und Zeit bleiben gleich: noch einmal gemeldet, dann Ruhe.
        fs::write(&full, "{\"now\":123}").unwrap();
        assert_eq!(fs::metadata(&full).unwrap().len(), 11);
        set_time(&full, time);
        assert_eq!(ledger.look(root), vec!["state.json"]);
        assert!(ledger.look(root).is_empty());
    }

    #[test]
    fn unreadable_files_are_retried_only_for_a_while() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        fs::write(root.join("state.json"), "{\"halb\":").unwrap();
        let mut ledger = Ledger::default();
        ledger.baseline(root);
        let mut reports = 0;
        for _ in 0..(MAX_RETRIES + 5) {
            if !ledger.look(root).is_empty() {
                reports += 1;
            }
        }
        assert_eq!(reports, MAX_RETRIES);
        // Ändert sie sich, zählt es von vorn.
        fs::write(root.join("state.json"), "{\"halb\":1").unwrap();
        assert_eq!(ledger.look(root), vec!["state.json"]);
        assert_eq!(ledger.look(root), vec!["state.json"]);
    }

    #[test]
    fn what_the_watch_reported_is_not_reported_again() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        fs::write(root.join("state.json"), "{}").unwrap();
        let mut ledger = Ledger::default();
        ledger.baseline(root);
        fs::write(root.join("state.json"), "{\"a\":1}").unwrap();
        fs::write(root.join("campaign.json"), "{\"b\":").unwrap();
        ledger.note(root, &["state.json".into(), "campaign.json".into()]);
        // Nur die halbe Datei kommt noch einmal.
        assert_eq!(ledger.look(root), vec!["campaign.json"]);
    }

    fn baselined(root: &Path) -> Arc<Mutex<Ledger>> {
        let mut ledger = Ledger::default();
        ledger.baseline(root);
        Arc::new(Mutex::new(ledger))
    }

    #[test]
    fn lookout_reports_on_a_wink_and_by_itself() {
        let dir = TempDir::new().unwrap();
        let root = dir.path().to_path_buf();
        fs::write(root.join("state.json"), "{}").unwrap();
        let (tx, rx) = channel();
        let on_change: OnChange = Arc::new(move |paths| {
            let _ = tx.send(paths);
        });
        // Ohne Überwachung des Betriebssystems: nur der Nachblick kann melden. Der Stand steht
        // schon, bevor er beginnt – kein Warten auf den Faden nötig.
        let wink = start_lookout(root.clone(), baselined(&root), Duration::from_secs(3600), on_change).unwrap();
        fs::write(root.join("state.json"), "{\"a\":1}").unwrap();
        wink.send(()).unwrap();
        assert_eq!(rx.recv_timeout(Duration::from_secs(10)).unwrap(), vec!["state.json"]);
        assert!(rx.recv_timeout(Duration::from_millis(300)).is_err(), "nur einmal gemeldet");
        drop(wink);

        let dir = TempDir::new().unwrap();
        let root = dir.path().to_path_buf();
        let (tx, rx) = channel();
        let _wink = start_lookout(root.clone(), baselined(&root), Duration::from_millis(100), Arc::new(move |paths| {
            let _ = tx.send(paths);
        }))
        .unwrap();
        fs::write(root.join("state.json"), "{}").unwrap();
        assert_eq!(rx.recv_timeout(Duration::from_secs(10)).unwrap(), vec!["state.json"]);
    }

    fn cannot_watch(_: &Path, _: EventSender) -> Result<RecommendedWatcher, String> {
        Err("Dieses Laufwerk lässt sich nicht überwachen.".into())
    }

    #[test]
    fn lookout_runs_alone_when_the_folder_cannot_be_watched() {
        let dir = TempDir::new().unwrap();
        let (tx, rx) = channel();
        let hour = Duration::from_secs(3600);
        // Lässt sich der Ordner nicht überwachen, startet der Nachblick trotzdem – öfter.
        let _watch = start_with(dir.path().to_str().unwrap(), None, hour, Duration::from_millis(100), cannot_watch, move |paths| {
            let _ = tx.send(paths);
        })
        .unwrap();
        fs::write(dir.path().join("state.json"), "{}").unwrap();
        gather(&rx, &["state.json"]);

        // Ein Wink geht auch ohne Überwachung.
        let (tx, rx) = channel();
        let watch = start_with(dir.path().to_str().unwrap(), None, hour, hour, cannot_watch, move |paths| {
            let _ = tx.send(paths);
        })
        .unwrap();
        fs::write(dir.path().join("campaign.json"), "{}").unwrap();
        watch.recheck();
        gather(&rx, &["campaign.json"]);
    }

    #[test]
    fn first_look_starts_from_what_was_read() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        let text = root.to_str().unwrap();
        fs::create_dir_all(root.join("entities")).unwrap();
        fs::write(root.join("state.json"), "{}").unwrap();
        fs::write(root.join("campaign.json"), "{}").unwrap();
        // Beim Einlesen noch halb angekommen.
        let half = root.join("entities/a.json");
        fs::write(&half, "{\"a\":12").unwrap();
        let time = SystemTime::now() - Duration::from_secs(60);
        set_time(&half, time);

        let before = Survey::of(text).unwrap();
        let read = store::read_all(text).unwrap();
        let snapshot = ReadSnapshot::new(text, before, &read);

        // Bevor die Überwachung beginnt: die halbe Datei wird fertig (gleiche Größe, gleiche
        // Zeit), eine andere ändert sich.
        fs::write(&half, "{\"a\":1}").unwrap();
        set_time(&half, time);
        fs::write(root.join("state.json"), "{\"now\":5}").unwrap();

        let state = WatchState::default();
        state.remember_read(snapshot);
        assert!(state.take_read("woanders").is_none(), "nur für denselben Ordner");
        let mut ledger = Ledger::from_read(state.take_read(text).unwrap());
        assert!(state.take_read(text).is_none(), "nur einmal");
        assert_eq!(ledger.look(root), vec!["entities/a.json", "state.json"]);
        assert!(ledger.look(root).is_empty());
    }

    #[test]
    fn stopping_ends_only_the_watch_it_started() {
        let dir = TempDir::new().unwrap();
        let root = dir.path().to_str().unwrap();
        let hour = Duration::from_secs(3600);
        let started = || start_with(root, None, hour, hour, cannot_watch, |_| {}).unwrap();
        let state = WatchState::default();
        let first = state.replace(started());
        let second = state.replace(started());
        // Die alte Oberfläche meldet sich ab, nachdem die neue schon überwacht: Die neue bleibt.
        state.stop(first);
        assert!(state.is_watching());
        state.stop(second);
        assert!(!state.is_watching());
        state.recheck();
    }

    #[test]
    fn recheck_reports_through_the_same_way_as_the_watch() {
        let dir = TempDir::new().unwrap();
        let (tx, rx) = channel();
        let hour = Duration::from_secs(3600);
        let watch = start_with(dir.path().to_str().unwrap(), None, hour, hour, os_watch, move |paths| {
            let _ = tx.send(paths);
        })
        .unwrap();
        std::thread::sleep(Duration::from_millis(150));
        fs::write(dir.path().join("state.json"), "{\"halb\":").unwrap();
        gather(&rx, &["state.json"]);
        // Die Überwachung hat die halbe Datei gemeldet; der nächste Blick meldet sie erneut.
        std::thread::sleep(Duration::from_millis(500));
        while rx.try_recv().is_ok() {}
        watch.recheck();
        gather(&rx, &["state.json"]);
    }

    #[test]
    fn refuses_missing_folders() {
        let dir = TempDir::new().unwrap();
        let missing = dir.path().join("fehlt");
        assert!(start(missing.to_str().unwrap(), None, |_| {}).is_err());
    }
}
