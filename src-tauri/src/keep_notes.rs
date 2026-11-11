//! Project-owned Keep-style notes. Independent of canvas Post-its and history.
use crate::{
    commands::AppState,
    repository::{db_error, DbResult},
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub const PREFIX: &str = "keep_note:";
const LIMIT: usize = 2000;
const MAX_NOTE: usize = 512 * 1024;
const MAX_TOTAL: usize = 32 * 1024 * 1024;
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CheckItem {
    pub id: String,
    pub text: String,
    pub checked: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Note {
    pub id: String,
    pub title: String,
    pub body: String,
    pub items: Vec<CheckItem>,
    pub labels: Vec<String>,
    pub color: String,
    pub pinned: bool,
    pub state: String,
    pub position: i64,
    pub revision: i64,
    pub updated_at: i64,
}
pub fn validate(value: &Note) -> DbResult<()> {
    let text = |s: &str, n: usize| s.chars().count() <= n && !s.contains('\0');
    let mut ids = HashSet::new();
    let mut labels = HashSet::new();
    if uuid::Uuid::parse_str(&value.id).is_err()
        || !text(&value.title, 200)
        || !text(&value.body, 20000)
        || value.items.len() > 200
        || value.items.iter().any(|i| {
            uuid::Uuid::parse_str(&i.id).is_err() || !ids.insert(&i.id) || !text(&i.text, 2000)
        })
        || value.labels.len() > 20
        || value.labels.iter().any(|s| {
            s.trim().is_empty()
                || !text(s, 40)
                || s.chars().any(char::is_control)
                || !labels.insert(s.to_lowercase())
        })
        || ![
            "default", "rose", "peach", "yellow", "mint", "blue", "lavender", "gray",
        ]
        .contains(&value.color.as_str())
        || !["active", "archived", "trash"].contains(&value.state.as_str())
        || !(0..=1_000_000_000).contains(&value.position)
        || value.revision < 0
        || value.updated_at < 0
    {
        return Err("Invalid note. Use a title up to 200 characters, 20,000 text characters, 200 checklist items and 20 short labels.".into());
    }
    Ok(())
}
pub fn load(conn: &Connection) -> DbResult<Vec<Note>> {
    let mut st = conn
        .prepare(
            "SELECT key,value_json FROM settings WHERE substr(key,1,10)='keep_note:' ORDER BY key",
        )
        .map_err(db_error)?;
    let mut result = Vec::new();
    let mut total = 0usize;
    for row in st
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(db_error)?
    {
        let (key, json) = row.map_err(db_error)?;
        total = total
            .checked_add(json.len())
            .ok_or("Project notes are too large")?;
        if json.len() > MAX_NOTE || total > MAX_TOTAL {
            return Err("A stored note is too large.".into());
        }
        let value: Note =
            serde_json::from_str(&json).map_err(|_| "A stored note needs recovery.")?;
        validate(&value)?;
        if key != format!("{PREFIX}{}", value.id) || result.len() >= LIMIT {
            return Err("Invalid project notes.".into());
        }
        result.push(value);
    }
    result.sort_by_key(|v| (v.position, v.id.clone()));
    Ok(result)
}
pub fn validate_all(conn: &Connection) -> DbResult<()> {
    load(conn).map(|_| ())
}
pub fn save(conn: &Connection, mut value: Note) -> DbResult<Note> {
    validate(&value)?;
    let tx = conn.unchecked_transaction().map_err(db_error)?;
    let key = format!("{PREFIX}{}", value.id);
    let previous: Option<String> = tx
        .query_row(
            "SELECT value_json FROM settings WHERE key=?1",
            [&key],
            |r| r.get(0),
        )
        .optional()
        .map_err(db_error)?;
    let revision = if let Some(json) = previous {
        let old: Note =
            serde_json::from_str(&json).map_err(|_| "The saved note needs recovery.")?;
        old.revision
    } else {
        let count: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM settings WHERE substr(key,1,10)='keep_note:'",
                [],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if count >= LIMIT as i64 {
            return Err(
                "This project already has 2,000 notes. Export or remove unused notes first.".into(),
            );
        }
        0
    };
    if revision != value.revision {
        return Err("This note changed elsewhere. Your draft is retained; reopen the saved note before replacing it.".into());
    }
    value.revision = revision
        .checked_add(1)
        .ok_or("Note revision limit reached")?;
    value.updated_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs() as i64;
    let json = serde_json::to_string(&value).map_err(|e| e.to_string())?;
    let other:i64=tx.query_row("SELECT COALESCE(SUM(length(CAST(value_json AS BLOB))),0) FROM settings WHERE substr(key,1,10)='keep_note:' AND key<>?1",[&key],|r|r.get(0)).map_err(db_error)?;
    if json.len() > MAX_NOTE || other as usize + json.len() > MAX_TOTAL {
        return Err("Keep a note below 512 KB and this project's combined notes below 32 MB. Your draft is retained.".into());
    }
    tx.execute("INSERT INTO settings VALUES(?1,?2,datetime('now')) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at",params![key,json]).map_err(db_error)?;
    tx.commit().map_err(db_error)?;
    Ok(value)
}
pub fn merge(source: &Connection, target: &Connection) -> DbResult<()> {
    for value in load(source)? {
        let key = format!("{PREFIX}{}", value.id);
        target
            .execute(
                "INSERT OR IGNORE INTO settings VALUES(?1,?2,datetime('now'))",
                params![
                    key,
                    serde_json::to_string(&value).map_err(|e| e.to_string())?
                ],
            )
            .map_err(db_error)?;
    }
    validate_all(target)
}
#[tauri::command]
pub fn load_project_notes(state: tauri::State<AppState>) -> DbResult<Vec<Note>> {
    state.with_db(|db| load(&db.conn))
}
#[tauri::command]
pub fn save_project_note(state: tauri::State<AppState>, value: Note) -> DbResult<Note> {
    state.with_db(|db| save(&db.conn, value))
}
#[tauri::command]
pub fn delete_project_note(
    state: tauri::State<AppState>,
    id: String,
    revision: i64,
) -> DbResult<()> {
    state.with_db(|db| {
        let key = format!("{PREFIX}{id}");
        let value = load(&db.conn)?
            .into_iter()
            .find(|v| v.id == id)
            .ok_or("This note no longer exists.")?;
        if value.state != "trash" || value.revision != revision {
            return Err(
                "Only the reviewed version of a note in Trash can be permanently deleted.".into(),
            );
        }
        db.conn
            .execute("DELETE FROM settings WHERE key=?1", [key])
            .map_err(db_error)?;
        Ok(())
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    fn note() -> Note {
        Note {
            id: uuid::Uuid::new_v4().to_string(),
            title: "Ideas".into(),
            body: "Keep locally".into(),
            items: vec![],
            labels: vec!["Work".into()],
            color: "rose".into(),
            pinned: true,
            state: "active".into(),
            position: 0,
            revision: 0,
            updated_at: 0,
        }
    }
    #[test]
    fn isolated_revision_checked_notes_survive_backups_and_canvas_history() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        let ra = crate::repository::Repository::open(&a.path().join("catalogue.sqlite3")).unwrap();
        let rb = crate::repository::Repository::open(&b.path().join("catalogue.sqlite3")).unwrap();
        let n = note();
        let mut saved = save(&ra.conn, n.clone()).unwrap();
        assert!(save(&ra.conn, n).is_err());
        saved.items.push(CheckItem {
            id: uuid::Uuid::new_v4().to_string(),
            text: "Check files".into(),
            checked: true,
        });
        let saved = save(&ra.conn, saved).unwrap();
        assert!(load(&rb.conn).unwrap().is_empty());
        merge(&ra.conn, &rb.conn).unwrap();
        assert_eq!(load(&rb.conn).unwrap(), vec![saved.clone()]);
        let mut changed = saved.clone();
        changed.body = "Independent".into();
        save(&rb.conn, changed).unwrap();
        merge(&ra.conn, &rb.conn).unwrap();
        assert_eq!(load(&ra.conn).unwrap()[0], saved);
        assert_eq!(load(&rb.conn).unwrap()[0].body, "Independent");
        let mut invalid = note();
        invalid.labels = vec!["Work".into(), "work".into()];
        assert!(validate(&invalid).is_err());
    }

    #[test]
    fn conflicting_draft_copy_keeps_the_newer_saved_note() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("test-data/notes-recovery/native-fixtures");
        std::fs::create_dir_all(&root).unwrap();
        let fixture = tempfile::tempdir_in(root).unwrap();
        let repo =
            crate::repository::Repository::open(&fixture.path().join("catalogue.sqlite3")).unwrap();
        let saved = save(&repo.conn, note()).unwrap();
        let mut newer = saved.clone();
        newer.body = "Newer saved version".into();
        let newer = save(&repo.conn, newer).unwrap();
        let mut recovered = saved.clone();
        recovered.body = "Recovered thought".into();
        assert!(save(&repo.conn, recovered.clone()).is_err());
        recovered.id = uuid::Uuid::new_v4().to_string();
        recovered.revision = 0;
        let copy = save(&repo.conn, recovered).unwrap();
        let values = load(&repo.conn).unwrap();
        assert_eq!(values.len(), 2);
        assert_eq!(values.iter().find(|n| n.id == saved.id).unwrap(), &newer);
        assert_eq!(
            values.iter().find(|n| n.id == copy.id).unwrap().body,
            "Recovered thought"
        );
        assert_eq!(copy.revision, 1);
    }
}
