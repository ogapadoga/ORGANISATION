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

/// The owner deployment keeps replaceable program files in ORGANISATIONV3/Current.
/// Its sibling Data directory must already contain the migrated library.
fn deployed_library(executable: &Path) -> Result<Option<PathBuf>, String> {
    let Some(current) = executable.parent() else {
        return Ok(None);
    };
    let Some(base) = current.parent() else {
        return Ok(None);
    };
    let named = |path: &Path, name: &str| {
        path.file_name()
            .and_then(|part| part.to_str())
            .is_some_and(|part| part.eq_ignore_ascii_case(name))
    };
    if !named(current, "Current") || !named(base, "ORGANISATIONV3") {
        return Ok(None);
    }
    let library = base.join("Data").join("com.local.organisation.v3");
    let database = library.join("catalogue.sqlite3");
    absolute_plain(&database)?;
    if !database.is_file()
        && crate::restore_recovery::kind(&library.join(crate::restore_recovery::JOURNAL), false)?
            .is_none()
    {
        return Err(format!(
            "The owner catalogue is unavailable at {}.",
            library.display()
        ));
    }
    Ok(Some(library))
}

/// Validate the storage boundary before the catalogue creates a window.
pub fn prepare_context(config: &mut Config) -> Result<(), String> {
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
        config.app.app_directories_override = Some(AppDirectoriesOverride::Root(root.clone()));
    } else if cfg!(debug_assertions) && !cfg!(feature = "stress-test") {
        return Err("Development requires an isolated V3 profile. Use npm run dev:desktop.".into());
    } else if !cfg!(any(
        debug_assertions,
        feature = "stress-test",
        feature = "laptop"
    )) {
        if let Some(library) =
            deployed_library(&std::env::current_exe().map_err(|e| e.to_string())?)?
        {
            config.app.app_directories_override = Some(AppDirectoriesOverride::Root(library));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deployed_release_requires_its_sibling_catalogue() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path().join("ORGANISATIONV3");
        let exe = base.join("Current").join("organisation-v3.exe");
        assert!(deployed_library(&exe).is_err());
        let library = base.join("Data").join("com.local.organisation.v3");
        std::fs::create_dir_all(&library).unwrap();
        std::fs::write(library.join("catalogue.sqlite3"), b"fixture").unwrap();
        assert_eq!(deployed_library(&exe).unwrap(), Some(library));
        assert_eq!(
            deployed_library(&temp.path().join("Current").join("organisation-v3.exe")).unwrap(),
            None
        );
    }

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
