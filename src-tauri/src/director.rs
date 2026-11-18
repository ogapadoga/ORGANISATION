//! Offline Director's Desk. Validated documents and bounded independent history.
use crate::{
    commands::AppState,
    repository::{db_error, DbResult},
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use tauri::Manager;
const PREFIX: &str = "director_board:";
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Node {
    pub id: String,
    pub kind: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub title: String,
    pub body: String,
    pub color: String,
    pub portrait_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note_id: Option<String>,
    #[serde(rename = "source_path")]
    pub source_path: Option<String>,
    pub group_id: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Edge {
    pub id: String,
    pub from: String,
    pub to: String,
    pub label: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Document {
    pub id: String,
    pub name: String,
    pub background: String,
    pub nodes: Vec<Node>,
    pub edges: Vec<Edge>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Stored {
    pub document: Document,
    pub revision: i64,
    pub undo: Vec<Document>,
    pub redo: Vec<Document>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    document: Document,
    revision: i64,
    can_undo: bool,
    can_redo: bool,
}
impl Stored {
    fn view(&self) -> View {
        View {
            document: self.document.clone(),
            revision: self.revision,
            can_undo: !self.undo.is_empty(),
            can_redo: !self.redo.is_empty(),
        }
    }
}
fn uuid(id: &str) -> bool {
    uuid::Uuid::parse_str(id).is_ok()
}
fn hex(value: &str) -> bool {
    value.len() == 7 && value.starts_with('#') && value[1..].chars().all(|c| c.is_ascii_hexdigit())
}
pub fn validate(doc: &Document) -> DbResult<()> {
    if !uuid(&doc.id)
        || doc.name.trim().is_empty()
        || doc.name.chars().count() > 100
        || !hex(&doc.background)
        || doc.nodes.len() > 200
        || doc.edges.len() > 400
    {
        return Err(
            "Use a board name of 1–100 characters, up to 200 items and 400 connections.".into(),
        );
    }
    let mut ids = HashSet::new();
    for node in &doc.nodes {
        if !uuid(&node.id)
            || !ids.insert(&node.id)
            || !["portrait", "image", "note", "swatch", "group"].contains(&node.kind.as_str())
            || ![node.x, node.y, node.w, node.h]
                .iter()
                .all(|v| v.is_finite())
            || node.x.abs() > 20000.
            || node.y.abs() > 20000.
            || !(40. ..=2400.).contains(&node.w)
            || !(40. ..=2400.).contains(&node.h)
            || node.title.chars().count() > 200
            || node.body.chars().count() > 4000
            || !hex(&node.color)
            || node.portrait_id.as_ref().is_some_and(|id| !uuid(id))
            || (node.kind == "portrait") != node.portrait_id.is_some()
            || node.note_id.as_ref().is_some_and(|id| {
                !uuid(id) || node.kind != "note" || !node.title.is_empty() || !node.body.is_empty()
            })
            || (node.kind == "image") != node.source_path.is_some()
        {
            return Err("A board item has invalid geometry, content or reference.".into());
        }
        if let Some(path) = &node.source_path {
            let file = std::path::Path::new(path)
                .file_name()
                .and_then(|v| v.to_str())
                .ok_or("Invalid board image.")?;
            if !crate::tags::valid_background_name(file) {
                return Err("Invalid board image filename.".into());
            }
        }
    }
    for node in &doc.nodes {
        if let Some(group) = &node.group_id {
            if node.kind == "group"
                || !doc
                    .nodes
                    .iter()
                    .any(|n| n.id == *group && n.kind == "group")
            {
                return Err("A board item has an invalid group.".into());
            }
        }
    }
    let mut edges = HashSet::new();
    if doc.edges.iter().any(|edge| {
        !uuid(&edge.id)
            || !edges.insert(&edge.id)
            || edge.from == edge.to
            || !ids.contains(&edge.from)
            || !ids.contains(&edge.to)
            || edge.label.chars().count() > 120
    }) {
        return Err("A connection has invalid endpoints or label.".into());
    }
    Ok(())
}
fn validate_stored(value: &Stored) -> DbResult<()> {
    if value.revision < 1 || value.undo.len() > 20 || value.redo.len() > 20 {
        return Err("Invalid Director's Desk history.".into());
    }
    validate(&value.document)?;
    for doc in value.undo.iter().chain(&value.redo) {
        validate(doc)?;
        if doc.id != value.document.id {
            return Err("Invalid board history ID.".into());
        }
    }
    Ok(())
}
pub fn load(conn: &Connection) -> DbResult<Vec<Stored>> {
    let mut st = conn
        .prepare(
            "SELECT key,value_json FROM settings WHERE key LIKE 'director_board:%' ORDER BY key",
        )
        .map_err(db_error)?;
    let rows = st
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(db_error)?;
    let mut result = Vec::new();
    let mut total = 0;
    for row in rows {
        let (key, raw) = row.map_err(db_error)?;
        total += raw.len();
        if raw.len() > 16 * 1024 * 1024 || total > 64 * 1024 * 1024 || result.len() >= 32 {
            return Err("Director's Desk storage limit reached (32 boards / 64 MB).".into());
        }
        let value: Stored =
            serde_json::from_str(&raw).map_err(|_| "A Director's Desk board needs recovery.")?;
        validate_stored(&value)?;
        if key != format!("{PREFIX}{}", value.document.id) {
            return Err("Invalid board key.".into());
        }
        result.push(value);
    }
    Ok(result)
}
fn write(conn: &Connection, value: &Stored) -> DbResult<()> {
    validate_stored(value)?;
    let raw = serde_json::to_string(value).map_err(|e| e.to_string())?;
    let key = format!("{PREFIX}{}", value.document.id);
    let other:i64=conn.query_row("SELECT COALESCE(SUM(length(CAST(value_json AS BLOB))),0) FROM settings WHERE key LIKE 'director_board:%' AND key<>?1",[&key],|r|r.get(0)).map_err(db_error)?;
    if raw.len() > 16 * 1024 * 1024 || other as usize + raw.len() > 64 * 1024 * 1024 {
        return Err("Board history exceeds the 16 MB board / 64 MB workspace limit.".into());
    }
    conn.execute("INSERT INTO settings VALUES(?1,?2,datetime('now')) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at",params![key,raw]).map_err(db_error)?;
    Ok(())
}
pub fn save(
    conn: &Connection,
    document: Document,
    revision: i64,
    root: &std::path::Path,
) -> DbResult<View> {
    validate(&document)?;
    let tx = conn.unchecked_transaction().map_err(db_error)?;
    let all = load(&tx)?;
    let previous = all.iter().find(|v| v.document.id == document.id);
    for node in &document.nodes {
        if let Some(path) = &node.source_path {
            let retained = previous.is_some_and(|old| {
                old.document
                    .nodes
                    .iter()
                    .any(|item| item.source_path.as_ref() == Some(path))
            });
            if !retained && crate::thumbnails::safe_owned_path(root, path).is_none() {
                return Err("Choose an app-managed reference image.".into());
            }
        }
    }
    if previous.map_or(0, |v| v.revision) != revision {
        return Err(
            "This board changed elsewhere. Reopen it before editing; no changes were applied."
                .into(),
        );
    }
    if previous.is_none() && all.len() >= 32 {
        return Err("Keep at most 32 boards.".into());
    }
    let mut value = previous.cloned().unwrap_or(Stored {
        document: document.clone(),
        revision: 0,
        undo: Vec::new(),
        redo: Vec::new(),
    });
    if value.revision > 0 && value.document != document {
        value.undo.push(value.document.clone());
        if value.undo.len() > 20 {
            value.undo.remove(0);
        }
        value.redo.clear();
    }
    value.document = document;
    value.revision = value
        .revision
        .checked_add(1)
        .ok_or("Board revision limit reached.")?;
    write(&tx, &value)?;
    tx.commit().map_err(db_error)?;
    Ok(value.view())
}
#[tauri::command]
pub fn director_load(state: tauri::State<AppState>) -> DbResult<Vec<View>> {
    state.with_db(|db| Ok(load(&db.conn)?.iter().map(Stored::view).collect()))
}
#[tauri::command]
pub fn director_save(
    state: tauri::State<AppState>,
    document: Document,
    revision: i64,
) -> DbResult<View> {
    state.with_db(|db| save(&db.conn, document, revision, &state.root))
}
#[tauri::command]
pub fn director_history(
    state: tauri::State<AppState>,
    id: String,
    revision: i64,
    redo: bool,
) -> DbResult<View> {
    state.with_db(|db| travel(&db.conn, &id, revision, redo))
}
fn travel(conn: &Connection, id: &str, revision: i64, redo: bool) -> DbResult<View> {
    let tx = conn.unchecked_transaction().map_err(db_error)?;
    let mut value = load(&tx)?
        .into_iter()
        .find(|v| v.document.id == id)
        .ok_or("Board no longer exists.")?;
    if value.revision != revision {
        return Err("Board changed elsewhere. Reopen it before changing history.".into());
    }
    let stack = if redo {
        &mut value.redo
    } else {
        &mut value.undo
    };
    let document = stack.pop().ok_or("No history available.")?;
    let other = if redo {
        &mut value.undo
    } else {
        &mut value.redo
    };
    other.push(value.document.clone());
    value.document = document;
    value.revision = value
        .revision
        .checked_add(1)
        .ok_or("Board revision limit reached.")?;
    write(&tx, &value)?;
    tx.commit().map_err(db_error)?;
    Ok(value.view())
}
#[tauri::command]
pub fn director_delete(state: tauri::State<AppState>, id: String, revision: i64) -> DbResult<()> {
    state.with_db(|db| {
        let value = load(&db.conn)?
            .into_iter()
            .find(|v| v.document.id == id)
            .ok_or("Board no longer exists.")?;
        if value.revision != revision {
            return Err("The board changed; review it again before deleting.".into());
        }
        crate::backups::create_safety_backup(db, &state.root).map(|_| ())?;
        let removed = db.conn
            .execute(
                "DELETE FROM settings WHERE key=?1 AND json_extract(value_json,'$.revision')=?2",
                params![format!("{PREFIX}{id}"),revision],
            )
            .map_err(db_error)?;
        if removed != 1 {return Err("The board changed while its safety backup was created. Review it again before deleting.".into());}
        Ok(())
    })
}
#[tauri::command]
pub async fn director_image(app: tauri::AppHandle, path: String) -> DbResult<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        let state = app.state::<AppState>();
        let owned = crate::thumbnails::import_background(&state.root, std::path::Path::new(&path))?;
        Ok(owned.to_string_lossy().into_owned())
    })
    .await
    .map_err(|_| "Reference-image import was interrupted.".to_string())?
}
pub fn merge(
    source: &Connection,
    target: &Connection,
    paths: &HashMap<String, String>,
) -> DbResult<()> {
    for value in load(source)? {
        let key = format!("{PREFIX}{}", value.document.id);
        let exists = target
            .query_row("SELECT 1 FROM settings WHERE key=?1", [&key], |_| Ok(()))
            .optional()
            .map_err(db_error)?
            .is_some();
        if !exists {
            let raw = crate::tools::remap_background(
                &serde_json::to_string(&value).map_err(|e| e.to_string())?,
                paths,
            )?;
            target
                .execute(
                    "INSERT INTO settings VALUES(?1,?2,datetime('now'))",
                    params![key, raw],
                )
                .map_err(db_error)?;
        }
    }
    load(target)?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    fn doc() -> Document {
        Document {
            id: uuid::Uuid::new_v4().to_string(),
            name: "Midnight Ω".into(),
            background: "#F5F1EB".into(),
            nodes: Vec::new(),
            edges: Vec::new(),
        }
    }
    fn node() -> Node {
        Node {
            id: uuid::Uuid::new_v4().to_string(),
            kind: "note".into(),
            x: 10.,
            y: 20.,
            w: 240.,
            h: 200.,
            title: "Idea".into(),
            body: "Preserve".into(),
            color: "#FAE0EE".into(),
            portrait_id: None,
            note_id: None,
            source_path: None,
            group_id: None,
        }
    }
    #[test]
    fn independent_revision_checked_history_and_restart() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("catalogue.sqlite3");
        let repo = crate::repository::Repository::open(&path).unwrap();
        let original = doc();
        let first = save(&repo.conn, original.clone(), 0, root.path()).unwrap();
        let mut changed = original.clone();
        changed.nodes.push(node());
        assert!(save(&repo.conn, changed.clone(), 0, root.path()).is_err());
        let second = save(&repo.conn, changed.clone(), first.revision, root.path()).unwrap();
        let undone = travel(&repo.conn, &original.id, second.revision, false).unwrap();
        assert_eq!(undone.document, original);
        let redone = travel(&repo.conn, &original.id, undone.revision, true).unwrap();
        assert_eq!(redone.document, changed);
        drop(repo);
        let reopened = crate::repository::Repository::open(&path).unwrap();
        assert_eq!(load(&reopened.conn).unwrap()[0].document, changed);
        assert!(travel(&reopened.conn, &original.id, 1, false).is_err());
    }
    #[test]
    fn geometry_groups_connections_and_owned_media_validation() {
        let root = tempfile::tempdir().unwrap();
        let repo = crate::repository::Repository::open(&root.path().join("db.sqlite3")).unwrap();
        let mut board = doc();
        let mut a = node();
        a.x = f64::NAN;
        board.nodes.push(a);
        assert!(validate(&board).is_err());
        board.nodes[0].x = 0.;
        board.nodes[0].group_id = Some(uuid::Uuid::new_v4().to_string());
        assert!(validate(&board).is_err());
        board.nodes[0].group_id = None;
        board.edges.push(Edge {
            id: uuid::Uuid::new_v4().to_string(),
            from: board.nodes[0].id.clone(),
            to: uuid::Uuid::new_v4().to_string(),
            label: "".into(),
        });
        assert!(validate(&board).is_err());
        board.edges.clear();
        board.nodes[0].kind = "image".into();
        board.nodes[0].source_path = Some(format!("C:\\external\\{}.jpg", uuid::Uuid::new_v4()));
        assert!(save(&repo.conn, board, 0, root.path()).is_err());
        assert!(load(&repo.conn).unwrap().is_empty());
    }
}
