use crate::repository::{db_error, DbResult, Repository};
use rusqlite::{params, params_from_iter, types::Value as SqlValue, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

const TABLES: &[&str] = &[
    "catalogue_pages",
    "sections",
    "portraits",
    "portrait_crops",
    "tags",
    "portrait_tags",
    "collection_folders",
    "collection_folder_members",
    "portrait_trash",
    "custom_fields",
    "portrait_fields",
    "portrait_shortlist",
    "saved_views",
    "board_items",
    "tag_theme_presets",
    "projects",
    "portrait_photos",
    "portrait_links",
    "portrait_reviews",
    "project_people",
    "project_rounds",
    "project_board_items",
    "smart_rooms",
    "intake_batches",
    "intake_entries",
    "theme_pages",
    "theme_page_tags",
];
#[cfg(test)]
#[path = "history_tests.rs"]
mod tests;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct StoredRow {
    pub table: String,
    pub value: Value,
}

fn columns(conn: &Connection, table: &str) -> DbResult<Vec<(String, bool)>> {
    if !TABLES.contains(&table) {
        return Err("Unknown recovery table.".into());
    }
    let mut stmt = conn
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(db_error)?;
    let rows = stmt
        .query_map([], |r| {
            Ok((r.get::<_, String>(1)?, r.get::<_, i64>(5)? > 0))
        })
        .map_err(db_error)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(db_error)
}

pub fn rows(conn: &Connection, table: &str, key: &str, value: &str) -> DbResult<Vec<StoredRow>> {
    let cols = columns(conn, table)?;
    if !cols.iter().any(|(name, _)| name == key) {
        return Err("Unknown recovery key.".into());
    }
    let json = cols
        .iter()
        .map(|(c, _)| format!("'{c}',{c}"))
        .collect::<Vec<_>>()
        .join(",");
    let mut stmt = conn
        .prepare(&format!(
            "SELECT json_object({json}) FROM {table} WHERE {key}=?1"
        ))
        .map_err(db_error)?;
    let raw = stmt
        .query_map([value], |r| r.get::<_, String>(0))
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    raw.into_iter()
        .map(|s| {
            Ok(StoredRow {
                table: table.into(),
                value: serde_json::from_str(&s).map_err(|_| "Invalid recovery record.")?,
            })
        })
        .collect()
}

pub fn install(conn: &Connection) -> DbResult<()> {
    conn.execute_batch("CREATE TEMP TABLE history_context (batch TEXT, label TEXT, recording INTEGER); INSERT INTO history_context VALUES(NULL,'Catalogue edit',1);").map_err(db_error)?;
    for table in TABLES {
        let cols = columns(conn, table)?;
        let json = |prefix: &str| {
            cols.iter()
                .map(|(c, _)| format!("'{c}',{prefix}.{c}"))
                .collect::<Vec<_>>()
                .join(",")
        };
        for (action, old, new) in [
            (
                "INSERT",
                "NULL".into(),
                format!("json_object({})", json("NEW")),
            ),
            (
                "DELETE",
                format!("json_object({})", json("OLD")),
                "NULL".into(),
            ),
            (
                "UPDATE",
                format!("json_object({})", json("OLD")),
                format!("json_object({})", json("NEW")),
            ),
        ] {
            let changed = if action == "UPDATE" {
                format!(
                    " AND ({})",
                    cols.iter()
                        .filter(
                            |(c, _)| !["updated_at", "last_folder_status", "last_opened_at"]
                                .contains(&c.as_str())
                        )
                        .map(|(c, _)| format!("OLD.{c} IS NOT NEW.{c}"))
                        .collect::<Vec<_>>()
                        .join(" OR ")
                )
            } else {
                String::new()
            };
            conn.execute_batch(&format!("CREATE TEMP TRIGGER history_{table}_{action} AFTER {action} ON main.{table}
                WHEN (SELECT batch FROM history_context) IS NOT NULL AND (SELECT recording FROM history_context)=1 {changed}
                BEGIN
                  INSERT INTO history_batches(id,label) SELECT batch,label FROM history_context WHERE NOT EXISTS(SELECT 1 FROM history_batches WHERE id=history_context.batch);
                  DELETE FROM history_batches WHERE applied=0 AND id!=(SELECT batch FROM history_context);
                  INSERT INTO history_rows(batch_id,table_name,old_json,new_json) SELECT batch,'{table}',{old},{new} FROM history_context;
                END;")).map_err(db_error)?;
        }
    }
    Ok(())
}

pub fn scope<T>(
    db: &mut Repository,
    label: &str,
    work: impl FnOnce(&mut Repository) -> DbResult<T>,
) -> DbResult<T> {
    let id = uuid::Uuid::new_v4().to_string();
    db.conn
        .execute(
            "UPDATE history_context SET batch=?1,label=?2",
            params![id, label],
        )
        .map_err(db_error)?;
    let result = work(db);
    db.conn
        .execute("UPDATE history_context SET batch=NULL", [])
        .map_err(db_error)?;
    let changed: bool = db
        .conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM history_batches WHERE id=?1)",
            [&id],
            |r| r.get(0),
        )
        .map_err(db_error)?;
    if changed {
        db.conn
            .execute(
                "DELETE FROM history_batches WHERE applied=0 AND id!=?1",
                [&id],
            )
            .map_err(db_error)?;
        db.conn.execute("DELETE FROM history_batches WHERE seq NOT IN (SELECT seq FROM history_batches ORDER BY seq DESC LIMIT 100)", []).map_err(db_error)?;
    }
    result
}

fn sql_value(value: &Value) -> DbResult<SqlValue> {
    Ok(match value {
        Value::Null => SqlValue::Null,
        Value::String(s) => SqlValue::Text(s.clone()),
        Value::Number(n) if n.is_i64() => {
            SqlValue::Integer(n.as_i64().ok_or("Invalid history number.")?)
        }
        Value::Number(n) => SqlValue::Real(n.as_f64().ok_or("Invalid history number.")?),
        _ => return Err("Invalid recovery value.".into()),
    })
}

pub fn apply(
    conn: &Connection,
    table: &str,
    desired: Option<&Value>,
    other: Option<&Value>,
) -> DbResult<()> {
    let cols = columns(conn, table)?;
    let value = desired
        .or(other)
        .and_then(Value::as_object)
        .ok_or("Invalid recovery row.")?;
    if value.len() != cols.len() || cols.iter().any(|(c, _)| !value.contains_key(c)) {
        return Err("Recovery schema does not match this catalogue.".into());
    }
    if desired.is_none() {
        let keys = cols.iter().filter(|(_, pk)| *pk).collect::<Vec<_>>();
        let where_sql = keys
            .iter()
            .map(|(c, _)| format!("{c} IS ?"))
            .collect::<Vec<_>>()
            .join(" AND ");
        let values = keys
            .iter()
            .map(|(c, _)| sql_value(&value[c]))
            .collect::<DbResult<Vec<_>>>()?;
        conn.execute(
            &format!("DELETE FROM {table} WHERE {where_sql}"),
            params_from_iter(values),
        )
        .map_err(db_error)?;
    } else {
        let names = cols
            .iter()
            .map(|(c, _)| c.as_str())
            .collect::<Vec<_>>()
            .join(",");
        let keys = cols
            .iter()
            .filter(|(_, pk)| *pk)
            .map(|(c, _)| c.as_str())
            .collect::<Vec<_>>()
            .join(",");
        let update = cols
            .iter()
            .filter(|(_, pk)| !pk)
            .map(|(c, _)| format!("{c}=excluded.{c}"))
            .collect::<Vec<_>>()
            .join(",");
        let placeholders = vec!["?"; cols.len()].join(",");
        let values = cols
            .iter()
            .map(|(c, _)| sql_value(&value[c]))
            .collect::<DbResult<Vec<_>>>()?;
        let conflict = if update.is_empty() {
            "DO NOTHING".to_owned()
        } else {
            format!("DO UPDATE SET {update}")
        };
        conn.execute(&format!("INSERT INTO {table}({names}) VALUES({placeholders}) ON CONFLICT({keys}) {conflict}"), params_from_iter(values)).map_err(db_error)?;
    }
    Ok(())
}

pub fn travel(db: &mut Repository, redo: bool) -> DbResult<String> {
    let tx = db
        .conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(db_error)?;
    let sql = if redo {
        "SELECT id,label FROM history_batches WHERE applied=0 ORDER BY seq LIMIT 1"
    } else {
        "SELECT id,label FROM history_batches WHERE applied=1 ORDER BY seq DESC LIMIT 1"
    };
    let batch: Option<(String, String)> = tx
        .query_row(sql, [], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .map_err(db_error)?;
    let (id, label) = batch.ok_or(if redo {
        "Nothing to redo."
    } else {
        "Nothing to undo."
    })?;
    let records = {
        let mut stmt = tx.prepare(&format!("SELECT table_name,old_json,new_json FROM history_rows WHERE batch_id=?1 ORDER BY seq {}", if redo { "ASC" } else { "DESC" })).map_err(db_error)?;
        let rows = stmt
            .query_map([&id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, Option<String>>(2)?,
                ))
            })
            .map_err(db_error)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_error)?
    };
    tx.execute_batch("UPDATE history_context SET recording=0; PRAGMA defer_foreign_keys=ON;")
        .map_err(db_error)?;
    for (table, old, new) in records {
        let parse = |s: Option<String>| {
            s.map(|s| {
                serde_json::from_str::<Value>(&s).map_err(|_| "Invalid undo record.".to_string())
            })
            .transpose()
        };
        let old = parse(old)?;
        let new = parse(new)?;
        apply(
            &tx,
            &table,
            if redo { new.as_ref() } else { old.as_ref() },
            if redo { old.as_ref() } else { new.as_ref() },
        )?;
    }
    tx.execute(
        "UPDATE history_batches SET applied=?2 WHERE id=?1",
        params![id, redo],
    )
    .map_err(db_error)?;
    tx.execute("UPDATE history_context SET recording=1", [])
        .map_err(db_error)?;
    tx.commit().map_err(db_error)?;
    Ok(label)
}
