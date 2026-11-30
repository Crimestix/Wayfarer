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
//! Dieselbe Rechnung (Kopf, Kennung des Stands, Namen) steht in `src/domain/cloudFile.ts`.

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
        // Unter Windows kann ein Cloud-Dienst die Datei kurz festhalten.
        let mut attempt = 0;
        loop {
            match fs::rename(&temp, file) {
                Err(e) if attempt < 8 && e.kind() == io::ErrorKind::PermissionDenied => {
                    attempt += 1;
                    std::thread::sleep(Duration::from_millis(50 * attempt));
                }
                result => return result,
            }
        }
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
/// kommen aus `fresh` (eben geschrieben), der alten Basis, dem Eingang, den Dateien hier und
/// zuletzt aus der Datei im Cloud-Ordner. Was nirgends liegt, fehlt still (dann holt sie der
/// nächste Lauf erneut).
pub fn refresh_basis(
    root: &Path,
    link: &SyncLink,
    fresh: Option<&BTreeMap<String, String>>,
) -> Result<(), SyncError> {
    let Some(base) = local::read_stand(root).and_then(|s| s.files) else {
        let _ = fs::remove_file(basis_path(root));
        return Ok(());
    };
    let old = read_basis(root);
    if old.as_ref().is_some_and(|p| p.dir == base) {
        return Ok(());
    }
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
                for (path, sha) in missing {
                    if cloud.dir.get(&path) == Some(&sha) {
                        texts.insert(path.clone(), cloud.texts[&path].clone());
                    }
                }
            }
        }
    }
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
        files: dir.len(),
        bytes: texts.values().map(|t| t.len() as u64).sum(),
    };
    let bytes = encode(&head, &texts)?;
    crate::store::write_atomic(&basis_path(root), &bytes)
        .map_err(|e| SyncError::new("local", format!("Der gemeinsame Stand ließ sich nicht sichern: {e}")))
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
}

/// Sieht in die Datei; merkt das Gesehene im gemeinsamen Stand (wie bei GitHub).
pub fn look(link: &SyncLink, stand: &mut Option<Stand>) -> Result<Look, SyncError> {
    let file = file_of(link)?;
    let Some(pkg) = read_package_limited(&file, false)? else {
        return Ok(Look::Empty);
    };
    if link.file_id.as_deref() != Some(pkg.head.file_id.as_str()) {
        return Ok(Look::Foreign);
    }
    if let Some(s) = stand.as_mut() {
        s.max_version = s.max_version.max(pkg.head.data_version);
        s.seen = Some(seen_of(&pkg.head, &pkg.dir));
    }
    Ok(Look::Ours(pkg.head, pkg.dir))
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

/// Holt Fassungen nach Kennung in den Eingang: erst aus der Datei im Cloud-Ordner, dann aus der
/// Basis. Was nirgends liegt, ist ein Fehler.
pub fn fetch_into_inbox(root: &Path, link: &SyncLink, missing: &BTreeSet<String>) -> Result<(), SyncError> {
    let mut left = missing.clone();
    let file = file_of(link)?;
    if let Some(pkg) = read_package_limited(&file, true)? {
        if link.file_id.as_deref() == Some(pkg.head.file_id.as_str()) {
            for (path, text) in &pkg.texts {
                let sha = &pkg.dir[path];
                if left.remove(sha) {
                    local::inbox_write(root, sha, text.as_bytes())?;
                }
            }
        }
    }
    if !left.is_empty() {
        if let Some(basis) = read_basis(root) {
            for (path, text) in &basis.texts {
                let sha = &basis.dir[path];
                if left.remove(sha) {
                    local::inbox_write(root, sha, text.as_bytes())?;
                }
            }
        }
    }
    if left.is_empty() {
        Ok(())
    } else {
        Err(SyncError::new(
            "server",
            "Eine Fassung fehlt im Cloud-Ordner. Wayfarer versucht es gleich noch einmal.",
        ))
    }
}

/// Was `push` geschrieben hat.
pub struct Written {
    pub stand: String,
    pub head: Head,
    pub texts: BTreeMap<String, String>,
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
    Ok(Written { stand, head, texts })
}

/// Nach dem Schreiben: der gemeinsame Stand und das Gesehene (wie bei GitHub nach dem Umschalten).
pub fn after_push(
    root: &Path,
    had_base: bool,
    contents: &[(String, String)],
    deletes: &[String],
    written: &Written,
) -> Result<(), SyncError> {
    let mut fresh = local::read_stand(root).unwrap_or_default();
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
    local::write_stand(root, &fresh)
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

fn copy_into(from: &Path, to: &Path) -> io::Result<()> {
    let bytes = fs::read(from)?;
    crate::store::write_atomic(to, &bytes)
}

/// Bilder in beide Richtungen: nur, was auf der anderen Seite fehlt; nie löschen, nie
/// überschreiben (gleicher Name = gleiches Bild).
pub fn mirror_media(root: &Path, file: &Path) -> Result<Mirrored, SyncError> {
    folder_there(file)?;
    let here_dir = root.join(crate::media::MEDIA_DIR);
    let there_dir = media_dir(file);
    let here = images_in(&here_dir);
    let there = images_in(&there_dir);
    let mut done = Mirrored::default();
    for name in here.keys().filter(|n| !there.contains_key(*n)) {
        if copy_into(&here_dir.join(name), &there_dir.join(name)).is_ok() {
            done.up += 1;
        }
    }
    for name in there.keys().filter(|n| !here.contains_key(*n)) {
        if copy_into(&there_dir.join(name), &here_dir.join(name)).is_ok() {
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
        )
        .unwrap();
        assert_eq!(first.head.based_on, None);
        // Noch einmal „ohne Datei“: Es liegt aber eine da.
        assert_eq!(
            push(&link, None, &[], &[], 10, "abc").err().unwrap().kind,
            "moved"
        );
        // Auf dem falschen Stand.
        assert_eq!(
            push(&link, Some(&"c".repeat(40)), &[], &[], 10, "abc").err().unwrap().kind,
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
        )
        .unwrap();
        assert_eq!(second.head.based_on.as_deref(), Some(first.stand.as_str()));
        let pkg = read_package(&file, true).unwrap().unwrap();
        assert_eq!(pkg.texts, texts(&[("entities/b.json", "B"), ("state.json", "{}")]));
        // Eine fremde Kampagne gleichen Namens wird nie überschrieben.
        let mut other = link.clone();
        other.file_id = Some("f".repeat(32));
        assert_eq!(
            push(&other, Some(&second.stand), &[], &[], 10, "abc").err().unwrap().kind,
            "input"
        );
        // Neuere Version dort: nichts.
        assert_eq!(
            push(&link, Some(&second.stand), &[], &[], 9, "abc").err().unwrap().kind,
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
        push(&link, None, &[("state.json".into(), "neu".into())], &[], 10, "abc").unwrap();
        // Die Basis kennt eine ältere Fassung.
        let old = texts(&[("state.json", "alt")]);
        fs::create_dir_all(local::dir(root)).unwrap();
        fs::write(root.join(".abgleich").join(BASIS_FILE), encode(&head_for(&old), &old).unwrap())
            .unwrap();
        let want = BTreeSet::from([blob_sha(b"neu"), blob_sha(b"alt")]);
        fetch_into_inbox(root, &link, &want).unwrap();
        assert_eq!(local::inbox_read(root, &blob_sha(b"neu")).unwrap(), b"neu");
        assert_eq!(local::inbox_read(root, &blob_sha(b"alt")).unwrap(), b"alt");
        let gone = BTreeSet::from([blob_sha(b"nirgends")]);
        assert_eq!(fetch_into_inbox(root, &link, &gone).unwrap_err().kind, "server");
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
        push(&link, None, &[("campaign.json".into(), "dort".into())], &[], 10, "abc").unwrap();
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
