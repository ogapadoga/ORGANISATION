//! Compiled only for the explicitly isolated stress edition (and unit tests).
use std::{ffi::OsStr, path::PathBuf};

/// Capture only the OS dispatch boundary; native validation/status writes still run.
/// This module is absent from ordinary release builds.
pub fn capture_folder_open(root: &std::path::Path, target: &std::path::Path) -> Result<(), String> {
    use std::io::Write;
    let root = isolated_root(
        "com.local.organisation.v3.stresstest",
        Some(root.as_os_str()),
    )?;
    let target = dunce::canonicalize(target)
        .map_err(|_| "The captured stress folder must exist.".to_string())?;
    if !target.is_dir() || !target.starts_with(&root) {
        return Err("External folder launch refused outside the marked stress catalogue.".into());
    }
    let audit = root.join("stress-folder-open.jsonl");
    match std::fs::symlink_metadata(&audit) {
        Ok(meta) if !meta.is_file() || meta.file_type().is_symlink() => {
            return Err("The stress folder-launch audit must be a regular owned file.".into());
        }
        Ok(_) => {
            if dunce::canonicalize(&audit)
                .map_err(|e| e.to_string())?
                .parent()
                != Some(root.as_path())
            {
                return Err("The stress folder-launch audit escaped its catalogue.".into());
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => {
            return Err(format!(
                "Unable to inspect stress folder-launch audit: {error}"
            ))
        }
    }
    let record = serde_json::json!({
        "mode": "captured-no-os-launch",
        "pid": std::process::id(),
        "path": target,
        "atUnixMilliseconds": std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
            .map_err(|e| e.to_string())?.as_millis(),
    });
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(audit)
        .map_err(|e| format!("Unable to record captured stress folder launch: {e}"))?;
    writeln!(file, "{record}")
        .map_err(|e| format!("Unable to record captured stress folder launch: {e}"))
}

pub fn isolated_root(identifier: &str, raw: Option<&OsStr>) -> Result<PathBuf, String> {
    if identifier != "com.local.organisation.v3.stresstest" {
        return Err("The stress-test feature requires its separate application identity.".into());
    }
    let root = PathBuf::from(
        raw.ok_or("The stress-test edition requires an explicit isolated data root.")?,
    );
    if !root.is_absolute() {
        return Err("The stress-test data root must be absolute.".into());
    }
    let canonical = dunce::canonicalize(&root)
        .map_err(|_| "The isolated stress-test directory must already exist.")?;
    let marker: serde_json::Value = serde_json::from_slice(
        &std::fs::read(canonical.join(".stress-isolation.json"))
            .map_err(|_| "The isolated stress-test marker is missing.")?,
    )
    .map_err(|_| "The stress-test marker is invalid.")?;
    if marker["purpose"] != "organisation-stress-test"
        || marker["applicationIdentity"] != identifier
        || marker["runId"]
            .as_str()
            .and_then(|v| uuid::Uuid::parse_str(v).ok())
            .is_none()
    {
        return Err("The stress-test marker does not identify a disposable test catalogue.".into());
    }
    Ok(canonical)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn captured_folder_dispatch_requires_a_marked_root_and_never_accepts_external_targets() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("isolated");
        std::fs::create_dir(&root).unwrap();
        let target = root.join("Linked O'Neil 空间");
        std::fs::create_dir(&target).unwrap();
        let sentinel = target.join("precious.txt");
        std::fs::write(&sentinel, b"keep").unwrap();
        assert!(capture_folder_open(&root, &target).is_err());
        std::fs::write(root.join(".stress-isolation.json"), serde_json::to_vec(&serde_json::json!({"purpose":"organisation-stress-test","applicationIdentity":"com.local.organisation.v3.stresstest","runId":uuid::Uuid::new_v4().to_string()})).unwrap()).unwrap();
        assert!(capture_folder_open(&root, dir.path()).is_err());
        assert!(capture_folder_open(&root, &sentinel).is_err());
        assert!(capture_folder_open(&root, &root.join("absent")).is_err());
        capture_folder_open(&root, &target).unwrap();
        capture_folder_open(&root, &target).unwrap();
        let records = std::fs::read_to_string(root.join("stress-folder-open.jsonl")).unwrap();
        let records: Vec<serde_json::Value> = records
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect();
        assert_eq!(records.len(), 2);
        assert!(records
            .iter()
            .all(|row| row["mode"] == "captured-no-os-launch"));
        assert_eq!(
            records[0]["path"].as_str().unwrap(),
            dunce::canonicalize(&target).unwrap().to_str().unwrap()
        );
        assert_eq!(std::fs::read(sentinel).unwrap(), b"keep");
    }
    #[test]
    fn refuses_production_identity_missing_environment_and_unmarked_data() {
        let dir = tempfile::tempdir().unwrap();
        assert!(isolated_root("com.local.organisation", Some(dir.path().as_os_str())).is_err());
        assert!(isolated_root("com.local.organisation.v3.stresstest", None).is_err());
        assert!(isolated_root(
            "com.local.organisation.v3.stresstest",
            Some(dir.path().as_os_str())
        )
        .is_err());
        std::fs::write(
            dir.path().join(".stress-isolation.json"),
            r#"{"purpose":"wrong"}"#,
        )
        .unwrap();
        assert!(isolated_root(
            "com.local.organisation.v3.stresstest",
            Some(dir.path().as_os_str())
        )
        .is_err());
    }
    #[test]
    fn accepts_only_the_explicit_marked_disposable_directory() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(".stress-isolation.json"), serde_json::to_vec(&serde_json::json!({"purpose":"organisation-stress-test","applicationIdentity":"com.local.organisation.v3.stresstest","runId":uuid::Uuid::new_v4().to_string()})).unwrap()).unwrap();
        assert_eq!(
            isolated_root(
                "com.local.organisation.v3.stresstest",
                Some(dir.path().as_os_str())
            )
            .unwrap(),
            dunce::canonicalize(dir.path()).unwrap()
        );
    }
}
