//! Portable SQLite-copy transformations and referenced-media inventory.
//! Callers retain ownership/transaction sequencing for the live catalogue.
use super::{archive::valid_entry, io_error};
use crate::repository::{DbResult, Repository};
use rusqlite::{params, Connection};
use std::{collections::HashSet, path::Path};

fn portable_value(root: &Path, value: &str) -> Option<String> {
    let path = Path::new(value);
    let owned = root.join("thumbnails");
    if !path.starts_with(&owned) {
        return None;
    }
    let file = path.file_name()?.to_str()?;
    if matches!(file, "" | "." | "..") {
        return None;
    }
    Some(format!("thumbnails/{file}"))
}
fn media_columns(conn: &Connection) -> DbResult<Vec<(&'static str, &'static str, &'static str)>> {
    let mut columns = vec![
        ("portraits", "id", "thumbnail_path"),
        ("portrait_crops", "portrait_id", "source_path"),
        ("board_items", "id", "thumbnail_path"),
    ];
    let version: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(crate::repository::db_error)?;
    if version >= 7 {
        columns.extend([
            ("portrait_photos", "id", "source_path"),
            ("portrait_photos", "id", "thumbnail_path"),
        ]);
    }
    Ok(columns)
}
pub(super) fn normalize_database(path: &Path, root: &Path) -> DbResult<usize> {
    let mut conn =
        Connection::open(path).map_err(|e| io_error("Unable to prepare the catalogue copy", e))?;
    let tx = conn
        .transaction()
        .map_err(|e| io_error("Unable to prepare the catalogue copy", e))?;
    let mut missing = 0usize;
    for (table, id_col, path_col) in media_columns(&tx)? {
        let query = format!("SELECT {id_col},{path_col} FROM {table} WHERE {path_col} IS NOT NULL");
        let mut statement = tx
            .prepare(&query)
            .map_err(|e| io_error("Unable to inspect saved photos", e))?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| io_error("Unable to inspect saved photos", e))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| io_error("Unable to inspect saved photos", e))?;
        drop(statement);
        for (id, value) in rows {
            if let Some(portable) = portable_value(root, &value) {
                if !Path::new(&value).is_file() {
                    missing += 1;
                }
                tx.execute(
                    &format!("UPDATE {table} SET {path_col}=?2 WHERE {id_col}=?1"),
                    params![id, portable],
                )
                .map_err(|e| io_error("Unable to prepare portable photo references", e))?;
            } else {
                missing += 1;
            }
        }
    }
    crate::tools::map_recovery_paths(&tx, |value| portable_value(root, value))?;
    tx.commit()
        .map_err(|e| io_error("Unable to finish the portable catalogue copy", e))?;
    conn.execute_batch("PRAGMA journal_mode=DELETE; VACUUM;")
        .map_err(|e| io_error("Unable to finish the portable catalogue copy", e))?;
    Ok(missing)
}
pub(super) fn absolute_database(path: &Path, root: &Path) -> DbResult<()> {
    let mut conn =
        Connection::open(path).map_err(|e| io_error("Unable to open the restored catalogue", e))?;
    let integrity: String = conn
        .query_row("PRAGMA integrity_check", [], |r| r.get(0))
        .map_err(|e| io_error("Unable to validate the restored catalogue", e))?;
    if integrity != "ok" {
        return Err("The restored catalogue did not pass its database integrity check.".into());
    }
    let version: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(|e| io_error("Unable to inspect the restored catalogue", e))?;
    if version > crate::repository::SCHEMA_VERSION {
        return Err("This backup was created by a newer ORGANISATION version.".into());
    }
    let tx = conn
        .transaction()
        .map_err(|e| io_error("Unable to prepare the restored catalogue", e))?;
    for (table, id_col, path_col) in media_columns(&tx)? {
        let query = format!("SELECT {id_col},{path_col} FROM {table} WHERE {path_col} IS NOT NULL");
        let mut statement = tx
            .prepare(&query)
            .map_err(|e| io_error("Unable to inspect restored photo references", e))?;
        let rows = statement
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| io_error("Unable to inspect restored photo references", e))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| io_error("Unable to inspect restored photo references", e))?;
        drop(statement);
        for (id, value) in rows {
            let p = Path::new(&value);
            if p.components().count() == 2 && p.starts_with("thumbnails") {
                let file = p
                    .file_name()
                    .and_then(|v| v.to_str())
                    .ok_or("A restored photo name is invalid.")?;
                let absolute = root
                    .join("thumbnails")
                    .join(file)
                    .to_string_lossy()
                    .to_string();
                tx.execute(
                    &format!("UPDATE {table} SET {path_col}=?2 WHERE {id_col}=?1"),
                    params![id, absolute],
                )
                .map_err(|e| io_error("Unable to update restored photo references", e))?;
            }
        }
    }
    crate::tools::map_recovery_paths(&tx, |value| {
        let p = Path::new(value);
        if p.components().count() == 2 && p.starts_with("thumbnails") {
            Some(
                root.join("thumbnails")
                    .join(p.file_name()?)
                    .to_string_lossy()
                    .into_owned(),
            )
        } else {
            None
        }
    })?;
    tx.commit()
        .map_err(|e| io_error("Unable to finish restored photo references", e))?;
    conn.execute_batch("PRAGMA journal_mode=DELETE;")
        .map_err(|e| io_error("Unable to finalize the restored catalogue", e))?;
    Ok(())
}

/// Counts used by the portable archive manifest. Named fields keep schema and
/// linked-folder totals from being confused with the portrait/board/tag counts.
pub(super) struct BackupCounts {
    pub(super) portraits: i64,
    pub(super) boards: i64,
    pub(super) tags: i64,
    pub(super) linked_folders: i64,
    pub(super) schema_version: i64,
}
pub(super) fn database_counts(path: &Path) -> DbResult<BackupCounts> {
    let conn = Connection::open(path)
        .map_err(|error| io_error("Unable to inspect the catalogue copy", error))?;
    let count = |table: &str| {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get::<_, i64>(0)
        })
        .map_err(|error| io_error("Unable to count backup records", error))
    };
    Ok(BackupCounts {
        portraits: count("portraits")?,
        boards: count("board_items")?,
        tags: count("tags")?,
        linked_folders: conn.query_row(
            "SELECT COUNT(*) FROM portraits WHERE linked_folder_path IS NOT NULL AND trim(linked_folder_path)<>''",
            [], |row| row.get(0),
        ).map_err(|error| io_error("Unable to count linked folders", error))?,
        schema_version: conn.query_row("PRAGMA user_version", [], |row| row.get(0))
            .map_err(|error| io_error("Unable to read the catalogue version", error))?,
    })
}
pub(super) fn feedback_count(path: &Path) -> DbResult<i64> {
    let conn =
        Connection::open(path).map_err(|e| io_error("Unable to inspect feedback notes", e))?;
    let present: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='feedback_notes')",[],|r|r.get(0)).map_err(|e|io_error("Unable to inspect feedback notes",e))?;
    if !present {
        return Ok(0);
    }
    conn.query_row("SELECT COUNT(*) FROM feedback_notes", [], |r| r.get(0))
        .map_err(|e| io_error("Unable to count feedback notes", e))
}
pub(super) fn copy_database(repo: &Repository, destination: &Path) -> DbResult<()> {
    repo.conn
        .backup("main", destination, crate::repository::NO_PROGRESS)
        .map_err(|e| io_error("Unable to copy the catalogue for backup", e))
}

pub(super) fn referenced_media(database: &Path) -> DbResult<Vec<String>> {
    let conn = Connection::open(database)
        .map_err(|e| io_error("Unable to inspect portable photo references", e))?;
    let mut names = HashSet::new();
    for table in ["tags", "tag_theme_presets"] {
        let mut stmt=conn.prepare(&format!("SELECT json_extract(overrides_json,'$.backgroundImage') FROM {table} WHERE json_extract(overrides_json,'$.backgroundImage') IS NOT NULL")).map_err(crate::repository::db_error)?;
        for value in stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(crate::repository::db_error)?
        {
            let name = value.map_err(crate::repository::db_error)?;
            if crate::tags::valid_background_name(&name) {
                names.insert(name);
            }
        }
    }
    for value in crate::tools::recovery_paths(&conn)? {
        let path = Path::new(&value);
        if path.components().count() == 2 && path.starts_with("thumbnails") {
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                if valid_entry(&format!("media/{name}")) {
                    names.insert(name.to_string());
                }
            }
        }
    }
    for (table, _, path_column) in media_columns(&conn)? {
        let mut statement = conn
            .prepare(&format!(
                "SELECT {path_column} FROM {table} WHERE {path_column} IS NOT NULL"
            ))
            .map_err(|e| io_error("Unable to inspect portable photo references", e))?;
        let values = statement
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| io_error("Unable to inspect portable photo references", e))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| io_error("Unable to inspect portable photo references", e))?;
        for value in values {
            let path = Path::new(&value);
            if path.components().count() == 2 && path.starts_with("thumbnails") {
                let name = path
                    .file_name()
                    .and_then(|value| value.to_str())
                    .ok_or("A portable photo name is invalid.")?;
                if valid_entry(&format!("media/{name}")) {
                    names.insert(name.to_string());
                }
            }
        }
    }
    let mut names = names.into_iter().collect::<Vec<_>>();
    names.sort();
    Ok(names)
}
