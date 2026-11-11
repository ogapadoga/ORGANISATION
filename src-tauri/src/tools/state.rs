use crate::repository::{db_error, DbResult, Repository};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: String,
    pub label: String,
    pub applied: bool,
    pub created_at: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashEntry {
    pub id: String,
    pub display_name: String,
    pub section_id: String,
    pub thumbnail_path: Option<String>,
    pub deleted_at: String,
    pub expires_at: String,
}
#[derive(Serialize)]
pub struct Field {
    pub id: String,
    pub name: String,
    pub kind: String,
}
#[derive(Serialize)]
pub struct SavedView {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub value: Value,
}
#[derive(Serialize)]
pub struct WorkspaceSnapshot {
    pub history: Vec<HistoryEntry>,
    pub trash: Vec<TrashEntry>,
    pub fields: Vec<Field>,
    pub values: HashMap<String, HashMap<String, String>>,
    pub shortlist: Vec<String>,
    pub views: Vec<SavedView>,
}
pub fn snapshot(db: &Repository) -> DbResult<WorkspaceSnapshot> {
    let mut st = db
        .conn
        .prepare("SELECT id,label,applied,created_at FROM history_batches ORDER BY seq DESC")
        .map_err(db_error)?;
    let history = st
        .query_map([], |r| {
            Ok(HistoryEntry {
                id: r.get(0)?,
                label: r.get(1)?,
                applied: r.get(2)?,
                created_at: r.get(3)?,
            })
        })
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    let mut st=db.conn.prepare("SELECT id,display_name,section_id,thumbnail_path,deleted_at,expires_at FROM portrait_trash WHERE expires_at>datetime('now') ORDER BY deleted_at DESC,id").map_err(db_error)?;
    let trash = st
        .query_map([], |r| {
            Ok(TrashEntry {
                id: r.get(0)?,
                display_name: r.get(1)?,
                section_id: r.get(2)?,
                thumbnail_path: r.get(3)?,
                deleted_at: r.get(4)?,
                expires_at: r.get(5)?,
            })
        })
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    let mut st = db
        .conn
        .prepare("SELECT id,name,kind FROM custom_fields ORDER BY position,id")
        .map_err(db_error)?;
    let fields = st
        .query_map([], |r| {
            Ok(Field {
                id: r.get(0)?,
                name: r.get(1)?,
                kind: r.get(2)?,
            })
        })
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    let mut st = db
        .conn
        .prepare("SELECT portrait_id,field_id,value FROM portrait_fields")
        .map_err(db_error)?;
    let mut values: HashMap<String, HashMap<String, String>> = HashMap::new();
    for row in st
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })
        .map_err(db_error)?
    {
        let (p, k, v) = row.map_err(db_error)?;
        values.entry(p).or_default().insert(k, v);
    }
    let mut st = db
        .conn
        .prepare("SELECT portrait_id FROM portrait_shortlist ORDER BY position,portrait_id")
        .map_err(db_error)?;
    let shortlist = st
        .query_map([], |r| r.get(0))
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    let mut st = db
        .conn
        .prepare("SELECT id,name,kind,value_json FROM saved_views ORDER BY updated_at DESC,id")
        .map_err(db_error)?;
    let raw = st
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    let views = raw
        .into_iter()
        .map(|(id, name, kind, value)| {
            Ok(SavedView {
                id,
                name,
                kind,
                value: serde_json::from_str(&value).map_err(|_| "A saved view is invalid.")?,
            })
        })
        .collect::<DbResult<Vec<_>>>()?;
    Ok(WorkspaceSnapshot {
        history,
        trash,
        fields,
        values,
        shortlist,
        views,
    })
}
