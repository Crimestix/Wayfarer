/// Die Befehle der Rust-Seite. Jeder muss in `capabilities/main.json` ausdrücklich für das
/// Hauptfenster freigegeben sein (`allow-…`); ohne diese Liste dürfte jede Webansicht alles.
const COMMANDS: &[&str] = &[
    "config_get",
    "config_set",
    "store_read_all",
    "store_read_marks",
    "store_read",
    "store_write",
    "store_remove",
    "store_watch",
    "store_unwatch",
    "lk_status",
    "lk_set_key",
    "lk_clear_key",
    "lk_get",
    "ai_status",
    "ai_set_key",
    "ai_clear_key",
    "ai_ask",
    "media_list",
    "media_fetch",
    "campaign_copy",
    "campaign_copy_discard",
    "app_close",
    "sync_state",
    "sync_set_key",
    "sync_clear_key",
    "sync_probe",
    "sync_link",
    "sync_recover",
    "sync_scan",
    "sync_fetch",
    "sync_apply_begin",
    "sync_apply_end",
    "sync_apply_abort",
    "sync_push",
    "sync_mark",
    "sync_aside_list",
    "sync_aside_read",
    "sync_aside_put",
    "sync_aside_drop",
    "cloud_peek",
    "cloud_guess",
    "cloud_list",
    "cloud_media_mirror",
    "cloud_folder",
    "cloud_discard_copy",
    "cloud_copy_scan",
    "cloud_note_merged",
];

fn main() {
    let mut attributes =
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS));

    // Windows (MSVC): Das Anwendungsmanifest (Common Controls v6, nötig für Systemdialoge) hängt
    // tauri-build nur an das Programm selbst. Die Testprogramme von `cargo test` starteten ohne
    // es nicht (STATUS_ENTRYPOINT_NOT_FOUND). Deshalb bettet der Linker dasselbe Manifest in
    // alle Programme dieses Pakets ein, und tauri-build fügt kein zweites hinzu.
    let windows = std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows");
    let msvc = std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    if windows && msvc {
        let manifest = std::path::Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap())
            .join("windows-app-manifest.xml");
        println!("cargo:rerun-if-changed=windows-app-manifest.xml");
        println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg=/MANIFESTINPUT:{}", manifest.display());
        attributes =
            attributes.windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest());
    }

    tauri_build::try_build(attributes).expect("Tauri-Bau fehlgeschlagen");
}
