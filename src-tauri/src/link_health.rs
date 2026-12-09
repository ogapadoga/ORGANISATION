use crate::{
    commands::AppState,
    repository::{db_error, DbResult, Repository},
};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    path::Path,
};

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
    /// `None` only for a portrait or Board item that has no folder yet.
    #[serde(default)]
    pub previous: Option<String>,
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
                    previous: Some(previous),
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
        || changes.iter().any(|c| {
            !Path::new(&c.path).is_absolute()
                || c.path.len() > 32767
                || (c.kind == LinkKind::Secondary && c.previous.is_none())
        })
    {
        return Err("Review a valid selection of proposed folder links.".into());
    }
    let tx = db.conn.transaction().map_err(db_error)?;
    for c in changes {
        let sql = match c.kind {
            LinkKind::Portrait => "UPDATE portraits SET linked_folder_path=?3,last_folder_status=NULL,updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=?1 AND linked_folder_path IS ?2",
            LinkKind::Secondary => "UPDATE portrait_links SET path=?3 WHERE id=?1 AND path=?2",
            LinkKind::Board => "UPDATE board_items SET linked_folder_path=?3,last_folder_status=NULL,updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=?1 AND linked_folder_path IS ?2",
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

/// A subfolder of the chosen parent: its own name and its full path.
pub struct ChildFolder {
    pub name: String,
    pub path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NameMatchReport {
    /// Portraits whose name matches exactly one subfolder, and that are not
    /// already linked to it.
    pub changes: Vec<LinkChange>,
    /// Portraits already linked to their matching subfolder.
    pub already: usize,
    /// Portraits with no subfolder of the same name.
    pub unmatched: Vec<String>,
    /// Subfolders that no portrait name matches.
    pub unused: Vec<String>,
    /// Portraits skipped because their name matches more than one folder, or
    /// another portrait has the same name.
    pub ambiguous: Vec<String>,
}

/// Names match when they are equal after ignoring letter case and repeated or
/// surrounding spaces.
pub fn name_key(name: &str) -> String {
    name.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn same_path(a: &str, b: &str) -> bool {
    let clean = |p: &str| p.replace('/', "\\").trim_end_matches('\\').to_lowercase();
    clean(a) == clean(b)
}

/// Lists the direct subfolders of `parent`. Reading never changes the folders.
pub fn child_folders(parent: &str) -> DbResult<Vec<ChildFolder>> {
    let root = Path::new(parent);
    if parent.trim().is_empty() || !root.is_absolute() {
        return Err("Choose an absolute parent folder.".into());
    }
    let entries = std::fs::read_dir(root).map_err(|_| {
        "This folder could not be read. Check that the drive is connected and that you can open it."
            .to_string()
    })?;
    let mut result = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        result.push(ChildFolder {
            name: entry.file_name().to_string_lossy().into_owned(),
            path: path.to_string_lossy().into_owned(),
        });
    }
    Ok(result)
}

/// Pairs portraits with subfolders of the same name. Preview only.
pub fn match_by_name(db: &Repository, folders: Vec<ChildFolder>) -> DbResult<NameMatchReport> {
    let mut by_key: HashMap<String, Vec<ChildFolder>> = HashMap::new();
    for folder in folders {
        let key = name_key(&folder.name);
        if !key.is_empty() {
            by_key.entry(key).or_default().push(folder);
        }
    }
    let mut stmt = db
        .conn
        .prepare("SELECT id, display_name, linked_folder_path FROM portraits ORDER BY display_name COLLATE NOCASE, id")
        .map_err(db_error)?;
    let portraits = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
            ))
        })
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    let mut names: HashMap<String, usize> = HashMap::new();
    for (_, name, _) in &portraits {
        *names.entry(name_key(name)).or_default() += 1;
    }
    let mut report = NameMatchReport {
        changes: Vec::new(),
        already: 0,
        unmatched: Vec::new(),
        unused: Vec::new(),
        ambiguous: Vec::new(),
    };
    let mut used = HashSet::new();
    for (id, name, previous) in portraits {
        let key = name_key(&name);
        let Some(found) = by_key.get(&key) else {
            report.unmatched.push(name);
            continue;
        };
        used.insert(key.clone());
        if found.len() > 1 || names[&key] > 1 {
            report.ambiguous.push(name);
        } else if previous
            .as_deref()
            .is_some_and(|p| same_path(p, &found[0].path))
        {
            report.already += 1;
        } else {
            report.changes.push(LinkChange {
                kind: LinkKind::Portrait,
                id,
                name,
                previous,
                path: found[0].path.clone(),
            });
        }
    }
    report.unused = by_key
        .into_iter()
        .filter(|(key, _)| !used.contains(key))
        .flat_map(|(_, folders)| folders.into_iter().map(|f| f.name))
        .collect();
    report.unused.sort_by_key(|n| n.to_lowercase());
    Ok(report)
}

#[tauri::command]
pub async fn preview_folder_names(
    app: tauri::AppHandle,
    parent: String,
) -> DbResult<NameMatchReport> {
    use tauri::Manager;
    let folders = tokio::time::timeout(
        std::time::Duration::from_secs(15),
        tauri::async_runtime::spawn_blocking(move || child_folders(&parent)),
    )
    .await
    .map_err(|_| {
        "The drive is taking too long to respond. Reconnect it and try again.".to_string()
    })?
    .map_err(|_| "Reading the folder was interrupted.".to_string())??;
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<AppState>()
            .with_db(|db| match_by_name(db, folders))
    })
    .await
    .map_err(|_| "Matching folder names was interrupted.".to_string())?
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
        invalid[2].previous = Some(new_root.to_string());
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

    #[test]
    fn folders_link_to_portraits_with_the_same_name_and_undo_together() {
        let dir = tempfile::tempdir().unwrap();
        let parent = dir.path().join("People");
        for name in ["anna  smith ", "Ben", "Élodie", "Twin", "Clash", "Leftover"] {
            std::fs::create_dir_all(parent.join(name)).unwrap();
        }
        std::fs::write(parent.join("Notes"), b"not a folder").unwrap();
        let mut db = Repository::open(&dir.path().join("db")).unwrap();
        let mut add = |name: &str, folder: Option<String>| {
            db.save(crate::models::PortraitInput {
                id: None,
                tag_ids: None,
                section_id: "blush".into(),
                display_name: name.into(),
                linked_folder_path: folder,
                notes: String::new(),
            })
            .unwrap()
        };
        let anna = add("Anna Smith", None);
        let ben_old = dir.path().join("Old Ben").to_string_lossy().into_owned();
        let ben = add("BEN", Some(ben_old.clone()));
        let elodie_path = parent.join("Élodie").to_string_lossy().into_owned();
        add("élodie", Some(elodie_path.to_uppercase()));
        add("Twin", None);
        add("twin", None);
        add("Notes", None);
        add("Nobody", None);
        let folders = child_folders(parent.to_str().unwrap()).unwrap();
        assert_eq!(folders.len(), 6);
        let report = match_by_name(&db, folders).unwrap();
        let names: Vec<_> = report.changes.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["Anna Smith", "BEN"]);
        assert_eq!(report.changes[0].previous, None);
        assert_eq!(
            report.changes[1].previous.as_deref(),
            Some(ben_old.as_str())
        );
        assert_eq!(report.already, 1);
        let mut ambiguous = report.ambiguous.clone();
        ambiguous.sort();
        assert_eq!(ambiguous, ["Twin", "twin"]);
        assert_eq!(report.unmatched, ["Nobody", "Notes"]);
        assert_eq!(report.unused, ["Clash", "Leftover"]);

        let link = |db: &Repository, id: &str| {
            db.conn
                .query_row(
                    "SELECT linked_folder_path FROM portraits WHERE id=?1",
                    [id],
                    |r| r.get::<_, Option<String>>(0),
                )
                .unwrap()
        };
        let mut stale = report.changes.clone();
        stale[1].previous = None;
        assert!(crate::history::scope(&mut db, "Link", |db| repair(db, stale)).is_err());
        assert_eq!(link(&db, &anna), None);
        crate::history::scope(&mut db, "Link", |db| repair(db, report.changes.clone())).unwrap();
        assert_eq!(
            link(&db, &anna).as_deref(),
            Some(report.changes[0].path.as_str())
        );
        assert_eq!(
            link(&db, &ben).as_deref(),
            Some(report.changes[1].path.as_str())
        );
        crate::history::travel(&mut db, false).unwrap();
        assert_eq!(link(&db, &anna), None);
        assert_eq!(link(&db, &ben), Some(ben_old));
        assert_eq!(
            std::fs::read(parent.join("Notes")).unwrap(),
            b"not a folder"
        );
        assert!(child_folders("relative").is_err());
        assert!(child_folders(dir.path().join("absent").to_str().unwrap()).is_err());
    }
}
