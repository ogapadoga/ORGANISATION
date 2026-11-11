use crate::{
    commands::AppState,
    repository::{db_error, DbResult, Repository},
};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, path::Path};

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LinkChange {
    pub id: String,
    pub name: String,
    pub previous: String,
    pub path: String,
}
pub fn preview(db: &Repository, old_root: &str, new_root: &str) -> DbResult<Vec<LinkChange>> {
    if !Path::new(old_root).is_absolute() || !Path::new(new_root).is_absolute() {
        return Err("Enter absolute old and new folder roots.".into());
    }
    let old = old_root
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_string();
    let old_key = old.to_lowercase();
    let mut result = Vec::new();
    for p in db.snapshot()?.portraits {
        if let Some(previous) = p.linked_folder_path {
            let normalized = previous.replace('/', "\\");
            let key = normalized.to_lowercase();
            if key == old_key || key.starts_with(&(old_key.clone() + "\\")) {
                // Prefix spelling can differ in Unicode case-folded length. Split by
                // path components rather than slicing at the folded byte offset.
                let old_components = old.split('\\').count();
                let suffix = normalized
                    .split('\\')
                    .skip(old_components)
                    .collect::<Vec<_>>()
                    .join("\\");
                let path = if suffix.is_empty() {
                    new_root.into()
                } else {
                    Path::new(new_root)
                        .join(suffix)
                        .to_string_lossy()
                        .into_owned()
                };
                result.push(LinkChange {
                    id: p.id,
                    name: p.display_name,
                    previous,
                    path,
                });
            }
        }
    }
    Ok(result)
}
pub fn repair(db: &mut Repository, changes: Vec<LinkChange>) -> DbResult<()> {
    if changes.is_empty()
        || changes.len() > 10000
        || changes.iter().map(|c| &c.id).collect::<HashSet<_>>().len() != changes.len()
        || changes
            .iter()
            .any(|c| !Path::new(&c.path).is_absolute() || c.path.len() > 32767)
    {
        return Err("Review a valid selection of proposed folder links.".into());
    }
    let tx = db.conn.transaction().map_err(db_error)?;
    for c in changes {
        let changed=tx.execute("UPDATE portraits SET linked_folder_path=?3,last_folder_status=NULL,updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=?1 AND linked_folder_path=?2",params![c.id,c.previous,c.path]).map_err(db_error)?;
        if changed != 1 {
            return Err("A folder link changed since preview. Preview the repair again; nothing was changed.".into());
        }
    }
    tx.commit().map_err(db_error)
}
#[tauri::command]
pub fn preview_folder_repair(
    state: tauri::State<AppState>,
    old_root: String,
    new_root: String,
) -> DbResult<Vec<LinkChange>> {
    state.with_db(|db| preview(db, &old_root, &new_root))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn prefix_repair_is_boundary_aware_atomic_and_undoable_without_touching_files() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("Original Ω");
        std::fs::create_dir(&folder).unwrap();
        let sentinel = folder.join("keep.txt");
        std::fs::write(&sentinel, b"safe").unwrap();
        let mut db = Repository::open(&dir.path().join("db")).unwrap();
        let id = db
            .save(crate::models::PortraitInput {
                id: None,
                tag_ids: None,
                section_id: "blush".into(),
                display_name: "A".into(),
                linked_folder_path: Some(folder.to_string_lossy().into()),
                notes: String::new(),
            })
            .unwrap();
        let new = dir.path().join("New drive");
        let changes = preview(&db, folder.to_str().unwrap(), new.to_str().unwrap()).unwrap();
        assert_eq!(changes.len(), 1);
        let mut invalid = changes.clone();
        invalid.push(LinkChange {
            id: "gone".into(),
            name: String::new(),
            previous: "C:\\old".into(),
            path: "C:\\new".into(),
        });
        assert!(crate::history::scope(&mut db, "Repair", |db| repair(db, invalid)).is_err());
        assert_eq!(
            db.snapshot().unwrap().portraits[0]
                .linked_folder_path
                .as_deref(),
            folder.to_str()
        );
        crate::history::scope(&mut db, "Repair", |db| repair(db, changes)).unwrap();
        crate::history::travel(&mut db, false).unwrap();
        assert_eq!(db.snapshot().unwrap().portraits[0].id, id);
        assert_eq!(std::fs::read(sentinel).unwrap(), b"safe");
        assert!(preview(&db, "relative", "C:\\new").is_err());
    }
}
