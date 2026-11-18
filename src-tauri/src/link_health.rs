use crate::{
    commands::AppState,
    repository::{db_error, DbResult, Repository},
};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, path::Path};

#[derive(Clone, Copy, Default, Debug, Eq, PartialEq, Hash, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LinkKind {
    #[default]
    Portrait,
    Secondary,
    Board,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LinkChange {
    #[serde(default)]
    pub kind: LinkKind,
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
    let prefix = format!("{old_key}\\");
    let old_components = old.split('\\').count();
    let mut result = Vec::new();
    for (kind, query) in [
        (LinkKind::Portrait, "SELECT id, display_name, linked_folder_path FROM portraits WHERE linked_folder_path IS NOT NULL ORDER BY display_name, id"),
        (LinkKind::Secondary, "SELECT l.id, p.display_name || ' / ' || l.label, l.path FROM portrait_links l JOIN portraits p ON p.id=l.portrait_id ORDER BY p.display_name, l.label, l.id"),
        (LinkKind::Board, "SELECT id, display_name, linked_folder_path FROM board_items WHERE linked_folder_path IS NOT NULL ORDER BY display_name, id"),
    ] {
        let mut stmt = db.conn.prepare(query).map_err(db_error)?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?))
        }).map_err(db_error)?;
        for row in rows {
            let (id, name, previous) = row.map_err(db_error)?;
            let normalized = previous.replace('/', "\\");
            let key = normalized.to_lowercase();
            if key == old_key || key.starts_with(&prefix) {
                // Prefix spelling can differ in Unicode case-folded length. Split by
                // path components rather than slicing at the folded byte offset.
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
                    kind,
                    id,
                    name,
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
        || changes
            .iter()
            .map(|c| (c.kind, &c.id))
            .collect::<HashSet<_>>()
            .len()
            != changes.len()
        || changes
            .iter()
            .any(|c| !Path::new(&c.path).is_absolute() || c.path.len() > 32767)
    {
        return Err("Review a valid selection of proposed folder links.".into());
    }
    let tx = db.conn.transaction().map_err(db_error)?;
    for c in changes {
        let sql = match c.kind {
            LinkKind::Portrait => "UPDATE portraits SET linked_folder_path=?3,last_folder_status=NULL,updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=?1 AND linked_folder_path=?2",
            LinkKind::Secondary => "UPDATE portrait_links SET path=?3 WHERE id=?1 AND path=?2",
            LinkKind::Board => "UPDATE board_items SET linked_folder_path=?3,last_folder_status=NULL,updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=?1 AND linked_folder_path=?2",
        };
        let changed = tx
            .execute(sql, params![c.id, c.previous, c.path])
            .map_err(db_error)?;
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
        let secondary = folder.join("Portfolio");
        let board = folder.join("Location");
        // IDs are unique within each table. Deliberately reuse one across all three.
        db.conn
            .execute(
                "INSERT INTO portrait_links VALUES (?1,?1,'Portfolio',?2)",
                params![id, secondary.to_str()],
            )
            .unwrap();
        db.conn.execute("INSERT INTO board_items(id,display_name,display_title,linked_folder_path,sort_order,created_at,updated_at) VALUES (?1,'Board A','Location',?2,0,datetime('now'),datetime('now'))",params![id,board.to_str()]).unwrap();
        db.conn
            .execute(
                "INSERT INTO portrait_links VALUES ('outside',?1,'Sibling',?2)",
                params![id, folder.with_file_name("Original Ω2").to_str()],
            )
            .unwrap();

        let old_root = folder.to_str().unwrap();
        let new_root = new.to_str().unwrap();
        let changes = preview(&db, old_root, new_root).unwrap();
        assert_eq!(changes.len(), 3);
        assert_eq!(changes[1].name, "A / Portfolio");
        assert_eq!(changes[1].path, new.join("Portfolio").to_str().unwrap());
        assert_eq!(changes[2].kind, LinkKind::Board);
        let mut invalid = changes.clone();
        invalid[2].previous = new_root.to_string();
        assert!(crate::history::scope(&mut db, "Repair", |db| repair(db, invalid)).is_err());
        assert_eq!(preview(&db, old_root, new_root).unwrap().len(), 3);

        crate::history::scope(&mut db, "Repair", |db| repair(db, changes[1..].to_vec())).unwrap();
        let kept = preview(&db, old_root, new_root).unwrap();
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0].kind, LinkKind::Portrait);
        assert_eq!(preview(&db, new_root, old_root).unwrap().len(), 2);
        crate::history::travel(&mut db, false).unwrap();
        assert_eq!(preview(&db, old_root, new_root).unwrap().len(), 3);
        crate::history::travel(&mut db, true).unwrap();
        assert_eq!(preview(&db, new_root, old_root).unwrap().len(), 2);
        assert_eq!(std::fs::read(sentinel).unwrap(), b"safe");
        assert!(preview(&db, "relative", "C:\\new").is_err());
    }
}
