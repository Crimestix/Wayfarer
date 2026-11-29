//! Prüft den Vertrag mit der Oberfläche: Jeder Befehl wird so aufgerufen, wie
//! `src/data/platform.ts` es tut (gleiche Namen, gleiche Parameter), und zwar mit den echten
//! Berechtigungen aus `capabilities/main.json` – nur ohne Fenster.

use std::sync::mpsc;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{get_ipc_response, mock_builder, MockRuntime, INVOKE_KEY};
use tauri::webview::InvokeRequest;
use tauri::{Listener, WebviewWindow, WebviewWindowBuilder};
use tempfile::TempDir;

/// Adresse, unter der die eigene Oberfläche läuft (Windows nutzt http statt eines eigenen Schemas).
const LOCAL_URL: &str = if cfg!(windows) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};

pub(crate) fn app() -> tauri::App<MockRuntime> {
    crate::wayfarer(mock_builder())
        .build(crate::context())
        .expect("App für Tests")
}

pub(crate) fn window(app: &tauri::App<MockRuntime>, label: &str) -> WebviewWindow<MockRuntime> {
    WebviewWindowBuilder::new(app, label, Default::default())
        .build()
        .unwrap()
}

/// Ruft einen Befehl auf, wie `invoke(cmd, args)` es in der Oberfläche tut.
pub(crate) fn invoke(webview: &WebviewWindow<MockRuntime>, cmd: &str, args: Value) -> Result<Value, Value> {
    get_ipc_response(
        webview,
        InvokeRequest {
            cmd: cmd.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: LOCAL_URL.parse().unwrap(),
            body: InvokeBody::Json(args),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        },
    )
    .map(|body| body.deserialize::<Value>().unwrap())
}

#[test]
fn store_commands_follow_the_contract() {
    let app = app();
    let main = window(&app, "main");
    let dir = TempDir::new().unwrap();
    let root = dir.path().to_str().unwrap();

    assert_eq!(
        invoke(&main, "store_read_all", json!({ "root": root })),
        Ok(json!([]))
    );
    assert_eq!(
        invoke(
            &main,
            "store_read",
            json!({ "root": root, "path": "campaign.json" })
        ),
        Ok(Value::Null)
    );
    assert_eq!(
        invoke(
            &main,
            "store_write",
            json!({ "root": root, "path": "entities/abc.json", "content": "{\"id\":\"abc\"}" })
        ),
        Ok(Value::Null)
    );
    assert_eq!(
        invoke(
            &main,
            "store_read",
            json!({ "root": root, "path": "entities/abc.json" })
        ),
        Ok(json!("{\"id\":\"abc\"}"))
    );
    assert_eq!(
        invoke(&main, "store_read_all", json!({ "root": root })),
        Ok(json!([{ "path": "entities/abc.json", "content": "{\"id\":\"abc\"}" }]))
    );
    assert_eq!(
        invoke(
            &main,
            "store_remove",
            json!({ "root": root, "path": "entities/abc.json" })
        ),
        Ok(Value::Null)
    );
    assert_eq!(
        invoke(&main, "store_read_all", json!({ "root": root })),
        Ok(json!([]))
    );

    // Fehler kommen als verständlicher deutscher Satz zurück.
    let err = invoke(
        &main,
        "store_write",
        json!({ "root": root, "path": "../raus.json", "content": "x" }),
    )
    .unwrap_err();
    assert!(err.as_str().unwrap().contains("Ungültiger Dateipfad"), "{err}");
    let err = invoke(
        &main,
        "store_read_all",
        json!({ "root": dir.path().join("fehlt").to_str().unwrap() }),
    )
    .unwrap_err();
    assert!(err.as_str().unwrap().contains("nicht erreichbar"), "{err}");
}

#[test]
fn store_watch_sends_store_changed_with_relative_paths() {
    let app = app();
    let main = window(&app, "main");
    let dir = TempDir::new().unwrap();
    let other = TempDir::new().unwrap();
    let root = dir.path().to_str().unwrap();
    let (tx, rx) = mpsc::channel::<Value>();
    app.listen("store-changed", move |event| {
        let _ = tx.send(serde_json::from_str(event.payload()).unwrap());
    });

    // Ein zweiter Aufruf ersetzt die erste Überwachung: der alte Ordner meldet nichts mehr.
    let old = invoke(
        &main,
        "store_watch",
        json!({ "root": other.path().to_str().unwrap() }),
    )
    .unwrap();
    assert!(old.is_u64(), "Kennung erwartet: {old}");
    let current = invoke(&main, "store_watch", json!({ "root": root })).unwrap();
    assert_ne!(old, current);
    // Die alte Oberfläche meldet sich ab: Die neue Überwachung bleibt.
    assert_eq!(
        invoke(&main, "store_unwatch", json!({ "id": old })),
        Ok(Value::Null)
    );
    std::thread::sleep(Duration::from_millis(200));
    std::fs::write(other.path().join("state.json"), "{}").unwrap();
    assert_eq!(
        invoke(
            &main,
            "store_write",
            json!({ "root": root, "path": "state.json", "content": "{}" })
        ),
        Ok(Value::Null)
    );

    // Je nach Betriebssystem kommt die Änderung in einer oder mehreren Meldungen an –
    // aber immer nur für die Datei im aktuell überwachten Ordner.
    let first = rx
        .recv_timeout(Duration::from_secs(10))
        .expect("Ereignis „store-changed“ erwartet");
    assert_eq!(first, json!({ "paths": ["state.json"] }));
    while let Ok(later) = rx.recv_timeout(Duration::from_millis(1200)) {
        assert_eq!(
            later,
            json!({ "paths": ["state.json"] }),
            "der ersetzte Ordner meldet noch"
        );
    }
}

#[test]
fn legendkeeper_commands_validate_before_anything_leaves_the_machine() {
    let app = app();
    let main = window(&app, "main");
    let err = invoke(&main, "lk_set_key", json!({ "key": "   " })).unwrap_err();
    assert!(err.as_str().unwrap().contains("LegendKeeper-Schlüssel"), "{err}");
    let err = invoke(&main, "lk_set_key", json!({ "key": "zwei worte" })).unwrap_err();
    assert!(err.as_str().unwrap().contains("sieht nicht nach"), "{err}");
}

#[test]
fn media_commands_follow_the_contract() {
    let app = app();
    let main = window(&app, "main");
    let dir = TempDir::new().unwrap();
    let root = dir.path().to_str().unwrap();

    // Ohne Bilder: eine leere Liste, kein Fehler.
    assert_eq!(
        invoke(&main, "media_list", json!({ "root": root })),
        Ok(json!([]))
    );

    // Liegt das Bild schon da, wird nichts geholt – auch ohne Netz.
    std::fs::create_dir_all(dir.path().join("media")).unwrap();
    std::fs::write(
        dir.path().join("media").join("karte.png"),
        b"\x89PNG\r\n\x1a\n rest",
    )
    .unwrap();
    assert_eq!(
        invoke(
            &main,
            "media_fetch",
            json!({ "root": root, "url": "https://assets.example.org/karte.png", "name": "karte.png" })
        ),
        Ok(json!(13))
    );
    assert_eq!(
        invoke(&main, "media_list", json!({ "root": root })),
        Ok(json!(["karte.png"]))
    );

    // Geprüft wird, bevor irgendetwas den Rechner verlässt.
    for (url, name, expected) in [
        (
            "http://assets.example.org/neu.png",
            "neu.png",
            "keine Bildadresse",
        ),
        ("https://127.0.0.1/neu.png", "neu.png", "keine Bildadresse"),
        (
            "https://assets.example.org/neu.png",
            "../neu.png",
            "Ungültiger Name",
        ),
        (
            "https://assets.example.org/neu.png",
            "neu.json",
            "Ungültiger Name",
        ),
    ] {
        let err = invoke(
            &main,
            "media_fetch",
            json!({ "root": root, "url": url, "name": name }),
        )
        .unwrap_err();
        assert!(err.as_str().unwrap().contains(expected), "{url} {name}: {err}");
    }
}

/// K48 (nativ gefunden am 21. 11. 2026): `campaign_copy` war gebaut und getestet, aber für das
/// Hauptfenster nicht freigegeben – der Knopf „Vollständige Kopie mit Bildern“ scheiterte in der
/// App mit „not allowed“. Deshalb hier über die echten Berechtigungen, nicht nur die Funktion.
#[test]
fn campaign_copy_is_allowed_and_copies_data_with_images() {
    let app = app();
    let main = window(&app, "main");
    let dir = TempDir::new().unwrap();
    let target = TempDir::new().unwrap();
    std::fs::write(dir.path().join("campaign.json"), "{}").unwrap();
    std::fs::create_dir(dir.path().join("media")).unwrap();
    std::fs::write(dir.path().join("media").join("bild.webp"), b"bild").unwrap();
    std::fs::create_dir(dir.path().join(".abgleich")).unwrap();
    std::fs::write(dir.path().join(".abgleich").join("stand.json"), "{}").unwrap();

    let report = invoke(
        &main,
        "campaign_copy",
        json!({
            "root": dir.path().to_str().unwrap(),
            "target": target.path().to_str().unwrap(),
            "name": "Kopie",
        }),
    )
    .expect("campaign_copy ist freigegeben und läuft");
    assert_eq!(report["files"], json!(2));
    assert_eq!(report["media"], json!(1));
    let copy = target.path().join("Kopie");
    assert!(copy.join("campaign.json").exists());
    assert!(copy.join("media").join("bild.webp").exists());
    assert!(!copy.join(".abgleich").exists());

    // Umziehen: Eine Kopie, die nicht gilt, löscht Wayfarer wieder – nur eine eigene.
    invoke(&main, "campaign_copy_discard", json!({ "folder": report["folder"] }))
        .expect("campaign_copy_discard ist freigegeben und läuft");
    assert!(!copy.exists());
    assert!(invoke(&main, "campaign_copy_discard", json!({ "folder": dir.path().to_str().unwrap() })).is_err());
    assert!(dir.path().join("campaign.json").exists());
}

#[test]
fn only_the_main_window_may_call_commands() {
    let app = app();
    let main = window(&app, "main");
    let other = window(&app, "fremd");
    let dir = TempDir::new().unwrap();
    let root = dir.path().to_str().unwrap();
    assert!(invoke(&main, "store_read_all", json!({ "root": root })).is_ok());
    for cmd in [
        "store_read_all",
        "store_write",
        "config_get",
        "lk_status",
        "lk_get",
        "sync_state",
        "sync_scan",
        "sync_push",
        "sync_recover",
        "sync_set_key",
    ] {
        let err = invoke(
            &other,
            cmd,
            json!({ "root": root, "path": "x.json", "content": "" }),
        )
        .unwrap_err();
        assert!(err.to_string().contains("not allowed"), "{cmd}: {err}");
    }
    // Was nicht ausdrücklich freigegeben ist, bleibt auch dem Hauptfenster verwehrt.
    let err = invoke(&main, "plugin:dialog|save", json!({ "options": {} })).unwrap_err();
    assert!(err.to_string().contains("not allowed"), "{err}");
}

#[test]
fn closing_asks_the_frontend_first_and_closes_once_everything_is_saved() {
    let app = app();
    let main = window(&app, "main");
    let (tx, rx) = mpsc::channel::<()>();
    app.listen(crate::window::CLOSE_REQUESTED_EVENT, move |_| {
        let _ = tx.send(());
    });

    // Ohne Schließwunsch bewirkt die Meldung der Oberfläche nichts.
    assert_eq!(
        invoke(&main, "app_close", json!({ "state": "saved" })),
        Ok(Value::Null)
    );
    assert_eq!(
        crate::window::current_phase(&main),
        crate::window::ClosePhase::Open
    );

    crate::window::request_close(&main);
    rx.recv_timeout(Duration::from_secs(5))
        .expect("Ereignis „close-requested“ erwartet");
    assert_eq!(
        invoke(&main, "app_close", json!({ "state": "saving" })),
        Ok(Value::Null)
    );
    // Solange gespeichert wird, bleibt das Fenster offen – auch über die Frist hinaus.
    std::thread::sleep(Duration::from_millis(1800));
    assert_eq!(
        crate::window::current_phase(&main),
        crate::window::ClosePhase::Saving
    );
    assert_eq!(
        invoke(&main, "app_close", json!({ "state": "saved" })),
        Ok(Value::Null)
    );
    assert_eq!(
        crate::window::current_phase(&main),
        crate::window::ClosePhase::Open
    );

    // Unbekannte Meldungen werden abgewiesen.
    assert!(invoke(&main, "app_close", json!({ "state": "egal" })).is_err());
}

#[test]
fn a_frontend_that_never_answers_cannot_keep_the_window_open() {
    let app = app();
    let main = window(&app, "main");
    crate::window::request_close(&main);
    assert!(matches!(
        crate::window::current_phase(&main),
        crate::window::ClosePhase::Requested(_)
    ));
    std::thread::sleep(Duration::from_millis(2000));
    assert_eq!(
        crate::window::current_phase(&main),
        crate::window::ClosePhase::Open
    );
}

/// Nur unter Linux lässt sich der Einstellungsordner für den Test umlenken (XDG_CONFIG_HOME).
#[cfg(target_os = "linux")]
#[test]
fn config_commands_follow_the_contract() {
    let home = TempDir::new().unwrap();
    // Wird nur in diesem einen Test gesetzt und von keinem anderen gelesen.
    unsafe { std::env::set_var("XDG_CONFIG_HOME", home.path()) };
    let app = app();
    let main = window(&app, "main");

    assert_eq!(
        invoke(&main, "config_get", json!({})),
        Ok(json!({ "campaignDir": null }))
    );
    assert_eq!(
        invoke(&main, "config_set", json!({ "campaignDir": "/cloud/Elaris" })),
        Ok(Value::Null)
    );
    assert_eq!(
        invoke(&main, "config_get", json!({})),
        Ok(json!({ "campaignDir": "/cloud/Elaris" }))
    );
    // Weiterarbeiten: Die zuletzt offene Adresse steht neben dem Ordner.
    assert_eq!(
        invoke(
            &main,
            "config_set",
            json!({ "campaignDir": "/cloud/Elaris", "lastRoute": "/geschichte/abc" })
        ),
        Ok(Value::Null)
    );
    assert_eq!(
        invoke(&main, "config_get", json!({})),
        Ok(json!({ "campaignDir": "/cloud/Elaris", "lastRoute": "/geschichte/abc" }))
    );
    let file = home.path().join("app.wayfarer.desktop").join("config.json");
    assert!(
        file.is_file(),
        "Einstellungen liegen im Konfigurationsordner der App"
    );
    assert_eq!(
        invoke(&main, "config_set", json!({ "campaignDir": null })),
        Ok(Value::Null)
    );
    assert_eq!(
        invoke(&main, "config_get", json!({})),
        Ok(json!({ "campaignDir": null }))
    );
}
