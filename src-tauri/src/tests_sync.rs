//! Abgleich: Vertrag mit der Oberfläche und Abläufe zweier Ordner gegen den Gegenpart
//! (`sync/testserver.rs`) – über `invoke`, wie die Oberfläche es tut. Nie gegen GitHub.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use serde_json::{json, Value};
use tauri::test::MockRuntime;
use tauri::{Manager, WebviewWindow};
use tempfile::TempDir;

use crate::keys::KeyState;
use crate::sync::local::{blob_sha, mark, read_stand, scan_local, write_link, Decision, MarkInput};
use crate::sync::testserver::{self, Forced};
use crate::sync::Sync;
use crate::tests::{app, invoke, window};

/// Eine Vorlage aus `src/sync/contract/` (auch von Vitest gelesen), mit eingesetztem Ordner.
fn template(name: &str, root: &str) -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("src/sync/contract")
        .join(name);
    let text = std::fs::read_to_string(path).unwrap();
    let root = serde_json::to_string(root).unwrap();
    serde_json::from_str(&text.replace("\"<root>\"", &root)).unwrap()
}

/// Gleiche Gestalt: dieselben Schlüssel in Objekten (rekursiv), Listen am ersten Element.
/// Objekte mit Pfaden als Schlüssel (gemeinsamer Stand, Entscheidungen) gelten als frei.
fn same_shape(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => {
            let free = |m: &serde_json::Map<String, Value>| {
                m.keys()
                    .any(|k| k.contains('/') || k.contains('.') || k.starts_with('*'))
            };
            if free(x) || free(y) {
                return true;
            }
            let keys = |m: &serde_json::Map<String, Value>| m.keys().cloned().collect::<BTreeSet<_>>();
            keys(x) == keys(y) && x.iter().all(|(k, v)| same_shape(v, &y[k]))
        }
        (Value::Array(x), Value::Array(y)) => match (x.first(), y.first()) {
            (Some(p), Some(q)) => same_shape(p, q),
            _ => true,
        },
        (Value::Null, _) | (_, Value::Null) => true,
        (x, y) => std::mem::discriminant(x) == std::mem::discriminant(y),
    }
}

fn canonical(dir: &TempDir) -> String {
    dunce::canonicalize(dir.path())
        .unwrap()
        .to_string_lossy()
        .into_owned()
}

fn link(root: &str, device: &str) -> Value {
    json!({ "owner": "spielleiter", "repo": "spielstand-elaris", "branch": "main", "device": device, "root": root })
}

#[test]
fn commands_without_network_follow_the_templates() {
    let app = app();
    let main = window(&app, "main");
    let dir = TempDir::new().unwrap();
    let root = canonical(&dir);
    std::fs::write(dir.path().join("state.json"), "hello\n").unwrap();

    assert_eq!(
        invoke(&main, "sync_link", template("link.input.json", &root)),
        Ok(Value::Null)
    );
    assert_eq!(
        invoke(&main, "sync_mark", template("mark.input.json", &root)),
        Ok(Value::Null)
    );
    let state = invoke(&main, "sync_state", json!({ "root": root, "dataVersion": 1 })).unwrap();
    assert!(
        same_shape(&state, &template("state.output.json", &root)),
        "{state}"
    );
    assert_eq!(state["moved"], json!(false));
    assert_eq!(state["key"], json!("no"));
    assert_eq!(state["restored"], json!(false));

    let scan = invoke(&main, "sync_scan", json!({ "root": root, "remote": false })).unwrap();
    assert!(same_shape(&scan, &template("scan.output.json", &root)), "{scan}");
    assert_eq!(
        scan["local"][0]["sha"],
        json!("ce013625030ba8dba906f756967f9e9ca394464a")
    );
    assert_eq!(
        scan["decided"]["stories/salzgrotte.json"]["fields"],
        json!([["summary"]])
    );

    let begun = invoke(
        &main,
        "sync_apply_begin",
        template("apply_begin.input.json", &root),
    )
    .unwrap();
    assert!(
        same_shape(&begun, &template("apply_begin.output.json", &root)),
        "{begun}"
    );
    let run = begun["run"].clone();
    assert_eq!(
        invoke(&main, "sync_apply_abort", json!({ "root": root, "run": run })),
        Ok(Value::Null)
    );
    let begun = invoke(
        &main,
        "sync_apply_begin",
        template("apply_begin.input.json", &root),
    )
    .unwrap();
    std::fs::create_dir_all(dir.path().join("entities")).unwrap();
    std::fs::write(
        dir.path().join("entities/tannhaus.json"),
        "{\"id\":\"tannhaus\"}\n",
    )
    .unwrap();
    let ended = invoke(
        &main,
        "sync_apply_end",
        json!({ "root": root, "run": begun["run"] }),
    )
    .unwrap();
    assert!(
        same_shape(&ended, &template("apply_end.output.json", &root)),
        "{ended}"
    );
    assert_eq!(ended["done"], json!(["entities/tannhaus.json"]));

    let recovered = invoke(&main, "sync_recover", json!({ "root": root })).unwrap();
    assert_eq!(recovered, template("recover.output.json", &root));

    let put = invoke(
        &main,
        "sync_aside_put",
        json!({ "root": root, "paths": ["state.json"], "reason": "zurueckholen" }),
    )
    .unwrap();
    let list = invoke(&main, "sync_aside_list", json!({ "root": root })).unwrap();
    assert!(same_shape(&list, &template("aside.output.json", &root)), "{list}");
    assert_eq!(
        invoke(
            &main,
            "sync_aside_read",
            json!({ "root": root, "run": put["run"], "side": "hier", "path": "state.json" })
        ),
        Ok(json!("hello\n"))
    );
    assert_eq!(
        invoke(
            &main,
            "sync_aside_drop",
            json!({ "root": root, "run": put["run"] })
        ),
        Ok(Value::Null)
    );

    // Ohne Schlüssel verlässt nichts den Rechner – der Fehler hat die vereinbarte Gestalt.
    let err = invoke(&main, "sync_push", template("push.input.json", &root)).unwrap_err();
    assert!(same_shape(&err, &template("error.json", &root)), "{err}");
    assert_eq!(err["kind"], json!("nokey"));
    let err = invoke(&main, "sync_set_key", json!({ "key": "ghp_alt" })).unwrap_err();
    assert_eq!(err["kind"], json!("input"));

    // Ein kopierter Ordner merkt, dass er nicht der eingerichtete ist.
    let copy = TempDir::new().unwrap();
    let copy_root = canonical(&copy);
    write_link(
        copy.path(),
        &serde_json::from_value(link(&root, "Windows-PC")).unwrap(),
    )
    .unwrap();
    let state = invoke(
        &main,
        "sync_state",
        json!({ "root": copy_root, "dataVersion": 1 }),
    )
    .unwrap();
    assert_eq!(state["moved"], json!(true));
    assert_eq!(
        invoke(
            &main,
            "sync_link",
            json!({ "root": copy_root, "link": link(&root, "Windows-PC"), "moveTo": true })
        ),
        Ok(Value::Null)
    );
    let state = invoke(
        &main,
        "sync_state",
        json!({ "root": copy_root, "dataVersion": 1 }),
    )
    .unwrap();
    assert_eq!(state["moved"], json!(false));
    assert_eq!(
        invoke(&main, "sync_link", json!({ "root": copy_root, "link": null })),
        Ok(Value::Null)
    );
    let state = invoke(
        &main,
        "sync_state",
        json!({ "root": copy_root, "dataVersion": 1 }),
    )
    .unwrap();
    assert_eq!(state["link"], Value::Null);
}

/// Eine App, die gegen den Gegenpart spricht, mit vorbelegtem Schlüssel.
fn online() -> (
    tauri::App<MockRuntime>,
    WebviewWindow<MockRuntime>,
    testserver::Server,
) {
    let server = testserver::start();
    let app = app();
    let main = window(&app, "main");
    let sync = app.state::<Sync>();
    sync.for_tests(server.base.clone());
    sync.keys.preset(KeyState::Present("github_pat_geheim".into()));
    (app, main, server)
}

fn fill(dir: &TempDir, count: usize) -> Vec<Value> {
    let mut changes = Vec::new();
    let mut put = |path: &str, text: String| {
        let full = dir.path().join(path);
        std::fs::create_dir_all(full.parent().unwrap()).unwrap();
        std::fs::write(&full, &text).unwrap();
        changes.push(json!({ "path": path, "sha": blob_sha(text.as_bytes()) }));
    };
    put(
        "campaign.json",
        "{\"id\":\"campaign\",\"name\":\"Hohenfurt\"}\n".into(),
    );
    put("state.json", "{\"id\":\"state\",\"now\":0}\n".into());
    for i in 0..count {
        put(
            &format!("entities/e{i}.json"),
            format!("{{\"id\":\"e{i}\",\"name\":\"Salzgrotte {i} – Äther\"}}\n"),
        );
    }
    changes
}

fn files_of(dir: &Path) -> BTreeMap<String, String> {
    scan_local(dir)
        .unwrap()
        .0
        .into_iter()
        .map(|f| (f.path, f.sha))
        .collect()
}

fn first_push(main: &WebviewWindow<MockRuntime>, root: &str, changes: Vec<Value>) -> Result<Value, Value> {
    invoke(
        main,
        "sync_push",
        json!({ "root": root, "head": null, "tree": null, "changes": changes, "dataVersion": 1,
                "dataShape": "abc", "counts": { "changed": 0, "added": 1, "removed": 0 },
                "link": link(root, "Windows-PC") }),
    )
}

#[test]
fn upload_into_an_empty_repository_then_fetch_into_an_empty_folder() {
    let (_app, main, server) = online();
    let pc = TempDir::new().unwrap();
    let pc_root = canonical(&pc);
    let changes = fill(&pc, 150);
    let scan = invoke(
        &main,
        "sync_scan",
        json!({ "root": pc_root, "remote": true, "link": link(&pc_root, "Windows-PC") }),
    )
    .unwrap();
    assert_eq!(scan["remote"]["kind"], json!("empty"));
    assert_eq!(scan["base"], Value::Null);
    let pushed = first_push(&main, &pc_root, changes).unwrap();
    {
        let repo = server.repo.lock().unwrap();
        assert_eq!(repo.head.as_deref(), pushed["head"].as_str());
        let files = repo.files();
        assert_eq!(files.len(), 152 + 3);
        assert_eq!(files[".gitattributes"], b"* -text\n");
        let marker: Value = serde_json::from_slice(&files["wayfarer.json"]).unwrap();
        assert_eq!(
            marker,
            json!({ "format": "wayfarer-abgleich", "datenstand": 1, "gestalt": "abc", "geraete": { "Windows-PC": 1 } })
        );
        let lines: Vec<&str> = repo.log.iter().map(|(l, _)| l.as_str()).collect();
        assert!(lines.contains(&"PUT /repos/spielleiter/spielstand-elaris/contents/README.md"));
        assert_eq!(lines.iter().filter(|l| l.starts_with("PATCH")).count(), 1);
        for (_, headers) in &repo.log {
            let lower: Vec<String> = headers.iter().map(|h| h.to_ascii_lowercase()).collect();
            assert!(lower.contains(&"authorization: bearer github_pat_geheim".to_string()));
            assert!(lower.contains(&"x-github-api-version: 2026-03-10".to_string()));
            assert!(lower.iter().any(|h| h.starts_with("user-agent: wayfarer/")));
        }
    }
    assert_eq!(
        invoke(
            &main,
            "sync_link",
            json!({ "root": pc_root, "link": link(&pc_root, "Windows-PC") })
        ),
        Ok(Value::Null)
    );

    // Der zweite Rechner holt in einen leeren Ordner – über das Archiv.
    let mac = TempDir::new().unwrap();
    let mac_root = canonical(&mac);
    let mac_link = link(&mac_root, "MacBook");
    let scan = invoke(
        &main,
        "sync_scan",
        json!({ "root": mac_root, "remote": true, "link": mac_link }),
    )
    .unwrap();
    assert_eq!(scan["remote"]["kind"], json!("wayfarer"));
    assert_eq!(scan["remote"]["device"], json!("Windows-PC"));
    let remote: Vec<Value> = scan["remote"]["files"].as_array().unwrap().clone();
    assert_eq!(remote.len(), 152);
    // Eine verfälschte Datei im Eingang wird nicht genommen, sondern neu geholt.
    let first_sha = remote[0]["sha"].as_str().unwrap().to_string();
    std::fs::create_dir_all(mac.path().join(".abgleich/eingang")).unwrap();
    std::fs::write(
        mac.path().join(".abgleich/eingang").join(&first_sha),
        "verfälscht",
    )
    .unwrap();
    let items: Vec<Value> = remote
        .iter()
        .map(|f| json!({ "sha": f["sha"], "path": f["path"] }))
        .collect();
    let fetched = invoke(
        &main,
        "sync_fetch",
        json!({ "root": mac_root, "items": items, "link": mac_link }),
    )
    .unwrap();
    assert_eq!(fetched.as_array().unwrap().len(), 152);
    assert!(fetched
        .as_array()
        .unwrap()
        .iter()
        .all(|f| f["content"].is_string()));
    {
        let repo = server.repo.lock().unwrap();
        let archive: Vec<&(String, Vec<String>)> = repo
            .log
            .iter()
            .filter(|(l, _)| l.starts_with("GET /archiv/"))
            .collect();
        assert_eq!(archive.len(), 1);
        // Das Archiv wird ohne Schlüssel abgerufen.
        assert!(!archive[0]
            .1
            .iter()
            .any(|h| h.to_ascii_lowercase().starts_with("authorization")));
    }
    let writes: Vec<Value> = remote
        .iter()
        .map(|f| json!({ "path": f["path"], "sha": f["sha"], "expect": null, "base": f["sha"] }))
        .collect();
    let base_all: serde_json::Map<String, Value> = remote
        .iter()
        .map(|f| (f["path"].as_str().unwrap().to_string(), f["sha"].clone()))
        .collect();
    // Ein Ordner, in dem schon etwas liegt, nimmt kein Holen an.
    let full = TempDir::new().unwrap();
    fill(&full, 1);
    let err = invoke(
        &main,
        "sync_apply_begin",
        json!({ "root": canonical(&full), "kind": "adopt", "head": scan["remote"]["head"], "reason": "abgleich",
                "writes": [], "deletes": [], "keep": [], "link": mac_link, "baseAll": {} }),
    )
    .unwrap_err();
    assert_eq!(err["kind"], json!("input"));
    invoke(
        &main,
        "sync_apply_begin",
        json!({ "root": mac_root, "kind": "adopt", "head": scan["remote"]["head"], "reason": "abgleich",
                "writes": writes, "deletes": [], "keep": [], "link": mac_link, "baseAll": base_all }),
    )
    .unwrap();
    // Bis zur Wiederaufnahme ist nichts eingerichtet.
    let state = invoke(&main, "sync_state", json!({ "root": mac_root, "dataVersion": 1 })).unwrap();
    assert_eq!(
        (state["link"].clone(), state["pending"].clone()),
        (Value::Null, json!("adopt"))
    );
    let recovered = invoke(&main, "sync_recover", json!({ "root": mac_root })).unwrap();
    assert_eq!(recovered["finished"], json!(152));
    assert_eq!(files_of(mac.path()), files_of(pc.path()));
    let state = invoke(&main, "sync_state", json!({ "root": mac_root, "dataVersion": 1 })).unwrap();
    assert_eq!(state["hasBase"], json!(true));
    assert_eq!(state["link"]["device"], json!("MacBook"));

    // Der Mac ändert eine Datei und lädt hoch; der PC sieht es.
    let changed = "{\"id\":\"e1\",\"name\":\"Tannhaus\"}\n";
    std::fs::write(mac.path().join("entities/e1.json"), changed).unwrap();
    let sha = blob_sha(changed.as_bytes());
    let push = |scan: &Value, sha: &str| {
        invoke(
            &main,
            "sync_push",
            json!({ "root": mac_root, "head": scan["remote"]["head"], "tree": scan["remote"]["tree"],
                    "changes": [{ "path": "entities/e1.json", "sha": sha }],
                    "dataVersion": 1, "dataShape": "abc", "counts": { "changed": 1, "added": 0, "removed": 0 } }),
        )
    };
    let posts = || {
        server
            .repo
            .lock()
            .unwrap()
            .log
            .iter()
            .filter(|(l, _)| l.starts_with("POST"))
            .count()
    };
    let scan = invoke(&main, "sync_scan", json!({ "root": mac_root, "remote": true })).unwrap();
    // Weicht eine Datei vom Plan ab: nichts hochgeladen.
    let before = posts();
    let err = push(&scan, &blob_sha(b"anders")).unwrap_err();
    assert_eq!(err["kind"], json!("busy"));
    assert_eq!(posts(), before);
    // Schiebt vor dem Umschalten ein anderer ein: „moved“, nichts überschrieben.
    server.repo.lock().unwrap().push_in_before_patch = Some(BTreeMap::from([(
        "entities/e2.json".to_string(),
        "{\"id\":\"e2\"}\n".to_string(),
    )]));
    let err = push(&scan, &sha).unwrap_err();
    assert_eq!(err["kind"], json!("moved"));
    assert_eq!(
        server.repo.lock().unwrap().files()["entities/e2.json"],
        b"{\"id\":\"e2\"}\n"
    );
    // Von vorn: jetzt geht es.
    let scan = invoke(&main, "sync_scan", json!({ "root": mac_root, "remote": true })).unwrap();
    push(&scan, &sha).unwrap();
    let pc_scan = invoke(&main, "sync_scan", json!({ "root": pc_root, "remote": true })).unwrap();
    let e1 = pc_scan["remote"]["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["path"] == "entities/e1.json")
        .unwrap()
        .clone();
    assert_eq!(e1["sha"], json!(sha));
    assert_eq!(pc_scan["remote"]["device"], json!("MacBook"));
    assert_eq!(pc_scan["remote"]["behind"], json!(false));
}

#[test]
fn a_large_first_upload_goes_in_packets_with_a_control() {
    let (_app, main, server) = online();
    let pc = TempDir::new().unwrap();
    let root = canonical(&pc);
    let changes = fill(&pc, 1000);
    first_push(&main, &root, changes).unwrap();
    let repo = server.repo.lock().unwrap();
    let lines: Vec<&str> = repo.log.iter().map(|(l, _)| l.as_str()).collect();
    assert_eq!(
        lines
            .iter()
            .filter(|l| **l == "POST /repos/spielleiter/spielstand-elaris/git/trees")
            .count(),
        3
    );
    // Kontrolle nach den Paketen, vor dem Commit.
    let control = lines
        .iter()
        .rposition(|l| l.starts_with("GET /repos/spielleiter/spielstand-elaris/git/trees/"))
        .unwrap();
    let commit = lines
        .iter()
        .position(|l| *l == "POST /repos/spielleiter/spielstand-elaris/git/commits")
        .unwrap();
    assert!(control < commit);
    assert_eq!(repo.files().len(), 1002 + 3);
}

#[test]
fn the_control_catches_a_tree_that_lost_files() {
    let (_app, main, server) = online();
    let pc = TempDir::new().unwrap();
    let root = canonical(&pc);
    let changes = fill(&pc, 3);
    // GitHub „vergisst“ den Inhalt: Der neue Baum ist ein unbekannter.
    server.repo.lock().unwrap().forced.push_back(Forced {
        contains: "POST /repos/spielleiter/spielstand-elaris/git/trees".into(),
        status: 201,
        headers: vec![],
        body: "{\"sha\":\"0000000000000000000000000000000000000000\"}".into(),
    });
    let err = first_push(&main, &root, changes).unwrap_err();
    assert!(
        err["kind"] == json!("server") || err["kind"] == json!("missing"),
        "{err}"
    );
    assert!(!server
        .repo
        .lock()
        .unwrap()
        .log
        .iter()
        .any(|(l, _)| l.starts_with("PATCH")));
}

#[test]
fn packets_are_repeated_after_a_broken_connection_and_halved_on_502() {
    let (_app, main, server) = online();
    let pc = TempDir::new().unwrap();
    let root = canonical(&pc);
    let changes = fill(&pc, 10);
    {
        let mut repo = server.repo.lock().unwrap();
        // GET ref? nein – PUT README, GET Baum, GET Ablage; dann bricht der erste Paket-Versuch ab.
        repo.drop_after = Some(3);
        repo.forced.push_back(Forced {
            contains: "POST /repos/spielleiter/spielstand-elaris/git/trees".into(),
            status: 502,
            headers: vec![],
            body: String::new(),
        });
    }
    first_push(&main, &root, changes).unwrap();
    let repo = server.repo.lock().unwrap();
    assert_eq!(repo.files().len(), 12 + 3);
    let posts = repo
        .log
        .iter()
        .filter(|(l, _)| l.starts_with("POST") && l.ends_with("/git/trees"))
        .count();
    assert_eq!(posts, 4, "abgebrochen, 502, dann zwei Hälften");
}

fn linked_with_head(main: &WebviewWindow<MockRuntime>, dir: &TempDir) -> String {
    let root = canonical(dir);
    let changes = fill(dir, 2);
    first_push(main, &root, changes).unwrap();
    invoke(
        main,
        "sync_link",
        json!({ "root": root, "link": link(&root, "Windows-PC") }),
    )
    .unwrap();
    root
}

#[test]
fn answers_are_classified_without_secrets_in_messages() {
    let (_app, main, server) = online();
    let dir = TempDir::new().unwrap();
    let root = linked_with_head(&main, &dir);
    let force = |contains: &str, status: u16, headers: Vec<(String, String)>, body: &str| {
        server.repo.lock().unwrap().forced.push_back(Forced {
            contains: contains.into(),
            status,
            headers,
            body: body.into(),
        });
    };
    let scan = || invoke(&main, "sync_scan", json!({ "root": root, "remote": true }));
    for (status, headers, body, kind) in [
        (401, vec![], "", "key"),
        (
            403,
            vec![("Retry-After".to_string(), "90".to_string())],
            "",
            "limit",
        ),
        (403, vec![], "API rate limit exceeded for user", "limit"),
        (
            403,
            vec![(
                "X-Accepted-GitHub-Permissions".to_string(),
                "contents=write".to_string(),
            )],
            "",
            "denied",
        ),
        (404, vec![], "", "missing"),
        (
            301,
            vec![(
                "Location".to_string(),
                "https://api.github.com/repositories/1".to_string(),
            )],
            "",
            "missing",
        ),
        (502, vec![], "", "server"),
        // Leer (409), obwohl schon ein gemeinsamer Stand da ist: keine leere Ablage, sondern Störung.
        (409, vec![], "", "server"),
    ] {
        force("/git/ref/heads/", status, headers, body);
        let err = scan().unwrap_err();
        assert_eq!(err["kind"], json!(kind), "{status} {body}");
        assert!(!err["message"].as_str().unwrap().contains("geheim"));
        if kind == "limit" {
            assert!(err["retryAfter"].as_u64().unwrap() >= 60);
        }
    }
    // Das Archiv: Weder die Kurzzeit-Adresse noch der Schlüssel stehen in der Meldung.
    let mac = TempDir::new().unwrap();
    let mac_root = canonical(&mac);
    let items: Vec<Value> = (0..100).map(|i| json!({ "sha": format!("{i:040x}") })).collect();
    force("GET /archiv/", 500, vec![], "");
    let err = invoke(
        &main,
        "sync_fetch",
        json!({ "root": mac_root, "items": items, "link": link(&mac_root, "MacBook") }),
    )
    .unwrap_err();
    let message = err["message"].as_str().unwrap();
    assert!(
        !message.contains("geheim") && !message.contains("127.0.0.1"),
        "{message}"
    );
}

#[test]
fn a_truncated_tree_is_read_folder_by_folder() {
    let (_app, main, server) = online();
    let pc = TempDir::new().unwrap();
    let root = linked_with_head(&main, &pc);
    let full = invoke(&main, "sync_scan", json!({ "root": root, "remote": true })).unwrap();
    // Ein anderer Ordner ohne Zwischenspeicher, mit gekürzter Antwort.
    let mac = TempDir::new().unwrap();
    let mac_root = canonical(&mac);
    server.repo.lock().unwrap().truncate = true;
    let cut = invoke(
        &main,
        "sync_scan",
        json!({ "root": mac_root, "remote": true, "link": link(&mac_root, "MacBook") }),
    )
    .unwrap();
    assert_eq!(cut["remote"]["files"], full["remote"]["files"]);
}

#[test]
fn a_repository_behind_what_was_seen_is_reported() {
    let (_app, main, server) = online();
    let pc = TempDir::new().unwrap();
    let root = linked_with_head(&main, &pc);
    let old = server.repo.lock().unwrap().head.clone();
    server.repo.lock().unwrap().commit_files(&BTreeMap::from([(
        "entities/neu.json".to_string(),
        "{}".to_string(),
    )]));
    invoke(&main, "sync_scan", json!({ "root": root, "remote": true })).unwrap();
    server.repo.lock().unwrap().head = old;
    let scan = invoke(&main, "sync_scan", json!({ "root": root, "remote": true })).unwrap();
    assert_eq!(scan["remote"]["behind"], json!(true));
}

#[test]
fn foreign_and_public_repositories_are_never_written() {
    let (_app, main, server) = online();
    let dir = TempDir::new().unwrap();
    let root = canonical(&dir);
    let changes = fill(&dir, 1);
    server.repo.lock().unwrap().commit_files(&BTreeMap::from([(
        "src/main.rs".to_string(),
        "fn main() {}".to_string(),
    )]));
    let scan = invoke(
        &main,
        "sync_scan",
        json!({ "root": root, "remote": true, "link": link(&root, "Windows-PC") }),
    )
    .unwrap();
    assert_eq!(scan["remote"]["kind"], json!("foreign"));
    let err = invoke(
        &main,
        "sync_push",
        json!({ "root": root, "head": scan["remote"]["head"], "tree": scan["remote"]["tree"], "changes": changes,
                "dataVersion": 1, "dataShape": "abc", "counts": {}, "link": link(&root, "Windows-PC") }),
    )
    .unwrap_err();
    assert_eq!(err["kind"], json!("input"));

    let (_app2, main2, server2) = online();
    server2.repo.lock().unwrap().private = false;
    let dir2 = TempDir::new().unwrap();
    let root2 = canonical(&dir2);
    let changes2 = fill(&dir2, 1);
    let err = first_push(&main2, &root2, changes2).unwrap_err();
    assert_eq!(err["kind"], json!("denied"));
    assert!(!server2
        .repo
        .lock()
        .unwrap()
        .log
        .iter()
        .any(|(l, _)| l.starts_with("PATCH")));
}

/// Läuft einmal, sobald eine Anfrage `contains` enthält: merkt im Ordner gleichzeitig etwas
/// (wie eine eingespielte Sicherung oder eine Entscheidung, während der Abgleich im Netz ist).
fn meanwhile(server: &testserver::Server, contains: &'static str, root: &str, input: MarkInput) {
    let root = std::path::PathBuf::from(root);
    let mut input = Some(input);
    server.repo.lock().unwrap().on_request = Some(Box::new(move |line: &str| {
        if line.contains(contains) {
            if let Some(input) = input.take() {
                mark(&root, input).unwrap();
            }
        }
    }));
}

#[test]
fn reading_the_repository_never_undoes_what_was_noted_meanwhile() {
    let (_app, main, server) = online();
    let dir = TempDir::new().unwrap();
    let root = linked_with_head(&main, &dir);
    assert!(read_stand(dir.path()).unwrap().files.is_some());
    // Während der Blick in die Ablage unterwegs ist, wird eine Sicherung eingespielt.
    meanwhile(
        &server,
        "/git/ref/heads/",
        &root,
        MarkInput {
            drop_base: Some(true),
            ..MarkInput::default()
        },
    );
    let scan = invoke(&main, "sync_scan", json!({ "root": root, "remote": true })).unwrap();
    let stand = read_stand(dir.path()).unwrap();
    assert!(stand.files.is_none(), "der gemeinsame Stand ist wieder da");
    assert!(stand.restored);
    assert_eq!(scan["base"], Value::Null);
    assert_eq!(scan["restored"], json!(true), "Frage 1.9 braucht die Angabe");
    let state = invoke(&main, "sync_state", json!({ "root": root, "dataVersion": 1 })).unwrap();
    assert_eq!(state["restored"], json!(true));
    assert!(stand.seen.is_some());
}

#[test]
fn uploading_never_undoes_what_was_noted_meanwhile() {
    let (_app, main, server) = online();
    let dir = TempDir::new().unwrap();
    let root = linked_with_head(&main, &dir);
    let scan = invoke(&main, "sync_scan", json!({ "root": root, "remote": true })).unwrap();
    let changed = "{\"id\":\"e0\",\"name\":\"Tannhaus\"}\n";
    std::fs::write(dir.path().join("entities/e0.json"), changed).unwrap();
    // Während des Hochladens: eine Entscheidung und eine eingespielte Sicherung.
    meanwhile(
        &server,
        "POST /repos/spielleiter/spielstand-elaris/git/commits",
        &root,
        MarkInput {
            drop_base: Some(true),
            decided: Some(BTreeMap::from([(
                "stories/x.json".to_string(),
                Some(Decision {
                    choice: "local".into(),
                    remote: None,
                    fields: None,
                }),
            )])),
            ..MarkInput::default()
        },
    );
    invoke(
        &main,
        "sync_push",
        json!({ "root": root, "head": scan["remote"]["head"], "tree": scan["remote"]["tree"],
                "changes": [{ "path": "entities/e0.json", "sha": blob_sha(changed.as_bytes()) }],
                "dataVersion": 1, "dataShape": "abc", "counts": { "changed": 1, "added": 0, "removed": 0 } }),
    )
    .unwrap();
    let stand = read_stand(dir.path()).unwrap();
    assert!(
        stand.files.is_none(),
        "ein Teil des gemeinsamen Stands ist entstanden"
    );
    assert!(stand.decided.contains_key("stories/x.json"));
    assert_eq!(
        stand.seen.unwrap().files["entities/e0.json"],
        blob_sha(changed.as_bytes())
    );
}

/// Probe gegen GitHub – nur von Hand, nur mit einer Wegwerf-Ablage, nie bei den Prüfungen:
/// `WAYFARER_PROBE_KEY=github_pat_… WAYFARER_PROBE_REPO=konto/wegwerf cargo test probe -- --ignored`
/// Die Ablage muss leer und privat sein. Was abweicht, wird in `classify` und im Gegenpart
/// (`testserver.rs`) nachgezogen.
#[test]
#[ignore]
fn probe_against_a_throwaway_repository() {
    let key = std::env::var("WAYFARER_PROBE_KEY").expect("WAYFARER_PROBE_KEY setzen");
    let repo = std::env::var("WAYFARER_PROBE_REPO").expect("WAYFARER_PROBE_REPO=konto/name setzen");
    let (owner, name) = repo.split_once('/').expect("konto/name");
    let app = app();
    let main = window(&app, "main");
    app.state::<Sync>().keys.preset(KeyState::Present(key));
    let dir = TempDir::new().unwrap();
    let root = canonical(&dir);
    let link = json!({ "owner": owner, "repo": name, "branch": "main", "device": "Probe", "root": root });
    let probe = invoke(&main, "sync_probe", json!({ "owner": owner, "repo": name })).unwrap();
    println!("probe: {probe}");
    let scan = invoke(
        &main,
        "sync_scan",
        json!({ "root": root, "remote": true, "link": link }),
    )
    .unwrap();
    assert_eq!(
        scan["remote"]["kind"],
        json!("empty"),
        "Die Ablage muss leer sein."
    );
    let mut changes = fill(&dir, 398);
    // Umlaute, \r\n, ohne Zeilenende am Schluss.
    std::fs::write(
        dir.path().join("entities/umlaut.json"),
        "{\"name\":\"Äther – Öl\"}\r\n",
    )
    .unwrap();
    std::fs::write(dir.path().join("entities/ohne.json"), "{\"name\":\"ohne Ende\"}").unwrap();
    for path in ["entities/umlaut.json", "entities/ohne.json"] {
        let bytes = std::fs::read(dir.path().join(path)).unwrap();
        changes.push(json!({ "path": path, "sha": blob_sha(&bytes) }));
    }
    let started = std::time::Instant::now();
    let pushed = invoke(
        &main,
        "sync_push",
        json!({ "root": root, "head": null, "tree": null, "changes": changes, "dataVersion": 1,
                "dataShape": "probe", "counts": {}, "link": link }),
    )
    .unwrap();
    println!("erstes Hochladen: {:?}, {pushed}", started.elapsed());
    invoke(&main, "sync_link", json!({ "root": root, "link": link })).unwrap();
    let scan = invoke(&main, "sync_scan", json!({ "root": root, "remote": true })).unwrap();
    assert_eq!(scan["remote"]["files"].as_array().unwrap().len(), 402);
    // Die letzte Datei eines Ordners löschen.
    std::fs::create_dir_all(dir.path().join("solo")).unwrap();
    let solo = "{\"id\":\"s\"}\n";
    std::fs::write(dir.path().join("solo/s.json"), solo).unwrap();
    let one = |changes: Value, scan: &Value| {
        invoke(
            &main,
            "sync_push",
            json!({ "root": root, "head": scan["remote"]["head"], "tree": scan["remote"]["tree"], "changes": changes,
                    "dataVersion": 1, "dataShape": "probe", "counts": {} }),
        )
    };
    one(
        json!([{ "path": "solo/s.json", "sha": blob_sha(solo.as_bytes()) }]),
        &scan,
    )
    .unwrap();
    let scan = invoke(&main, "sync_scan", json!({ "root": root, "remote": true })).unwrap();
    one(json!([{ "path": "solo/s.json", "sha": null }]), &scan).unwrap();
    // Zweites Umschalten auf einem veralteten Kopf: „moved“?
    let err = one(
        json!([{ "path": "state.json", "sha": changes_sha(&dir, "state.json") }]),
        &scan,
    )
    .unwrap_err();
    println!("veralteter Kopf: {err}");
    assert_eq!(err["kind"], json!("moved"));
    // Holen über das Archiv in einen zweiten Ordner.
    let other = TempDir::new().unwrap();
    let other_root = canonical(&other);
    let other_link =
        json!({ "owner": owner, "repo": name, "branch": "main", "device": "Probe2", "root": other_root });
    let scan = invoke(
        &main,
        "sync_scan",
        json!({ "root": other_root, "remote": true, "link": other_link }),
    )
    .unwrap();
    let items: Vec<Value> = scan["remote"]["files"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| json!({ "sha": f["sha"] }))
        .collect();
    let started = std::time::Instant::now();
    let fetched = invoke(
        &main,
        "sync_fetch",
        json!({ "root": other_root, "items": items, "link": other_link }),
    )
    .unwrap();
    println!(
        "Archiv: {} Dateien in {:?}",
        fetched.as_array().unwrap().len(),
        started.elapsed()
    );
}

fn changes_sha(dir: &TempDir, path: &str) -> String {
    blob_sha(&std::fs::read(dir.path().join(path)).unwrap())
}

// ── Bote Datei: eine Datei im Cloud-Ordner (Plan `docs/ABGLEICH-EINE-DATEI.md`) ─────────────

const FILE_ID: &str = "0123456789abcdef0123456789abcdef";

fn file_link(root: &str, device: &str, machine: &str, file: &Path) -> Value {
    json!({ "owner": "", "repo": "", "branch": "", "device": device, "root": root,
            "kind": "datei", "file": file.to_string_lossy(), "fileId": FILE_ID, "machine": machine })
}

#[test]
fn a_file_in_the_cloud_folder_carries_the_campaign_between_two_folders() {
    // Ohne Schlüssel und ohne Netz: Der Bote Datei braucht beides nicht.
    let app = app();
    let main = window(&app, "main");
    let cloud = TempDir::new().unwrap();
    let file = dunce::canonicalize(cloud.path()).unwrap().join("Hohenfurt.wayfarer");
    let pc = TempDir::new().unwrap();
    let pc_root = canonical(&pc);
    let pc_link = file_link(&pc_root, "PC", "pc0000000001", &file);
    let changes = fill(&pc, 5);

    // Die Vorlage der Verbindung (auch von Vitest gelesen) – mit eingesetzter Datei.
    let mut linked = template("link_file.input.json", &pc_root);
    linked["link"]["file"] = json!(file.to_string_lossy());
    assert_eq!(linked["link"], pc_link);
    assert_eq!(invoke(&main, "sync_link", linked), Ok(Value::Null));
    let state = invoke(&main, "sync_state", json!({ "root": pc_root, "dataVersion": 1 })).unwrap();
    assert_eq!(state["key"], json!("yes"));
    assert_eq!(state["link"]["kind"], json!("datei"));
    let scan = invoke(&main, "sync_scan", json!({ "root": pc_root, "remote": true })).unwrap();
    assert_eq!(scan["remote"]["kind"], json!("empty"));
    assert_eq!(scan["remote"]["isPrivate"], json!(true));
    let pushed = invoke(
        &main,
        "sync_push",
        json!({ "root": pc_root, "head": null, "tree": null, "changes": changes, "dataVersion": 1,
                "dataShape": "abc", "counts": { "changed": 0, "added": 7, "removed": 0 } }),
    )
    .unwrap();
    assert!(file.exists());
    assert_eq!(pushed["head"], pushed["tree"]);
    invoke(&main, "sync_mark", json!({ "root": pc_root, "synced": true })).unwrap();
    assert!(pc.path().join(".abgleich").join("basis.wayfarer").exists());
    let peek = invoke(&main, "cloud_peek", json!({ "file": file.to_string_lossy() })).unwrap();
    assert!(peek["size"].as_u64().unwrap() > 0);
    let listed = invoke(&main, "cloud_list", json!({ "dir": cloud.path().to_string_lossy() })).unwrap();
    assert!(
        same_shape(&listed, &template("cloud_list.output.json", &pc_root)),
        "{listed}"
    );
    assert_eq!(listed[0]["name"], json!("Hohenfurt.wayfarer"));
    assert_eq!(listed[0]["head"]["campaign"], json!("Hohenfurt"));
    assert_eq!(listed[0]["head"]["machine"]["name"], json!("PC"));

    // Der zweite Rechner holt in einen leeren Ordner.
    let mac = TempDir::new().unwrap();
    let mac_root = canonical(&mac);
    let mac_link = file_link(&mac_root, "MacBook", "mac000000001", &file);
    let scan = invoke(
        &main,
        "sync_scan",
        json!({ "root": mac_root, "remote": true, "link": mac_link }),
    )
    .unwrap();
    assert_eq!(scan["remote"]["kind"], json!("wayfarer"));
    assert_eq!(scan["remote"]["head"], pushed["head"]);
    assert_eq!(scan["remote"]["device"], json!("PC"));
    assert_eq!(scan["remote"]["marker"]["datenstand"], json!(1));
    let remote: Vec<Value> = scan["remote"]["files"].as_array().unwrap().clone();
    assert_eq!(remote.len(), 7);
    let items: Vec<Value> = remote.iter().map(|f| json!({ "sha": f["sha"] })).collect();
    let fetched = invoke(
        &main,
        "sync_fetch",
        json!({ "root": mac_root, "items": items, "link": mac_link }),
    )
    .unwrap();
    assert!(fetched.as_array().unwrap().iter().all(|f| f["content"].is_string()));
    let writes: Vec<Value> = remote
        .iter()
        .map(|f| json!({ "path": f["path"], "sha": f["sha"], "expect": null, "base": f["sha"] }))
        .collect();
    let base_all: serde_json::Map<String, Value> = remote
        .iter()
        .map(|f| (f["path"].as_str().unwrap().to_string(), f["sha"].clone()))
        .collect();
    invoke(
        &main,
        "sync_apply_begin",
        json!({ "root": mac_root, "kind": "adopt", "head": scan["remote"]["head"], "reason": "abgleich",
                "writes": writes, "deletes": [], "keep": [], "link": mac_link, "baseAll": base_all }),
    )
    .unwrap();
    invoke(&main, "sync_recover", json!({ "root": mac_root })).unwrap();
    assert_eq!(files_of(mac.path()), files_of(pc.path()));
    let state = invoke(&main, "sync_state", json!({ "root": mac_root, "dataVersion": 1 })).unwrap();
    assert_eq!(state["link"]["machine"], json!("mac000000001"));

    // Der Mac ändert eine Datei und schreibt; der PC, der noch auf dem alten Stand schreiben
    // will, schreibt nichts („von vorn“).
    let changed = "{\"id\":\"e1\",\"name\":\"Tannhaus\"}\n";
    std::fs::write(mac.path().join("entities/e1.json"), changed).unwrap();
    let mac_pushed = invoke(
        &main,
        "sync_push",
        json!({ "root": mac_root, "head": pushed["head"], "tree": pushed["tree"],
                "changes": [{ "path": "entities/e1.json", "sha": blob_sha(changed.as_bytes()) }],
                "dataVersion": 1, "dataShape": "abc" }),
    )
    .unwrap();
    std::fs::write(pc.path().join("entities/e2.json"), "{\"id\":\"e2\"}\n").unwrap();
    let err = invoke(
        &main,
        "sync_push",
        json!({ "root": pc_root, "head": pushed["head"], "tree": pushed["tree"],
                "changes": [{ "path": "entities/e2.json", "sha": changes_sha(&pc, "entities/e2.json") }],
                "dataVersion": 1, "dataShape": "abc" }),
    )
    .unwrap_err();
    assert_eq!(err["kind"], json!("moved"));
    // Der PC sieht den neuen Stand und holt die Fassung des Macs.
    let scan = invoke(&main, "sync_scan", json!({ "root": pc_root, "remote": true })).unwrap();
    assert_eq!(scan["remote"]["head"], mac_pushed["head"]);
    assert_eq!(scan["remote"]["device"], json!("MacBook"));
    let fetched = invoke(
        &main,
        "sync_fetch",
        json!({ "root": pc_root, "items": [{ "sha": blob_sha(changed.as_bytes()) }] }),
    )
    .unwrap();
    assert_eq!(fetched[0]["content"], json!(changed));

    // Eine fremde Kampagne gleichen Namens: nie gelesen, nie geschrieben.
    let mut foreign = file_link(&pc_root, "PC", "pc0000000001", &file);
    foreign["fileId"] = json!("f".repeat(32));
    let scan = invoke(
        &main,
        "sync_scan",
        json!({ "root": pc_root, "remote": true, "link": foreign }),
    )
    .unwrap();
    assert_eq!(scan["remote"]["kind"], json!("foreign"));
    // Eine Verbindung ohne gültige Datei wird nie geschrieben.
    let mut bad = file_link(&pc_root, "PC", "pc0000000001", &file);
    bad["file"] = json!("relativ.wayfarer");
    assert_eq!(
        invoke(&main, "sync_link", json!({ "root": pc_root, "link": bad })).unwrap_err()["kind"],
        json!("input")
    );
    // Bilder: nur Fehlendes.
    std::fs::create_dir_all(pc.path().join("media")).unwrap();
    std::fs::write(pc.path().join("media/karte.png"), "PNG").unwrap();
    let mirrored = invoke(
        &main,
        "cloud_media_mirror",
        json!({ "root": pc_root, "file": file.to_string_lossy() }),
    )
    .unwrap();
    assert_eq!(mirrored, json!({ "up": 1, "down": 0 }));
}

/// Ein Rechner, der die Datei in einen leeren Ordner geholt hat (wie `fetchIntoEmptyFolder`).
fn adopt_from(main: &WebviewWindow<MockRuntime>, root: &str, link: &Value) {
    let scan = invoke(main, "sync_scan", json!({ "root": root, "remote": true, "link": link })).unwrap();
    let remote: Vec<Value> = scan["remote"]["files"].as_array().unwrap().clone();
    let items: Vec<Value> = remote.iter().map(|f| json!({ "sha": f["sha"] })).collect();
    invoke(main, "sync_fetch", json!({ "root": root, "items": items, "link": link })).unwrap();
    let writes: Vec<Value> = remote
        .iter()
        .map(|f| json!({ "path": f["path"], "sha": f["sha"], "expect": null, "base": f["sha"] }))
        .collect();
    let base_all: serde_json::Map<String, Value> = remote
        .iter()
        .map(|f| (f["path"].as_str().unwrap().to_string(), f["sha"].clone()))
        .collect();
    invoke(
        main,
        "sync_apply_begin",
        json!({ "root": root, "kind": "adopt", "head": scan["remote"]["head"], "reason": "abgleich",
                "writes": writes, "deletes": [], "keep": [], "link": link, "baseAll": base_all }),
    )
    .unwrap();
    invoke(main, "sync_recover", json!({ "root": root })).unwrap();
}

fn write_and_push(
    main: &WebviewWindow<MockRuntime>,
    dir: &TempDir,
    root: &str,
    head: &Value,
    path: &str,
    text: &str,
) -> Value {
    std::fs::write(dir.path().join(path), text).unwrap();
    invoke(
        main,
        "sync_push",
        json!({ "root": root, "head": head, "tree": head,
                "changes": [{ "path": path, "sha": blob_sha(text.as_bytes()) }],
                "dataVersion": 1, "dataShape": "abc" }),
    )
    .unwrap()
}

fn shas_of(list: &Value) -> BTreeMap<String, Value> {
    list.as_array()
        .unwrap()
        .iter()
        .map(|f| (f["path"].as_str().unwrap().to_string(), f["sha"].clone()))
        .collect()
}

#[test]
fn two_machines_writing_on_the_same_stand_are_merged_never_rolled_back() {
    // Der Mac schreibt ohne Netz auf den Stand X, der PC ebenfalls; der Cloud-Dienst behält die
    // Fassung des Macs. Der PC darf seine Änderungen dabei nie still zurückdrehen: Gemeinsam ist
    // X, nicht sein eigener letzter Stand. Und umgekehrt.
    let app = app();
    let main = window(&app, "main");
    // Jeder Rechner hat seine Kopie des Cloud-Ordners; „der Cloud-Dienst“ kopiert von Hand.
    let cloud_pc = TempDir::new().unwrap();
    let cloud_mac = TempDir::new().unwrap();
    let file_pc = dunce::canonicalize(cloud_pc.path()).unwrap().join("Hohenfurt.wayfarer");
    let file_mac = dunce::canonicalize(cloud_mac.path()).unwrap().join("Hohenfurt.wayfarer");
    let pc = TempDir::new().unwrap();
    let pc_root = canonical(&pc);
    let changes = fill(&pc, 3);
    invoke(
        &main,
        "sync_link",
        json!({ "root": pc_root, "link": file_link(&pc_root, "PC", "pc0000000001", &file_pc) }),
    )
    .unwrap();
    let x = invoke(
        &main,
        "sync_push",
        json!({ "root": pc_root, "head": null, "tree": null, "changes": changes, "dataVersion": 1, "dataShape": "abc" }),
    )
    .unwrap()["head"]
        .clone();
    invoke(&main, "sync_mark", json!({ "root": pc_root, "synced": true })).unwrap();
    std::fs::copy(&file_pc, &file_mac).unwrap();
    let mac = TempDir::new().unwrap();
    let mac_root = canonical(&mac);
    adopt_from(&main, &mac_root, &file_link(&mac_root, "MacBook", "mac000000001", &file_mac));
    let x_e1 = changes_sha(&pc, "entities/e1.json");
    let x_e2 = changes_sha(&pc, "entities/e2.json");

    // Beide schreiben auf X (der PC zweimal).
    let p1 = write_and_push(&main, &pc, &pc_root, &x, "entities/e1.json", "{\"id\":\"e1\",\"name\":\"vom PC\"}\n");
    let p2 = write_and_push(&main, &pc, &pc_root, &p1["head"], "entities/e3.json", "{\"id\":\"e3\"}\n");
    let m = write_and_push(&main, &mac, &mac_root, &x, "entities/e2.json", "{\"id\":\"e2\",\"name\":\"vom Mac\"}\n");
    assert_ne!(p2["head"], m["head"]);

    // Der Mac sieht seine eigene Datei: nichts Neues, sein Stand bleibt.
    let scan = invoke(&main, "sync_scan", json!({ "root": mac_root, "remote": true })).unwrap();
    assert_eq!(scan["base"]["entities/e2.json"], json!(changes_sha(&mac, "entities/e2.json")));

    // Der Cloud-Dienst behält die Fassung des Macs: Der PC plant gegen X.
    let kept_pc_file = std::fs::read(&file_pc).unwrap();
    std::fs::copy(&file_mac, &file_pc).unwrap();
    let scan = invoke(&main, "sync_scan", json!({ "root": pc_root, "remote": true })).unwrap();
    assert_eq!(scan["remote"]["head"], m["head"]);
    let base = scan["base"].as_object().unwrap();
    assert_eq!(base["entities/e1.json"], json!(x_e1));
    assert_eq!(base["entities/e2.json"], json!(x_e2));
    assert!(!base.contains_key("entities/e3.json"));
    let remote = shas_of(&scan["remote"]["files"]);
    assert_ne!(remote["entities/e2.json"], json!(x_e2));
    // Die Fassung von X lässt sich holen (zum Zusammenführen).
    let fetched = invoke(&main, "sync_fetch", json!({ "root": pc_root, "items": [{ "sha": x_e1 }] })).unwrap();
    assert!(fetched[0]["content"].is_string());
    // Der nächste Blick (nichts Neues) lässt den gemeinsamen Stand, wie er ist.
    let again = invoke(&main, "sync_scan", json!({ "root": pc_root, "remote": true })).unwrap();
    assert_eq!(again["base"], scan["base"]);

    // Umgekehrt: Der Cloud-Dienst behält beim Mac die Fassung des PCs (P2 baut nicht auf M auf).
    std::fs::write(&file_mac, &kept_pc_file).unwrap();
    let scan = invoke(&main, "sync_scan", json!({ "root": mac_root, "remote": true })).unwrap();
    assert_eq!(scan["remote"]["head"], p2["head"]);
    assert_eq!(scan["base"]["entities/e2.json"], json!(x_e2));
    assert_eq!(scan["base"]["entities/e1.json"], json!(x_e1));
}

#[test]
fn unknown_common_stand_means_a_first_comparison_never_a_silent_mix() {
    // Beide legen die erste Datei an: nichts Gemeinsames bekannt – kein gemeinsamer Stand.
    let app = app();
    let main = window(&app, "main");
    let cloud_pc = TempDir::new().unwrap();
    let cloud_mac = TempDir::new().unwrap();
    let file_pc = dunce::canonicalize(cloud_pc.path()).unwrap().join("Hohenfurt.wayfarer");
    let file_mac = dunce::canonicalize(cloud_mac.path()).unwrap().join("Hohenfurt.wayfarer");
    let pc = TempDir::new().unwrap();
    let pc_root = canonical(&pc);
    let mac = TempDir::new().unwrap();
    let mac_root = canonical(&mac);
    for (dir, root, device, machine, file) in [
        (&pc, &pc_root, "PC", "pc0000000001", &file_pc),
        (&mac, &mac_root, "MacBook", "mac000000001", &file_mac),
    ] {
        fill(dir, 1);
        std::fs::write(dir.path().join("entities/e0.json"), format!("{{\"id\":\"e0\",\"name\":\"{device}\"}}\n")).unwrap();
        let changes: Vec<Value> = ["campaign.json", "state.json", "entities/e0.json"]
            .iter()
            .map(|p| json!({ "path": p, "sha": changes_sha(dir, p) }))
            .collect();
        invoke(&main, "sync_link", json!({ "root": root, "link": file_link(root, device, machine, file) })).unwrap();
        invoke(
            &main,
            "sync_push",
            json!({ "root": root, "head": null, "tree": null, "changes": changes, "dataVersion": 1, "dataShape": "abc" }),
        )
        .unwrap();
    }
    std::fs::copy(&file_mac, &file_pc).unwrap();
    let scan = invoke(&main, "sync_scan", json!({ "root": pc_root, "remote": true })).unwrap();
    assert_eq!(scan["base"], Value::Null);
}

#[test]
fn a_new_kind_of_link_starts_without_the_old_common_stand() {
    let app = app();
    let main = window(&app, "main");
    let dir = TempDir::new().unwrap();
    let root = canonical(&dir);
    let cloud = TempDir::new().unwrap();
    let file = dunce::canonicalize(cloud.path()).unwrap().join("Hohenfurt.wayfarer");
    fill(&dir, 1);
    // Bisher GitHub, mit gemeinsamem Stand.
    invoke(&main, "sync_link", json!({ "root": root, "link": link(&root, "PC") })).unwrap();
    invoke(
        &main,
        "sync_mark",
        json!({ "root": root, "base": [{ "path": "state.json", "sha": "a".repeat(40) }] }),
    )
    .unwrap();
    assert!(read_stand(dir.path()).unwrap().files.is_some());
    // Wechsel zur Datei: Der Stand von GitHub gilt nicht mehr.
    invoke(
        &main,
        "sync_link",
        json!({ "root": root, "link": file_link(&root, "PC", "pc0000000001", &file) }),
    )
    .unwrap();
    assert!(read_stand(dir.path()).is_none());
    let scan = invoke(&main, "sync_scan", json!({ "root": root, "remote": true })).unwrap();
    assert_eq!(scan["remote"]["kind"], json!("empty"));
    assert_eq!(scan["base"], Value::Null);
    // Dieselbe Datei an anderem Ort (gleiche Kennung): Der Stand bleibt.
    invoke(
        &main,
        "sync_push",
        json!({ "root": root, "head": null, "tree": null,
                "changes": [{ "path": "state.json", "sha": changes_sha(&dir, "state.json") }],
                "dataVersion": 1, "dataShape": "abc" }),
    )
    .unwrap();
    assert!(read_stand(dir.path()).unwrap().files.is_some());
    let moved = dunce::canonicalize(cloud.path()).unwrap().join("Anders.wayfarer");
    invoke(
        &main,
        "sync_link",
        json!({ "root": root, "link": file_link(&root, "PC", "pc0000000001", &moved) }),
    )
    .unwrap();
    assert!(read_stand(dir.path()).unwrap().files.is_some());
    // Eine andere Kampagne (andere Kennung): wieder ohne.
    let mut other = file_link(&root, "PC", "pc0000000001", &moved);
    other["fileId"] = json!("f".repeat(32));
    invoke(&main, "sync_link", json!({ "root": root, "link": other })).unwrap();
    assert!(read_stand(dir.path()).is_none());
}

#[test]
fn a_missing_base_holds_only_its_entry() {
    // Eine Fassung, die nirgends mehr liegt, kommt leer zurück – kein Fehler für den ganzen Lauf.
    let app = app();
    let main = window(&app, "main");
    let cloud = TempDir::new().unwrap();
    let file = dunce::canonicalize(cloud.path()).unwrap().join("Hohenfurt.wayfarer");
    let dir = TempDir::new().unwrap();
    let root = canonical(&dir);
    let changes = fill(&dir, 1);
    invoke(
        &main,
        "sync_link",
        json!({ "root": root, "link": file_link(&root, "PC", "pc0000000001", &file) }),
    )
    .unwrap();
    invoke(
        &main,
        "sync_push",
        json!({ "root": root, "head": null, "tree": null, "changes": changes, "dataVersion": 1, "dataShape": "abc" }),
    )
    .unwrap();
    let gone = blob_sha(b"nirgends");
    let here = changes_sha(&dir, "state.json");
    let fetched = invoke(
        &main,
        "sync_fetch",
        json!({ "root": root, "items": [{ "sha": gone }, { "sha": here }] }),
    )
    .unwrap();
    assert_eq!(fetched[0]["content"], Value::Null);
    assert!(fetched[1]["content"].is_string());
    // Ohne Basis, Kette und Datei: aus den Dateien hier.
    for name in ["basis.wayfarer", "kette.json.gz", "kette-anfang.wayfarer"] {
        let _ = std::fs::remove_file(dir.path().join(".abgleich").join(name));
    }
    std::fs::remove_file(&file).unwrap();
    std::fs::write(dir.path().join("entities/e0.json"), "{\"id\":\"e0\"}\n").unwrap();
    let e0 = changes_sha(&dir, "entities/e0.json");
    let fetched = invoke(&main, "sync_fetch", json!({ "root": root, "items": [{ "sha": e0 }] })).unwrap();
    assert!(fetched[0]["content"].is_string());
}
