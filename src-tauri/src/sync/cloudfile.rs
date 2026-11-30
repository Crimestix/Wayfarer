//! Abgleich über eine Datei im Cloud-Ordner (Plan `docs/ABGLEICH-EINE-DATEI.md`, Schritt A1):
//! der zweite Bote hinter denselben Befehlen wie GitHub (`SyncLink::is_file`).
//!
//! Die Kampagne liegt lokal; im Cloud-Ordner liegt sie als **eine** Datei `<Kampagne>.wayfarer`
//! (Gzip, Zeilen JSON: Kopf, Verzeichnis `{ pfad: kennung }`, je Datei `{ "p", "t" }` wörtlich).
//! Daneben `<Kampagne>.rechner/` (Zeichen der Rechner) und `<Kampagne>.bilder/` (Bilder).
//! Wayfarer liest und schreibt nur Dateien; das Netz macht der Cloud-Dienst.
//!
//! - Geschrieben wird nie halb: erst `<datei>.<rechner>.tmp` im selben Ordner, `sync_all`, dann
//!   umbenennen. Eine liegengebliebene Zwischendatei wird nie gelesen.
//! - Vor dem Schreiben wird der Kopf noch einmal gelesen: Steht dort ein anderer Stand als
//!   erwartet, wird nichts geschrieben (`moved`, der Ablauf beginnt von vorn).
//! - Gelesen wird mit Zeitgrenze: Eine noch nicht heruntergeladene Datei lässt Wayfarer nie hängen.
//! - Der gemeinsame Stand liegt zusätzlich als Inhalte in `.abgleich/basis.wayfarer` (eine Datei
//!   in der Cloud kennt nur den neuesten Stand; zum Zusammenführen braucht es den gemeinsamen).
//!
//! - Was dieser Rechner seit dem letzten fremden Stand selbst geschrieben hat, merkt er sich als
//!   Kette (`.abgleich/kette.json.gz`, Anfang in `kette-anfang.wayfarer`). Der Kopf nennt seine
//!   Vorgänger (`lineage`). Steht dort ein Stand, der nicht auf dem eigenen letzten aufbaut (der
//!   andere schrieb ohne Netz auf einem älteren, der Cloud-Dienst behielt seine Fassung), gilt der
//!   letzte gemeinsame als gemeinsamer Stand – nie wird einfach geholt (`follow_chain`).
//!
//! Dieselbe Rechnung (Kopf, Kennung des Stands, Namen, `chainVerdict`) steht in
//! `src/domain/cloudFile.ts`.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::Duration;

use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::local::{self, blob_sha, is_synced_path, Marker, Seen, Stand, SyncLink};
use super::SyncError;

pub const FORMAT: &str = "wayfarer-ablage";
pub const VERSION: u32 = 1;
pub const EXT: &str = ".wayfarer";
/// Der gemeinsame Stand als Inhalte, in `.abgleich/`.
pub const BASIS_FILE: &str = "basis.wayfarer";
const MACHINES_EXT: &str = ".rechner";
const MEDIA_EXT: &str = ".bilder";
/// Die eigene Kette (gepackt) und ihr Anfang, in `.abgleich/`.
pub const CHAIN_FILE: &str = "kette.json.gz";
pub const CHAIN_START_FILE: &str = "kette-anfang.wayfarer";
/// So viele Vorgänger nennt der Kopf (`LINEAGE_MAX`).
pub const LINEAGE_MAX: usize = 1000;
/// So viele eigene Stände behält die Kette; darüber rückt ihr Anfang nach.
const CHAIN_MAX: usize = 300;
const CHAIN_KEEP: usize = 200;
/// So lange wird auf eine Datei im Cloud-Ordner gewartet (Kopf, Inhalt).
const READ_LIMIT: Duration = Duration::from_secs(20);
/// Ausgepackt höchstens so groß – schützt vor beschädigten Dateien.
const MAX_UNPACKED: u64 = 1024 * 1024 * 1024;
/// Eine Zeile (Kopf, Verzeichnis, Datei) höchstens so lang.
const MAX_LINE: u64 = 64 * 1024 * 1024;

// ── Gestalten ────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MachineRef {
    pub id: String,
    pub name: String,
}

/// Der Kopf der Datei (erste Zeile) – wie `PackageHead` in `domain/cloudFile.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Head {
    pub format: String,
    pub version: u32,
    pub file_id: String,
    pub campaign: String,
    pub machine: MachineRef,
    pub data_version: u32,
    pub data_shape: String,
    pub saved_at: String,
    pub stand: String,
    pub based_on: Option<String>,
    /// Die Stände davor, der älteste zuerst, der letzte ist `based_on` (ältere Dateien: leer).
    #[serde(default)]
    pub lineage: Vec<String>,
    pub files: usize,
    pub bytes: u64,
}

/// Eine ausgepackte Datei: Kopf, Verzeichnis und (auf Wunsch) die Texte je Pfad.
#[derive(Debug, Clone)]
pub struct Package {
    pub head: Head,
    pub dir: BTreeMap<String, String>,
    pub texts: BTreeMap<String, String>,
}

#[derive(Serialize, Deserialize)]
struct Line {
    p: String,
    t: String,
}

fn damaged() -> SyncError {
    SyncError::new("server", "Die Datei im Cloud-Ordner ist beschädigt.")
}

fn not_reachable() -> SyncError {
    SyncError::new("offline", "Der Cloud-Ordner ist gerade nicht erreichbar.")
}

fn not_there_yet() -> SyncError {
    SyncError::new(
        "offline",
        "Die Datei im Cloud-Ordner ist noch nicht ganz da. Wayfarer sieht gleich wieder nach.",
    )
}

// ── Rechnung ─────────────────────────────────────────────────────────────────

/// Die Kennung eines Stands: Git-Kennung über die sortierten Zeilen „pfad kennung“ (`standOf`).
pub fn stand_of(dir: &BTreeMap<String, String>) -> String {
    let mut text = String::new();
    for (path, sha) in dir.iter().filter(|(p, _)| is_synced_path(p)) {
        text.push_str(path);
        text.push(' ');
        text.push_str(sha);
        text.push('\n');
    }
    blob_sha(text.as_bytes())
}

/// Packt Kopf und Texte; das Verzeichnis entsteht aus den Texten.
pub fn encode(head: &Head, texts: &BTreeMap<String, String>) -> Result<Vec<u8>, SyncError> {
    let dir: BTreeMap<String, String> = texts
        .iter()
        .map(|(p, t)| (p.clone(), blob_sha(t.as_bytes())))
        .collect();
    let mut gz = GzEncoder::new(Vec::new(), Compression::default());
    let mut line = |value: String| -> io::Result<()> {
        gz.write_all(value.as_bytes())?;
        gz.write_all(b"\n")
    };
    let pack = |e: serde_json::Error| SyncError::new("local", format!("Packen misslang: {e}"));
    let fail = |e: io::Error| SyncError::new("local", format!("Packen misslang: {e}"));
    line(serde_json::to_string(head).map_err(pack)?).map_err(fail)?;
    line(serde_json::to_string(&dir).map_err(pack)?).map_err(fail)?;
    for (p, t) in texts {
        line(
            serde_json::to_string(&Line {
                p: p.clone(),
                t: t.clone(),
            })
            .map_err(pack)?,
        )
        .map_err(fail)?;
    }
    gz.finish().map_err(fail)
}

fn read_line(reader: &mut impl BufRead) -> Result<Option<String>, SyncError> {
    let mut buf = Vec::new();
    let n = reader
        .take(MAX_LINE)
        .read_until(b'\n', &mut buf)
        .map_err(|_| damaged())?;
    if n == 0 {
        return Ok(None);
    }
    if buf.last() != Some(&b'\n') {
        return Err(damaged());
    }
    buf.pop();
    String::from_utf8(buf).map(Some).map_err(|_| damaged())
}

fn parse_head(line: &str) -> Result<Head, SyncError> {
    let head: Head = serde_json::from_str(line).map_err(|_| damaged())?;
    if head.format != FORMAT {
        return Err(damaged());
    }
    if head.version > VERSION {
        return Err(SyncError::new(
            "input",
            "Die Datei im Cloud-Ordner stammt von einer neueren Wayfarer-Version.",
        ));
    }
    Ok(head)
}

/// Packt aus. Ohne `contents` nur Kopf und Verzeichnis (der Rest bleibt gepackt). Jede Kennung
/// wird geprüft – eine halbe oder fremde Datei wird nie gelesen.
pub fn decode(reader: impl Read, contents: bool) -> Result<Package, SyncError> {
    let mut reader = BufReader::new(GzDecoder::new(reader).take(MAX_UNPACKED));
    let head = parse_head(&read_line(&mut reader)?.ok_or_else(damaged)?)?;
    let dir: BTreeMap<String, String> =
        serde_json::from_str(&read_line(&mut reader)?.ok_or_else(damaged)?).map_err(|_| damaged())?;
    if stand_of(&dir) != head.stand || dir.keys().any(|p| !is_synced_path(p)) {
        return Err(damaged());
    }
    let mut texts = BTreeMap::new();
    if contents {
        while let Some(line) = read_line(&mut reader)? {
            let Line { p, t } = serde_json::from_str(&line).map_err(|_| damaged())?;
            if dir.get(&p) != Some(&blob_sha(t.as_bytes())) || texts.contains_key(&p) {
                return Err(damaged());
            }
            texts.insert(p, t);
        }
        if texts.len() != dir.len() {
            return Err(damaged());
        }
    }
    Ok(Package { head, dir, texts })
}

/// Nur der Kopf.
pub fn decode_head(reader: impl Read) -> Result<Head, SyncError> {
    let mut reader = BufReader::new(GzDecoder::new(reader).take(MAX_LINE));
    parse_head(&read_line(&mut reader)?.ok_or_else(damaged)?)
}

// ── Dateien ──────────────────────────────────────────────────────────────────

/// Führt `work` mit Zeitgrenze aus: Bleibt eine Datei des Cloud-Ordners hängen (noch nicht
/// heruntergeladen), wartet Wayfarer nicht länger.
pub fn with_limit<T: Send + 'static>(
    limit: Duration,
    work: impl FnOnce() -> Result<T, SyncError> + Send + 'static,
) -> Result<T, SyncError> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(work());
    });
    rx.recv_timeout(limit).unwrap_or_else(|_| Err(not_there_yet()))
}

/// Der Pfad der Datei aus der Verbindung.
pub fn file_of(link: &SyncLink) -> Result<PathBuf, SyncError> {
    let file = link
        .file
        .as_deref()
        .ok_or_else(|| SyncError::new("input", "Der Abgleich ist nicht eingerichtet."))?;
    check_file(file)
}

/// Ein vollständiger Pfad, der auf „.wayfarer“ endet.
pub fn check_file(file: &str) -> Result<PathBuf, SyncError> {
    let path = PathBuf::from(file);
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if !path.is_absolute() || !name.to_ascii_lowercase().ends_with(EXT) || name.len() <= EXT.len() {
        return Err(SyncError::new("input", "Ungültige Datei im Cloud-Ordner."));
    }
    Ok(path)
}

/// Gilt die Kennung als Kennung einer Datei (32 Hex-Zeichen)?
pub fn is_file_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

fn machine_of(link: &SyncLink) -> String {
    link.machine
        .clone()
        .filter(|id| (6..=32).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()))
        .unwrap_or_else(|| "unbekannt".into())
}

fn sibling(file: &Path, ext: &str) -> PathBuf {
    let name = file.file_name().and_then(|n| n.to_str()).unwrap_or("");
    let stem = &name[..name.len().saturating_sub(EXT.len())];
    file.with_file_name(format!("{stem}{ext}"))
}

/// Der Ordner der Zeichen der Rechner neben der Datei.
pub fn machines_dir(file: &Path) -> PathBuf {
    sibling(file, MACHINES_EXT)
}

/// Der Ordner der Bilder neben der Datei.
pub fn media_dir(file: &Path) -> PathBuf {
    sibling(file, MEDIA_EXT)
}

/// Die Zwischendatei dieses Rechners (`tempNameOf`).
pub fn temp_path(file: &Path, machine: &str) -> PathBuf {
    let name = file.file_name().and_then(|n| n.to_str()).unwrap_or("datei");
    file.with_file_name(format!("{name}.{machine}.tmp"))
}

/// Ist der Ordner der Datei da? Sonst ist der Cloud-Ordner gerade nicht erreichbar (Laufwerk
/// nicht verbunden) – nie „die Datei ist weg“.
fn folder_there(file: &Path) -> Result<(), SyncError> {
    match file.parent() {
        Some(dir) if dir.is_dir() => Ok(()),
        _ => Err(not_reachable()),
    }
}

/// Liest die Datei (ohne Zeitgrenze). `None` = es gibt sie (noch) nicht.
pub fn read_package(file: &Path, contents: bool) -> Result<Option<Package>, SyncError> {
    folder_there(file)?;
    match fs::File::open(file) {
        Ok(f) => decode(f, contents).map(Some),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(not_there_yet()),
    }
}

/// Liest die Datei mit Zeitgrenze.
pub fn read_package_limited(file: &Path, contents: bool) -> Result<Option<Package>, SyncError> {
    let file = file.to_path_buf();
    with_limit(READ_LIMIT, move || read_package(&file, contents))
}

/// Nur den Kopf, mit Zeitgrenze. `None` = es gibt die Datei nicht.
pub fn read_head(file: &Path, limit: Duration) -> Result<Option<Head>, SyncError> {
    let file = file.to_path_buf();
    with_limit(limit, move || {
        folder_there(&file)?;
        match fs::File::open(&file) {
            Ok(f) => decode_head(f).map(Some),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(_) => Err(not_there_yet()),
        }
    })
}

/// Umbenennen; unter Windows kann ein Cloud-Dienst eine Datei kurz festhalten – dann kurz warten.
fn rename_patiently(from: &Path, to: &Path) -> io::Result<()> {
    let mut attempt = 0;
    loop {
        match fs::rename(from, to) {
            Err(e) if attempt < 8 && e.kind() == io::ErrorKind::PermissionDenied => {
                attempt += 1;
                std::thread::sleep(Duration::from_millis(50 * attempt));
            }
            result => return result,
        }
    }
}

/// Schreibt die Datei über eine Zwischendatei dieses Rechners: nie halb.
pub fn write_package(file: &Path, machine: &str, bytes: &[u8]) -> Result<(), SyncError> {
    folder_there(file)?;
    let temp = temp_path(file, machine);
    let _ = fs::remove_file(&temp);
    let fail = |e: io::Error| {
        SyncError::new(
            "local",
            format!("Die Datei im Cloud-Ordner ließ sich nicht schreiben: {e}"),
        )
    };
    let written = (|| {
        let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&temp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        rename_patiently(&temp, file)
    })();
    if written.is_err() {
        let _ = fs::remove_file(&temp);
    }
    written.map_err(fail)?;
    for dir in [machines_dir(file), media_dir(file)] {
        let _ = fs::create_dir_all(dir);
    }
    Ok(())
}

// ── Basis: der gemeinsame Stand als Inhalte ──────────────────────────────────

fn basis_path(root: &Path) -> PathBuf {
    local::dir(root).join(BASIS_FILE)
}

/// Die Basis; fehlt oder beschädigt → keine.
pub fn read_basis(root: &Path) -> Option<Package> {
    let f = fs::File::open(basis_path(root)).ok()?;
    decode(f, true).ok()
}

fn texts_by_sha(pkg: Option<&Package>) -> BTreeMap<String, &str> {
    pkg.map(|p| {
        p.texts
            .iter()
            .map(|(path, t)| (p.dir[path].clone(), t.as_str()))
            .collect()
    })
    .unwrap_or_default()
}

/// Schreibt die Basis neu, wenn der gemeinsame Stand (`stand.json`) sich geändert hat. Inhalte
/// kommen aus `fresh` (eben geschrieben), der alten Basis, dem Eingang, der eigenen Kette, den
/// Dateien hier und zuletzt aus der Datei im Cloud-Ordner. Ergebnis: ob alles da war. Was
/// nirgends liegt, fehlt in der Basis; ein Eintrag, der es zum Zusammenführen bräuchte, wartet
/// dann als Widerspruch, statt den Abgleich anzuhalten.
pub fn refresh_basis(
    root: &Path,
    link: &SyncLink,
    fresh: Option<&BTreeMap<String, String>>,
) -> Result<bool, SyncError> {
    let Some(base) = local::read_stand(root).and_then(|s| s.files) else {
        let _ = fs::remove_file(basis_path(root));
        return Ok(true);
    };
    let old = read_basis(root);
    if old.as_ref().is_some_and(|p| p.dir == base) {
        return Ok(true);
    }
    let in_chain = chain_by_sha(root);
    let old_by_sha = texts_by_sha(old.as_ref());
    let fresh_by_sha: BTreeMap<String, &str> = fresh
        .map(|f| f.values().map(|t| (blob_sha(t.as_bytes()), t.as_str())).collect())
        .unwrap_or_default();
    let mut texts: BTreeMap<String, String> = BTreeMap::new();
    let mut missing: Vec<(String, String)> = Vec::new();
    for (path, sha) in &base {
        let found = fresh_by_sha
            .get(sha)
            .or_else(|| old_by_sha.get(sha))
            .map(|t| t.to_string())
            .or_else(|| {
                local::inbox_read(root, sha).and_then(|b| String::from_utf8(b).ok())
            })
            .or_else(|| in_chain.get(sha).cloned())
            .or_else(|| {
                local::read_campaign_file(root, path)
                    .ok()
                    .flatten()
                    .filter(|b| blob_sha(b) == *sha)
                    .and_then(|b| String::from_utf8(b).ok())
            });
        match found {
            Some(t) => {
                texts.insert(path.clone(), t);
            }
            None => missing.push((path.clone(), sha.clone())),
        }
    }
    if !missing.is_empty() {
        if let Ok(file) = file_of(link) {
            if let Ok(Some(cloud)) = read_package_limited(&file, true) {
                missing.retain(|(path, sha)| {
                    if cloud.dir.get(path) == Some(sha) {
                        texts.insert(path.clone(), cloud.texts[path].clone());
                        false
                    } else {
                        true
                    }
                });
            }
        }
    }
    let complete = missing.is_empty();
    store_texts(&basis_path(root), &texts, link)?;
    Ok(complete)
}

// ── Der Bote ─────────────────────────────────────────────────────────────────

/// Was in der Datei liegt (für `sync_scan`): Kopf und Verzeichnis, nie die Inhalte.
pub enum Look {
    /// Keine Datei.
    Empty,
    /// Eine Datei einer anderen Kampagne.
    Foreign,
    /// Die Datei dieser Kampagne.
    Ours(Head, BTreeMap<String, String>),
    /// Dort liegt gerade ein älterer Stand derselben Reihe als zuletzt gesehen (ein
    /// Zwischenstand des Cloud-Dienstes): abwarten, nichts vergessen (wie `behind` bei GitHub).
    Behind(Head, BTreeMap<String, String>),
}

/// Sieht in die Datei; merkt das Gesehene im gemeinsamen Stand (wie bei GitHub).
pub fn look(root: &Path, link: &SyncLink, stand: &mut Option<Stand>) -> Result<Look, SyncError> {
    let file = file_of(link)?;
    let Some(pkg) = read_package_limited(&file, false)? else {
        return Ok(Look::Empty);
    };
    if link.file_id.as_deref() != Some(pkg.head.file_id.as_str()) {
        return Ok(Look::Foreign);
    }
    if let Some(s) = stand.as_mut() {
        let prev = s.seen.as_ref().map(|seen| seen.commit.clone());
        if prev.as_deref().is_some_and(|prev| is_older(root, link, prev, &pkg.head.stand)) {
            return Ok(Look::Behind(pkg.head, pkg.dir));
        }
        s.max_version = s.max_version.max(pkg.head.data_version);
        s.seen = Some(seen_of(&pkg.head, &pkg.dir));
        remember_row(root, link, &pkg.head);
    }
    Ok(Look::Ours(pkg.head, pkg.dir))
}

// ── Die Reihe des Gesehenen: woran ein älterer Stand zu erkennen ist ─────────

/// Der zuletzt gesehene Stand mit seinen Vorgängern, in `.abgleich/`.
pub const ROW_FILE: &str = "reihe.json";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Row {
    file_id: String,
    stand: String,
    lineage: Vec<String>,
}

fn row_path(root: &Path) -> PathBuf {
    local::dir(root).join(ROW_FILE)
}

fn write_small_json<T: Serialize>(path: &Path, value: &T) -> Result<(), SyncError> {
    let bytes = serde_json::to_vec(value).map_err(|e| SyncError::new("local", e.to_string()))?;
    crate::store::write_atomic(path, &bytes).map_err(|e| SyncError::new("local", e.to_string()))
}

/// Merkt die Reihe des eben gesehenen oder geschriebenen Stands (misslingt es: nie falsch, nur
/// wartet Wayfarer dann bei einem älteren Stand nicht).
fn remember_row(root: &Path, link: &SyncLink, head: &Head) {
    let row = Row {
        file_id: link.file_id.clone().unwrap_or_default(),
        stand: head.stand.clone(),
        lineage: head.lineage.clone(),
    };
    if write_small_json(&row_path(root), &row).is_err() {
        let _ = fs::remove_file(row_path(root));
    }
}

/// Ist `stand` ein Vorgänger des zuletzt gesehenen `seen` (also älter, dieselbe Reihe)?
pub fn is_older(root: &Path, link: &SyncLink, seen: &str, stand: &str) -> bool {
    if seen == stand {
        return false;
    }
    let Some(row) = fs::read(row_path(root))
        .ok()
        .and_then(|b| serde_json::from_slice::<Row>(&b).ok())
    else {
        return false;
    };
    link.file_id.as_deref() == Some(row.file_id.as_str())
        && row.stand == seen
        && row.lineage.iter().any(|s| s == stand)
}

// ── Eingearbeitet: fremde Stände, die schon in diesem Rechner stecken ────────

/// Stände, die dieser Rechner zusammengeführt hat (eigene, die ein anderer Stand überholt hat;
/// eine eingearbeitete zweite Fassung). Der nächste Stand, den er schreibt, nennt sie unter seinen
/// Vorgängern – so gilt eine zweite Fassung davon als enthalten, und ein anderer Rechner, der sie
/// geschrieben hat, sieht, dass sein Stand darin steckt. In `.abgleich/`.
pub const MERGED_FILE: &str = "eingearbeitet.json";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Merged {
    file_id: String,
    stands: Vec<String>,
}

fn merged_path(root: &Path) -> PathBuf {
    local::dir(root).join(MERGED_FILE)
}

/// Die eingearbeiteten Stände für diese Verbindung (sonst keine).
pub fn read_merged(root: &Path, link: &SyncLink) -> Vec<String> {
    fs::read(merged_path(root))
        .ok()
        .and_then(|b| serde_json::from_slice::<Merged>(&b).ok())
        .filter(|m| link.file_id.as_deref() == Some(m.file_id.as_str()))
        .map(|m| m.stands)
        .unwrap_or_default()
}

/// Merkt eingearbeitete Stände (bis zum nächsten Schreiben).
pub fn note_merged(root: &Path, link: &SyncLink, stands: &[String]) -> Result<(), SyncError> {
    let mut all = read_merged(root, link);
    for s in stands {
        if !all.contains(s) {
            all.push(s.clone());
        }
    }
    let skip = all.len().saturating_sub(LINEAGE_MAX);
    all.drain(..skip);
    let merged = Merged {
        file_id: link.file_id.clone().unwrap_or_default(),
        stands: all,
    };
    write_small_json(&merged_path(root), &merged)
}

pub fn drop_merged(root: &Path) {
    let _ = fs::remove_file(merged_path(root));
}

/// Was die Datei sagt – in der Gestalt, die der Ablauf von GitHub kennt (Kopf = Stand).
pub fn marker_of(head: &Head) -> Marker {
    Marker {
        datenstand: head.data_version,
        gestalt: head.data_shape.clone(),
        geraete: BTreeMap::from([(head.machine.name.clone(), head.data_version)]),
    }
}

fn seen_of(head: &Head, dir: &BTreeMap<String, String>) -> Seen {
    Seen {
        commit: head.stand.clone(),
        tree: head.stand.clone(),
        files: dir.clone(),
        marker: Some(marker_of(head)),
        device: Some(head.machine.name.clone()),
        pushed_at: Some(head.saved_at.clone()),
    }
}

/// Holt Fassungen nach Kennung in den Eingang: aus der Datei im Cloud-Ordner, der Basis, der
/// eigenen Kette, zuletzt aus den Dateien hier. Was nirgends liegt, fehlt danach im Eingang –
/// der Lauf hält dann nur diesen Eintrag an (ohne Basis kein Zusammenführen), nie alles.
pub fn fetch_into_inbox(root: &Path, link: &SyncLink, missing: &BTreeSet<String>) -> Result<(), SyncError> {
    let mut left = missing.clone();
    // Erst sammeln, dann nebeneinander in den Eingang (beim ersten Holen sind es tausende).
    let mut found: Vec<(String, Vec<u8>)> = Vec::new();
    let file = file_of(link)?;
    if let Some(pkg) = read_package_limited(&file, true)? {
        if link.file_id.as_deref() == Some(pkg.head.file_id.as_str()) {
            for (path, text) in pkg.texts {
                let sha = &pkg.dir[&path];
                if left.remove(sha) {
                    found.push((sha.clone(), text.into_bytes()));
                }
            }
        }
    }
    if !left.is_empty() {
        if let Some(basis) = read_basis(root) {
            for (path, text) in basis.texts {
                let sha = &basis.dir[&path];
                if left.remove(sha) {
                    found.push((sha.clone(), text.into_bytes()));
                }
            }
        }
    }
    if !left.is_empty() {
        for (sha, text) in chain_by_sha(root) {
            if left.remove(&sha) {
                found.push((sha, text.into_bytes()));
            }
        }
    }
    if !left.is_empty() {
        if let Ok((files, _)) = local::scan_local(root) {
            for file in files {
                if !left.contains(&file.sha) {
                    continue;
                }
                if let Ok(Some(bytes)) = local::read_campaign_file(root, &file.path) {
                    if blob_sha(&bytes) == file.sha {
                        left.remove(&file.sha);
                        found.push((file.sha, bytes));
                    }
                }
            }
        }
    }
    local::inbox_write_many(root, &found)
}

/// Was `push` geschrieben hat.
pub struct Written {
    pub stand: String,
    pub head: Head,
    pub texts: BTreeMap<String, String>,
    /// Die Datei, auf der geschrieben wurde (für den Anfang der eigenen Kette).
    pub previous: Option<Package>,
}

/// Schreibt den neuen Stand: die Datei, wie sie mit dem erwarteten Stand `expected` dort lag,
/// dazu die Änderungen. Liegt dort inzwischen ein anderer Stand, wird nichts geschrieben.
pub fn push(
    link: &SyncLink,
    expected: Option<&str>,
    contents: &[(String, String)],
    deletes: &[String],
    data_version: u32,
    data_shape: &str,
    merged: &[String],
) -> Result<Written, SyncError> {
    let file = file_of(link)?;
    let file_id = link
        .file_id
        .clone()
        .filter(|id| is_file_id(id))
        .ok_or_else(|| SyncError::new("input", "Der Abgleich ist nicht eingerichtet."))?;
    let raced = || SyncError::new("moved", "Der andere Rechner war schneller.");
    let current = read_package_limited(&file, true)?;
    match (&current, expected) {
        (Some(p), _) if p.head.file_id != file_id => {
            return Err(SyncError::new(
                "input",
                "Diese Datei im Cloud-Ordner gehört zu einer anderen Kampagne.",
            ))
        }
        (None, None) => {}
        (Some(p), Some(e)) if p.head.stand == e => {}
        _ => return Err(raced()),
    }
    if current.as_ref().is_some_and(|p| p.head.data_version > data_version) {
        return Err(SyncError::new(
            "input",
            "Die Datei im Cloud-Ordner stammt von einer neueren Wayfarer-Version.",
        ));
    }
    let lineage = lineage_after(current.as_ref().map(|p| &p.head), merged);
    let previous = current.clone();
    let mut texts = current.map(|p| p.texts).unwrap_or_default();
    for (path, text) in contents {
        texts.insert(path.clone(), text.clone());
    }
    for path in deletes {
        texts.remove(path);
    }
    let dir: BTreeMap<String, String> = texts
        .iter()
        .map(|(p, t)| (p.clone(), blob_sha(t.as_bytes())))
        .collect();
    let stand = stand_of(&dir);
    let campaign = texts
        .get("campaign.json")
        .and_then(|t| serde_json::from_str::<Value>(t).ok())
        .and_then(|v| v["name"].as_str().map(str::to_string))
        .unwrap_or_default();
    let head = Head {
        format: FORMAT.into(),
        version: VERSION,
        file_id,
        campaign,
        machine: MachineRef {
            id: machine_of(link),
            name: link.device.clone(),
        },
        data_version,
        data_shape: data_shape.to_string(),
        saved_at: local::now_iso(),
        stand: stand.clone(),
        based_on: expected.map(str::to_string),
        lineage,
        files: dir.len(),
        bytes: texts.values().map(|t| t.len() as u64).sum(),
    };
    let bytes = encode(&head, &texts)?;
    // Unmittelbar davor noch einmal: Hat inzwischen ein anderer Rechner geschrieben?
    let now = read_head(&file, READ_LIMIT)?;
    if now.as_ref().map(|h| h.stand.as_str()) != expected {
        return Err(raced());
    }
    write_package(&file, &machine_of(link), &bytes)?;
    Ok(Written {
        stand,
        head,
        texts,
        previous,
    })
}

/// Nach dem Schreiben: der gemeinsame Stand und das Gesehene (wie bei GitHub nach dem Umschalten).
pub fn after_push(
    root: &Path,
    link: &SyncLink,
    had_base: bool,
    contents: &[(String, String)],
    deletes: &[String],
    written: &Written,
) -> Result<(), SyncError> {
    // Ein Stand, der zu einer anderen Verbindung gehört, wird nie fortgeschrieben.
    let mut fresh = local::read_stand(root)
        .filter(|s| local::stand_fits(s, link))
        .unwrap_or_default();
    fresh.repo = Some(link.identity());
    if fresh.files.is_some() || !had_base {
        let base = fresh.files.get_or_insert_with(BTreeMap::new);
        for (path, text) in contents {
            base.insert(path.clone(), blob_sha(text.as_bytes()));
        }
        for path in deletes {
            base.remove(path);
        }
    }
    let dir: BTreeMap<String, String> = written
        .texts
        .iter()
        .map(|(p, t)| (p.clone(), blob_sha(t.as_bytes())))
        .collect();
    fresh.max_version = fresh.max_version.max(written.head.data_version);
    fresh.seen = Some(seen_of(&written.head, &dir));
    local::write_stand(root, &fresh)?;
    remember_row(root, link, &written.head);
    // Was eingearbeitet war, steht jetzt unter den Vorgängern.
    drop_merged(root);
    // Die eigene Kette: misslingt sie, gilt sie beim nächsten Blick nicht mehr (nie falsch).
    if record_own(root, link, contents, deletes, written).is_err() {
        drop_chain(root);
    }
    Ok(())
}

// ── Die eigene Kette: was dieser Rechner seit dem letzten fremden Stand schrieb ─────────────

/// Ein eigener Stand: was er gegenüber dem davor änderte (Text, `None` = gelöscht).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChainLink {
    pub stand: String,
    pub files: BTreeMap<String, Option<String>>,
}

/// Die Kette: ihr Anfang (der Stand, auf dem dieser Rechner zu schreiben begann; `None` = es
/// gab noch keine Datei; Inhalte in `kette-anfang.wayfarer`) und die eigenen Stände danach.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Chain {
    pub version: u32,
    pub anchor: Option<String>,
    pub links: Vec<ChainLink>,
}

impl Chain {
    /// Der zuletzt selbst geschriebene Stand.
    pub fn tip(&self) -> Option<&str> {
        self.links
            .last()
            .map(|l| l.stand.as_str())
            .or(self.anchor.as_deref())
    }
}

fn chain_path(root: &Path) -> PathBuf {
    local::dir(root).join(CHAIN_FILE)
}

fn chain_start_path(root: &Path) -> PathBuf {
    local::dir(root).join(CHAIN_START_FILE)
}

/// Die Kette; fehlt oder unlesbar → keine.
pub fn read_chain(root: &Path) -> Option<Chain> {
    let f = fs::File::open(chain_path(root)).ok()?;
    serde_json::from_reader(GzDecoder::new(f).take(MAX_UNPACKED)).ok()
}

fn write_chain(root: &Path, chain: &Chain) -> Result<(), SyncError> {
    let fail = |e: String| SyncError::new("local", format!("Die eigene Kette ließ sich nicht sichern: {e}"));
    let mut gz = GzEncoder::new(Vec::new(), Compression::fast());
    serde_json::to_writer(&mut gz, chain).map_err(|e| fail(e.to_string()))?;
    let bytes = gz.finish().map_err(|e| fail(e.to_string()))?;
    crate::store::write_atomic(&chain_path(root), &bytes).map_err(|e| fail(e.to_string()))
}

/// Die Kette weg (erledigt, nicht mehr gültig, Verbindung gelöst).
pub fn drop_chain(root: &Path) {
    let _ = fs::remove_file(chain_path(root));
    let _ = fs::remove_file(chain_start_path(root));
}

/// Legt Texte als Datei im Format der Ablage ab (Basis, Anfang der Kette).
fn store_texts(path: &Path, texts: &BTreeMap<String, String>, link: &SyncLink) -> Result<(), SyncError> {
    let dir: BTreeMap<String, String> = texts
        .iter()
        .map(|(p, t)| (p.clone(), blob_sha(t.as_bytes())))
        .collect();
    let head = Head {
        format: FORMAT.into(),
        version: VERSION,
        file_id: link.file_id.clone().unwrap_or_default(),
        campaign: String::new(),
        machine: MachineRef {
            id: machine_of(link),
            name: link.device.clone(),
        },
        data_version: 0,
        data_shape: String::new(),
        saved_at: local::now_iso(),
        stand: stand_of(&dir),
        based_on: None,
        lineage: Vec::new(),
        files: dir.len(),
        bytes: texts.values().map(|t| t.len() as u64).sum(),
    };
    let bytes = encode(&head, texts)?;
    crate::store::write_atomic(path, &bytes)
        .map_err(|e| SyncError::new("local", format!("Der gemeinsame Stand ließ sich nicht sichern: {e}")))
}

/// Die Texte am Anfang der Kette.
fn chain_start(root: &Path, chain: &Chain) -> Option<BTreeMap<String, String>> {
    match &chain.anchor {
        None => Some(BTreeMap::new()),
        Some(stand) => {
            let pkg = decode(fs::File::open(chain_start_path(root)).ok()?, true).ok()?;
            (pkg.head.stand == *stand).then_some(pkg.texts)
        }
    }
}

fn apply_link(texts: &mut BTreeMap<String, String>, link: &ChainLink) {
    for (path, text) in &link.files {
        match text {
            Some(t) => {
                texts.insert(path.clone(), t.clone());
            }
            None => {
                texts.remove(path);
            }
        }
    }
}

/// Die Texte eines Stands der Kette (`None` = nicht darin oder Anfang unlesbar).
pub fn chain_texts_at(root: &Path, chain: &Chain, stand: &str) -> Option<BTreeMap<String, String>> {
    let mut texts = chain_start(root, chain)?;
    if chain.anchor.as_deref() == Some(stand) {
        return Some(texts);
    }
    for link in &chain.links {
        apply_link(&mut texts, link);
        if link.stand == stand {
            return Some(texts);
        }
    }
    None
}

/// Alle Texte der Kette nach Kennung (zum Holen von Fassungen).
fn chain_by_sha(root: &Path) -> BTreeMap<String, String> {
    let Some(chain) = read_chain(root) else {
        return BTreeMap::new();
    };
    let mut out: BTreeMap<String, String> = chain_start(root, &chain)
        .unwrap_or_default()
        .into_values()
        .map(|t| (blob_sha(t.as_bytes()), t))
        .collect();
    for link in &chain.links {
        for t in link.files.values().flatten() {
            out.insert(blob_sha(t.as_bytes()), t.clone());
        }
    }
    out
}

/// Merkt einen eben geschriebenen Stand. Baut er auf dem letzten eigenen auf, wächst die
/// Kette; sonst beginnt sie neu – mit der Datei, auf der geschrieben wurde, als Anfang.
pub fn record_own(
    root: &Path,
    link: &SyncLink,
    contents: &[(String, String)],
    deletes: &[String],
    written: &Written,
) -> Result<(), SyncError> {
    let expected = written.head.based_on.clone();
    let start_ok = |c: &Chain| c.anchor.is_none() || chain_start_path(root).is_file();
    let mut chain = match read_chain(root).filter(|c| c.tip() == expected.as_deref() && start_ok(c)) {
        Some(chain) => chain,
        None => {
            match (&expected, &written.previous) {
                (Some(_), Some(prev)) => store_texts(&chain_start_path(root), &prev.texts, link)?,
                _ => {
                    let _ = fs::remove_file(chain_start_path(root));
                }
            }
            Chain {
                version: 1,
                anchor: expected,
                links: Vec::new(),
            }
        }
    };
    let mut files: BTreeMap<String, Option<String>> = contents
        .iter()
        .map(|(p, t)| (p.clone(), Some(t.clone())))
        .collect();
    for path in deletes {
        files.insert(path.clone(), None);
    }
    chain.links.push(ChainLink {
        stand: written.stand.clone(),
        files,
    });
    if chain.links.len() > CHAIN_MAX {
        // Der Anfang rückt nach: die ältesten eigenen Stände gehen in ihm auf.
        let cut = chain.links.len() - CHAIN_KEEP;
        let new_anchor = chain.links[cut - 1].stand.clone();
        let texts = chain_texts_at(root, &chain, &new_anchor)
            .ok_or_else(|| SyncError::new("local", "Der Anfang der eigenen Kette fehlt."))?;
        store_texts(&chain_start_path(root), &texts, link)?;
        chain.anchor = Some(new_anchor);
        chain.links.drain(..cut);
    }
    write_chain(root, &chain)
}

/// Was der Stand dort für die eigene Kette heißt (wie `chainVerdict` in `domain/cloudFile.ts`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ChainVerdict {
    None,
    Stale,
    Confirmed,
    /// Auseinandergelaufen; der letzte gemeinsame Stand (`None` = unbekannt).
    Diverged(Option<String>),
}

pub fn chain_verdict(chain: Option<&Chain>, seen: Option<&str>, head: &Head) -> ChainVerdict {
    let Some((chain, tip)) = chain.and_then(|c| c.tip().map(|t| (c, t))) else {
        return ChainVerdict::None;
    };
    if seen != Some(tip) {
        return ChainVerdict::Stale;
    }
    if head.stand == tip {
        return ChainVerdict::None;
    }
    if head.lineage.iter().any(|s| s == tip) {
        return ChainVerdict::Confirmed;
    }
    let known: BTreeSet<&str> = chain
        .links
        .iter()
        .map(|l| l.stand.as_str())
        .chain(chain.anchor.as_deref())
        .collect();
    ChainVerdict::Diverged(
        head.lineage
            .iter()
            .rev()
            .find(|s| known.contains(s.as_str()))
            .cloned(),
    )
}

/// Nach einem Blick in die Datei: Baut der Stand dort nicht auf dem eigenen letzten auf, gilt der
/// letzte gemeinsame als gemeinsamer Stand (mit seinen Inhalten als Basis) – so führt der Plan
/// beide Seiten zusammen, statt das Eigene still zurückzudrehen. Ist kein gemeinsamer bekannt,
/// gibt es keinen gemeinsamen Stand mehr: wie ein erster Abgleich, nie still gemischt.
/// `seen` ist, was vor diesem Blick zuletzt gesehen oder geschrieben wurde.
pub fn follow_chain(root: &Path, link: &SyncLink, seen: Option<&str>, head: &Head) -> Result<(), SyncError> {
    let Some(chain) = read_chain(root) else {
        return forget_unrelated(root, seen, head);
    };
    match chain_verdict(Some(&chain), seen, head) {
        ChainVerdict::None => forget_unrelated(root, seen, head),
        ChainVerdict::Stale | ChainVerdict::Confirmed => {
            drop_chain(root);
            forget_unrelated(root, seen, head)
        }
        ChainVerdict::Diverged(ancestor) => {
            let mut stand = local::read_stand(root).unwrap_or_default();
            match ancestor.and_then(|a| chain_texts_at(root, &chain, &a)) {
                Some(texts) => {
                    // Die eigenen Stände gehen gleich im zusammengeführten auf: Der nächste
                    // geschriebene Stand nennt sie (eine zweite Fassung von ihnen gilt dann als
                    // enthalten, nie als fremd).
                    let own: Vec<String> = chain.links.iter().map(|l| l.stand.clone()).collect();
                    note_merged(root, link, &own)?;
                    store_texts(&basis_path(root), &texts, link)?;
                    stand.files = Some(
                        texts
                            .iter()
                            .filter(|(p, _)| is_synced_path(p))
                            .map(|(p, t)| (p.clone(), blob_sha(t.as_bytes())))
                            .collect(),
                    );
                }
                None => stand.files = None,
            }
            local::write_stand(root, &stand)?;
            drop_chain(root);
            Ok(())
        }
    }
}

/// Baut der Stand dort auf dem zuletzt gesehenen auf (`descendsFrom`)? Ohne Gesehenes immer.
pub fn descends_from(seen: Option<&str>, head: &Head) -> bool {
    let Some(seen) = seen else {
        return true;
    };
    head.stand == seen
        || head.based_on.as_deref() == Some(seen)
        || head.lineage.iter().any(|s| s == seen)
}

/// Ohne eigene Kette: Steht dort ein Stand, der nicht auf dem zuletzt gesehenen aufbaut (etwa
/// eine zweite Fassung, die eingearbeitet wird), ist der gemeinsame Stand unbekannt – wie ein
/// erster Abgleich, nie still zurückgedreht.
fn forget_unrelated(root: &Path, seen: Option<&str>, head: &Head) -> Result<(), SyncError> {
    if descends_from(seen, head) {
        return Ok(());
    }
    let Some(mut stand) = local::read_stand(root) else {
        return Ok(());
    };
    if stand.files.is_none() {
        return Ok(());
    }
    stand.files = None;
    local::write_stand(root, &stand)
}

/// Die Vorgänger eines neuen Stands auf `previous` (`lineageAfter`), dazu eingearbeitete Stände
/// (`merged`) – vor dem letzten, denn der letzte ist immer `based_on`.
pub fn lineage_after(previous: Option<&Head>, merged: &[String]) -> Vec<String> {
    let mut out: Vec<String> = previous.map(|p| p.lineage.clone()).unwrap_or_default();
    let prev_stand = previous.map(|p| p.stand.as_str());
    for s in merged {
        if Some(s.as_str()) != prev_stand && !out.contains(s) {
            out.push(s.clone());
        }
    }
    if let Some(prev) = prev_stand {
        out.push(prev.to_string());
    }
    let skip = out.len().saturating_sub(LINEAGE_MAX);
    out.drain(..skip);
    out
}

// ── Eine zweite Fassung einarbeiten ──────────────────────────────────────────

/// Was „Einarbeiten“ zum Zusammenführen braucht (`cloud_copy_scan`): die Fassung als „dort“ und
/// der letzte gemeinsame Stand mit ihr, dessen Inhalt hier bekannt ist (`base`, null = keiner).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyScan {
    pub base: Option<BTreeMap<String, String>>,
    pub files: Vec<local::SyncFile>,
    pub head: String,
    pub device: String,
    /// Die Fassung und ihre Vorgänger – nach dem Einarbeiten Vorgänger des nächsten Stands.
    pub stands: Vec<String>,
}

/// Liest eine zweite Fassung neben der Datei und sucht den gemeinsamen Stand: die Datei selbst,
/// die Basis oder ein Stand der eigenen Kette, je der jüngste unter den Vorgängern der Fassung.
/// Die Fassungen, die das Zusammenführen braucht, legt es in den Eingang. Ändert nichts im
/// Cloud-Ordner und nichts am gemeinsamen Stand.
pub fn copy_scan(root: &Path, link: &SyncLink, copy: &Path) -> Result<CopyScan, SyncError> {
    let file = file_of(link)?;
    if file.parent() != copy.parent() || file == copy {
        return Err(SyncError::new("input", "Die zweite Fassung liegt nicht neben der Datei."));
    }
    let Some(pkg) = read_package_limited(copy, true)? else {
        return Err(SyncError::new("input", "Diese Fassung liegt nicht mehr im Cloud-Ordner."));
    };
    if link.file_id.as_deref() != Some(pkg.head.file_id.as_str()) {
        return Err(SyncError::new(
            "input",
            "Diese Fassung gehört zu einer anderen Kampagne.",
        ));
    }
    let current = read_package_limited(&file, true)?;
    let basis = read_basis(root);
    let chain = read_chain(root);
    let texts_of = |stand: &str| -> Option<BTreeMap<String, String>> {
        if let Some(p) = current.as_ref().filter(|p| p.head.stand == stand) {
            return Some(p.texts.clone());
        }
        if let Some(b) = basis.as_ref().filter(|b| b.head.stand == stand) {
            return Some(b.texts.clone());
        }
        chain.as_ref().and_then(|c| chain_texts_at(root, c, stand))
    };
    let mut candidates: Vec<&String> = pkg.head.lineage.iter().rev().collect();
    if let Some(b) = pkg.head.based_on.as_ref().filter(|b| !pkg.head.lineage.contains(b)) {
        candidates.insert(0, b);
    }
    let ancestor = candidates.into_iter().find_map(|s| texts_of(s));
    let (here, _) = local::scan_local(root)?;
    let here: BTreeMap<&str, &str> = here.iter().map(|f| (f.path.as_str(), f.sha.as_str())).collect();
    let put = |texts: &BTreeMap<String, String>| -> Result<BTreeMap<String, String>, SyncError> {
        let mut dir = BTreeMap::new();
        for (path, text) in texts.iter().filter(|(p, _)| is_synced_path(p)) {
            let sha = blob_sha(text.as_bytes());
            if here.get(path.as_str()) != Some(&sha.as_str()) {
                local::inbox_write(root, &sha, text.as_bytes())?;
            }
            dir.insert(path.clone(), sha);
        }
        Ok(dir)
    };
    let base = match &ancestor {
        Some(texts) => Some(put(texts)?),
        None => None,
    };
    let dir = put(&pkg.texts)?;
    let files = dir
        .iter()
        .map(|(path, sha)| local::SyncFile {
            path: path.clone(),
            sha: sha.clone(),
            size: pkg.texts[path].len() as u64,
        })
        .collect();
    Ok(CopyScan {
        base,
        files,
        head: pkg.head.stand.clone(),
        device: pkg.head.machine.name.clone(),
        stands: lineage_after(Some(&pkg.head), &[]),
    })
}


// ── Nachsehen, Vorschlagen, Auflisten ────────────────────────────────────────

/// Größe und Änderungszeit (für `cloud_peek`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Peek {
    pub size: u64,
    pub modified: Option<String>,
}

fn modified_iso(meta: &fs::Metadata) -> Option<String> {
    let at = meta.modified().ok()?;
    let d = at.duration_since(std::time::UNIX_EPOCH).ok()?;
    let iso = local::iso_from_secs(d.as_secs());
    Some(format!("{}.{:03}Z", iso.trim_end_matches('Z'), d.subsec_millis()))
}

/// Nur Größe und Änderungszeit – kostet nichts. `None` = keine Datei.
pub fn peek(file: &Path) -> Result<Option<Peek>, SyncError> {
    folder_there(file)?;
    match fs::metadata(file) {
        Ok(meta) => Ok(Some(Peek {
            size: meta.len(),
            modified: modified_iso(&meta),
        })),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(not_there_yet()),
    }
}

/// Eine Datei im Cloud-Ordner (für `cloud_list`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub head: Option<Head>,
    pub size: u64,
    pub modified: Option<String>,
}

/// Alle Dateien „*.wayfarer“ im Ordner mit ihrem Kopf (unlesbar → ohne Kopf).
pub fn list(dir: &Path) -> Result<Vec<Entry>, SyncError> {
    if !dir.is_dir() {
        return Err(not_reachable());
    }
    let mut out = Vec::new();
    let entries = fs::read_dir(dir).map_err(|_| not_reachable())?;
    for entry in entries.flatten() {
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        if !name.to_ascii_lowercase().ends_with(EXT) || !entry.file_type().is_ok_and(|t| t.is_file()) {
            continue;
        }
        let meta = entry.metadata().ok();
        let head = read_head(&entry.path(), Duration::from_secs(5)).ok().flatten();
        out.push(Entry {
            name,
            head,
            size: meta.as_ref().map_or(0, |m| m.len()),
            modified: meta.as_ref().and_then(modified_iso),
        });
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(out)
}

// ── Cloud-Ordner anlegen, zweite Fassungen ───────────────────────────────────

/// Hierhin legt Wayfarer verworfene Fassungen (`DISCARD_FOLDER`) – gelöscht wird nie.
pub const DISCARD_DIR: &str = "Verworfene Kopien";

/// Legt den Cloud-Ordner an – nur, wenn der Ordner darüber da ist (ein nicht verbundenes
/// Laufwerk bekommt nie einen neuen Ordner).
pub fn make_folder(dir: &Path) -> Result<(), SyncError> {
    if dir.is_dir() {
        return Ok(());
    }
    match dir.parent() {
        Some(parent) if parent.is_dir() => fs::create_dir(dir).map_err(|_| not_reachable()),
        _ => Err(not_reachable()),
    }
}

fn file_name_of(file: &Path) -> Result<&str, SyncError> {
    file.file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| SyncError::new("input", "Ungültige Datei im Cloud-Ordner."))
}

/// Ein freier Name in „Verworfene Kopien/“: „Elaris (1).wayfarer“, sonst „Elaris (1) 2.wayfarer“.
fn discard_target(dir: &Path, name: &str) -> PathBuf {
    let aside = dir.join(DISCARD_DIR);
    let stem = &name[..name.len() - EXT.len()];
    for round in 1..1000 {
        let candidate = if round == 1 {
            name.to_string()
        } else {
            format!("{stem} {round}{EXT}")
        };
        let path = aside.join(candidate);
        if !path.exists() {
            return path;
        }
    }
    aside.join(format!("{stem} {}{EXT}", std::process::id()))
}

/// Legt eine Fassung nach „Verworfene Kopien/“ neben ihr – nie gelöscht, nie überschrieben.
pub fn discard(file: &Path) -> Result<PathBuf, SyncError> {
    folder_there(file)?;
    let name = file_name_of(file)?;
    if !file.is_file() {
        return Err(SyncError::new("input", "Diese Fassung liegt nicht mehr im Cloud-Ordner."));
    }
    let dir = file.parent().ok_or_else(not_reachable)?;
    fs::create_dir_all(dir.join(DISCARD_DIR)).map_err(|_| not_reachable())?;
    let to = discard_target(dir, name);
    rename_patiently(file, &to)
        .map_err(|_| SyncError::new("local", "Die Fassung ließ sich nicht beiseitelegen."))?;
    Ok(to)
}

/// Wo ein Google-Drive-Ordner liegen könnte: unter Windows Laufwerke mit „Meine Ablage“ oder
/// „My Drive“, am Mac `~/Library/CloudStorage/GoogleDrive-*/…`. Vorgeschlagen wird darin
/// „Wayfarer-Cloud“ (ob es den schon gibt, sagt `exists`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Guess {
    pub path: String,
    pub exists: bool,
}

pub fn guess(home: Option<PathBuf>, drives: &[PathBuf]) -> Vec<Guess> {
    let mut roots: Vec<PathBuf> = Vec::new();
    for drive in drives {
        for name in ["Meine Ablage", "My Drive", "Mein Laufwerk"] {
            let p = drive.join(name);
            if p.is_dir() {
                roots.push(p);
            }
        }
    }
    if let Some(home) = home {
        let storage = home.join("Library").join("CloudStorage");
        if let Ok(entries) = fs::read_dir(&storage) {
            let mut found: Vec<PathBuf> = entries
                .flatten()
                .filter(|e| e.file_name().to_string_lossy().starts_with("GoogleDrive"))
                .map(|e| e.path())
                .collect();
            found.sort();
            for account in found {
                for name in ["Meine Ablage", "My Drive"] {
                    let p = account.join(name);
                    if p.is_dir() {
                        roots.push(p);
                    }
                }
            }
        }
        let old = home.join("Google Drive");
        if old.is_dir() {
            roots.push(old);
        }
    }
    roots
        .into_iter()
        .map(|r| {
            let p = r.join("Wayfarer-Cloud");
            Guess {
                exists: p.is_dir(),
                path: p.to_string_lossy().into_owned(),
            }
        })
        .collect()
}

/// Die Laufwerke dieses Rechners (unter Windows C: bis Z:, sonst keine).
pub fn drives() -> Vec<PathBuf> {
    if cfg!(windows) {
        (b'C'..=b'Z')
            .map(|l| PathBuf::from(format!("{}:\\", l as char)))
            .filter(|p| p.is_dir())
            .collect()
    } else {
        Vec::new()
    }
}

// ── Bilder ───────────────────────────────────────────────────────────────────

/// Was `cloud_media_mirror` kopiert hat.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mirrored {
    pub up: usize,
    pub down: usize,
}

fn images_in(dir: &Path) -> BTreeMap<String, u64> {
    let mut out = BTreeMap::new();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            if crate::media::check_name(&name).is_err() || !entry.file_type().is_ok_and(|t| t.is_file()) {
                continue;
            }
            if let Ok(meta) = entry.metadata() {
                if meta.len() > 0 {
                    out.insert(name, meta.len());
                }
            }
        }
    }
    out
}

/// Liest ein Bild mit Zeitgrenze (eine Datei auf Abruf hält nie fest) und nur, wenn es so groß
/// ist wie gerade gesehen (nie ein halb angekommenes).
fn read_image(from: &Path, size: u64) -> Option<Vec<u8>> {
    let from = from.to_path_buf();
    let bytes = with_limit(READ_LIMIT, move || {
        fs::read(&from).map_err(|_| not_there_yet())
    })
    .ok()?;
    (bytes.len() as u64 == size).then_some(bytes)
}

/// In den Cloud-Ordner: gleich unter dem endgültigen Namen, nur neu (`create_new`) – keine
/// Zwischendatei, die der Cloud-Dienst mit hochlädt. Misslingt es, bleibt nichts liegen.
fn put_new(to: &Path, bytes: &[u8]) -> io::Result<()> {
    let written = (|| {
        let mut f = fs::OpenOptions::new().write(true).create_new(true).open(to)?;
        f.write_all(bytes)?;
        f.sync_all()
    })();
    if let Err(e) = written {
        if e.kind() != io::ErrorKind::AlreadyExists {
            let _ = fs::remove_file(to);
        }
        return Err(e);
    }
    Ok(())
}

/// Bilder in beide Richtungen: nur, was auf der anderen Seite fehlt; nie löschen, nie
/// überschreiben (gleicher Name = gleiches Bild). Gelesen wird mit Zeitgrenze und nur, was so
/// groß ist wie im Verzeichnis gesehen.
pub fn mirror_media(root: &Path, file: &Path) -> Result<Mirrored, SyncError> {
    folder_there(file)?;
    let here_dir = root.join(crate::media::MEDIA_DIR);
    let there_dir = media_dir(file);
    let here = images_in(&here_dir);
    let there = images_in(&there_dir);
    let mut done = Mirrored::default();
    if !here.is_empty() {
        let _ = fs::create_dir_all(&there_dir);
    }
    for (name, size) in here.iter().filter(|(n, _)| !there.contains_key(*n)) {
        let Some(bytes) = read_image(&here_dir.join(name), *size) else {
            continue;
        };
        if put_new(&there_dir.join(name), &bytes).is_ok() {
            done.up += 1;
        }
    }
    for (name, size) in there.iter().filter(|(n, _)| !here.contains_key(*n)) {
        let Some(bytes) = read_image(&there_dir.join(name), *size) else {
            continue;
        };
        if crate::store::write_atomic(&here_dir.join(name), &bytes).is_ok() {
            done.down += 1;
        }
    }
    Ok(done)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    const FILE_ID: &str = "0123456789abcdef0123456789abcdef";

    fn texts(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs.iter().map(|(p, t)| (p.to_string(), t.to_string())).collect()
    }

    fn head_for(texts: &BTreeMap<String, String>) -> Head {
        let dir: BTreeMap<String, String> =
            texts.iter().map(|(p, t)| (p.clone(), blob_sha(t.as_bytes()))).collect();
        Head {
            format: FORMAT.into(),
            version: VERSION,
            file_id: FILE_ID.into(),
            campaign: "Nebelmark".into(),
            machine: MachineRef {
                id: "abcdef123456".into(),
                name: "PC".into(),
            },
            data_version: 10,
            data_shape: "abc".into(),
            saved_at: "2026-11-30T19:14:03Z".into(),
            stand: stand_of(&dir),
            based_on: None,
            lineage: Vec::new(),
            files: dir.len(),
            bytes: 0,
        }
    }

    fn link_for(file: &Path) -> SyncLink {
        SyncLink {
            device: "PC".into(),
            root: String::new(),
            kind: Some("datei".into()),
            file: Some(file.to_string_lossy().into_owned()),
            file_id: Some(FILE_ID.into()),
            machine: Some("abcdef123456".into()),
            ..Default::default()
        }
    }

    #[test]
    fn stand_wie_auf_der_typescript_seite() {
        let dir = BTreeMap::from([
            ("state.json".to_string(), "ce013625030ba8dba906f756967f9e9ca394464a".to_string()),
            ("campaign.json".to_string(), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391".to_string()),
            ("media/bild.png".to_string(), "x".to_string()),
        ]);
        // Derselbe Wert steht in `src/domain/__tests__/cloudFile.test.ts`.
        assert_eq!(stand_of(&dir), "a8546474e61f5c5e5d9afea90e6b1bf9bb706d0d");
    }

    #[test]
    fn packen_und_auspacken_hin_und_zurueck() {
        let t = texts(&[
            ("campaign.json", "{\"name\":\"Nebelmark\"}\n"),
            ("entities/a.json", "{\n  \"id\": \"a\",\n  \"text\": \"Zeile\\nzwei ü\"\n}\n"),
            ("state.json", ""),
        ]);
        let head = head_for(&t);
        let bytes = encode(&head, &t).unwrap();
        let pkg = decode(&bytes[..], true).unwrap();
        assert_eq!(pkg.head, head);
        assert_eq!(pkg.texts, t);
        // Ohne Inhalte: Kopf und Verzeichnis.
        let light = decode(&bytes[..], false).unwrap();
        assert!(light.texts.is_empty());
        assert_eq!(light.dir.len(), 3);
        assert_eq!(decode_head(&bytes[..]).unwrap(), head);
    }

    #[test]
    fn halbe_oder_verfaelschte_dateien_werden_nie_gelesen() {
        let t = texts(&[("state.json", "{}"), ("entities/a.json", "{\"id\":\"a\"}")]);
        let head = head_for(&t);
        let bytes = encode(&head, &t).unwrap();
        // Abgeschnitten.
        assert!(decode(&bytes[..bytes.len() / 2], true).is_err());
        // Falsche Kennung des Stands.
        let mut wrong = head.clone();
        wrong.stand = "b".repeat(40);
        assert!(decode(&encode(&wrong, &t).unwrap()[..], true).is_err());
        // Fremdes Format.
        let mut other = head.clone();
        other.format = "etwas".into();
        assert!(decode_head(&encode(&other, &t).unwrap()[..]).is_err());
        // Neuere Fassung des Formats.
        let mut newer = head;
        newer.version = VERSION + 1;
        assert_eq!(decode_head(&encode(&newer, &t).unwrap()[..]).unwrap_err().kind, "input");
        assert!(decode(&b"kein gzip"[..], false).is_err());
    }

    #[test]
    fn schreibt_ueber_zwischendatei_und_raeumt_sie_weg() {
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("Nebelmark.wayfarer");
        // Eine liegengebliebene Zwischendatei dieses Rechners.
        fs::write(temp_path(&file, "abcdef123456"), "halb").unwrap();
        let t = texts(&[("state.json", "{}")]);
        write_package(&file, "abcdef123456", &encode(&head_for(&t), &t).unwrap()).unwrap();
        assert!(!temp_path(&file, "abcdef123456").exists());
        assert_eq!(read_package(&file, true).unwrap().unwrap().texts, t);
        assert!(machines_dir(&file).is_dir());
        assert!(media_dir(&file).ends_with("Nebelmark.bilder"));
        assert!(media_dir(&file).is_dir());
        assert_eq!(list(dir.path()).unwrap().len(), 1);
    }

    #[test]
    fn ohne_cloud_ordner_ist_nichts_erreichbar_nie_leer() {
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("fehlt").join("Nebelmark.wayfarer");
        assert_eq!(read_package(&file, false).unwrap_err().kind, "offline");
        assert_eq!(peek(&file).unwrap_err().kind, "offline");
        let there = dir.path().join("Nebelmark.wayfarer");
        assert!(read_package(&there, false).unwrap().is_none());
        assert!(peek(&there).unwrap().is_none());
    }

    #[test]
    fn push_verweigert_bei_fremdem_stand_und_baut_auf_dem_erwarteten_auf() {
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("Nebelmark.wayfarer");
        let link = link_for(&file);
        // Erstes Schreiben: keine Datei erwartet.
        let first = push(
            &link,
            None,
            &[("state.json".into(), "{}".into()), ("entities/a.json".into(), "A".into())],
            &[],
            10,
            "abc",
            &[],
        )
        .unwrap();
        assert_eq!(first.head.based_on, None);
        // Noch einmal „ohne Datei“: Es liegt aber eine da.
        assert_eq!(
            push(&link, None, &[], &[], 10, "abc", &[]).err().unwrap().kind,
            "moved"
        );
        // Auf dem falschen Stand.
        assert_eq!(
            push(&link, Some(&"c".repeat(40)), &[], &[], 10, "abc", &[]).err().unwrap().kind,
            "moved"
        );
        // Auf dem richtigen: unverändertes bleibt, Gelöschtes fehlt.
        let second = push(
            &link,
            Some(&first.stand),
            &[("entities/b.json".into(), "B".into())],
            &["entities/a.json".into()],
            10,
            "abc",
            &[],
        )
        .unwrap();
        assert_eq!(second.head.based_on.as_deref(), Some(first.stand.as_str()));
        let pkg = read_package(&file, true).unwrap().unwrap();
        assert_eq!(pkg.texts, texts(&[("entities/b.json", "B"), ("state.json", "{}")]));
        // Eine fremde Kampagne gleichen Namens wird nie überschrieben.
        let mut other = link.clone();
        other.file_id = Some("f".repeat(32));
        assert_eq!(
            push(&other, Some(&second.stand), &[], &[], 10, "abc", &[]).err().unwrap().kind,
            "input"
        );
        // Neuere Version dort: nichts.
        assert_eq!(
            push(&link, Some(&second.stand), &[], &[], 9, "abc", &[]).err().unwrap().kind,
            "input"
        );
    }

    #[test]
    fn holt_aus_der_datei_und_aus_der_basis() {
        let cloud = TempDir::new().unwrap();
        let camp = TempDir::new().unwrap();
        let root = camp.path();
        let file = cloud.path().join("Nebelmark.wayfarer");
        let link = link_for(&file);
        push(&link, None, &[("state.json".into(), "neu".into())], &[], 10, "abc", &[]).unwrap();
        // Die Basis kennt eine ältere Fassung.
        let old = texts(&[("state.json", "alt")]);
        fs::create_dir_all(local::dir(root)).unwrap();
        fs::write(root.join(".abgleich").join(BASIS_FILE), encode(&head_for(&old), &old).unwrap())
            .unwrap();
        let want = BTreeSet::from([blob_sha(b"neu"), blob_sha(b"alt")]);
        fetch_into_inbox(root, &link, &want).unwrap();
        assert_eq!(local::inbox_read(root, &blob_sha(b"neu")).unwrap(), b"neu");
        assert_eq!(local::inbox_read(root, &blob_sha(b"alt")).unwrap(), b"alt");
        // Was nirgends liegt, fehlt danach im Eingang (der Lauf hält nur diesen Eintrag an).
        let gone = BTreeSet::from([blob_sha(b"nirgends")]);
        fetch_into_inbox(root, &link, &gone).unwrap();
        assert!(local::inbox_read(root, &blob_sha(b"nirgends")).is_none());
    }

    #[test]
    fn basis_folgt_dem_gemeinsamen_stand() {
        let cloud = TempDir::new().unwrap();
        let camp = TempDir::new().unwrap();
        let root = camp.path();
        let file = cloud.path().join("Nebelmark.wayfarer");
        let link = link_for(&file);
        // Hier liegt „hier“, in der Cloud „dort“; der gemeinsame Stand nennt beide Kennungen.
        fs::write(root.join("state.json"), "hier").unwrap();
        push(&link, None, &[("campaign.json".into(), "dort".into())], &[], 10, "abc", &[]).unwrap();
        let stand = Stand {
            files: Some(BTreeMap::from([
                ("state.json".into(), blob_sha(b"hier")),
                ("campaign.json".into(), blob_sha(b"dort")),
            ])),
            ..Default::default()
        };
        local::write_stand(root, &stand).unwrap();
        refresh_basis(root, &link, None).unwrap();
        let basis = read_basis(root).unwrap();
        assert_eq!(basis.texts, texts(&[("campaign.json", "dort"), ("state.json", "hier")]));
        // Ohne gemeinsamen Stand verschwindet sie.
        local::write_stand(root, &Stand::default()).unwrap();
        refresh_basis(root, &link, None).unwrap();
        assert!(read_basis(root).is_none());
    }

    #[test]
    fn bilder_nur_fehlende_nie_ueberschreiben() {
        let cloud = TempDir::new().unwrap();
        let camp = TempDir::new().unwrap();
        let file = cloud.path().join("Nebelmark.wayfarer");
        let here = camp.path().join("media");
        let there = media_dir(&file);
        fs::create_dir_all(&here).unwrap();
        fs::create_dir_all(&there).unwrap();
        fs::write(here.join("a.png"), "AAA").unwrap();
        fs::write(here.join("gleich.png"), "hier").unwrap();
        fs::write(there.join("gleich.png"), "dort!").unwrap();
        fs::write(there.join("b.jpg"), "BBB").unwrap();
        fs::write(there.join("notiz.txt"), "nein").unwrap();
        let done = mirror_media(camp.path(), &file).unwrap();
        assert_eq!(done, Mirrored { up: 1, down: 1 });
        assert_eq!(fs::read(there.join("a.png")).unwrap(), b"AAA");
        assert_eq!(fs::read(here.join("b.jpg")).unwrap(), b"BBB");
        assert_eq!(fs::read(here.join("gleich.png")).unwrap(), b"hier");
        assert_eq!(fs::read(there.join("gleich.png")).unwrap(), b"dort!");
        assert!(!here.join("notiz.txt").exists());
    }

    fn s(n: u32) -> String {
        format!("{n:040x}")
    }

    #[test]
    fn baut_auf_dem_gesehenen_auf() {
        let mut h = at(&s(5), &[s(1), s(2)]);
        assert!(descends_from(None, &h));
        assert!(descends_from(Some(&s(5)), &h));
        assert!(descends_from(Some(&s(1)), &h));
        assert!(!descends_from(Some(&s(9)), &h));
        h.based_on = Some(s(9));
        assert!(descends_from(Some(&s(9)), &h));
    }

    #[test]
    fn ohne_kette_vergisst_ein_fremder_stand_den_gemeinsamen() {
        let camp = tempfile::tempdir().unwrap();
        let root = camp.path();
        fs::create_dir_all(local::dir(root)).unwrap();
        let file = camp.path().join("x.wayfarer");
        let link = link_for(&file);
        let mut stand = local::read_stand(root).unwrap_or_default();
        stand.files = Some(BTreeMap::from([("state.json".to_string(), s(7))]));
        local::write_stand(root, &stand).unwrap();
        // Baut auf dem Gesehenen auf: bleibt.
        follow_chain(root, &link, Some(&s(1)), &at(&s(2), &[s(1)])).unwrap();
        assert!(local::read_stand(root).unwrap().files.is_some());
        // Baut nicht darauf auf: kein gemeinsamer Stand mehr.
        follow_chain(root, &link, Some(&s(1)), &at(&s(3), &[s(8)])).unwrap();
        assert!(local::read_stand(root).unwrap().files.is_none());
    }

    #[test]
    fn cloud_ordner_nur_unter_vorhandenem_anlegen() {
        let dir = tempfile::tempdir().unwrap();
        let ok = dir.path().join("Wayfarer-Cloud");
        make_folder(&ok).unwrap();
        assert!(ok.is_dir());
        make_folder(&ok).unwrap();
        let missing = dir.path().join("weg").join("Wayfarer-Cloud");
        assert_eq!(make_folder(&missing).unwrap_err().kind, "offline");
        assert!(!missing.exists());
    }

    #[test]
    fn zweite_fassung_verwerfen_ohne_zu_loeschen() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("Elaris.wayfarer");
        let copy = dir.path().join("Elaris (1).wayfarer");
        fs::write(&file, "original").unwrap();
        fs::write(&copy, "kopie").unwrap();
        let aside = discard(&copy).unwrap();
        assert_eq!(aside, dir.path().join(DISCARD_DIR).join("Elaris (1).wayfarer"));
        assert!(!copy.exists());
        // Gleicher Name noch einmal: nie überschreiben.
        fs::write(&copy, "kopie 2").unwrap();
        let again = discard(&copy).unwrap();
        assert_eq!(again, dir.path().join(DISCARD_DIR).join("Elaris (1) 2.wayfarer"));
        assert_eq!(fs::read_to_string(&aside).unwrap(), "kopie");
    }


    fn at(stand: &str, lineage: &[String]) -> Head {
        let mut h = head_for(&BTreeMap::new());
        h.stand = stand.to_string();
        h.lineage = lineage.to_vec();
        h
    }

    #[test]
    fn urteil_ueber_die_eigene_kette_wie_auf_der_typescript_seite() {
        let chain = Chain {
            version: 1,
            anchor: Some(s(1)),
            links: vec![
                ChainLink { stand: s(2), files: BTreeMap::new() },
                ChainLink { stand: s(3), files: BTreeMap::new() },
            ],
        };
        let tip = Some(s(3));
        assert_eq!(chain_verdict(None, tip.as_deref(), &at(&s(9), &[])), ChainVerdict::None);
        assert_eq!(chain_verdict(Some(&chain), tip.as_deref(), &at(&s(3), &[s(1)])), ChainVerdict::None);
        assert_eq!(chain_verdict(Some(&chain), Some(&s(7)), &at(&s(8), &[s(7)])), ChainVerdict::Stale);
        assert_eq!(
            chain_verdict(Some(&chain), tip.as_deref(), &at(&s(9), &[s(1), s(2), s(3), s(8)])),
            ChainVerdict::Confirmed
        );
        assert_eq!(
            chain_verdict(Some(&chain), tip.as_deref(), &at(&s(9), &[s(1)])),
            ChainVerdict::Diverged(Some(s(1)))
        );
        assert_eq!(
            chain_verdict(Some(&chain), tip.as_deref(), &at(&s(9), &[s(1), s(2), s(8)])),
            ChainVerdict::Diverged(Some(s(2)))
        );
        assert_eq!(
            chain_verdict(Some(&chain), tip.as_deref(), &at(&s(9), &[s(7)])),
            ChainVerdict::Diverged(None)
        );
    }

    #[test]
    fn der_kopf_nennt_hoechstens_lineage_max_vorgaenger() {
        assert!(lineage_after(None, &[]).is_empty());
        let long: Vec<String> = (1..=LINEAGE_MAX as u32).map(s).collect();
        let next = lineage_after(Some(&at(&s(LINEAGE_MAX as u32 + 1), &long)), &[]);
        assert_eq!(next.len(), LINEAGE_MAX);
        assert_eq!(next.last(), Some(&s(LINEAGE_MAX as u32 + 1)));
        assert_eq!(next[0], s(2));
    }

    #[test]
    fn die_kette_waechst_und_ihr_anfang_rueckt_nach() {
        let cloud = TempDir::new().unwrap();
        let camp = TempDir::new().unwrap();
        let root = camp.path();
        fs::create_dir_all(local::dir(root)).unwrap();
        let file = cloud.path().join("Nebelmark.wayfarer");
        let link = link_for(&file);
        let first = push(&link, None, &[("state.json".into(), "0".into())], &[], 10, "abc", &[]).unwrap();
        let x = first.stand.clone();
        // Ein anderer Rechner hat X geschrieben; dieser schreibt viele Male darauf.
        let mut expected = x.clone();
        let mut stands = Vec::new();
        for i in 1..=(CHAIN_MAX + 5) {
            let contents = vec![("state.json".to_string(), i.to_string())];
            let written = push(&link, Some(&expected), &contents, &[], 10, "abc", &[]).unwrap();
            record_own(root, &link, &contents, &[], &written).unwrap();
            expected = written.stand.clone();
            stands.push(written.stand);
        }
        let chain = read_chain(root).unwrap();
        assert_eq!(chain.tip(), Some(expected.as_str()));
        assert!(chain.links.len() <= CHAIN_MAX);
        // Jeder Stand der Kette lässt sich wieder zusammensetzen.
        let anchor = chain.anchor.clone().unwrap();
        let k = stands.iter().position(|s| *s == anchor).unwrap();
        assert_eq!(
            chain_texts_at(root, &chain, &anchor).unwrap()["state.json"],
            (k + 1).to_string()
        );
        assert_eq!(chain_texts_at(root, &chain, &expected).unwrap()["state.json"], (CHAIN_MAX + 5).to_string());
        // Schreibt er auf einem fremden Stand, beginnt die Kette neu.
        let contents = vec![("entities/a.json".to_string(), "A".to_string())];
        let other = push(&link, Some(&expected), &contents, &[], 10, "abc", &[]).unwrap();
        let mut written = other;
        written.head.based_on = Some(s(42));
        record_own(root, &link, &contents, &[], &written).unwrap();
        let chain = read_chain(root).unwrap();
        assert_eq!(chain.anchor, Some(s(42)));
        assert_eq!(chain.links.len(), 1);
    }

    #[test]
    fn eingearbeitete_staende_stehen_vor_dem_letzten_vorgaenger() {
        let prev = at(&s(5), &[s(1), s(2)]);
        let next = lineage_after(Some(&prev), &[s(2), s(7), s(5), s(8), s(7)]);
        assert_eq!(next, vec![s(1), s(2), s(7), s(8), s(5)]);
        assert_eq!(lineage_after(None, &[s(3)]), vec![s(3)]);
    }

    /// Ein Rechner schrieb ohne Netz auf einem alten Stand; der andere war schneller. Nach dem
    /// Zusammenführen nennt der nächste Stand den eigenen von damals – eine zweite Fassung davon
    /// gilt dann als enthalten.
    #[test]
    fn nach_dem_auseinanderlaufen_nennt_der_naechste_stand_den_eigenen() {
        let cloud = TempDir::new().unwrap();
        let camp = TempDir::new().unwrap();
        let root = camp.path();
        fs::create_dir_all(local::dir(root)).unwrap();
        let file = cloud.path().join("Nebelmark.wayfarer");
        let link = link_for(&file);
        let o0 = push(&link, None, &[("state.json".into(), "0".into())], &[], 10, "abc", &[]).unwrap();
        // Dieser Rechner schreibt C auf O0 (ohne Netz, die Datei hier ist seine eigene Sicht).
        let contents = vec![("entities/c.json".to_string(), "C".to_string())];
        let c = push(&link, Some(&o0.stand), &contents, &[], 10, "abc", &[]).unwrap();
        record_own(root, &link, &contents, &[], &c).unwrap();
        // Der Cloud-Dienst behält den Stand des anderen: P1 auf O0.
        let mut p1_texts = texts(&[("state.json", "0"), ("entities/p.json", "P")]);
        let p1_dir: BTreeMap<String, String> =
            p1_texts.iter().map(|(p, t)| (p.clone(), blob_sha(t.as_bytes()))).collect();
        let mut p1 = head_for(&p1_texts);
        p1.stand = stand_of(&p1_dir);
        p1.based_on = Some(o0.stand.clone());
        p1.lineage = vec![o0.stand.clone()];
        fs::write(&file, encode(&p1, &p1_texts).unwrap()).unwrap();
        follow_chain(root, &link, Some(&c.stand), &p1).unwrap();
        assert_eq!(read_merged(root, &link), vec![c.stand.clone()]);
        // Der zusammengeführte Stand: nennt C vor P1.
        p1_texts.insert("entities/c.json".into(), "C".into());
        let merged = read_merged(root, &link);
        let b2 = push(&link, Some(&p1.stand), &contents, &[], 10, "abc", &merged).unwrap();
        assert_eq!(b2.head.lineage, vec![o0.stand.clone(), c.stand.clone(), p1.stand.clone()]);
        // Eine andere Verbindung kennt die Liste nicht.
        let mut other = link.clone();
        other.file_id = Some("f".repeat(32));
        assert!(read_merged(root, &other).is_empty());
    }

    #[test]
    fn ein_aelterer_stand_derselben_reihe_wird_abgewartet() {
        let cloud = TempDir::new().unwrap();
        let camp = TempDir::new().unwrap();
        let root = camp.path();
        fs::create_dir_all(local::dir(root)).unwrap();
        let file = cloud.path().join("Nebelmark.wayfarer");
        let link = link_for(&file);
        let s1 = push(&link, None, &[("state.json".into(), "1".into())], &[], 10, "abc", &[]).unwrap();
        let old_bytes = fs::read(&file).unwrap();
        push(&link, Some(&s1.stand), &[("state.json".into(), "2".into())], &[], 10, "abc", &[])
            .unwrap();
        let mut stand = Some(Stand {
            files: Some(BTreeMap::new()),
            ..Default::default()
        });
        assert!(matches!(look(root, &link, &mut stand).unwrap(), Look::Ours(..)));
        let seen = stand.as_ref().unwrap().seen.clone().unwrap().commit;
        // Der Cloud-Dienst zeigt kurz den älteren Stand: abwarten, das Gesehene bleibt.
        fs::write(&file, &old_bytes).unwrap();
        assert!(matches!(look(root, &link, &mut stand).unwrap(), Look::Behind(..)));
        assert_eq!(stand.as_ref().unwrap().seen.as_ref().unwrap().commit, seen);
        // Ein fremder Stand ist nie „älter“.
        assert!(!is_older(root, &link, &seen, &s(9)));
    }

    #[test]
    fn eine_zweite_fassung_findet_ihren_gemeinsamen_stand() {
        let cloud = TempDir::new().unwrap();
        let camp = TempDir::new().unwrap();
        let root = camp.path();
        fs::create_dir_all(local::dir(root)).unwrap();
        let file = cloud.path().join("Nebelmark.wayfarer");
        let copy = cloud.path().join("Nebelmark (1).wayfarer");
        let link = link_for(&file);
        let contents = vec![("state.json".to_string(), "0".to_string())];
        let o0 = push(&link, None, &contents, &[], 10, "abc", &[]).unwrap();
        record_own(root, &link, &contents, &[], &o0).unwrap();
        fs::write(root.join("state.json"), "0").unwrap();
        // Die Kopie baut auf O0 auf.
        let copy_texts = texts(&[("state.json", "0"), ("entities/k.json", "K")]);
        let mut head = head_for(&copy_texts);
        head.based_on = Some(o0.stand.clone());
        head.lineage = vec![o0.stand.clone()];
        fs::write(&copy, encode(&head, &copy_texts).unwrap()).unwrap();
        let scan = copy_scan(root, &link, &copy).unwrap();
        assert_eq!(
            scan.base,
            Some(BTreeMap::from([("state.json".to_string(), blob_sha(b"0"))]))
        );
        assert_eq!(scan.stands, vec![o0.stand.clone(), head.stand.clone()]);
        assert_eq!(scan.files.len(), 2);
        // Was hier schon so liegt, braucht nicht in den Eingang; die neue Fassung schon.
        assert_eq!(local::inbox_read(root, &blob_sha(b"K")).unwrap(), b"K");
        // Ein Stand, den hier niemand kennt: kein gemeinsamer Stand.
        head.lineage = vec![s(9)];
        head.based_on = Some(s(9));
        fs::write(&copy, encode(&head, &copy_texts).unwrap()).unwrap();
        assert_eq!(copy_scan(root, &link, &copy).unwrap().base, None);
        // Nie die Datei selbst, nie etwas aus einem anderen Ordner.
        assert_eq!(copy_scan(root, &link, &file).unwrap_err().kind, "input");
    }

    #[test]
    fn bilder_halb_angekommen_werden_nicht_geholt() {
        let camp = TempDir::new().unwrap();
        let img = camp.path().join("a.png");
        fs::write(&img, "AAAA").unwrap();
        assert_eq!(read_image(&img, 4).as_deref(), Some(&b"AAAA"[..]));
        assert!(read_image(&img, 9).is_none());
        // In den Cloud-Ordner: nur neu, nie überschreiben, keine Zwischendatei.
        let to = camp.path().join("b.png");
        put_new(&to, b"BB").unwrap();
        assert!(put_new(&to, b"CCC").is_err());
        assert_eq!(fs::read(&to).unwrap(), b"BB");
        assert_eq!(fs::read_dir(camp.path()).unwrap().count(), 2);
    }

    #[test]
    fn schlaegt_google_drive_vor() {
        let dir = TempDir::new().unwrap();
        let drive = dir.path().join("G");
        fs::create_dir_all(drive.join("Meine Ablage").join("Wayfarer-Cloud")).unwrap();
        let home = dir.path().join("home");
        fs::create_dir_all(home.join("Library/CloudStorage/GoogleDrive-a@b.de/My Drive")).unwrap();
        let found = guess(Some(home), &[drive]);
        assert_eq!(found.len(), 2);
        assert!(found[0].exists && found[0].path.ends_with("Wayfarer-Cloud"));
        assert!(!found[1].exists);
    }

    #[test]
    fn prueft_pfad_und_kennung() {
        assert!(check_file("relativ.wayfarer").is_err());
        let dir = TempDir::new().unwrap();
        assert!(check_file(&dir.path().join("x.json").to_string_lossy()).is_err());
        assert!(check_file(&dir.path().join("x.wayfarer").to_string_lossy()).is_ok());
        assert!(is_file_id(FILE_ID));
        assert!(!is_file_id("ABC"));
    }
}
