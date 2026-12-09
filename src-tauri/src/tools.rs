mod editing;
mod media;
mod merge_choices;
mod recovery;
mod state;
use crate::{
    commands::AppState,
    history,
    repository::{db_error, DbResult, Repository},
};
pub use editing::save_values as save_sheet_fields;
pub use editing::BulkEdit;
use editing::{bulk, save_values};
pub use media::{map_recovery_paths, merge_workspace, recovery_paths, remap_background};
use recovery::restore;
pub use recovery::{archive, validate_ids};
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::Value;
pub use state::{snapshot, WorkspaceSnapshot};
use std::collections::HashMap;
use tauri::Manager;
#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum ToolsAction {
    Move {
        ids: Vec<String>,
        section_id: String,
        before_id: Option<String>,
    },
    ReorderTag {
        ids: Vec<String>,
        tag_id: String,
        before_id: Option<String>,
    },
    RepairLinks {
        changes: Vec<crate::link_health::LinkChange>,
    },
    LinkByName {
        changes: Vec<crate::link_health::LinkChange>,
    },
    Undo,
    Redo,
    Restore {
        id: String,
        destination: String,
    },
    Purge {
        id: String,
    },
    Bulk {
        edit: BulkEdit,
    },
    Trash {
        ids: Vec<String>,
    },
    SaveField {
        id: Option<String>,
        name: String,
        field_type: String,
    },
    DeleteField {
        id: String,
    },
    SaveFields {
        portrait_id: String,
        values: HashMap<String, String>,
    },
    Shortlist {
        ids: Vec<String>,
    },
    SaveView {
        id: Option<String>,
        name: String,
        view_type: String,
        value: Value,
    },
    DeleteView {
        id: String,
    },
    Merge {
        keep_id: String,
        other_ids: Vec<String>,
        choices: Option<merge_choices::MergeChoices>,
    },
}
impl ToolsAction {
    pub fn label(&self) -> &str {
        match self {
            Self::Move { .. } => "Move selected portraits",
            Self::ReorderTag { .. } => "Reorder selected collection portraits",
            Self::RepairLinks { .. } => "Repair folder links",
            Self::LinkByName { .. } => "Link folders by name",
            Self::SaveField { .. } => "Save custom field definition",
            Self::DeleteField { .. } => "Remove custom field definition",
            Self::SaveView { .. } => "Save view / filter",
            Self::DeleteView { .. } => "Remove saved view / filter",
            Self::Bulk { .. } => "Bulk edit portraits",
            Self::Trash { .. } => "Move portraits to Recently Deleted",
            Self::Restore { .. } => "Restore portrait",
            Self::Shortlist { .. } => "Change shortlist",
            Self::SaveFields { .. } => "Edit custom fields",
            Self::Merge { .. } => "Merge duplicate portraits",
            _ => "Edit catalogue",
        }
    }
}
pub fn execute(db: &mut Repository, action: ToolsAction) -> DbResult<String> {
    match action {
        ToolsAction::Move {
            ids,
            section_id,
            before_id,
        } => {
            db.move_portraits(&ids, &section_id, before_id.as_deref())?;
            Ok(format!(
                "{} portraits moved. Ctrl+Z undoes this move.",
                ids.len()
            ))
        }
        ToolsAction::ReorderTag {
            ids,
            tag_id,
            before_id,
        } => {
            db.reorder_tag_portraits(&ids, &tag_id, before_id.as_deref())?;
            Ok(format!(
                "{} portraits reordered. Ctrl+Z undoes this move.",
                ids.len()
            ))
        }
        ToolsAction::RepairLinks { changes } => {
            crate::link_health::repair(db, changes)?;
            Ok("Folder links repaired. Ctrl+Z undoes the entire repair.".into())
        }
        ToolsAction::LinkByName { changes } => {
            if changes
                .iter()
                .any(|c| c.kind != crate::link_health::LinkKind::Portrait)
            {
                return Err("Review a valid selection of proposed folder links.".into());
            }
            let count = changes.len();
            crate::link_health::repair(db, changes)?;
            Ok(format!(
                "{count} {} linked by name. Ctrl+Z undoes them all.",
                if count == 1 { "folder" } else { "folders" }
            ))
        }
        ToolsAction::Undo => history::travel(db, false),
        ToolsAction::Redo => history::travel(db, true),
        ToolsAction::Restore { id, destination } => {
            restore(db, &id, &destination)?;
            Ok("Portrait restored.".into())
        }
        ToolsAction::Purge { id } => {
            let tx = db.conn.transaction().map_err(db_error)?;
            if tx
                .execute("DELETE FROM portrait_trash WHERE id=?1", [id])
                .map_err(db_error)?
                != 1
            {
                return Err("Recovery item not found.".into());
            }
            tx.execute("DELETE FROM history_batches", [])
                .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
            Ok("Recovery item permanently removed; undo history cleared.".into())
        }
        ToolsAction::Bulk { edit } => {
            bulk(db, edit)?;
            Ok("Selection updated. Ctrl+Z undoes this batch.".into())
        }
        ToolsAction::Trash { ids } => {
            validate_ids(&db.conn, &ids)?;
            let tx = db.conn.transaction().map_err(db_error)?;
            for id in ids {
                archive(&tx, &id)?;
                tx.execute("DELETE FROM portraits WHERE id=?1", [id])
                    .map_err(db_error)?;
            }
            tx.commit().map_err(db_error)?;
            Ok("Selection moved to Recently Deleted for 30 days.".into())
        }
        ToolsAction::SaveField {
            id,
            name,
            field_type,
        } => {
            let name = name.trim();
            if name.is_empty()
                || name.chars().count() > 50
                || !["text", "date", "number"].contains(&field_type.as_str())
            {
                return Err("Choose a field name of 1–50 characters and a supported type.".into());
            }
            let id = id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
            let old: Option<String> = db
                .conn
                .query_row("SELECT kind FROM custom_fields WHERE id=?1", [&id], |r| {
                    r.get(0)
                })
                .optional()
                .map_err(db_error)?;
            if old.as_ref().is_some_and(|kind| kind != &field_type) {
                return Err(
                    "A field's type cannot change after creation. Add a new field instead.".into(),
                );
            }
            if old.is_none()
                && db
                    .conn
                    .query_row("SELECT COUNT(*)>=50 FROM custom_fields", [], |r| {
                        r.get::<_, bool>(0)
                    })
                    .map_err(db_error)?
            {
                return Err("Keep at most 50 custom fields per catalogue.".into());
            }
            db.conn.execute("INSERT INTO custom_fields VALUES(?1,?2,?3,(SELECT COALESCE(MAX(position),-1)+1 FROM custom_fields)) ON CONFLICT(id) DO UPDATE SET name=excluded.name",params![id,name,field_type]).map_err(db_error)?;
            Ok("Custom field saved.".into())
        }
        ToolsAction::DeleteField { id } => {
            db.conn
                .execute("DELETE FROM custom_fields WHERE id=?1", [id])
                .map_err(db_error)?;
            Ok("Custom field removed. Undo restores its values.".into())
        }
        ToolsAction::SaveFields {
            portrait_id,
            values,
        } => {
            validate_ids(&db.conn, std::slice::from_ref(&portrait_id))?;
            let tx = db.conn.transaction().map_err(db_error)?;
            save_values(&tx, &portrait_id, &values)?;
            tx.commit().map_err(db_error)?;
            Ok("Profile fields saved.".into())
        }
        ToolsAction::Shortlist { ids } => {
            if ids.len() > 1000 {
                return Err("A shortlist can contain at most 1,000 portraits.".into());
            }
            if !ids.is_empty() {
                validate_ids(&db.conn, &ids)?;
            }
            let tx = db.conn.transaction().map_err(db_error)?;
            tx.execute("DELETE FROM portrait_shortlist", [])
                .map_err(db_error)?;
            for (i, id) in ids.iter().enumerate() {
                tx.execute(
                    "INSERT INTO portrait_shortlist VALUES(?1,?2)",
                    params![id, i as i64],
                )
                .map_err(db_error)?;
            }
            tx.commit().map_err(db_error)?;
            Ok("Shortlist saved.".into())
        }
        ToolsAction::SaveView {
            id,
            name,
            view_type,
            value,
        } => {
            if name.trim().is_empty()
                || name.chars().count() > 80
                || !["view", "filter"].contains(&view_type.as_str())
                || !value.is_object()
                || value.to_string().len() > 20000
            {
                return Err("Invalid saved view. Use a name of 1–80 characters.".into());
            }
            let id = id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
            db.conn.execute("INSERT INTO saved_views(id,name,kind,value_json) VALUES(?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,value_json=excluded.value_json,updated_at=datetime('now')",params![id,name.trim(),view_type,value.to_string()]).map_err(db_error)?;
            Ok("View saved.".into())
        }
        ToolsAction::DeleteView { id } => {
            db.conn
                .execute("DELETE FROM saved_views WHERE id=?1", [id])
                .map_err(db_error)?;
            Ok("Saved view removed.".into())
        }
        ToolsAction::Merge {
            keep_id,
            other_ids,
            choices,
        } => {
            let mut ids = vec![keep_id.clone()];
            ids.extend(other_ids.clone());
            validate_ids(&db.conn, &ids)?;
            if other_ids.is_empty() {
                return Err("Choose at least one duplicate to merge.".into());
            }
            let tx = db.conn.transaction().map_err(db_error)?;
            if let Some(choices) = choices {
                choices.apply(&tx, &keep_id, &ids)?;
            }
            let mut notes: String = tx
                .query_row("SELECT notes FROM portraits WHERE id=?1", [&keep_id], |r| {
                    r.get(0)
                })
                .map_err(db_error)?;
            for id in other_ids {
                let (name, folder, old): (String, Option<String>, String) = tx
                    .query_row(
                        "SELECT display_name,linked_folder_path,notes FROM portraits WHERE id=?1",
                        [&id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                    )
                    .map_err(db_error)?;
                notes.push_str(&format!(
                    "\n\nMerged from {name}\nFolder: {}\n{old}",
                    folder.unwrap_or_default()
                ));
                if notes.len() > 20000 {
                    return Err(
                        "Merged notes would exceed the notes limit. Merge fewer portraits.".into(),
                    );
                }
                tx.execute("INSERT OR IGNORE INTO portrait_tags SELECT ?1,tag_id,sort_order FROM portrait_tags WHERE portrait_id=?2",params![keep_id,id]).map_err(db_error)?;
                tx.execute("INSERT OR IGNORE INTO portrait_fields SELECT ?1,field_id,value FROM portrait_fields WHERE portrait_id=?2",params![keep_id,id]).map_err(db_error)?;
                archive(&tx, &id)?;
                tx.execute("DELETE FROM portraits WHERE id=?1", [id])
                    .map_err(db_error)?;
            }
            tx.execute(
                "UPDATE portraits SET notes=?2,updated_at=datetime('now') WHERE id=?1",
                params![keep_id, notes],
            )
            .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
            Ok("Merged; the other portraits remain recoverable in Recently Deleted.".into())
        }
    }
}

#[tauri::command]
pub async fn catalogue_tools(app: tauri::AppHandle, action: ToolsAction) -> DbResult<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        let state = app.state::<AppState>();
        let purging = matches!(&action, ToolsAction::Purge { .. });
        let media = if purging {
            state.with_db(|db| recovery_paths(&db.conn))?
        } else {
            Vec::new()
        };
        let label = action.label().to_string();
        let result = state.with_db_label(&label, |db| execute(db, action));
        if result.is_ok() {
            for path in media {
                crate::thumbnails::cleanup(&state.root, &path);
            }
        }
        result
    })
    .await
    .map_err(|_| "The catalogue operation was interrupted. Refresh before retrying.".to_string())?
}
