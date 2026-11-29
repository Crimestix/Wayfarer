//! Vollständige Kopie einer Kampagne (F19): alle Dateien des Kampagnenordners – JSON und Bilder
//! unter `media/` – in einen neuen Ordner. Das ist der vollständige Rückfall; die JSON-Sicherung
//! enthält keine Bilder. Ausgelassen wird, was die Kopie nicht haben darf: der Zustand des
//! Abgleichs (`.abgleich/` – eine geöffnete Kopie würde sonst als dieselbe Kampagne abgleichen).
//! Der beiseitegelegte Stand des Testmodus (`testmodus*.json`) geht mit: Läuft der Testmodus,
//! steht der echte Stand nur dort – die Kopie öffnet sich dann im Testmodus, und ausgeschaltet gilt
//! in ihr der echte Stand. Ebenso ausgelassen: die Zeichen der Rechner (`rechner-*.json`) – eine
//! Kopie ist kein Rechner, der gerade geöffnet hat. Der Zugangsschlüssel liegt nie im Ordner. Wiederhergestellt wird, indem
//! man die Kopie als Kampagne öffnet.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;

use crate::store;

/// Was in die Kopie ging.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CopyReport {
    /// Der neu angelegte Ordner der Kopie.
    pub folder: String,
    pub files: u64,
    /// Davon Bilder unter `media/`.
    pub media: u64,
    pub bytes: u64,
}

/// Die Ordner, die `copy_campaign` seit dem Start angelegt hat. Nur sie darf `discard_copy` wieder
/// löschen – nie einen Ordner, den die Oberfläche bloß nennt.
static MADE: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

/// Bleibt in der Kopie außen vor (`top`: oben im Kampagnenordner).
fn skipped(name: &str, top: bool) -> bool {
    name == crate::sync::local::DIR || (top && store::is_machine_file(name))
}

/// Kopiert die Kampagne `root` in einen neuen Unterordner von `target`. Der Name des neuen
/// Ordners ist `name`; gibt es ihn schon, wird ein Zähler angehängt – nie wird etwas
/// überschrieben. `target` darf nicht im Kampagnenordner liegen.
pub fn copy_campaign(root: &str, target: &str, name: &str) -> Result<CopyReport, String> {
    let root = store::check_root(root)?;
    let target = store::check_root(target)
        .map_err(|_| "Der Zielordner für die Kopie ist nicht erreichbar.".to_string())?;
    if target.starts_with(&root) {
        return Err("Die Kopie darf nicht im Kampagnenordner selbst liegen – wähle einen Ordner daneben.".into());
    }
    let base = clean_name(name);
    let mut folder = target.join(&base);
    let mut n = 2;
    while folder.exists() {
        folder = target.join(format!("{base} ({n})"));
        n += 1;
    }
    fs::create_dir(&folder).map_err(|e| format!("Der Ordner für die Kopie ließ sich nicht anlegen: {e}"))?;
    let mut report = CopyReport {
        folder: folder.to_string_lossy().into_owned(),
        files: 0,
        media: 0,
        bytes: 0,
    };
    if let Err(error) = copy_dir(&root, &folder, true, false, &mut report) {
        // Eine halbe Kopie wäre ein falscher Rückfall: weg damit.
        let _ = fs::remove_dir_all(&folder);
        return Err(error);
    }
    if let Ok(mut made) = MADE.lock() {
        made.push(folder);
    }
    Ok(report)
}

/// Löscht eine Kopie wieder, die die Prüfung nicht bestanden hat oder nicht gebraucht wird (Umziehen,
/// Cloud-Ordner C4) – sonst käme eine fehlerhafte Kopie über die Cloud auf den anderen Rechner.
/// Gelöscht wird nur ein Ordner, den `copy_campaign` seit dem Start selbst angelegt hat.
pub fn discard_copy(folder: &str) -> Result<(), String> {
    let wanted = PathBuf::from(folder);
    let mut made = MADE.lock().map_err(|_| "Die Kopie ließ sich nicht löschen.".to_string())?;
    let Some(at) = made.iter().position(|f| *f == wanted) else {
        return Err("Diesen Ordner hat Wayfarer nicht eben selbst angelegt – er bleibt liegen.".into());
    };
    if wanted.exists() {
        fs::remove_dir_all(&wanted).map_err(|e| format!("Die Kopie ließ sich nicht löschen: {e}"))?;
    }
    made.remove(at);
    Ok(())
}

fn copy_dir(from: &Path, to: &Path, top: bool, in_media: bool, report: &mut CopyReport) -> Result<(), String> {
    let entries = fs::read_dir(from).map_err(|e| format!("Ein Ordner der Kampagne ließ sich nicht lesen: {e}"))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("Ein Ordner der Kampagne ließ sich nicht lesen: {e}"))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if skipped(&name, top) {
            continue;
        }
        let kind = entry.file_type().map_err(|e| format!("„{name}“ ließ sich nicht lesen: {e}"))?;
        let source = entry.path();
        let dest: PathBuf = to.join(&name);
        if kind.is_dir() {
            fs::create_dir(&dest).map_err(|e| format!("Der Ordner „{name}“ ließ sich nicht anlegen: {e}"))?;
            copy_dir(&source, &dest, false, in_media || (top && name == crate::media::MEDIA_DIR), report)?;
        } else if kind.is_file() {
            let bytes = fs::copy(&source, &dest).map_err(|e| format!("„{name}“ ließ sich nicht kopieren: {e}"))?;
            report.files += 1;
            report.bytes += bytes;
            if in_media {
                report.media += 1;
            }
        }
        // Verknüpfungen werden nicht verfolgt: Die Kopie enthält nur, was wirklich im Ordner liegt.
    }
    Ok(())
}

/// Ein Ordnername ohne Zeichen, die ein Dateisystem nicht mag.
fn clean_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if "<>:\"/\\|?*".contains(c) || c.is_control() { '-' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').trim();
    if trimmed.is_empty() {
        "Kampagne – Kopie".to_string()
    } else {
        trimmed.chars().take(80).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn write(path: &Path, text: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    #[test]
    fn kopiert_daten_und_bilder_ohne_abgleich() {
        let campaign = TempDir::new().unwrap();
        let elsewhere = TempDir::new().unwrap();
        write(&campaign.path().join("campaign.json"), "{}");
        write(&campaign.path().join("entities/a.json"), "{}");
        write(&campaign.path().join("media/bild.webp"), "BILD");
        write(&campaign.path().join(".abgleich/stand.json"), "{}");
        write(&campaign.path().join("rechner-ab12cd34ef56.json"), "{}");
        write(&campaign.path().join("rechner-ab12cd34ef56 (1).json"), "{}");
        let report = copy_campaign(
            campaign.path().to_str().unwrap(),
            elsewhere.path().to_str().unwrap(),
            "Elaris – Kopie",
        )
        .unwrap();
        let folder = Path::new(&report.folder);
        assert_eq!(report.files, 3);
        assert_eq!(report.media, 1);
        assert_eq!(fs::read_to_string(folder.join("media/bild.webp")).unwrap(), "BILD");
        assert!(folder.join("entities/a.json").is_file());
        assert!(!folder.join(".abgleich").exists());
        assert!(!folder.join("rechner-ab12cd34ef56.json").exists());
        assert!(!folder.join("rechner-ab12cd34ef56 (1).json").exists());
    }

    #[test]
    fn loescht_nur_selbst_angelegte_kopien() {
        let campaign = TempDir::new().unwrap();
        let elsewhere = TempDir::new().unwrap();
        write(&campaign.path().join("campaign.json"), "{}");
        write(&campaign.path().join("media/bild.webp"), "BILD");
        let foreign = elsewhere.path().join("Fremd");
        write(&foreign.join("campaign.json"), "{}");
        assert!(discard_copy(foreign.to_str().unwrap()).is_err());
        assert!(foreign.join("campaign.json").is_file());
        let report = copy_campaign(
            campaign.path().to_str().unwrap(),
            elsewhere.path().to_str().unwrap(),
            "Umzug",
        )
        .unwrap();
        assert!(Path::new(&report.folder).is_dir());
        discard_copy(&report.folder).unwrap();
        assert!(!Path::new(&report.folder).exists());
        // Einmal gelöscht, gilt der Ordner nicht mehr als eigene Kopie.
        assert!(discard_copy(&report.folder).is_err());
        assert!(campaign.path().join("media/bild.webp").is_file());
    }

    #[test]
    fn im_testmodus_geht_der_beiseitegelegte_echte_stand_mit() {
        // Solange der Testmodus läuft, liegt der echte Stand nur in den testmodus-Dateien.
        let campaign = TempDir::new().unwrap();
        let elsewhere = TempDir::new().unwrap();
        write(&campaign.path().join("campaign.json"), "{}");
        write(&campaign.path().join("testmodus.json"), "{\"parts\":1}");
        write(&campaign.path().join("testmodus-0001.json"), "ECHT");
        let report = copy_campaign(
            campaign.path().to_str().unwrap(),
            elsewhere.path().to_str().unwrap(),
            "Elaris – Kopie",
        )
        .unwrap();
        let folder = Path::new(&report.folder);
        assert_eq!(report.files, 3);
        assert!(folder.join("testmodus.json").is_file());
        assert_eq!(fs::read_to_string(folder.join("testmodus-0001.json")).unwrap(), "ECHT");
    }

    #[test]
    fn ueberschreibt_nie_und_kopiert_nicht_in_sich_selbst() {
        let campaign = TempDir::new().unwrap();
        let elsewhere = TempDir::new().unwrap();
        write(&campaign.path().join("campaign.json"), "{}");
        let root = campaign.path().to_str().unwrap();
        let first = copy_campaign(root, elsewhere.path().to_str().unwrap(), "Kopie").unwrap();
        let second = copy_campaign(root, elsewhere.path().to_str().unwrap(), "Kopie").unwrap();
        assert_ne!(first.folder, second.folder);
        assert!(second.folder.ends_with("Kopie (2)"));
        let inside = campaign.path().join("sicherungen");
        fs::create_dir(&inside).unwrap();
        assert!(copy_campaign(root, inside.to_str().unwrap(), "Kopie").is_err());
    }
}
