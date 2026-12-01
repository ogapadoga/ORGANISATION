//! Additive backup merge. Existing records win; all imported rows commit together.
//! The caller retains the library file-task barrier around this operation.
use super::{finish_media_import, import_backup_media, io_error};
use crate::{commands::AppState, repository::DbResult};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::Path,
};

fn restored_media_path(path: Option<String>, path_map: &HashMap<String, String>) -> Option<String> {
    path.and_then(|value| {
        path_map
            .get(&value)
            .cloned()
            .or_else(|| Path::new(&value).is_absolute().then_some(value))
    })
}
pub(super) fn merge_restore(state: &AppState, stage: &Path) -> DbResult<(i64, i64, i64)> {
    let source_path = stage.join("catalogue.sqlite3");
    let source = Connection::open(&source_path)
        .map_err(|e| io_error("Unable to open the backup catalogue", e))?;
    let mut path_map = HashMap::new();
    let mut copied_media = Vec::new();
    let result = (|| {
        for item in fs::read_dir(stage.join("media"))
            .map_err(|e| io_error("Unable to read backup photos", e))?
        {
            let item = item.map_err(|e| io_error("Unable to read backup photos", e))?;
            if item
                .file_type()
                .map_err(|e| io_error("Unable to inspect a backup photo", e))?
                .is_file()
            {
                let name = item.file_name().to_string_lossy().to_string();
                let target =
                    import_backup_media(&state.root, &name, &item.path(), &mut copied_media)?;
                path_map.insert(
                    format!("thumbnails/{name}"),
                    target.to_string_lossy().to_string(),
                );
            }
        }
        state.with_db(|destination| {
            let tx = destination
                .conn
                .transaction()
                .map_err(|error| io_error("Unable to start the merge", error))?;
            crate::catalogue_pages::import_missing_pages(&source, &tx)?;
            let section_map = map_sections(&source, &tx)?;
            let tag_map = merge_tags(&source, &tx, &path_map)?;
            merge_theme_presets(&source, &tx, &path_map)?;
            crate::theme_pages::merge(&source, &tx, &tag_map)?;
            let portraits = merge_portraits(&source, &tx, &path_map, &section_map)?;
            merge_crops(&source, &tx, &path_map, &portraits.added_ids)?;
            merge_memberships(&source, &tx, &tag_map, &portraits.added_ids)?;
            let boards = merge_boards(&source, &tx, &path_map)?;
            let field_map = crate::tools::merge_workspace(
                &source,
                &tx,
                &portraits.added_ids,
                &path_map,
                &tag_map,
                &section_map,
            )?;
            crate::power::merge(
                &source,
                &tx,
                &portraits.added_ids,
                &path_map,
                &tag_map,
                &section_map,
                &field_map,
            )?;
            crate::keep_notes::merge(&source, &tx)?;
            super::legacy_workspace::merge(&source, &tx, &path_map)?;
            tx.commit()
                .map_err(|error| io_error("Unable to finish the merge", error))?;
            Ok((portraits.added, portraits.skipped, boards))
        })
    })();
    finish_media_import(result, copied_media)
}

fn map_sections(source: &Connection, tx: &Transaction<'_>) -> DbResult<HashMap<String, String>> {
    let dest_sections = tx
        .prepare("SELECT id FROM sections ORDER BY position")
        .and_then(|mut s| {
            s.query_map([], |r| r.get::<_, String>(0))?
                .collect::<Result<Vec<_>, _>>()
        })
        .map_err(|e| io_error("Unable to inspect current sections", e))?;
    let source_sections = source
        .prepare("SELECT id FROM sections ORDER BY position")
        .and_then(|mut s| {
            s.query_map([], |r| r.get::<_, String>(0))?
                .collect::<Result<Vec<_>, _>>()
        })
        .map_err(|e| io_error("Unable to inspect backup sections", e))?;
    if dest_sections.is_empty() || source_sections.is_empty() {
        return Err("Merge requires at least one category in each catalogue.".into());
    }
    let section_map: HashMap<_, _> = source_sections
        .into_iter()
        .map(|id| {
            let target = dest_sections
                .iter()
                .find(|target| **target == id)
                .or_else(|| {
                    dest_sections.iter().find(|s| {
                        crate::catalogue_pages::section_page(s)
                            == crate::catalogue_pages::section_page(&id)
                    })
                })
                .ok_or("A backup category has no matching catalogue page.")?
                .clone();
            Ok((id, target))
        })
        .collect::<DbResult<_>>()?;
    Ok(section_map)
}

fn merge_tags(
    source: &Connection,
    tx: &Transaction<'_>,
    path_map: &HashMap<String, String>,
) -> DbResult<HashMap<String, String>> {
    let folder_ids = crate::collection_folders::merge(source, tx)?;
    let mut tag_map = HashMap::new();
    {
        let mut statement = source
            .prepare("SELECT id,name,name_key,slug,description,theme_id,overrides_json,pinned,sort_order,created_at,updated_at,folder_id FROM tags LEFT JOIN collection_folder_members ON tag_id=id ORDER BY sort_order")
            .map_err(|error| io_error("Unable to read backup tags", error))?;
        let rows = statement
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, i64>(7)?,
                    r.get::<_, i64>(8)?,
                    r.get::<_, String>(9)?,
                    r.get::<_, String>(10)?,
                    r.get::<_, Option<String>>(11)?,
                ))
            })
            .map_err(|e| io_error("Unable to read backup tags", e))?;
        for row in rows {
            let (
                id,
                name,
                key,
                slug,
                description,
                theme,
                overrides,
                pinned,
                order,
                created,
                updated,
                folder,
            ) = row.map_err(|e| io_error("Unable to read a backup tag", e))?;
            let existing: Option<String> = tx
                .query_row(
                    "SELECT id FROM tags WHERE id=?1 OR name_key=?2 ORDER BY (id=?1) DESC LIMIT 1",
                    params![id, key],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| io_error("Unable to compare tags", e))?;
            let target = existing.unwrap_or_else(|| id.clone());
            if target == id {
                let inserted = tx
                    .execute(
                        "INSERT OR IGNORE INTO tags VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
                        params![
                            id,
                            name,
                            key,
                            slug,
                            description,
                            theme,
                            crate::tools::remap_background(&overrides, path_map)?,
                            pinned,
                            order,
                            created,
                            updated
                        ],
                    )
                    .map_err(|e| io_error("Unable to merge a tag", e))?;
                if inserted == 1 {
                    if let Some(folder) = folder {
                        let destination = folder_ids
                            .get(&folder)
                            .ok_or("A backup collection references a missing folder.")?;
                        crate::collection_folders::assign(tx, &id, destination)?;
                    }
                }
            }
            tag_map.insert(id, target);
        }
    }
    Ok(tag_map)
}

fn merge_theme_presets(
    source: &Connection,
    tx: &Transaction<'_>,
    path_map: &HashMap<String, String>,
) -> DbResult<()> {
    {
        let mut statement = source
            .prepare(
                "SELECT id,name,base_theme_id,overrides_json,created_at FROM tag_theme_presets",
            )
            .map_err(|e| io_error("Unable to read theme presets", e))?;
        let rows = statement
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                ))
            })
            .map_err(|e| io_error("Unable to read theme presets", e))?;
        for row in rows {
            let (id, name, base_theme, overrides, created) =
                row.map_err(|e| io_error("Unable to read a theme preset", e))?;
            tx.execute(
                "INSERT OR IGNORE INTO tag_theme_presets VALUES(?1,?2,?3,?4,?5)",
                params![
                    id,
                    name,
                    base_theme,
                    crate::tools::remap_background(&overrides, path_map)?,
                    created
                ],
            )
            .map_err(|e| io_error("Unable to merge a theme preset", e))?;
        }
    }
    Ok(())
}

struct MergedPortraits {
    added: i64,
    skipped: i64,
    added_ids: HashSet<String>,
}

fn merge_portraits(
    source: &Connection,
    tx: &Transaction<'_>,
    path_map: &HashMap<String, String>,
    section_map: &HashMap<String, String>,
) -> DbResult<MergedPortraits> {
    let mut added = 0i64;
    let mut skipped = 0i64;
    let mut added_ids = HashSet::new();
    let mut next: HashMap<String, i64> = HashMap::new();
    for id in section_map.values() {
        let value = tx
            .query_row(
                "SELECT COALESCE(MAX(sort_order)+1,0) FROM portraits WHERE section_id=?1",
                [id],
                |r| r.get(0),
            )
            .map_err(|e| io_error("Unable to prepare portrait order", e))?;
        next.insert(id.clone(), value);
    }
    {
        let mut statement = source
            .prepare("SELECT id,section_id,display_name,thumbnail_path,linked_folder_path,notes,last_folder_status,last_opened_at,created_at,updated_at FROM portraits ORDER BY section_id,sort_order,id")
            .map_err(|error| io_error("Unable to read backup portraits", error))?;
        let rows = statement
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, Option<String>>(7)?,
                    r.get::<_, String>(8)?,
                    r.get::<_, String>(9)?,
                ))
            })
            .map_err(|e| io_error("Unable to read backup portraits", e))?;
        for row in rows {
            let (id, section, name, photo, folder, notes, status, opened, created, updated) =
                row.map_err(|e| io_error("Unable to read a backup portrait", e))?;
            if tx
                .query_row("SELECT 1 FROM portraits WHERE id=?1 UNION ALL SELECT 1 FROM portrait_trash WHERE id=?1 LIMIT 1", [&id], |r| {
                    r.get::<_, i64>(0)
                })
                .optional()
                .map_err(|e| io_error("Unable to compare portraits", e))?
                .is_some()
            {
                skipped += 1;
                continue;
            }
            let target = section_map
                .get(&section)
                .ok_or("A backup portrait has an unknown section.")?;
            let order = next.get_mut(target).unwrap();
            let photo = restored_media_path(photo, path_map);
            tx.execute(
                "INSERT INTO portraits VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
                params![
                    id, target, name, photo, folder, notes, *order, status, opened, created,
                    updated
                ],
            )
            .map_err(|e| io_error("Unable to merge a portrait", e))?;
            *order += 1;
            added += 1;
            added_ids.insert(id);
        }
    }
    Ok(MergedPortraits {
        added,
        skipped,
        added_ids,
    })
}

fn merge_crops(
    source: &Connection,
    tx: &Transaction<'_>,
    path_map: &HashMap<String, String>,
    added_ids: &HashSet<String>,
) -> DbResult<()> {
    {
        let mut statement = source
            .prepare("SELECT portrait_id,source_path,transform_json FROM portrait_crops")
            .map_err(|e| io_error("Unable to read crop data", e))?;
        let rows = statement
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })
            .map_err(|e| io_error("Unable to read crop data", e))?;
        for row in rows {
            let (portrait, path, transform) =
                row.map_err(|e| io_error("Unable to read crop data", e))?;
            if added_ids.contains(&portrait) {
                let path = path_map.get(&path).cloned().unwrap_or(path);
                tx.execute(
                    "INSERT INTO portrait_crops VALUES(?1,?2,?3)",
                    params![portrait, path, transform],
                )
                .map_err(|e| io_error("Unable to merge crop data", e))?;
            }
        }
    }
    Ok(())
}

fn merge_memberships(
    source: &Connection,
    tx: &Transaction<'_>,
    tag_map: &HashMap<String, String>,
    added_ids: &HashSet<String>,
) -> DbResult<()> {
    {
        let mut statement = source
            .prepare("SELECT portrait_id,tag_id,sort_order FROM portrait_tags")
            .map_err(|e| io_error("Unable to read tag memberships", e))?;
        let rows = statement
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            })
            .map_err(|e| io_error("Unable to read tag memberships", e))?;
        for row in rows {
            let (portrait, tag, order) =
                row.map_err(|e| io_error("Unable to read tag memberships", e))?;
            if added_ids.contains(&portrait) {
                if let Some(tag) = tag_map.get(&tag) {
                    tx.execute(
                        "INSERT OR IGNORE INTO portrait_tags VALUES(?1,?2,?3)",
                        params![portrait, tag, order],
                    )
                    .map_err(|e| io_error("Unable to merge tag memberships", e))?;
                }
            }
        }
    }
    Ok(())
}

fn merge_boards(
    source: &Connection,
    tx: &Transaction<'_>,
    path_map: &HashMap<String, String>,
) -> DbResult<i64> {
    let mut boards = 0i64;
    {
        let mut statement = source
            .prepare("SELECT id,display_name,display_title,thumbnail_path,linked_folder_path,notes,sort_order,last_folder_status,last_opened_at,created_at,updated_at FROM board_items ORDER BY sort_order,id")
            .map_err(|error| io_error("Unable to read backup boards", error))?;
        let rows = statement
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, i64>(6)?,
                    r.get::<_, Option<String>>(7)?,
                    r.get::<_, Option<String>>(8)?,
                    r.get::<_, String>(9)?,
                    r.get::<_, String>(10)?,
                ))
            })
            .map_err(|e| io_error("Unable to read backup boards", e))?;
        let mut order: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(sort_order)+1,0) FROM board_items",
                [],
                |r| r.get(0),
            )
            .map_err(|e| io_error("Unable to prepare board order", e))?;
        for row in rows {
            let (id, name, title, photo, folder, notes, _old, status, opened, created, updated) =
                row.map_err(|e| io_error("Unable to read a backup board", e))?;
            if tx
                .query_row("SELECT 1 FROM board_items WHERE id=?1", [&id], |r| {
                    r.get::<_, i64>(0)
                })
                .optional()
                .map_err(|e| io_error("Unable to compare boards", e))?
                .is_none()
            {
                let photo = restored_media_path(photo, path_map);
                tx.execute(
                    "INSERT INTO board_items VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
                    params![
                        id, name, title, photo, folder, notes, order, status, opened, created,
                        updated
                    ],
                )
                .map_err(|e| io_error("Unable to merge a board", e))?;
                order += 1;
                boards += 1;
            }
        }
    }
    Ok(boards)
}
