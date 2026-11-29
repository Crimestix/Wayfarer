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

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};

use crate::store;

/// So lange muss Ruhe herrschen, bevor gemeldet wird.
const QUIET: Duration = Duration::from_millis(300);
/// Spätestens nach dieser Zeit wird gemeldet, auch wenn laufend weitere Änderungen eintreffen.
const MAX_WAIT: Duration = Duration::from_secs(2);

/// So oft blickt der Nachblick von selbst nach.
const LOOK_EVERY: Duration = Duration::from_secs(30);
/// So oft wird eine unlesbare Datei mit gleichbleibender Größe und Zeit erneut gemeldet
/// (bei 30 Sekunden gut zehn Minuten); danach erst wieder, wenn sie sich ändert.
const MAX_RETRIES: u32 = 20;

/// Die laufende Überwachung. Wird sie fallen gelassen, endet sie – mit ihr der Nachblick.
pub struct FolderWatch {
    _watcher: RecommendedWatcher,
    look: Sender<()>,
}

impl FolderWatch {
    /// Lässt den Nachblick sofort nachsehen (etwa beim Zurückkehren ins Fenster).
    pub fn recheck(&self) {
        let _ = self.look.send(());
    }
}

/// Hält die eine aktive Überwachung der App; ein neuer Aufruf ersetzt die bisherige.
#[derive(Default)]
pub struct WatchState(pub Mutex<Option<FolderWatch>>);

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

/// Was Überwachung und Nachblick zuletzt gesehen haben – gemeinsam, damit eine Änderung, die die
/// Überwachung schon gemeldet hat, der Nachblick nicht noch einmal meldet.
#[derive(Default)]
struct Ledger {
    files: BTreeMap<String, Seen>,
    /// Dateien, die beim letzten Blick kein lesbares JSON waren, mit der Zahl der Wiederholungen.
    unsettled: BTreeMap<String, u32>,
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
    store::decode(bytes)
        .ok()
        .is_some_and(|text| serde_json::from_str::<serde::de::IgnoredAny>(&text).is_ok())
}

impl Ledger {
    /// Erster Stand beim Beginn der Überwachung: Unlesbares wird beim nächsten Blick erneut gemeldet.
    fn baseline(&mut self, root: &Path) {
        let Some(files) = survey(root) else { return };
        self.unsettled = files
            .keys()
            .filter(|path| !settled(&root.join(path)))
            .map(|path| (path.clone(), 0))
            .collect();
        self.files = files;
    }

    /// Die Überwachung hat diese Pfade gemeldet: ihren neuen Stand merken.
    fn note(&mut self, root: &Path, paths: &[String]) {
        for path in paths {
            if path.starts_with("media/") {
                continue;
            }
            match seen_at(&root.join(path)) {
                Some(seen) => {
                    self.files.insert(path.clone(), seen);
                }
                None => {
                    self.files.remove(path);
                }
            }
            self.check(root, path, true);
        }
    }

    /// Ein Nachblick: was sich seit dem letzten Stand geändert hat, dazu Unlesbares noch einmal.
    fn look(&mut self, root: &Path) -> Vec<String> {
        let Some(now) = survey(root) else {
            return Vec::new();
        };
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
        let retry: Vec<String> = self
            .unsettled
            .iter()
            .filter(|(path, tries)| **tries < MAX_RETRIES && !changed.contains(*path))
            .map(|(path, _)| path.clone())
            .collect();
        self.files = now;
        for path in &changed {
            self.check(root, path, true);
        }
        for path in &retry {
            self.check(root, path, false);
        }
        changed.extend(retry);
        changed.into_iter().collect()
    }

    fn check(&mut self, root: &Path, path: &str, changed: bool) {
        if !self.files.contains_key(path) || settled(&root.join(path)) {
            self.unsettled.remove(path);
            return;
        }
        let tries = self.unsettled.entry(path.to_string()).or_insert(0);
        *tries = if changed { 0 } else { *tries + 1 };
    }
}

type OnChange = Arc<dyn Fn(Vec<String>) + Send + Sync>;

/// Startet den Nachblick: zuerst ein Stand, dann alle `every` und auf jeden Wink über den Sender.
/// Endet, sobald der Sender fallen gelassen wird.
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
            if let Ok(mut ledger) = ledger.lock() {
                ledger.baseline(&root);
            }
            loop {
                match wake.recv_timeout(every) {
                    Ok(()) | Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => break,
                }
                // Mehrere Winke kurz hintereinander (Fenster mehrmals betreten) ergeben einen Blick.
                while wake.try_recv().is_ok() {}
                let paths = match ledger.lock() {
                    Ok(mut ledger) => ledger.look(&root),
                    Err(_) => break,
                };
                if !paths.is_empty() {
                    on_change(paths);
                }
            }
        })
        .map_err(|err| format!("Der Nachblick im Kampagnenordner ließ sich nicht starten: {err}"))?;
    Ok(look)
}

/// Startet die Überwachung von `root` und ruft `on_change` mit den relativen Pfaden auf.
pub fn start(
    root: &str,
    on_change: impl Fn(Vec<String>) + Send + Sync + 'static,
) -> Result<FolderWatch, String> {
    start_every(root, LOOK_EVERY, on_change)
}

fn start_every(
    root: &str,
    every: Duration,
    on_change: impl Fn(Vec<String>) + Send + Sync + 'static,
) -> Result<FolderWatch, String> {
    let root: PathBuf = store::check_root(root)?;
    let on_change: OnChange = Arc::new(on_change);
    let ledger = Arc::new(Mutex::new(Ledger::default()));
    let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
    let failed = |err: notify::Error| format!("Der Kampagnenordner lässt sich nicht überwachen: {err}");
    let mut watcher = notify::recommended_watcher(move |result| {
        let _ = tx.send(result);
    })
    .map_err(failed)?;
    watcher.watch(&root, RecursiveMode::Recursive).map_err(failed)?;

    let look = start_lookout(root.clone(), ledger.clone(), every, on_change.clone())?;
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
                    if let Ok(mut ledger) = ledger.lock() {
                        ledger.note(&root, &paths);
                    }
                    on_change(paths);
                }
                if !open {
                    break;
                }
            }
        })
        .map_err(|err| format!("Die Überwachung des Kampagnenordners ließ sich nicht starten: {err}"))?;

    Ok(FolderWatch {
        _watcher: watcher,
        look,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::mpsc::{channel, Receiver};
    use tempfile::TempDir;

    fn watch(dir: &TempDir) -> (FolderWatch, Receiver<Vec<String>>) {
        let (tx, rx) = channel();
        let watch = start(dir.path().to_str().unwrap(), move |paths| {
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

    #[test]
    fn lookout_reports_on_a_wink_and_by_itself() {
        let dir = TempDir::new().unwrap();
        let root = dir.path().to_path_buf();
        fs::write(root.join("state.json"), "{}").unwrap();
        let (tx, rx) = channel();
        let on_change: OnChange = Arc::new(move |paths| {
            let _ = tx.send(paths);
        });
        // Ohne Überwachung des Betriebssystems: nur der Nachblick kann melden.
        let ledger = Arc::new(Mutex::new(Ledger::default()));
        let wink = start_lookout(root.clone(), ledger.clone(), Duration::from_secs(3600), on_change.clone()).unwrap();
        std::thread::sleep(Duration::from_millis(200));
        fs::write(root.join("state.json"), "{\"a\":1}").unwrap();
        wink.send(()).unwrap();
        assert_eq!(rx.recv_timeout(Duration::from_secs(10)).unwrap(), vec!["state.json"]);
        drop(wink);

        let dir = TempDir::new().unwrap();
        let root = dir.path().to_path_buf();
        let ledger = Arc::new(Mutex::new(Ledger::default()));
        let (tx, rx) = channel();
        let _wink = start_lookout(root.clone(), ledger, Duration::from_millis(100), Arc::new(move |paths| {
            let _ = tx.send(paths);
        }))
        .unwrap();
        std::thread::sleep(Duration::from_millis(50));
        fs::write(root.join("state.json"), "{}").unwrap();
        assert_eq!(rx.recv_timeout(Duration::from_secs(10)).unwrap(), vec!["state.json"]);
    }

    #[test]
    fn recheck_reports_through_the_same_way_as_the_watch() {
        let dir = TempDir::new().unwrap();
        let (tx, rx) = channel();
        let watch = start_every(dir.path().to_str().unwrap(), Duration::from_secs(3600), move |paths| {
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
        assert!(start(missing.to_str().unwrap(), |_| {}).is_err());
    }
}
