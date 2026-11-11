use super::validate_ids;
use crate::repository::{db_error, renumber, DbResult, Repository};
use rusqlite::{params, Connection};
use serde::Deserialize;
use std::collections::HashMap;
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BulkEdit {
    pub ids: Vec<String>,
    pub section_id: Option<String>,
    pub tag_ids: Option<Vec<String>>,
    pub tag_mode: Option<String>,
    pub name_prefix: Option<String>,
    pub start: Option<i64>,
    pub append_notes: Option<String>,
    pub fields: Option<HashMap<String, String>>,
}
fn validate_field(conn: &Connection, id: &str, value: &str) -> DbResult<()> {
    let kind: String = conn
        .query_row("SELECT kind FROM custom_fields WHERE id=?1", [id], |r| {
            r.get(0)
        })
        .map_err(|_| "This custom field no longer exists.")?;
    if value.chars().count() > 2000 {
        return Err("Field values are limited to 2,000 characters.".into());
    }
    if !value.is_empty() && kind == "number" && !value.parse::<f64>().is_ok_and(f64::is_finite) {
        return Err("Enter a finite number.".into());
    }
    if !value.is_empty() && kind == "date" {
        let valid: bool = conn
            .query_row(
                "SELECT date(?1) IS NOT NULL AND date(?1)=?1",
                [value],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if !valid {
            return Err("Use a valid date in YYYY-MM-DD format.".into());
        }
    }
    Ok(())
}
pub fn save_values(conn: &Connection, id: &str, values: &HashMap<String, String>) -> DbResult<()> {
    for (field, value) in values {
        validate_field(conn, field, value)?;
        conn.execute("INSERT INTO portrait_fields VALUES(?1,?2,?3) ON CONFLICT(portrait_id,field_id) DO UPDATE SET value=excluded.value",params![id,field,value]).map_err(db_error)?;
    }
    Ok(())
}
pub(super) fn bulk(db: &mut Repository, e: BulkEdit) -> DbResult<()> {
    validate_ids(&db.conn, &e.ids)?;
    if e.name_prefix
        .as_ref()
        .is_some_and(|p| p.trim().is_empty() || p.chars().count() > 280)
        || e.start.is_some_and(|n| !(0..=1_000_000).contains(&n))
    {
        return Err(
            "Use a name prefix of 1–280 characters and a start number from 0–1,000,000.".into(),
        );
    }
    if e.append_notes.as_ref().is_some_and(|n| n.len() > 10000) {
        return Err("Append at most 10,000 characters of notes.".into());
    }
    let tx = db.conn.transaction().map_err(db_error)?;
    validate_ids(&tx, &e.ids)?;
    if let Some(section) = &e.section_id {
        if !tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sections WHERE id=?1)",
                [section],
                |r| r.get::<_, bool>(0),
            )
            .map_err(db_error)?
        {
            return Err("Unknown destination category.".into());
        }
        let mut order: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(sort_order),-1)+1 FROM portraits WHERE section_id=?1",
                [section],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        for id in &e.ids {
            tx.execute(
                "UPDATE portraits SET section_id=?2,sort_order=?3 WHERE id=?1 AND section_id!=?2",
                params![id, section, order],
            )
            .map_err(db_error)?;
            order += 1;
        }
    }
    for (index, id) in e.ids.iter().enumerate() {
        if let Some(prefix) = &e.name_prefix {
            let name = format!(
                "{} {:03}",
                prefix.trim(),
                e.start.unwrap_or(1) + index as i64
            );
            tx.execute(
                "UPDATE portraits SET display_name=?2 WHERE id=?1",
                params![id, name],
            )
            .map_err(db_error)?;
        }
        if let Some(notes) = &e.append_notes {
            let old: String = tx
                .query_row("SELECT notes FROM portraits WHERE id=?1", [id], |r| {
                    r.get(0)
                })
                .map_err(db_error)?;
            let combined = if old.is_empty() {
                notes.clone()
            } else {
                format!("{old}\n{notes}")
            };
            if combined.len() > 20000 {
                return Err(
                    "Combined portrait notes exceed 20,000 characters. Nothing was changed.".into(),
                );
            }
            tx.execute(
                "UPDATE portraits SET notes=?2 WHERE id=?1",
                params![id, combined],
            )
            .map_err(db_error)?;
        }
        if let Some(fields) = &e.fields {
            save_values(&tx, id, fields)?;
        }
        tx.execute(
            "UPDATE portraits SET updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=?1",
            [id],
        )
        .map_err(db_error)?;
    }
    if let Some(tags) = &e.tag_ids {
        use crate::tags::MembershipMode;
        let mode = match e.tag_mode.as_deref().unwrap_or("add") {
            "add" => MembershipMode::Add,
            "remove" => MembershipMode::Remove,
            "replace" => MembershipMode::Replace,
            _ => return Err("Unknown tag operation.".into()),
        };
        crate::tags::change_memberships(&tx, &e.ids, tags, mode)?;
    }
    let sections = {
        let mut s = tx.prepare("SELECT id FROM sections").map_err(db_error)?;
        let rows = s
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(db_error)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_error)?
    };
    for s in sections {
        renumber(&tx, &s)?;
    }
    tx.commit().map_err(db_error)
}
