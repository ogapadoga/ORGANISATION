use crate::{
    commands::AppState,
    models::{Portrait, PortraitInput},
    repository::{db_error, DbResult, Repository},
};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    #[serde(flatten)]
    pub item: Portrait,
    pub display_title: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    fn input(id: Option<String>) -> PortraitInput {
        PortraitInput {
            id,
            tag_ids: None,
            section_id: "boards".into(),
            display_name: "Original full name must survive".into(),
            linked_folder_path: Some("D:\\Unplugged Ω".into()),
            notes: "searchable notes".into(),
        }
    }
    #[test]
    fn installing_photo_updates_only_image_and_timestamp() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&dir.path().join("db")).unwrap();
        let id = db
            .save_board(input(None), "Keep Title", Some("old.png"))
            .unwrap();
        let before = serde_json::to_value(&db.boards().unwrap()[0]).unwrap();
        assert_eq!(
            db.replace_board_thumbnail(&id, "new.png")
                .unwrap()
                .as_deref(),
            Some("old.png")
        );
        let mut after = serde_json::to_value(&db.boards().unwrap()[0]).unwrap();
        assert_eq!(after["thumbnailPath"], "new.png");
        after["thumbnailPath"] = before["thumbnailPath"].clone();
        after["updatedAt"] = before["updatedAt"].clone();
        assert_eq!(after, before);
        assert!(db.replace_board_thumbnail("missing", "bad.png").is_err());
        assert_eq!(db.boards().unwrap().len(), 1);
    }

    #[test]
    fn board_crud_order_and_restart_preserve_portraits() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("db");
        let mut db = Repository::open(&path).unwrap();
        let portrait = db
            .save(PortraitInput {
                tag_ids: None,
                section_id: "cream".into(),
                ..input(None)
            })
            .unwrap();
        let before = serde_json::to_value(db.snapshot().unwrap()).unwrap();
        let a = db
            .save_board(input(None), "Brand Vision Board", None)
            .unwrap();
        let b = db
            .save_board(input(None), "Creative Project Notes", None)
            .unwrap();
        let c = db
            .save_board(input(None), "Client Welcome Flow", None)
            .unwrap();
        db.move_board(&c, Some(&a)).unwrap();
        assert_eq!(
            db.boards()
                .unwrap()
                .iter()
                .map(|p| p.item.id.clone())
                .collect::<Vec<_>>(),
            vec![c.clone(), a.clone(), b.clone()]
        );
        assert!(db.move_board(&b, Some("absent")).is_err());
        assert!(db
            .save_board(input(Some("absent".into())), "Should Not Insert", None)
            .is_err());
        assert!(db.save_board(input(None), " ", None).is_err());
        db.save_board(input(Some(a.clone())), "Changed Display Title", None)
            .unwrap();
        db.delete_board(&b).unwrap();
        assert_eq!(
            serde_json::to_value(db.snapshot().unwrap()).unwrap(),
            before
        );
        drop(db);
        let db = Repository::open(&path).unwrap();
        assert_eq!(db.snapshot().unwrap().portraits[0].id, portrait);
        let items = db.boards().unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!(items[1].display_title, "Changed Display Title");
        assert_eq!(
            items[1].item.display_name,
            "Original full name must survive"
        );
        assert_eq!(
            items[1].item.linked_folder_path.as_deref(),
            Some("D:\\Unplugged Ω")
        );
    }
    #[test]
    fn migration_backs_up_v1_without_changing_existing_rows() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("db.sqlite3");
        let mut db = Repository::open(&path).unwrap();
        db.save(PortraitInput {
            tag_ids: None,
            section_id: "blush".into(),
            ..input(None)
        })
        .unwrap();
        let before = serde_json::to_value(db.snapshot().unwrap()).unwrap();
        db.conn
            .execute_batch("DROP TABLE feedback_notes; DROP TABLE portrait_tags; DROP TABLE tags; DROP TABLE tag_theme_presets; DROP TABLE board_items; PRAGMA user_version=1;")
            .unwrap();
        drop(db);
        let db = Repository::open(&path).unwrap();
        assert_eq!(
            serde_json::to_value(db.snapshot().unwrap()).unwrap(),
            before
        );
        assert!(db.boards().unwrap().is_empty());
        let backups: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|p| p.to_string_lossy().contains("backup-v1"))
            .collect();
        assert_eq!(backups.len(), 1);
        let backup = rusqlite::Connection::open(&backups[0]).unwrap();
        assert_eq!(
            backup
                .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            1
        );
        assert_eq!(
            backup
                .query_row("SELECT COUNT(*) FROM portraits", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            1
        );
        drop(backup);
        drop(db);
        Repository::open(&path).unwrap();
        assert_eq!(
            std::fs::read_dir(dir.path())
                .unwrap()
                .filter(|e| e
                    .as_ref()
                    .unwrap()
                    .path()
                    .to_string_lossy()
                    .contains("backup-v1"))
                .count(),
            1
        );
    }
    #[test]
    fn replaced_board_covers_survive_undo_restart_and_expire_only_when_unreferenced() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("catalogue");
        std::fs::create_dir_all(root.join("thumbnails")).unwrap();
        let first = root
            .join("thumbnails")
            .join(format!("{}.png", uuid::Uuid::new_v4()));
        let second = root
            .join("thumbnails")
            .join(format!("{}.png", uuid::Uuid::new_v4()));
        std::fs::write(&first, b"first managed cover").unwrap();
        std::fs::write(&second, b"second managed cover").unwrap();
        let source = dir.path().join("original.png");
        std::fs::write(&source, b"untouched original").unwrap();
        let path = root.join("catalogue.sqlite3");
        let mut db = Repository::open(&path).unwrap();
        let id = crate::history::scope(&mut db, "First board cover", |db| {
            db.save_board(input(None), "Retained board", first.to_str())
        })
        .unwrap();
        crate::history::scope(&mut db, "Replace board cover", |db| {
            db.save_board(input(Some(id.clone())), "Retained board", second.to_str())
        })
        .unwrap();
        crate::thumbnails::cleanup(&root, first.to_str().unwrap());
        assert_eq!(std::fs::read(&first).unwrap(), b"first managed cover");
        crate::history::travel(&mut db, false).unwrap();
        assert_eq!(
            db.boards().unwrap()[0].item.thumbnail_path.as_deref(),
            first.to_str()
        );
        crate::thumbnails::cleanup(&root, second.to_str().unwrap());
        assert!(second.exists());
        drop(db);
        let mut db = Repository::open(&path).unwrap();
        assert_eq!(
            db.boards().unwrap()[0].item.thumbnail_path.as_deref(),
            first.to_str()
        );
        crate::history::travel(&mut db, true).unwrap();
        assert_eq!(
            db.boards().unwrap()[0].item.thumbnail_path.as_deref(),
            second.to_str()
        );
        db.conn
            .execute_batch("UPDATE history_batches SET created_at=datetime('now','-31 days');")
            .unwrap();
        drop(db);
        let db = Repository::open(&path).unwrap();
        assert!(db.snapshot().unwrap().workspace.history.is_empty());
        assert!(!first.exists());
        assert_eq!(std::fs::read(second).unwrap(), b"second managed cover");
        assert_eq!(std::fs::read(source).unwrap(), b"untouched original");
    }
    #[test]
    fn cover_cache_and_card_deletion_preserve_source_and_linked_files() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("app");
        std::fs::create_dir(&root).unwrap();
        let source = dir.path().join("cover.png");
        image::RgbImage::from_pixel(1800, 700, image::Rgb([225, 202, 187]))
            .save(&source)
            .unwrap();
        let bytes = std::fs::read(&source).unwrap();
        let cover = crate::thumbnails::import_cover(&root, &source).unwrap();
        assert_eq!(image::open(&cover).unwrap().width(), 1600);
        let sentinel = dir.path().join("precious.txt");
        std::fs::write(&sentinel, b"keep").unwrap();
        let mut db = Repository::open(&root.join("db")).unwrap();
        let id = db
            .save_board(
                PortraitInput {
                    linked_folder_path: Some(dir.path().to_string_lossy().into()),
                    ..input(None)
                },
                "Source Remains Safe",
                cover.to_str(),
            )
            .unwrap();
        let owned = db.delete_board(&id).unwrap().unwrap();
        crate::thumbnails::cleanup(&root, &owned);
        assert!(!cover.exists());
        assert_eq!(std::fs::read(&source).unwrap(), bytes);
        assert_eq!(std::fs::read(&sentinel).unwrap(), b"keep");
    }
}

impl Repository {
    pub fn replace_board_thumbnail(&mut self, id: &str, path: &str) -> DbResult<Option<String>> {
        let tx = self.conn.transaction().map_err(db_error)?;
        let old = tx
            .query_row(
                "SELECT thumbnail_path FROM board_items WHERE id=?1",
                [id],
                |r| r.get(0),
            )
            .map_err(|_| "This item no longer exists.".to_string())?;
        let changed = tx.execute("UPDATE board_items SET thumbnail_path=?2,updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=?1", params![id, path]).map_err(db_error)?;
        if changed != 1 {
            return Err("This item no longer exists.".into());
        }
        tx.commit().map_err(db_error)?;
        Ok(old)
    }

    pub fn boards(&self) -> DbResult<Vec<Board>> {
        let mut stmt = self.conn.prepare("SELECT id,display_name,display_title,thumbnail_path,linked_folder_path,notes,sort_order,last_folder_status,last_opened_at,created_at,updated_at FROM board_items ORDER BY sort_order,id").map_err(db_error)?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Board {
                    item: Portrait {
                        tag_ids: Vec::new(),
                        id: r.get(0)?,
                        section_id: "boards".into(),
                        display_name: r.get(1)?,
                        thumbnail_path: r.get(3)?,
                        linked_folder_path: r.get(4)?,
                        notes: r.get(5)?,
                        sort_order: r.get(6)?,
                        last_folder_status: r.get(7)?,
                        last_opened_at: r.get(8)?,
                        created_at: r.get(9)?,
                        updated_at: r.get(10)?,
                    },
                    display_title: r.get(2)?,
                })
            })
            .map_err(db_error)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_error)
    }
    pub fn save_board(
        &mut self,
        p: PortraitInput,
        title: &str,
        cover: Option<&str>,
    ) -> DbResult<String> {
        if p.display_name.trim().is_empty()
            || p.display_name.chars().count() > 300
            || p.notes.len() > 20000
        {
            return Err(
                "Enter a name of 1–300 characters and notes up to 20,000 characters.".into(),
            );
        }
        if title.trim().is_empty() || title.chars().count() > 90 {
            return Err(
                "Enter a short display title of 1–90 characters; three words work best.".into(),
            );
        }
        let tx = self.conn.transaction().map_err(db_error)?;
        let id = if let Some(id) = p.id {
            let changed=tx.execute("UPDATE board_items SET display_name=?2,display_title=?3,notes=?4,last_folder_status=CASE WHEN linked_folder_path IS ?5 THEN last_folder_status ELSE NULL END,linked_folder_path=?5,thumbnail_path=COALESCE(?6,thumbnail_path),updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=?1",params![id,p.display_name.trim(),title.trim(),p.notes,p.linked_folder_path,cover]).map_err(db_error)?;
            if changed != 1 {
                return Err("This item no longer exists.".into());
            }
            id
        } else {
            let id = uuid::Uuid::new_v4().to_string();
            tx.execute("INSERT INTO board_items (id,display_name,display_title,notes,linked_folder_path,thumbnail_path,sort_order,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,(SELECT COALESCE(MAX(sort_order)+1,0) FROM board_items),strftime('%Y-%m-%d %H:%M:%f','now'),strftime('%Y-%m-%d %H:%M:%f','now'))", params![id,p.display_name.trim(),title.trim(),p.notes,p.linked_folder_path,cover]).map_err(db_error)?;
            id
        };
        tx.commit().map_err(db_error)?;
        Ok(id)
    }
    pub fn delete_board(&mut self, id: &str) -> DbResult<Option<String>> {
        let tx = self.conn.transaction().map_err(db_error)?;
        let path: Option<Option<String>> = tx
            .query_row(
                "SELECT thumbnail_path FROM board_items WHERE id=?1",
                [id],
                |r| r.get(0),
            )
            .optional()
            .map_err(db_error)?;
        tx.execute("DELETE FROM board_items WHERE id=?1", [id])
            .map_err(db_error)?;
        tx.commit().map_err(db_error)?;
        Ok(path.flatten())
    }
    pub fn move_board(&mut self, id: &str, before: Option<&str>) -> DbResult<()> {
        if before == Some(id) {
            return Ok(());
        }
        let tx = self.conn.transaction().map_err(db_error)?;
        let mut ids = {
            let mut stmt = tx
                .prepare("SELECT id FROM board_items ORDER BY sort_order,id")
                .map_err(db_error)?;
            let rows = stmt
                .query_map([], |r| r.get::<_, String>(0))
                .map_err(db_error)?;
            rows.collect::<Result<Vec<_>, _>>().map_err(db_error)?
        };
        let old = ids
            .iter()
            .position(|x| x == id)
            .ok_or("This item no longer exists.")?;
        ids.remove(old);
        let index = match before {
            Some(b) => ids
                .iter()
                .position(|x| x == b)
                .ok_or("The destination no longer exists.")?,
            None => ids.len(),
        };
        ids.insert(index, id.into());
        for (index, key) in ids.iter().enumerate() {
            tx.execute(
                "UPDATE board_items SET sort_order=?2 WHERE id=?1",
                params![key, index as i64],
            )
            .map_err(db_error)?;
        }
        tx.execute(
            "UPDATE board_items SET updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=?1",
            [id],
        )
        .map_err(db_error)?;
        tx.commit().map_err(db_error)
    }
}

#[tauri::command]
pub fn load_boards(state: tauri::State<AppState>) -> DbResult<Vec<Board>> {
    state.with_db(|db| db.boards())
}
#[tauri::command]
pub fn move_board(
    state: tauri::State<AppState>,
    id: String,
    before_id: Option<String>,
) -> DbResult<()> {
    state.with_db(|db| db.move_board(&id, before_id.as_deref()))
}
#[tauri::command]
pub fn delete_board(state: tauri::State<AppState>, id: String) -> DbResult<()> {
    let _files = crate::library_lock::operation()?;
    if let Some(path) = state.with_db(|db| db.delete_board(&id))? {
        crate::thumbnails::cleanup(&state.root, &path);
    }
    Ok(())
}
#[tauri::command]
pub async fn save_board(
    app: tauri::AppHandle,
    input: PortraitInput,
    display_title: String,
    thumbnail_source: Option<String>,
) -> DbResult<String> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        let state = app.state::<AppState>();
        let cover = thumbnail_source
            .map(|p| crate::thumbnails::import_cover(&state.root, std::path::Path::new(&p)))
            .transpose()?;
        let result = state.with_db(|db| {
            let old = if let Some(id) = &input.id {
                db.conn
                    .query_row(
                        "SELECT thumbnail_path FROM board_items WHERE id=?1",
                        [id],
                        |r| r.get::<_, Option<String>>(0),
                    )
                    .map_err(|_| "This item no longer exists.".to_string())?
            } else {
                None
            };
            let id = db.save_board(
                input,
                &display_title,
                cover
                    .as_ref()
                    .map(|p| p.to_str().ok_or("Invalid cover path."))
                    .transpose()?,
            )?;
            Ok((id, old))
        });
        match result {
            Ok((id, old)) => {
                if cover.is_some() {
                    if let Some(old) = old {
                        crate::thumbnails::cleanup(&state.root, &old);
                    }
                }
                Ok(id)
            }
            Err(e) => {
                if let Some(path) = cover {
                    crate::thumbnails::cleanup(&state.root, &path.to_string_lossy());
                }
                Err(e)
            }
        }
    })
    .await
    .map_err(|_| "Cover import was interrupted. Please retry.".to_string())?
}
