//! V3 uses a separate identity and only marked, workspace-owned debug overrides.
use std::path::{Component, Path, PathBuf};
use tauri::utils::config::{AppDirectoriesOverride, Config};

fn reject_linked_ancestors(path: &Path) -> Result<(), String> {
    for ancestor in path.ancestors() {
        match std::fs::symlink_metadata(ancestor) {
            Ok(meta) => {
                #[cfg(windows)]
                {
                    use std::os::windows::fs::MetadataExt;
                    if meta.file_attributes() & 0x400 != 0 {
                        return Err("V3 storage cannot use a symbolic link or junction.".into());
                    }
                }
                if meta.file_type().is_symlink() {
                    return Err("V3 storage cannot use a symbolic link.".into());
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(format!("Cannot inspect V3 storage: {error}")),
        }
    }
    Ok(())
}

fn absolute_plain(path: &Path) -> Result<(), String> {
    if !path.is_absolute()
        || path
            .components()
            .any(|part| matches!(part, Component::ParentDir))
    {
        return Err("V3 storage requires an absolute path without parent traversal.".into());
    }
    reject_linked_ancestors(path)
}

fn fixture(path: &Path) -> Result<(), String> {
    absolute_plain(path)?;
    let workspace = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .ok_or("V3 workspace is unavailable.")?
        .join("test-data");
    if !path.starts_with(&workspace) {
        return Err("Debug storage must be inside ORGANISATION-V3/test-data.".into());
    }
    let marker_path = path.join(".v3-isolation.json");
    reject_linked_ancestors(&marker_path)?;
    let marker: serde_json::Value = serde_json::from_slice(
        &std::fs::read(marker_path)
            .map_err(|_| "V3 debug storage requires an isolation marker.")?,
    )
    .map_err(|_| "Invalid V3 isolation marker.")?;
    if marker["applicationIdentity"] != "com.local.organisation.v3" || marker["disposable"] != true
    {
        return Err("This is not a disposable V3 fixture.".into());
    }
    Ok(())
}

pub fn validate_catalogue(root: &Path, default: &Path) -> Result<(), String> {
    absolute_plain(root)?;
    if root == default {
        let name = root
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("");
        if !name.starts_with("com.local.organisation.v3") {
            return Err("V3 must use its own application identity.".into());
        }
        return Ok(());
    }
    if cfg!(debug_assertions) || cfg!(feature = "stress-test") {
        fixture(root)
    } else {
        Err("Release storage must use the V3 application directory.".into())
    }
}

/// Apply the same storage boundary before either catalogue or viewer creates a window.
pub fn prepare_context(config: &mut Config) -> Result<Option<PathBuf>, String> {
    std::env::remove_var("WEBVIEW2_USER_DATA_FOLDER");
    let root = std::env::var_os("ORGANISATION_V3_ISOLATED_PROFILE")
        .map(PathBuf::from)
        .or_else(|| match &config.app.app_directories_override {
            Some(AppDirectoriesOverride::Root(path)) => Some(path.clone()),
            _ => None,
        });
    if let Some(root) = &root {
        fixture(root)?;
        if root.file_name().and_then(|name| name.to_str()) != Some("com.local.organisation.v3") {
            return Err("The isolated profile must use the V3 application identity.".into());
        }
        absolute_plain(&root.join("image-viewer"))?;
        config.app.app_directories_override = Some(AppDirectoriesOverride::Root(root.clone()));
    } else if cfg!(debug_assertions) && !cfg!(feature = "stress-test") {
        return Err("Development requires an isolated V3 profile. Use npm run dev:desktop.".into());
    }
    Ok(root)
}

pub fn viewer_fixture_startup(root: &Path) -> Result<PathBuf, String> {
    let path = std::env::var_os("ORGANISATION_V3_VIEWER_FIXTURE")
        .map(PathBuf::from)
        .unwrap_or_else(|| root.join("viewer-startup"));
    if !path.starts_with(root) {
        return Err("Viewer verification startup must be inside the isolated profile.".into());
    }
    absolute_plain(&path)?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_v1_external_and_traversal_before_creating_files() {
        let temp = tempfile::tempdir().unwrap();
        let original = temp.path().join("com.local.organisation");
        assert!(validate_catalogue(&original, &original).is_err());
        assert!(!original.exists());
        assert!(validate_catalogue(Path::new("C:\\Codex\\ORGANISATION"), &original).is_err());
        assert!(fixture(&temp.path().join("outside-v3")).is_err());
        assert!(absolute_plain(&temp.path().join("..\\escape")).is_err());
    }

    #[test]
    fn accepts_only_v3_default_identity() {
        let temp = tempfile::tempdir().unwrap();
        let v3 = temp.path().join("com.local.organisation.v3");
        assert!(validate_catalogue(&v3, &v3).is_ok());
        assert!(!v3.exists());
    }

    #[cfg(windows)]
    #[test]
    fn rejects_junction_alias_of_v1() {
        let temp = tempfile::tempdir().unwrap();
        let original = temp.path().join("original");
        let alias = temp.path().join("com.local.organisation.v3");
        std::fs::create_dir(&original).unwrap();
        let output = std::process::Command::new("cmd.exe")
            .args(["/c", "mklink", "/J"])
            .arg(&alias)
            .arg(&original)
            .output()
            .unwrap();
        assert!(output.status.success());
        assert!(validate_catalogue(&alias, &alias).is_err());
        std::fs::remove_dir(&alias).unwrap();
    }
}
