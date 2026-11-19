//! Targeted laptop round trip. Matching IDs retain desktop-only metadata.
use super::{unique_media_destination, AppState};
use crate::repository::{db_error, DbResult, Repository};
use rusqlite::{params, OptionalExtension};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::Path,
};

const SECTIONS: [&str; 3] = ["blush", "powder", "cream"];
#[cfg(test)]
#[path = "roster_transfer_tests.rs"]
mod tests;

pub(super) fn restore(state: &AppState, stage: &Path) -> DbResult<(i64, i64)> {
    let source = Repository::open(&stage.join("catalogue.sqlite3"))?;
    let snapshot = source.snapshot()?;
    if snapshot.sections.len() != snapshot.pages.len() * 3
        || !SECTIONS
            .iter()
            .all(|id| snapshot.sections.iter().any(|section| section.id == *id))
    {
        return Err("A three-column transfer needs Blush, Powder and Cream category slots. Rename them freely, but keep all three categories.".into());
    }
    if snapshot.portraits.len() > 10_000 {
        return Err("A transfer supports up to 10,000 portraits.".into());
    }
    if snapshot.portraits.iter().any(|portrait| {
        portrait.display_name.trim().is_empty()
            || portrait.display_name.chars().count() > 300
            || portrait.notes.len() > 20_000
    }) {
        return Err("A transferred portrait has an invalid name or notes.".into());
    }
    let crops: HashMap<String, (String, String)> = source
        .conn
        .prepare("SELECT portrait_id,source_path,transform_json FROM portrait_crops")
        .map_err(db_error)?
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                (row.get::<_, String>(1)?, row.get::<_, String>(2)?),
            ))
        })
        .map_err(db_error)?
        .collect::<Result<_, _>>()
        .map_err(db_error)?;
    let mut preferences = Vec::new();
    for section in snapshot.sections.iter().map(|s| &s.id) {
        let key = format!("portrait_columns_{section}");
        if let Some(value) = snapshot.settings.get(&key) {
            if !(value.is_null()
                || value
                    .as_i64()
                    .is_some_and(|count| (1..=24).contains(&count)))
            {
                return Err("The transfer has an invalid photos-per-row setting.".into());
            }
            preferences.push((key, value.to_string()));
        }
    }
    let mut media = HashMap::new();
    let mut created = Vec::new();
    let result = (|| {
        for portrait in &snapshot.portraits {
            let paths = portrait
                .thumbnail_path
                .iter()
                .chain(crops.get(&portrait.id).map(|crop| &crop.0));
            for path in paths {
                if media.contains_key(path) {
                    continue;
                }
                let name = path
                    .strip_prefix("thumbnails/")
                    .filter(|name| {
                        !name.is_empty()
                            && name.chars().all(|c| {
                                c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.'
                            })
                    })
                    .ok_or("A transferred photo has an unsafe managed path.")?;
                let origin = stage.join("media").join(name);
                if !origin.is_file() {
                    return Err("A required portrait photo is missing from this transfer. No portraits were imported.".into());
                }
                let target = unique_media_destination(&state.root, name, &origin)?;
                if !target.exists() {
                    fs::copy(&origin, &target)
                        .map_err(|error| format!("Unable to copy a transferred photo: {error}"))?;
                    created.push(target.clone());
                }
                media.insert(path.clone(), target.to_string_lossy().into_owned());
            }
        }
        state.with_db_label("Import three-column arrangement", |destination| {
            let sections = destination.snapshot()?.sections;
            if !SECTIONS.iter().all(|id| sections.iter().any(|section| section.id == *id)) { return Err("Restore all three category slots before importing this arrangement.".into()); }
            let tx = destination.conn.transaction().map_err(db_error)?;
            crate::catalogue_pages::import_missing_pages(&source.conn, &tx)?;
            for section in &snapshot.sections {
                if !tx.query_row("SELECT EXISTS(SELECT 1 FROM sections WHERE id=?1)",[&section.id],|r|r.get::<_,bool>(0)).map_err(db_error)? {return Err("Restore the missing category before importing this arrangement.".into());}
            }
            let mut added = 0;
            let mut updated = 0;
            let incoming: HashSet<_> = snapshot.portraits.iter().map(|portrait| portrait.id.as_str()).collect();
            for portrait in &snapshot.portraits {
                let exists = tx.query_row("SELECT 1 FROM portraits WHERE id=?1", [&portrait.id], |_| Ok(())).optional().map_err(db_error)?.is_some();
                // A trashed stable ID is not silently resurrected by an old laptop copy.
                let trashed = tx.query_row("SELECT 1 FROM portrait_trash WHERE id=?1", [&portrait.id], |_| Ok(())).optional().map_err(db_error)?.is_some();
                if trashed && !exists { return Err("A transferred portrait is in Recently Deleted on this computer. Restore it first or remove it from the laptop workspace, then export again.".into()); }
                let photo = portrait.thumbnail_path.as_ref().and_then(|path| media.get(path));
                if exists {
                    tx.execute("UPDATE portraits SET display_name=?2,section_id=?3,thumbnail_path=?4,updated_at=datetime('now') WHERE id=?1", params![portrait.id, portrait.display_name, portrait.section_id, photo]).map_err(db_error)?;
                    updated += 1;
                } else {
                    tx.execute("INSERT INTO portraits(id,section_id,display_name,thumbnail_path,linked_folder_path,notes,sort_order,last_folder_status,last_opened_at,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,0,?7,?8,?9,datetime('now'))", params![portrait.id,portrait.section_id,portrait.display_name,photo,portrait.linked_folder_path,portrait.notes,portrait.last_folder_status,portrait.last_opened_at,portrait.created_at]).map_err(db_error)?;
                    added += 1;
                }
                tx.execute("DELETE FROM portrait_crops WHERE portrait_id=?1", [&portrait.id]).map_err(db_error)?;
                if let Some((original, transform)) = crops.get(&portrait.id) {
                    let original = media.get(original).ok_or("A transferred original photo is missing.")?;
                    tx.execute("INSERT INTO portrait_crops VALUES(?1,?2,?3)", params![portrait.id,original,transform]).map_err(db_error)?;
                }
            }
            for section in snapshot.sections.iter().map(|s| s.id.as_str()) {
                let mut ids: Vec<String> = snapshot.portraits.iter().filter(|portrait| portrait.section_id == section).map(|portrait| portrait.id.clone()).collect();
                let existing = tx.prepare("SELECT id FROM portraits WHERE section_id=?1 ORDER BY sort_order,id").map_err(db_error)?.query_map([section], |row| row.get::<_, String>(0)).map_err(db_error)?.collect::<Result<Vec<_>, _>>().map_err(db_error)?;
                ids.extend(existing.into_iter().filter(|id| !incoming.contains(id.as_str())));
                for (order, id) in ids.iter().enumerate() {
                    tx.execute("UPDATE portraits SET sort_order=?2 WHERE id=?1", params![id,order as i64]).map_err(db_error)?;
                }
            }
            for (key, value) in &preferences {
                tx.execute("INSERT INTO settings VALUES(?1,?2,datetime('now')) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at", params![key,value]).map_err(db_error)?;
            }
            tx.execute("INSERT INTO settings VALUES('last_view_mode','\"all\"',datetime('now')) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at", []).map_err(db_error)?;
            tx.commit().map_err(db_error)?;
            Ok((added, updated))
        })
    })();
    if let Err(error) = result {
        for path in created {
            fs::remove_file(path).map_err(|cleanup| {
                format!("{error} Unable to remove an unused imported copy: {cleanup}")
            })?;
        }
        return Err(error);
    }
    result
}
