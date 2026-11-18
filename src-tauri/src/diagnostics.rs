//! Shareable diagnostics are constructed from typed allowlisted fields only.
//! No arbitrary message, path, persisted log or user row is accepted by the report.
use crate::{commands::AppState, repository::DbResult};
use serde::Serialize;
use std::{collections::VecDeque, fs::OpenOptions, io::Write, path::Path, sync::Mutex};
const MAX_EVENTS: usize = 64;
const MAX_REPORT_BYTES: usize = 32 * 1024;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildIdentity {
    application: &'static str,
    version: &'static str,
    build_id: &'static str,
    source_fingerprint: &'static str,
    fingerprint_version: u8,
    profile: &'static str,
    target: &'static str,
    debug_assertions: bool,
    edition: &'static str,
    laptop: bool,
    stress_test: bool,
    development_tools: bool,
    demo_initialization: bool,
    bundled_protocol: bool,
    isolated_profile_support: bool,
}
#[tauri::command]
pub fn build_identity() -> BuildIdentity {
    BuildIdentity {
        application: "ORGANISATION V3",
        version: env!("CARGO_PKG_VERSION"),
        build_id: env!("ORGANISATION_BUILD_ID"),
        source_fingerprint: env!("ORGANISATION_SOURCE_SHA256"),
        fingerprint_version: 1,
        profile: env!("ORGANISATION_BUILD_PROFILE"),
        target: env!("ORGANISATION_BUILD_TARGET"),
        debug_assertions: cfg!(debug_assertions),
        edition: match (cfg!(feature = "laptop"), cfg!(feature = "stress-test")) {
            (true, true) => "laptop-stress",
            (true, false) => "laptop",
            (false, true) => "stress",
            _ => "desktop",
        },
        laptop: cfg!(feature = "laptop"),
        stress_test: cfg!(feature = "stress-test"),
        development_tools: cfg!(any(debug_assertions, feature = "stress-test")),
        demo_initialization: cfg!(all(
            not(debug_assertions),
            not(feature = "laptop"),
            not(feature = "stress-test")
        )),
        bundled_protocol: !tauri::is_dev(),
        isolated_profile_support: true,
    }
}
#[derive(Clone, Copy, Debug, Serialize)]
enum EventCode {
    #[serde(rename = "startup.ready")]
    StartupReady,
    #[serde(rename = "startup.recovery-required")]
    StartupRecovery,
    #[serde(rename = "diagnostics.requested")]
    Requested,
    #[serde(rename = "diagnostics.saved")]
    Saved,
    #[serde(rename = "diagnostics.failed")]
    Failed,
}
impl EventCode {
    fn parse(code: &str) -> Option<Self> {
        if code.len() > 64 {
            return None;
        }
        match code {
            "startup.ready" => Some(Self::StartupReady),
            "startup.recovery-required" => Some(Self::StartupRecovery),
            "diagnostics.requested" => Some(Self::Requested),
            "diagnostics.saved" => Some(Self::Saved),
            "diagnostics.failed" => Some(Self::Failed),
            _ => None,
        }
    }
}
#[derive(Clone, Serialize)]
struct Event {
    sequence: u64,
    code: EventCode,
}
#[derive(Default)]
struct Log {
    events: VecDeque<Event>,
    accepted: u64,
    dropped: u64,
    rejected: u64,
}
#[derive(Default)]
pub struct DiagnosticEvents(Mutex<Log>);
impl DiagnosticEvents {
    // Best effort and nonblocking: diagnostics must never hold up an edit or startup.
    pub fn record(&self, code: &str) {
        if let Ok(mut log) = self.0.try_lock() {
            let Some(code) = EventCode::parse(code) else {
                log.rejected = log.rejected.saturating_add(1);
                return;
            };
            log.accepted = log.accepted.saturating_add(1);
            if log.events.len() == MAX_EVENTS {
                log.events.pop_front();
                log.dropped = log.dropped.saturating_add(1);
            }
            let sequence = log.accepted;
            log.events.push_back(Event { sequence, code });
        }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TechnicalHealth {
    ready: Option<bool>,
    schema: Option<i64>,
    sqlite_synchronous: Option<i64>,
    code: &'static str,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Counters {
    accepted_events: u64,
    dropped_events: u64,
    rejected_events: u64,
    retained_events: usize,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Report {
    report_version: u8,
    build: BuildIdentity,
    health: TechnicalHealth,
    counters: Counters,
    events: Vec<Event>,
    event_log_available: bool,
}
fn content(state: &AppState, events: &DiagnosticEvents) -> DbResult<Vec<u8>> {
    // Read only the existing state. Never open a repository or enter history scope.
    let (ready, schema, synchronous, code) = match state.db.try_lock() {
        Ok(guard) => match guard.as_ref() {
            Ok(db) => (
                Some(true),
                db.conn
                    .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
                    .ok(),
                db.conn
                    .query_row("PRAGMA synchronous", [], |r| r.get::<_, i64>(0))
                    .ok(),
                "catalogue.ready",
            ),
            Err(_) => (Some(false), None, None, "catalogue.recovery-required"),
        },
        Err(_) => (None, None, None, "catalogue.unavailable"),
    };
    let (items, counters, available) = match events.0.try_lock() {
        Ok(log) => (
            log.events.iter().cloned().collect(),
            Counters {
                accepted_events: log.accepted,
                dropped_events: log.dropped,
                rejected_events: log.rejected,
                retained_events: log.events.len(),
            },
            true,
        ),
        Err(_) => (
            vec![],
            Counters {
                accepted_events: 0,
                dropped_events: 0,
                rejected_events: 0,
                retained_events: 0,
            },
            false,
        ),
    };
    let report = Report {
        report_version: 1,
        build: build_identity(),
        health: TechnicalHealth {
            ready,
            schema,
            sqlite_synchronous: synchronous,
            code,
        },
        counters,
        events: items,
        event_log_available: available,
    };
    let bytes = serde_json::to_vec_pretty(&report)
        .map_err(|_| "Diagnostics could not be encoded.".to_string())?;
    if bytes.len() > MAX_REPORT_BYTES {
        return Err("Diagnostics exceeded the safe size limit.".into());
    }
    Ok(bytes)
}
fn write_new(path: &Path, bytes: &[u8]) -> DbResult<()> {
    let text = path.to_string_lossy();
    if text.len() > 32768
        || text.starts_with(r"\\?\")
        || text.starts_with(r"\\.\")
        || !path.is_absolute()
        || bytes.len() > MAX_REPORT_BYTES
    {
        return Err("Choose a new absolute filename for diagnostics.".into());
    }
    // Refuse alternate streams and normalization aliases; inspect every ancestor,
    // not only the final name (create_new protects an existing final file).
    if path.components().any(|part| match part {
        std::path::Component::ParentDir | std::path::Component::CurDir => true,
        std::path::Component::Normal(name) => {
            let name = name.to_string_lossy();
            let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
            let device = matches!(
                stem.as_str(),
                "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
            ) || ["COM", "LPT"].iter().any(|prefix| {
                stem.strip_prefix(prefix).is_some_and(|n| {
                    matches!(
                        n,
                        "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                    )
                })
            });
            device || name.contains(':') || name.ends_with(['.', ' '])
        }
        _ => false,
    }) {
        return Err("Choose a plain new filename for diagnostics.".into());
    }
    for candidate in path.ancestors() {
        crate::restore_recovery::metadata(candidate).map_err(|_| {
            "The selected location is unsafe or unavailable. Choose a different folder.".to_string()
        })?;
    }
    let mut file = OpenOptions::new().write(true).create_new(true).open(path)
        .map_err(|_| "Diagnostics were not saved. Choose a new filename in a writable folder; existing files are never overwritten.".to_string())?;
    file.write_all(bytes).and_then(|_| file.sync_all())
        .map_err(|_| "Diagnostics could not be completed. An incomplete new file may remain; choose a different filename to retry.".to_string())
}
#[tauri::command]
pub async fn save_diagnostics(app: tauri::AppHandle, path: String) -> DbResult<()> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let events = app.state::<DiagnosticEvents>();
        events.record("diagnostics.requested");
        let result = content(&app.state::<AppState>(), &events)
            .and_then(|bytes| write_new(Path::new(&path), &bytes));
        events.record(if result.is_ok() {
            "diagnostics.saved"
        } else {
            "diagnostics.failed"
        });
        result
    })
    .await
    .map_err(|_| {
        "Diagnostics export was interrupted. Please retry with a new filename.".to_string()
    })?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repository::Repository;
    fn state(root: &Path, good: bool) -> AppState {
        AppState {
            root: root.to_path_buf(),
            crops: Default::default(),
            db: Mutex::new(if good {
                Repository::open(&root.join("catalogue.sqlite3"))
            } else {
                Err("PRIVATE Name secret prompt C:\\Users\\Private\\photo.jpg".into())
            }),
        }
    }
    #[test]
    fn allowlist_bounding_and_private_errors_cannot_escape() {
        let dir = tempfile::tempdir().unwrap();
        let state = state(dir.path(), false);
        let events = DiagnosticEvents::default();
        for _ in 0..1000 {
            events.record("diagnostics.failed");
        }
        events.record("PRIVATE secret tag C:\\Users\\Private\\photo.jpg");
        events.record(&"X".repeat(1024 * 1024));
        let bytes = content(&state, &events).unwrap();
        assert!(bytes.len() <= MAX_REPORT_BYTES);
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["reportVersion"], 1);
        assert_eq!(json["events"].as_array().unwrap().len(), 64);
        assert_eq!(json["counters"]["droppedEvents"], 936);
        assert_eq!(json["counters"]["rejectedEvents"], 2);
        assert_eq!(json["health"]["code"], "catalogue.recovery-required");
        let text = String::from_utf8(bytes).unwrap();
        for private in [
            "PRIVATE",
            "secret",
            "Users",
            "photo.jpg",
            "libraryKey",
            "problem",
            "notices",
        ] {
            assert!(!text.contains(private));
        }
        assert_eq!(json.as_object().unwrap().len(), 6);
        assert_eq!(json["health"].as_object().unwrap().len(), 4);
    }
    #[test]
    fn healthy_report_and_new_file_export_preserve_existing_files() {
        let dir = tempfile::tempdir().unwrap();
        let state = state(dir.path(), true);
        let bytes = content(&state, &DiagnosticEvents::default()).unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["health"]["ready"], true);
        assert_eq!(json["health"]["schema"], crate::repository::SCHEMA_VERSION);
        assert_eq!(json["build"]["buildId"], env!("ORGANISATION_BUILD_ID"));
        assert_eq!(
            json["build"]["sourceFingerprint"].as_str().unwrap().len(),
            64
        );
        let path = dir.path().join("diagnostics.json");
        write_new(&path, &bytes).unwrap();
        assert!(write_new(&path, b"overwrite").is_err());
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
        assert!(write_new(&dir.path().join("absent/file.json"), &bytes).is_err());
        assert!(write_new(Path::new("relative.json"), &bytes).is_err());
        assert!(write_new(
            &dir.path().join("large.json"),
            &vec![0; MAX_REPORT_BYTES + 1]
        )
        .is_err());
        assert!(!dir.path().join("large.json").exists());
    }
    #[test]
    fn unavailable_log_never_blocks_health_or_export() {
        let dir = tempfile::tempdir().unwrap();
        let state = state(dir.path(), true);
        let events = DiagnosticEvents::default();
        let _guard = events.0.lock().unwrap();
        events.record("startup.ready");
        let json: serde_json::Value =
            serde_json::from_slice(&content(&state, &events).unwrap()).unwrap();
        assert_eq!(json["eventLogAvailable"], false);
        assert_eq!(json["health"]["ready"], true);
    }
    #[test]
    fn alternate_stream_and_parent_traversal_are_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("existing.json");
        std::fs::write(&path, b"preserved").unwrap();
        assert!(write_new(&dir.path().join("existing.json:stream"), b"private").is_err());
        assert!(write_new(&dir.path().join("../escaped.json"), b"private").is_err());
        assert_eq!(std::fs::read(path).unwrap(), b"preserved");
    }
    #[test]
    fn retained_recovery_export_does_not_initialize_or_mutate_files() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("thumbnails")).unwrap();
        let retained = dir.path().join("thumbnails/PRIVATE-retained.png");
        std::fs::write(&retained, b"PRIVATE synthetic retained bytes").unwrap();
        let owner = crate::library_lock::LibraryLock::acquire(dir.path()).unwrap();
        let db = crate::restore_recovery::startup(dir.path(), &owner);
        assert!(db.is_err());
        let state = AppState {
            root: dir.path().into(),
            db: Mutex::new(db),
            crops: Default::default(),
        };
        let bytes = content(&state, &DiagnosticEvents::default()).unwrap();
        assert!(!String::from_utf8(bytes).unwrap().contains("PRIVATE"));
        assert!(!dir.path().join("catalogue.sqlite3").exists());
        assert_eq!(
            std::fs::read(retained).unwrap(),
            b"PRIVATE synthetic retained bytes"
        );
        for name in ["NUL.json", "con.txt", "COM1.json", "trailing. "] {
            assert!(write_new(&dir.path().join(name), b"report").is_err());
        }
    }
    #[cfg(windows)]
    #[test]
    fn redirected_parent_is_rejected_before_export() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("target");
        std::fs::create_dir(&target).unwrap();
        let junction = dir.path().join("redirected");
        let result = std::process::Command::new("cmd.exe")
            .args(["/c", "mklink", "/J"])
            .arg(&junction)
            .arg(&target)
            .output()
            .unwrap();
        assert!(result.status.success());
        assert!(write_new(&junction.join("diagnostics.json"), b"private").is_err());
        assert!(!target.join("diagnostics.json").exists());
        std::fs::remove_dir(junction).unwrap();
    }
}
