//! Einstellungen der App auf diesem Rechner – bewusst NICHT im Kampagnenordner, denn jeder
//! Rechner hat seinen eigenen Pfad zum Kampagnenordner.

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::store::write_atomic;

pub const CONFIG_FILE: &str = "config.json";

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    /// Der zuletzt geöffnete Kampagnenordner.
    #[serde(default)]
    pub campaign_dir: Option<String>,
    /// Die zuletzt offene Adresse der App (Weiterarbeiten nach dem Neustart) – nur auf diesem
    /// Rechner, nie im Spielstand. Fehlt sie, steht sie auch nicht in der Datei.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_route: Option<String>,
    /// Kennung dieses Rechners für sein Zeichen im Kampagnenordner (`rechner-<kennung>.json`,
    /// `src/domain/cloudFolder.ts`). Einmal vergeben, dann fest.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub machine_id: Option<String>,
    /// Eigener Name dieses Rechners („PC“, „MacBook“ …); fehlt er, gilt die Vorgabe des Systems.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub machine_name: Option<String>,
    /// Die Leiste links breit (mit allen Namen) statt schmal – eine Ansicht dieses Rechners,
    /// nie im Spielstand (`src/shell/railView.ts`). Fehlt sie, gilt schmal.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rail_wide: Option<bool>,
    /// Das Gesicht der App: „prep“ (Vorbereiten, die schlanke Schreib-Ansicht) oder „lead“
    /// (Leiten, das ganze Wayfarer) – eine Ansicht dieses Rechners, nie im Spielstand
    /// (`src/shell/face.ts`). Fehlt es, gilt Leiten.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub face: Option<String>,
    /// Die eingeschalteten Werkzeuge (`src/shell/tools.ts`) – eine Arbeitsweise dieses Rechners,
    /// nie im Spielstand. Fehlt die Liste, ist alles aus (und der Spieltisch weist darauf hin).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tools: Option<Vec<String>>,
    /// Dunkel („dark“) oder hell („light“) – eine Ansicht dieses Rechners, nie im Spielstand
    /// (`src/shell/theme.ts`). Fehlt sie, gilt dunkel.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub theme: Option<String>,
}

/// Höchstens so viele Zeichen hat der Name eines Rechners (`MACHINE_NAME_MAX`).
const MACHINE_NAME_MAX: usize = 40;

fn valid_machine_id(id: &str) -> bool {
    (6..=32).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
}

/// Die neuen Einstellungen aus den alten und dem, was `config_set` bringt. Ordner und Adresse
/// ersetzen das Bisherige (fehlt die Adresse, gibt es keine); Kennung und Name des Rechners
/// bleiben, wenn sie fehlen – so löscht das Merken eines Ordners nie den Namen. Ein leerer Name
/// heißt „Vorgabe“; eine ungültige Kennung zählt nicht. Die Breite der Leiste bleibt ebenso, wenn
/// sie fehlt.
pub fn merged(
    old: &AppConfig,
    campaign_dir: Option<String>,
    last_route: Option<String>,
    machine_id: Option<String>,
    machine_name: Option<String>,
    rail_wide: Option<bool>,
) -> AppConfig {
    let campaign_dir = campaign_dir.filter(|dir| !dir.trim().is_empty());
    // Ohne Kampagnenordner gibt es auch keine Adresse, zu der man zurückkehrt.
    let last_route = last_route.filter(|route| campaign_dir.is_some() && route.starts_with('/'));
    let machine_id = match machine_id {
        Some(id) if valid_machine_id(&id) => Some(id),
        _ => old.machine_id.clone(),
    };
    let machine_name = match machine_name {
        None => old.machine_name.clone(),
        Some(name) => {
            let cleaned: String = name
                .chars()
                .map(|c| if c.is_control() { ' ' } else { c })
                .collect::<String>()
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ");
            let cut: String = cleaned.chars().take(MACHINE_NAME_MAX).collect();
            let cut = cut.trim().to_string();
            (!cut.is_empty()).then_some(cut)
        }
    };
    AppConfig {
        campaign_dir,
        last_route,
        machine_id,
        machine_name,
        rail_wide: rail_wide.or(old.rail_wide),
        face: old.face.clone(),
        tools: old.tools.clone(),
        theme: old.theme.clone(),
    }
}

/// Setzt dunkel oder hell, wenn `config_set` eines bringt; sonst bleibt das bisherige.
/// Nur „dark“ und „light“ zählen.
pub fn with_theme(mut config: AppConfig, theme: Option<String>) -> AppConfig {
    if let Some(theme) = theme.filter(|theme| theme == "dark" || theme == "light") {
        config.theme = Some(theme);
    }
    config
}

/// Setzt das Gesicht der App, wenn `config_set` eines bringt; sonst bleibt das bisherige.
/// Nur „prep“ und „lead“ zählen.
pub fn with_face(mut config: AppConfig, face: Option<String>) -> AppConfig {
    if let Some(face) = face.filter(|face| face == "prep" || face == "lead") {
        config.face = Some(face);
    }
    config
}

/// Höchstens so viele Werkzeuge stehen in der Liste – mehr gibt es nicht.
const TOOLS_MAX: usize = 64;

/// Setzt die eingeschalteten Werkzeuge, wenn `config_set` eine Liste bringt; sonst bleibt die
/// bisherige. Nur Wörter aus Kleinbuchstaben zählen – ob ein Werkzeug bekannt ist, entscheidet
/// TypeScript (unbekannte einer neueren Fassung bleiben stehen).
pub fn with_tools(mut config: AppConfig, tools: Option<Vec<String>>) -> AppConfig {
    if let Some(tools) = tools {
        let mut list: Vec<String> = Vec::new();
        for tool in tools {
            let valid = (1..=32).contains(&tool.len()) && tool.bytes().all(|b| b.is_ascii_lowercase());
            if valid && !list.contains(&tool) && list.len() < TOOLS_MAX {
                list.push(tool);
            }
        }
        config.tools = Some(list);
    }
    config
}

/// Liest die Einstellungen. Fehlt die Datei oder ist sie unlesbar, gelten die Vorgaben.
pub fn load(dir: &Path) -> AppConfig {
    fs::read_to_string(dir.join(CONFIG_FILE))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save(dir: &Path, config: &AppConfig) -> Result<(), String> {
    let text = serde_json::to_string_pretty(config).map_err(|err| err.to_string())?;
    write_atomic(&dir.join(CONFIG_FILE), text.as_bytes())
        .map_err(|err| format!("Die Einstellungen ließen sich nicht speichern: {err}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn missing_or_broken_config_means_no_campaign_yet() {
        let dir = TempDir::new().unwrap();
        assert_eq!(load(dir.path()), AppConfig::default());
        fs::write(dir.path().join(CONFIG_FILE), "kaputt").unwrap();
        assert_eq!(load(dir.path()), AppConfig::default());
        fs::write(dir.path().join(CONFIG_FILE), "{}").unwrap();
        assert_eq!(load(dir.path()), AppConfig::default());
    }

    #[test]
    fn saves_and_loads_the_campaign_folder() {
        let dir = TempDir::new().unwrap();
        let nested = dir.path().join("noch").join("nicht da");
        let config = AppConfig {
            campaign_dir: Some("C:\\Users\\Mara\\OneDrive\\Elaris".into()),
            last_route: Some("/geschichte/abc".into()),
            ..AppConfig::default()
        };
        save(&nested, &config).unwrap();
        assert_eq!(load(&nested), config);
        let text = fs::read_to_string(nested.join(CONFIG_FILE)).unwrap();
        assert!(text.contains("\"campaignDir\""), "{text}");
        assert!(text.contains("\"lastRoute\""), "{text}");
        save(&nested, &AppConfig::default()).unwrap();
        assert_eq!(load(&nested).campaign_dir, None);
    }

    #[test]
    fn name_und_kennung_des_rechners_bleiben_beim_merken_eines_ordners() {
        let old = AppConfig {
            campaign_dir: Some("D:/Alt".into()),
            last_route: Some("/tisch".into()),
            machine_id: Some("ab12cd34ef56".into()),
            machine_name: Some("Arbeitszimmer".into()),
            rail_wide: Some(true),
            face: Some("prep".into()),
            tools: Some(vec!["kampf".into()]),
            theme: Some("light".into()),
        };
        let next = merged(&old, Some("D:/Neu".into()), None, None, None, None);
        assert_eq!(next.campaign_dir.as_deref(), Some("D:/Neu"));
        assert_eq!(next.last_route, None);
        assert_eq!(next.machine_id.as_deref(), Some("ab12cd34ef56"));
        assert_eq!(next.machine_name.as_deref(), Some("Arbeitszimmer"));
        // Die Breite der Leiste bleibt beim Merken eines Ordners, ändert sich nur auf Wunsch.
        assert_eq!(next.rail_wide, Some(true));
        assert_eq!(merged(&old, None, None, None, None, Some(false)).rail_wide, Some(false));
        // Das Gesicht der App bleibt ebenso; nur ein gültiges ersetzt es.
        assert_eq!(next.face.as_deref(), Some("prep"));
        assert_eq!(with_face(next.clone(), Some("lead".into())).face.as_deref(), Some("lead"));
        assert_eq!(with_face(next.clone(), Some("spielen".into())).face.as_deref(), Some("prep"));
        assert_eq!(with_face(next.clone(), None).face.as_deref(), Some("prep"));
        // Die Werkzeuge bleiben ebenso; eine Liste ersetzt sie, nur Wörter aus Kleinbuchstaben.
        assert_eq!(next.tools, Some(vec!["kampf".to_string()]));
        assert_eq!(with_tools(next.clone(), None).tools, Some(vec!["kampf".to_string()]));
        assert_eq!(
            with_tools(next.clone(), Some(vec!["hexkarten".into(), "../x".into(), "hexkarten".into()])).tools,
            Some(vec!["hexkarten".to_string()])
        );
        assert_eq!(with_tools(next.clone(), Some(vec![])).tools, Some(vec![]));
        // Dunkel oder hell bleibt ebenso; nur ein gültiges ersetzt es.
        assert_eq!(next.theme.as_deref(), Some("light"));
        assert_eq!(with_theme(next.clone(), Some("dark".into())).theme.as_deref(), Some("dark"));
        assert_eq!(with_theme(next.clone(), Some("sepia".into())).theme.as_deref(), Some("light"));
        assert_eq!(with_theme(next.clone(), None).theme.as_deref(), Some("light"));
        // Ein leerer Name heißt Vorgabe, Ränder und doppelte Leerzeichen fallen weg.
        let named = merged(&old, None, Some("/x".into()), None, Some("  Mein   Mac \n".into()), None);
        assert_eq!(named.machine_name.as_deref(), Some("Mein Mac"));
        assert_eq!(named.last_route, None);
        assert_eq!(merged(&old, None, None, None, Some("   ".into()), None).machine_name, None);
        // Eine ungültige Kennung zählt nicht.
        assert_eq!(
            merged(&old, None, None, Some("../x".into()), None, None).machine_id.as_deref(),
            Some("ab12cd34ef56")
        );
        assert_eq!(
            merged(&AppConfig::default(), None, None, Some("zz99zz99zz99".into()), None, None)
                .machine_id
                .as_deref(),
            Some("zz99zz99zz99")
        );
    }

    #[test]
    fn alte_einstellungen_ohne_rechner_bleiben_lesbar() {
        let dir = TempDir::new().unwrap();
        fs::write(dir.path().join(CONFIG_FILE), "{\"campaignDir\":\"D:/K\"}").unwrap();
        let config = load(dir.path());
        assert_eq!(config.campaign_dir.as_deref(), Some("D:/K"));
        assert_eq!(config.machine_id, None);
        save(dir.path(), &config).unwrap();
        let text = fs::read_to_string(dir.path().join(CONFIG_FILE)).unwrap();
        assert!(!text.contains("machine"), "{text}");
    }
}
