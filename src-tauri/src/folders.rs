use crate::commands::AppState;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::path::Path;
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FolderInfo {
    pub status: String,
    pub canonical_path: Option<String>,
}
pub fn validate(path: &str) -> FolderInfo {
    let path = Path::new(path);
    if !path.is_absolute() {
        return FolderInfo {
            status: "missing".into(),
            canonical_path: None,
        };
    }
    match std::fs::metadata(path) {
        Ok(meta) if meta.is_dir() => FolderInfo {
            status: "available".into(),
            canonical_path: dunce::canonicalize(path)
                .ok()
                .map(|p| p.to_string_lossy().into_owned()),
        },
        Ok(_) => FolderInfo {
            status: "not_directory".into(),
            canonical_path: None,
        },
        Err(e) => FolderInfo {
            status: if e.kind() == std::io::ErrorKind::PermissionDenied {
                "permission_denied"
            } else if disconnected_drive(path) {
                "drive_unavailable"
            } else {
                "missing"
            }
            .into(),
            canonical_path: None,
        },
    }
}
fn disconnected_drive(path: &Path) -> bool {
    #[cfg(windows)]
    if let Some(std::path::Component::Prefix(prefix)) = path.components().next() {
        let letter = match prefix.kind() {
            std::path::Prefix::Disk(d) | std::path::Prefix::VerbatimDisk(d) => Some(d),
            _ => None,
        };
        if let Some(letter) = letter {
            return !Path::new(&format!("{}:\\", letter as char)).exists();
        }
    }
    #[cfg(not(windows))]
    let _ = path;
    false
}
#[derive(Clone, Copy, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ItemKind {
    #[default]
    Portrait,
    Board,
}
impl ItemKind {
    fn table(self) -> &'static str {
        match self {
            Self::Portrait => "portraits",
            Self::Board => "board_items",
        }
    }
}
impl crate::repository::Repository {
    pub fn link_folder(
        &mut self,
        kind: ItemKind,
        id: &str,
        previous: Option<&str>,
        path: &str,
    ) -> Result<(), String> {
        let selected = Path::new(path);
        if path.trim().is_empty() || !selected.is_absolute() {
            return Err("Choose an absolute folder path.".into());
        }
        if std::fs::metadata(selected).is_ok_and(|meta| !meta.is_dir()) {
            return Err("The selected path is a file, not a folder.".into());
        }
        let sql = format!(
            "UPDATE {} SET linked_folder_path=?2,last_folder_status=NULL,updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=?1 AND linked_folder_path IS ?3",
            kind.table()
        );
        let changed = self
            .conn
            .execute(&sql, params![id, path, previous])
            .map_err(crate::repository::db_error)?;
        if changed != 1 {
            return Err(
                "This card was removed or its folder link changed. Refresh the page and try again."
                    .into(),
            );
        }
        Ok(())
    }
}
#[tauri::command]
pub fn link_folder(
    state: tauri::State<AppState>,
    kind: ItemKind,
    id: String,
    previous: Option<String>,
    path: String,
) -> Result<(), String> {
    state.with_db_label("Change folder link", |db| {
        db.link_folder(kind, &id, previous.as_deref(), &path)
    })
}
fn linked(state: &AppState, id: &str, kind: ItemKind) -> Result<String, String> {
    state.with_db(|db| {
        db.conn
            .query_row(
                &format!(
                    "SELECT linked_folder_path FROM {} WHERE id=?1",
                    kind.table()
                ),
                [id],
                |r| r.get::<_, Option<String>>(0),
            )
            .map_err(|_| "This portrait could not be found.".to_string())?
            .ok_or_else(|| "Choose a folder to link to this portrait.".into())
    })
}
fn save_status(
    state: &AppState,
    id: &str,
    path: &str,
    status: &str,
    opened: bool,
    kind: ItemKind,
) -> Result<(), String> {
    state.with_db(|db|{db.conn.execute(&format!("UPDATE {} SET last_folder_status=?3,last_opened_at=CASE WHEN ?4 THEN datetime('now') ELSE last_opened_at END WHERE id=?1 AND linked_folder_path=?2",kind.table()),params![id,path,status,opened]).map_err(|e|{eprintln!("Folder status: {e}");"Unable to save folder status.".to_string()})?;Ok(())})
}
#[tauri::command]
pub async fn refresh_folder(
    state: tauri::State<'_, AppState>,
    id: String,
    kind: Option<ItemKind>,
) -> Result<FolderInfo, String> {
    static LIMIT: std::sync::LazyLock<std::sync::Arc<tokio::sync::Semaphore>> =
        std::sync::LazyLock::new(|| std::sync::Arc::new(tokio::sync::Semaphore::new(4)));
    let kind = kind.unwrap_or_default();
    let path = linked(&state, &id, kind)?;
    let check = path.clone();
    let result = tokio::time::timeout(std::time::Duration::from_secs(2), async {
        let permit = LIMIT
            .clone()
            .acquire_owned()
            .await
            .map_err(|_| "Folder check unavailable.".to_string())?;
        tauri::async_runtime::spawn_blocking(move || {
            let _permit = permit;
            validate(&check)
        })
        .await
        .map_err(|_| "Folder check interrupted.".to_string())
    })
    .await;
    let info = match result {
        Ok(result) => result?,
        Err(_) => FolderInfo {
            status: "unknown".into(),
            canonical_path: None,
        },
    };
    save_status(&state, &id, &path, &info.status, false, kind)?;
    Ok(info)
}
pub fn open_path(path: &str) -> Result<(), String> {
    let info = validate(path);
    if info.status != "available" {
        return Err(
            "This folder is unavailable. Reconnect the drive or choose Relink Folder.".into(),
        );
    }
    #[cfg(feature = "stress-test")]
    {
        let root = crate::stress::isolated_root(
            "com.local.organisation.v3.stresstest",
            std::env::var_os("ORGANISATION_V3_DATA_DIR").as_deref(),
        )?;
        crate::stress::capture_folder_open(
            &root,
            Path::new(info.canonical_path.as_deref().unwrap_or(path)),
        )
    }
    #[cfg(all(windows, not(feature = "stress-test")))]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows::{
            core::{w, PCWSTR},
            Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
        };
        let canonical = info.canonical_path.unwrap_or_else(|| path.into());
        let wide: Vec<u16> = std::ffi::OsStr::new(&canonical)
            .encode_wide()
            .chain(Some(0))
            .collect();
        // ShellExecute receives a directory as lpFile. No command string, shell script, or user arguments.
        let result = unsafe {
            ShellExecuteW(
                None,
                w!("open"),
                PCWSTR(wide.as_ptr()),
                None,
                None,
                SW_SHOWNORMAL,
            )
        };
        if result.0 as isize <= 32 {
            return Err(
                "Windows could not open this folder. Check its permissions and try again.".into(),
            );
        }
        Ok(())
    }
    #[cfg(all(not(windows), not(feature = "stress-test")))]
    {
        Err("Folder opening is currently supported on Windows.".into())
    }
}
#[tauri::command]
pub async fn open_folder(
    state: tauri::State<'_, AppState>,
    id: String,
    kind: Option<ItemKind>,
) -> Result<(), String> {
    let kind = kind.unwrap_or_default();
    let path = linked(&state, &id, kind)?;
    let open = path.clone();
    let result = tokio::time::timeout(
        std::time::Duration::from_secs(4),
        tauri::async_runtime::spawn_blocking(move || open_path(&open)),
    )
    .await
    .map_err(|_| {
        "The drive is taking too long to respond. Reconnect it or relink this portrait.".to_string()
    })?
    .map_err(|_| "Windows folder opening was interrupted.".to_string())?;
    save_status(
        &state,
        &id,
        &path,
        if result.is_ok() {
            "available"
        } else {
            "missing"
        },
        result.is_ok(),
        kind,
    )?;
    result
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn linking_changes_only_the_selected_card_and_preserves_user_files() {
        let dir = tempfile::tempdir().unwrap();
        let first = dir.path().join("First folder");
        let second = dir.path().join("Élodie 空间 & files");
        std::fs::create_dir(&first).unwrap();
        std::fs::create_dir(&second).unwrap();
        let file = first.join("keep.txt");
        std::fs::write(&file, b"keep").unwrap();
        let mut db = crate::repository::Repository::open(&dir.path().join("db")).unwrap();
        let id = db
            .save(crate::models::PortraitInput {
                tag_ids: None,
                id: None,
                section_id: "blush".into(),
                display_name: "Amelia".into(),
                linked_folder_path: None,
                notes: "Preserved notes".into(),
            })
            .unwrap();
        let other = db
            .save(crate::models::PortraitInput {
                tag_ids: None,
                id: None,
                section_id: "powder".into(),
                display_name: "Other".into(),
                linked_folder_path: None,
                notes: String::new(),
            })
            .unwrap();
        db.link_folder(ItemKind::Portrait, &id, None, first.to_str().unwrap())
            .unwrap();
        assert!(db
            .link_folder(ItemKind::Portrait, &id, None, second.to_str().unwrap())
            .is_err());
        assert!(db
            .link_folder(
                ItemKind::Portrait,
                "missing",
                None,
                second.to_str().unwrap()
            )
            .is_err());
        assert!(db
            .link_folder(
                ItemKind::Portrait,
                &id,
                Some(first.to_str().unwrap()),
                file.to_str().unwrap()
            )
            .is_err());
        db.link_folder(
            ItemKind::Portrait,
            &id,
            Some(first.to_str().unwrap()),
            second.to_str().unwrap(),
        )
        .unwrap();
        let portraits = db.snapshot().unwrap().portraits;
        let updated = portraits.iter().find(|p| p.id == id).unwrap();
        assert_eq!(updated.display_name, "Amelia");
        assert_eq!(updated.notes, "Preserved notes");
        assert_eq!(updated.linked_folder_path.as_deref(), second.to_str());
        assert_eq!(updated.last_folder_status, None);
        assert!(portraits
            .iter()
            .find(|p| p.id == other)
            .unwrap()
            .linked_folder_path
            .is_none());
        assert_eq!(std::fs::read(&file).unwrap(), b"keep");
        drop(db);
        let db = crate::repository::Repository::open(&dir.path().join("db")).unwrap();
        assert_eq!(
            db.snapshot()
                .unwrap()
                .portraits
                .iter()
                .find(|p| p.id == id)
                .unwrap()
                .linked_folder_path
                .as_deref(),
            second.to_str()
        );
    }
    #[test]
    fn paths_and_folder_safety() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("Élodie O'Neil 空间 & spaces");
        std::fs::create_dir(&folder).unwrap();
        let file = folder.join("precious.txt");
        std::fs::write(&file, b"untouched").unwrap();
        assert_eq!(validate(folder.to_str().unwrap()).status, "available");
        assert_eq!(validate(file.to_str().unwrap()).status, "not_directory");
        assert_eq!(
            validate(dir.path().join("absent").to_str().unwrap()).status,
            "missing"
        );
        assert!(open_path("relative /select,cmd").is_err());
        let mut db = crate::repository::Repository::open(&dir.path().join("db")).unwrap();
        let id = db
            .save(crate::models::PortraitInput {
                tag_ids: None,
                id: None,
                section_id: "blush".into(),
                display_name: "Safe".into(),
                linked_folder_path: Some(folder.to_string_lossy().into()),
                notes: String::new(),
            })
            .unwrap();
        db.delete(&id).unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), b"untouched");
    }
}
