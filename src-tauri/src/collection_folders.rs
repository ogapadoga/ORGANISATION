use crate::{
    commands::AppState,
    repository::{db_error, DbResult},
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Serialize)]
pub struct Folder {
    pub id: String,
    pub name: String,
}

pub fn list(conn: &Connection) -> DbResult<Vec<Folder>> {
    let mut stmt = conn
        .prepare("SELECT id,name FROM collection_folders ORDER BY name_key,id")
        .map_err(db_error)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Folder {
                id: r.get(0)?,
                name: r.get(1)?,
            })
        })
        .map_err(db_error)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(db_error)
}

#[tauri::command]
pub fn save_collection_folder(
    state: tauri::State<AppState>,
    id: Option<String>,
    name: String,
) -> DbResult<String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 || name.chars().any(char::is_control) {
        return Err("Enter a folder name of 1–80 characters.".into());
    }
    state.with_db_label("Save collection folder", |db| {
        let tx = db.conn.transaction().map_err(db_error)?;
        let key = name.to_lowercase();
        let duplicate: Option<String> = tx
            .query_row(
                "SELECT id FROM collection_folders WHERE name_key=?1",
                [&key],
                |r| r.get(0),
            )
            .optional()
            .map_err(db_error)?;
        if duplicate.is_some() && duplicate != id {
            return Err("A collection folder already has that name.".into());
        }
        let saved = if let Some(id) = id {
            if tx
                .execute(
                    "UPDATE collection_folders SET name=?2,name_key=?3 WHERE id=?1",
                    params![id, name, key],
                )
                .map_err(db_error)?
                == 0
            {
                return Err("This collection folder no longer exists.".into());
            }
            id
        } else {
            let id = uuid::Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO collection_folders(id,name,name_key) VALUES(?1,?2,?3)",
                params![id, name, key],
            )
            .map_err(db_error)?;
            id
        };
        tx.commit().map_err(db_error)?;
        Ok(saved)
    })
}

#[tauri::command]
pub fn remove_collection_folder(state: tauri::State<AppState>, id: String) -> DbResult<()> {
    state.with_db_label("Remove collection folder", |db| {
        if db
            .conn
            .execute("DELETE FROM collection_folders WHERE id=?1", [id])
            .map_err(db_error)?
            == 0
        {
            return Err("This collection folder no longer exists.".into());
        }
        Ok(())
    })
}

#[tauri::command]
pub fn move_collection_to_folder(
    state: tauri::State<AppState>,
    tag_id: String,
    folder_id: String,
    previous_folder_id: Option<String>,
) -> DbResult<()> {
    state.with_db_label("Move collection to folder", |db| {
        let tx = db.conn.transaction().map_err(db_error)?;
        let current: Option<String> = tx.query_row(
            "SELECT m.folder_id FROM tags t LEFT JOIN collection_folder_members m ON m.tag_id=t.id WHERE t.id=?1",
            [&tag_id], |row| row.get(0),
        ).optional().map_err(db_error)?.ok_or("This collection no longer exists.")?;
        if current != previous_folder_id {
            return Err("The collection moved. Reopen its settings and try again.".into());
        }
        assign(&tx, &tag_id, &folder_id)?;
        tx.commit().map_err(db_error)
    })
}

pub fn assign(conn: &Connection, tag: &str, folder: &str) -> DbResult<()> {
    if folder.is_empty() {
        conn.execute(
            "DELETE FROM collection_folder_members WHERE tag_id=?1",
            [tag],
        )
        .map_err(db_error)?;
    } else {
        let changed = conn.execute(
            "INSERT INTO collection_folder_members(tag_id,folder_id) SELECT ?1,id FROM collection_folders WHERE id=?2
             ON CONFLICT(tag_id) DO UPDATE SET folder_id=excluded.folder_id",
            params![tag, folder],
        ).map_err(db_error)?;
        if changed == 0 {
            return Err("This collection folder no longer exists. Choose another folder.".into());
        }
    }
    Ok(())
}

pub fn merge(source: &Connection, dest: &Connection) -> DbResult<HashMap<String, String>> {
    let mut ids = HashMap::new();
    for folder in list(source)? {
        let key = folder.name.to_lowercase();
        let existing: Option<String> = dest.query_row(
            "SELECT id FROM collection_folders WHERE id=?1 OR name_key=?2 ORDER BY (id=?1) DESC LIMIT 1",
            params![folder.id,key], |row| row.get(0),
        ).optional().map_err(db_error)?;
        let target = if let Some(id) = existing {
            id
        } else {
            dest.execute(
                "INSERT INTO collection_folders(id,name,name_key) VALUES(?1,?2,?3)",
                params![folder.id, folder.name, key],
            )
            .map_err(db_error)?;
            folder.id.clone()
        };
        ids.insert(folder.id, target);
    }
    Ok(ids)
}
