use crate::{
    history::StoredRow,
    repository::{db_error, DbResult},
};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
fn map_paths(
    value: &mut Value,
    transform: &mut impl FnMut(&str) -> Option<String>,
) -> DbResult<()> {
    match value {
        Value::Array(items) => {
            for item in items {
                map_paths(item, transform)?;
            }
        }
        Value::Object(items) => {
            for (key, item) in items {
                if ["thumbnail_path", "source_path"].contains(&key.as_str()) {
                    if let Some(path) = item.as_str().and_then(&mut *transform) {
                        *item = path.into();
                    }
                } else if key == "backgroundImage" {
                    if let Some(name) = item
                        .as_str()
                        .filter(|s| crate::tags::valid_background_name(s))
                    {
                        if let Some(mapped) = transform(&format!("thumbnails/{name}")) {
                            if let Some(file) = std::path::Path::new(&mapped)
                                .file_name()
                                .and_then(|n| n.to_str())
                            {
                                *item = file.into();
                            }
                        }
                    }
                } else if ["payload_json", "overrides_json"].contains(&key.as_str()) {
                    if let Some(raw) = item.as_str() {
                        let mut nested = serde_json::from_str::<Value>(raw)
                            .map_err(|_| "Invalid nested recovery record.")?;
                        map_paths(&mut nested, transform)?;
                        *item = nested.to_string().into();
                    }
                } else {
                    map_paths(item, transform)?;
                }
            }
        }
        _ => {}
    }
    Ok(())
}

pub fn remap_background(raw: &str, paths: &HashMap<String, String>) -> DbResult<String> {
    let mut value: Value =
        serde_json::from_str(raw).map_err(|_| "Invalid backup theme settings.")?;
    map_paths(&mut value, &mut |path| paths.get(path).cloned())?;
    Ok(value.to_string())
}

pub fn merge_workspace(
    source: &Connection,
    destination: &Connection,
    added: &HashSet<String>,
    paths: &HashMap<String, String>,
    tags: &HashMap<String, String>,
    sections: &HashMap<String, String>,
) -> DbResult<HashMap<String, String>> {
    let mut field_map = HashMap::new();
    let mut st = source
        .prepare("SELECT id,name,kind,position FROM custom_fields ORDER BY position")
        .map_err(db_error)?;
    let fields = st
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, i64>(3)?,
            ))
        })
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    for (id, name, kind, position) in fields {
        let existing: Option<(String, String)> = destination
            .query_row(
                "SELECT id,kind FROM custom_fields WHERE id=?1 OR name=?2 COLLATE NOCASE LIMIT 1",
                params![id, name],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(db_error)?;
        let target = if let Some((target, old_kind)) = existing {
            if old_kind != kind {
                return Err("A backup custom field has a conflicting type. Rename the current field before merging, or use Replace.".into());
            }
            target
        } else {
            destination
                .execute(
                    "INSERT INTO custom_fields VALUES(?1,?2,?3,?4)",
                    params![id, name, kind, position],
                )
                .map_err(db_error)?;
            id.clone()
        };
        field_map.insert(id, target);
    }
    let mut st = source
        .prepare("SELECT portrait_id,field_id,value FROM portrait_fields")
        .map_err(db_error)?;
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
        let (p, f, v) = row.map_err(db_error)?;
        if added.contains(&p) {
            destination
                .execute(
                    "INSERT OR IGNORE INTO portrait_fields VALUES(?1,?2,?3)",
                    params![p, field_map.get(&f).unwrap_or(&f), v],
                )
                .map_err(db_error)?;
        }
    }
    let mut st = source
        .prepare("SELECT portrait_id FROM portrait_shortlist ORDER BY position")
        .map_err(db_error)?;
    for row in st
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(db_error)?
    {
        let id = row.map_err(db_error)?;
        if added.contains(&id) {
            destination.execute("INSERT OR IGNORE INTO portrait_shortlist SELECT ?1,COALESCE(MAX(position),-1)+1 FROM portrait_shortlist",[id]).map_err(db_error)?;
        }
    }
    let mut st = source
        .prepare("SELECT id,name,kind,value_json,updated_at FROM saved_views")
        .map_err(db_error)?;
    for row in st
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
            ))
        })
        .map_err(db_error)?
    {
        let (id, name, kind, raw, updated) = row.map_err(db_error)?;
        let mut value: Value =
            serde_json::from_str(&raw).map_err(|_| "Invalid saved backup view.")?;
        if let Some(old) = value["tagId"].as_str().and_then(|id| tags.get(id)).cloned() {
            value["tagId"] = old.into();
        }
        if let Some(old) = value["focus"]
            .as_str()
            .and_then(|id| sections.get(id))
            .cloned()
        {
            value["focus"] = old.into();
        }
        destination
            .execute(
                "INSERT OR IGNORE INTO saved_views VALUES(?1,?2,?3,?4,?5)",
                params![id, name, kind, value.to_string(), updated],
            )
            .map_err(db_error)?;
    }
    let mut st=source.prepare("SELECT id,display_name,section_id,thumbnail_path,payload_json,deleted_at,expires_at FROM portrait_trash").map_err(db_error)?;
    for row in st
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
            ))
        })
        .map_err(db_error)?
    {
        let (id, name, section, photo, raw, deleted, expires) = row.map_err(db_error)?;
        if destination
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM portraits WHERE id=?1)",
                [&id],
                |r| r.get::<_, bool>(0),
            )
            .map_err(db_error)?
        {
            continue;
        }
        let mut payload: Vec<StoredRow> =
            serde_json::from_str(&raw).map_err(|_| "Invalid backup recovery record.")?;
        for row in &mut payload {
            map_paths(&mut row.value, &mut |path| paths.get(path).cloned())?;
            for (key, map) in [
                ("field_id", &field_map),
                ("tag_id", tags),
                ("section_id", sections),
            ] {
                if let Some(new) = row.value[key].as_str().and_then(|id| map.get(id)).cloned() {
                    row.value[key] = new.into();
                }
            }
            let definitions = match row.table.as_str() {
                "tags" => Some(tags),
                "custom_fields" => Some(&field_map),
                _ => None,
            };
            if let Some(new) = definitions
                .and_then(|m| row.value["id"].as_str().and_then(|id| m.get(id)))
                .cloned()
            {
                row.value["id"] = new.into();
            }
        }
        let photo = photo.map(|p| paths.get(&p).cloned().unwrap_or(p));
        destination
            .execute(
                "INSERT OR IGNORE INTO portrait_trash VALUES(?1,?2,?3,?4,?5,?6,?7)",
                params![
                    id,
                    name,
                    sections.get(&section).unwrap_or(&section),
                    photo,
                    serde_json::to_string(&payload)
                        .map_err(|_| "Unable to merge recovery record.")?,
                    deleted,
                    expires
                ],
            )
            .map_err(db_error)?;
    }
    Ok(field_map)
}
pub fn map_recovery_paths(
    conn: &Connection,
    mut transform: impl FnMut(&str) -> Option<String>,
) -> DbResult<()> {
    let version: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(db_error)?;
    if version < 6 {
        return Ok(());
    }
    // Keep media reachable from retired workspace records in old catalogues.
    let legacy_workspace_rows = {
        let mut st = conn
            .prepare("SELECT key,value_json FROM settings WHERE key GLOB 'director_board:*'")
            .map_err(db_error)?;
        let rows = st
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(db_error)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_error)?
    };
    for (key, raw) in legacy_workspace_rows {
        let mut value: Value = serde_json::from_str(&raw)
            .map_err(|_| "Invalid media reference in legacy workspace data.")?;
        map_paths(&mut value, &mut transform)?;
        conn.execute(
            "UPDATE settings SET value_json=?2 WHERE key=?1",
            params![key, value.to_string()],
        )
        .map_err(db_error)?;
    }
    if version >= 7 {
        let cache = {
            let mut st = conn
                .prepare("SELECT portrait_id,thumbnail_path FROM image_colours")
                .map_err(db_error)?;
            let rows = st
                .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
                .map_err(db_error)?;
            rows.collect::<Result<Vec<_>, _>>().map_err(db_error)?
        };
        for (id, path) in cache {
            if let Some(mapped) = transform(&path) {
                conn.execute(
                    "UPDATE image_colours SET thumbnail_path=?2 WHERE portrait_id=?1",
                    params![id, mapped],
                )
                .map_err(db_error)?;
            }
        }
    }
    for (table, column) in [
        ("portrait_trash", "payload_json"),
        ("history_rows", "old_json"),
        ("history_rows", "new_json"),
    ] {
        let raw = {
            let mut st = conn
                .prepare(&format!(
                    "SELECT rowid,{column} FROM {table} WHERE {column} IS NOT NULL"
                ))
                .map_err(db_error)?;
            let rows = st
                .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))
                .map_err(db_error)?;
            rows.collect::<Result<Vec<_>, _>>().map_err(db_error)?
        };
        for (rowid, json) in raw {
            let mut v: Value =
                serde_json::from_str(&json).map_err(|_| "Invalid recovery photo reference.")?;
            map_paths(&mut v, &mut transform)?;
            conn.execute(
                &format!("UPDATE {table} SET {column}=?2 WHERE rowid=?1"),
                params![rowid, v.to_string()],
            )
            .map_err(db_error)?;
        }
    }
    let raw = {
        let mut st = conn
            .prepare(
                "SELECT id,thumbnail_path FROM portrait_trash WHERE thumbnail_path IS NOT NULL",
            )
            .map_err(db_error)?;
        let rows = st
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(db_error)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_error)?
    };
    for (id, path) in raw {
        if let Some(mapped) = transform(&path) {
            conn.execute(
                "UPDATE portrait_trash SET thumbnail_path=?2 WHERE id=?1",
                params![id, mapped],
            )
            .map_err(db_error)?;
        }
    }
    Ok(())
}
pub fn recovery_paths(conn: &Connection) -> DbResult<Vec<String>> {
    fn collect(value: &Value, paths: &mut HashSet<String>) -> DbResult<()> {
        match value {
            Value::Array(items) => {
                for item in items {
                    collect(item, paths)?;
                }
            }
            Value::Object(items) => {
                for (key, item) in items {
                    if ["thumbnail_path", "source_path"].contains(&key.as_str()) {
                        if let Some(s) = item.as_str() {
                            paths.insert(s.into());
                        }
                    } else if key == "backgroundImage" {
                        if let Some(name) = item
                            .as_str()
                            .filter(|s| crate::tags::valid_background_name(s))
                        {
                            paths.insert(format!("thumbnails/{name}"));
                        }
                    } else if ["payload_json", "overrides_json"].contains(&key.as_str()) {
                        if let Some(raw) = item.as_str() {
                            let nested = serde_json::from_str::<Value>(raw)
                                .map_err(|_| "Invalid nested recovery record.")?;
                            collect(&nested, paths)?;
                        }
                    } else {
                        collect(item, paths)?;
                    }
                }
            }
            _ => {}
        }
        Ok(())
    }
    let mut paths = HashSet::new();
    let mut legacy_workspace = conn
        .prepare("SELECT value_json FROM settings WHERE key GLOB 'director_board:*'")
        .map_err(db_error)?;
    for raw in legacy_workspace
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(db_error)?
    {
        collect(
            &serde_json::from_str(&raw.map_err(db_error)?)
                .map_err(|_| "Invalid media reference in legacy workspace data.")?,
            &mut paths,
        )?;
    }
    let version: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(db_error)?;
    if version < 6 {
        return Ok(Vec::new());
    }
    for (table, column) in [
        ("portrait_trash", "payload_json"),
        ("history_rows", "old_json"),
        ("history_rows", "new_json"),
    ] {
        let mut st = conn
            .prepare(&format!(
                "SELECT {column} FROM {table} WHERE {column} IS NOT NULL"
            ))
            .map_err(db_error)?;
        for raw in st
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(db_error)?
        {
            collect(
                &serde_json::from_str(&raw.map_err(db_error)?)
                    .map_err(|_| "Invalid recovery record.")?,
                &mut paths,
            )?;
        }
    }
    Ok(paths.into_iter().collect())
}
