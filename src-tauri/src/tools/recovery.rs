use crate::{
    history::{self, StoredRow},
    repository::{db_error, renumber, DbResult, Repository},
};
use rusqlite::{params, Connection};
use std::collections::HashSet;
pub fn archive(conn: &Connection, id: &str) -> DbResult<()> {
    let mut payload = history::rows(conn, "portraits", "id", id)?;
    let p = payload
        .first()
        .ok_or("This portrait no longer exists.")?
        .value
        .clone();
    let tags = history::rows(conn, "portrait_tags", "portrait_id", id)?;
    for tag in &tags {
        payload.extend(history::rows(
            conn,
            "tags",
            "id",
            tag.value["tag_id"].as_str().ok_or("Invalid tag.")?,
        )?);
    }
    let fields = history::rows(conn, "portrait_fields", "portrait_id", id)?;
    for field in &fields {
        payload.extend(history::rows(
            conn,
            "custom_fields",
            "id",
            field.value["field_id"].as_str().ok_or("Invalid field.")?,
        )?);
    }
    payload.extend(history::rows(conn, "portrait_crops", "portrait_id", id)?);
    for table in [
        "portrait_photos",
        "portrait_links",
        "portrait_reviews",
        "project_people",
    ] {
        payload.extend(history::rows(conn, table, "portrait_id", id)?);
    }
    for member in history::rows(conn, "project_people", "portrait_id", id)? {
        payload.extend(history::rows(
            conn,
            "projects",
            "id",
            member.value["project_id"]
                .as_str()
                .ok_or("Invalid project.")?,
        )?);
    }
    payload.extend(tags);
    payload.extend(fields);
    payload.extend(history::rows(
        conn,
        "portrait_shortlist",
        "portrait_id",
        id,
    )?);
    conn.execute("INSERT INTO portrait_trash(id,display_name,section_id,thumbnail_path,payload_json) VALUES(?1,?2,?3,?4,?5)", params![id,p["display_name"].as_str(),p["section_id"].as_str(),p["thumbnail_path"].as_str(),serde_json::to_string(&payload).map_err(|_|"Unable to prepare portrait recovery.")?]).map_err(db_error)?;
    Ok(())
}

pub fn validate_ids(conn: &Connection, ids: &[String]) -> DbResult<()> {
    if ids.is_empty() || ids.len() > 10000 || ids.iter().collect::<HashSet<_>>().len() != ids.len()
    {
        return Err("Select 1–10,000 distinct portraits.".into());
    }
    let mut st = conn
        .prepare("SELECT EXISTS(SELECT 1 FROM portraits WHERE id=?1)")
        .map_err(db_error)?;
    for id in ids {
        if !st
            .query_row([id], |r| r.get::<_, bool>(0))
            .map_err(db_error)?
        {
            return Err("The selection changed. Refresh and review it again.".into());
        }
    }
    Ok(())
}

pub(super) fn restore(db: &mut Repository, id: &str, destination: &str) -> DbResult<()> {
    let payload: String = db
        .conn
        .query_row(
            "SELECT payload_json FROM portrait_trash WHERE id=?1 AND expires_at>datetime('now')",
            [id],
            |r| r.get(0),
        )
        .map_err(|_| "This recovery item no longer exists.")?;
    let mut rows: Vec<StoredRow> =
        serde_json::from_str(&payload).map_err(|_| "Invalid recovery item.")?;
    let tx = db.conn.transaction().map_err(db_error)?;
    if !tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sections WHERE id=?1)",
            [destination],
            |r| r.get::<_, bool>(0),
        )
        .map_err(db_error)?
    {
        return Err("Choose an existing destination category.".into());
    }
    if tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM portraits WHERE id=?1)",
            [id],
            |r| r.get::<_, bool>(0),
        )
        .map_err(db_error)?
    {
        return Err("A portrait with this ID already exists. Nothing was replaced.".into());
    }
    // Definitions are restored only when absent; current names/themes stay authoritative.
    rows.sort_by_key(|r| {
        if ["tags", "custom_fields", "projects"].contains(&r.table.as_str()) {
            0
        } else if r.table == "portraits" {
            1
        } else {
            2
        }
    });
    for mut row in rows {
        if ["tags", "custom_fields", "projects"].contains(&row.table.as_str()) {
            let exists = tx
                .query_row(
                    &format!("SELECT EXISTS(SELECT 1 FROM {} WHERE id=?1)", row.table),
                    [row.value["id"].as_str().ok_or("Invalid definition.")?],
                    |r| r.get::<_, bool>(0),
                )
                .map_err(db_error)?;
            if exists {
                continue;
            }
        }
        if row.table == "portraits" {
            row.value["section_id"] = destination.into();
        }
        history::apply(&tx, &row.table, Some(&row.value), None)?;
    }
    tx.execute("DELETE FROM portrait_trash WHERE id=?1", [id])
        .map_err(db_error)?;
    renumber(&tx, destination)?;
    tx.commit().map_err(db_error)
}
