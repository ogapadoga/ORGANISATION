//! Retain saved records from retired workspace tools when importing old archives.
use crate::repository::{db_error, DbResult};
use rusqlite::{params, Connection, Transaction};
use std::collections::HashMap;

pub(super) fn merge(
    source: &Connection,
    target: &Transaction<'_>,
    paths: &HashMap<String, String>,
) -> DbResult<()> {
    // Match the previous additive restore policy. An existing ID wins.
    let mut statements = source.prepare(
        "SELECT id,title,body,category,priority,status,archived,sort_order,revision,created_at,updated_at
         FROM feedback_notes ORDER BY sort_order,id"
    ).map_err(db_error)?;
    let mut rows = statements.query([]).map_err(db_error)?;
    let mut order: i64 = target
        .query_row(
            "SELECT COALESCE(MAX(sort_order)+1,0) FROM feedback_notes",
            [],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    let mut insert = target
        .prepare(
            "INSERT INTO feedback_notes VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)
         ON CONFLICT(id) DO NOTHING",
        )
        .map_err(db_error)?;
    while let Some(row) = rows.next().map_err(db_error)? {
        let mut fields = (0..11)
            .map(|i| row.get::<_, rusqlite::types::Value>(i))
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_error)?;
        fields[7] = order.into();
        insert
            .execute(rusqlite::params_from_iter(fields))
            .map_err(db_error)?;
        order += 1;
    }

    let mut statements = source
        .prepare("SELECT key,value_json FROM settings WHERE key GLOB 'director_board:*'")
        .map_err(db_error)?;
    let mut rows = statements.query([]).map_err(db_error)?;
    while let Some(row) = rows.next().map_err(db_error)? {
        let key: String = row.get(0).map_err(db_error)?;
        let raw: String = row.get(1).map_err(db_error)?;
        let value = crate::tools::remap_background(&raw, paths)?;
        target
            .execute(
                "INSERT INTO settings VALUES (?1,?2,datetime('now')) ON CONFLICT(key) DO NOTHING",
                params![key, value],
            )
            .map_err(db_error)?;
    }
    Ok(())
}
