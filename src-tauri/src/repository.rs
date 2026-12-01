pub(crate) mod settings;

use crate::models::*;
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;
pub const SCHEMA_VERSION: i64 = 13;
pub type DbResult<T> = Result<T, String>;
pub struct Repository {
    pub conn: Connection,
}
pub(crate) fn db_error(e: rusqlite::Error) -> String {
    eprintln!("SQLite: {e}");
    "The local catalogue could not be updated. Your data has been preserved. Close other instances and try again.".into()
}
/// `Connection::backup` takes a generic progress callback; this names the "no progress" case.
pub(crate) const NO_PROGRESS: Option<fn(rusqlite::backup::Progress)> = None;
impl Repository {
    pub fn open(path: &Path) -> DbResult<Self> {
        let mut conn = Connection::open(path).map_err(db_error)?;
        conn.busy_timeout(std::time::Duration::from_secs(3))
            .map_err(db_error)?;
        conn.execute_batch("PRAGMA foreign_keys=ON;")
            .map_err(db_error)?;
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(db_error)?;
        if version > SCHEMA_VERSION {
            return Err("This catalogue was created by a newer ORGANISATION. Install that version to open it; no data was changed.".into());
        }
        if version < 1 {
            if conn
                .query_row(
                    "SELECT count(*) FROM sqlite_master WHERE type='table'",
                    [],
                    |r| r.get::<_, i64>(0),
                )
                .map_err(db_error)?
                > 0
            {
                let backup =
                    path.with_extension(format!("backup-{}.sqlite3", uuid::Uuid::new_v4()));
                conn.backup("main", &backup, NO_PROGRESS)
                    .map_err(db_error)?;
            }
            let tx = conn.transaction().map_err(db_error)?;
            tx.execute_batch(include_str!("../migrations/001_initial.sql"))
                .map_err(db_error)?;
            for (position, (id, name, color)) in [
                ("blush", "Blush", "#FAE0EE"),
                ("powder", "Powder", "#E3EBF1"),
                ("cream", "Cream", "#F5EEDB"),
            ]
            .into_iter()
            .enumerate()
            {
                tx.execute("INSERT OR IGNORE INTO sections VALUES (?1,?2,?3,?4,1,datetime('now'),datetime('now'))",params![id,name,color,position as i64]).map_err(db_error)?;
            }
            for (key, value) in [
                ("portrait_size", "96"),
                ("show_folder_action", "true"),
                ("last_view_mode", "\"all\""),
                ("last_focused_section_id", "null"),
            ] {
                tx.execute(
                    "INSERT OR IGNORE INTO settings VALUES (?1,?2,datetime('now'))",
                    params![key, value],
                )
                .map_err(db_error)?;
            }
            tx.execute_batch("PRAGMA user_version=1;")
                .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
        }
        if version < 2 {
            if version == 1 {
                let backup =
                    path.with_extension(format!("backup-v1-{}.sqlite3", uuid::Uuid::new_v4()));
                conn.backup("main", &backup, NO_PROGRESS)
                    .map_err(db_error)?;
            }
            let tx = conn.transaction().map_err(db_error)?;
            tx.execute_batch(include_str!("../migrations/002_boards.sql"))
                .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
        }
        if version < 3 {
            if version == 2 {
                let backup = path.with_extension(format!(
                    "backup-v{version}-crop-{}.sqlite3",
                    uuid::Uuid::new_v4()
                ));
                conn.backup("main", &backup, NO_PROGRESS)
                    .map_err(db_error)?;
            }
            let tx = conn.transaction().map_err(db_error)?;
            tx.execute_batch(include_str!("../migrations/003_portrait_crops.sql"))
                .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
        }
        if version < 4 {
            if version == 3 {
                let backup =
                    path.with_extension(format!("backup-v3-tags-{}.sqlite3", uuid::Uuid::new_v4()));
                conn.backup("main", &backup, NO_PROGRESS)
                    .map_err(db_error)?;
            }
            let tx = conn.transaction().map_err(db_error)?;
            tx.execute_batch(include_str!("../migrations/004_tags.sql"))
                .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
        }
        if version < 5 {
            if version == 4 {
                let backup = path.with_extension(format!(
                    "backup-v4-feedback-{}.sqlite3",
                    uuid::Uuid::new_v4()
                ));
                conn.backup("main", &backup, NO_PROGRESS)
                    .map_err(db_error)?;
            }
            let tx = conn.transaction().map_err(db_error)?;
            tx.execute_batch(include_str!("../migrations/005_feedback.sql"))
                .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
        }
        if version < 6 {
            if version == 5 {
                let backup = path
                    .with_extension(format!("backup-v5-tools-{}.sqlite3", uuid::Uuid::new_v4()));
                conn.backup("main", &backup, NO_PROGRESS)
                    .map_err(db_error)?;
            }
            let tx = conn.transaction().map_err(db_error)?;
            tx.execute_batch(include_str!("../migrations/006_catalogue_tools.sql"))
                .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
        }
        if version < 7 {
            if version == 6 {
                conn.backup(
                    "main",
                    path.with_extension(format!(
                        "backup-v6-workflows-{}.sqlite3",
                        uuid::Uuid::new_v4()
                    )),
                    NO_PROGRESS,
                )
                .map_err(db_error)?;
            }
            let tx = conn.transaction().map_err(db_error)?;
            tx.execute_batch(include_str!("../migrations/007_power_workflows.sql"))
                .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
        }
        if version < 8 {
            if version == 7 {
                conn.backup(
                    "main",
                    path.with_extension(format!(
                        "backup-v7-collections-{}.sqlite3",
                        uuid::Uuid::new_v4()
                    )),
                    NO_PROGRESS,
                )
                .map_err(db_error)?;
            }
            let tx = conn.transaction().map_err(db_error)?;
            tx.execute_batch(include_str!("../migrations/008_collection_folders.sql"))
                .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
        }
        if version < 9 {
            if version == 8 {
                conn.backup(
                    "main",
                    path.with_extension(format!(
                        "backup-v8-project-rounds-{}.sqlite3",
                        uuid::Uuid::new_v4()
                    )),
                    NO_PROGRESS,
                )
                .map_err(db_error)?;
            }
            let tx = conn.transaction().map_err(db_error)?;
            tx.execute_batch(include_str!("../migrations/009_project_rounds.sql"))
                .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
        }
        if version < 10 {
            if version == 9 {
                conn.backup(
                    "main",
                    path.with_extension(format!(
                        "backup-v9-project-boards-{}.sqlite3",
                        uuid::Uuid::new_v4()
                    )),
                    NO_PROGRESS,
                )
                .map_err(db_error)?;
            }
            let tx = conn.transaction().map_err(db_error)?;
            tx.execute_batch(include_str!("../migrations/010_project_board_items.sql"))
                .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
        }
        if version < 11 {
            if version == 10 {
                conn.backup(
                    "main",
                    path.with_extension(format!(
                        "backup-v10-pages-{}.sqlite3",
                        uuid::Uuid::new_v4()
                    )),
                    NO_PROGRESS,
                )
                .map_err(db_error)?;
            }
            let tx = conn.transaction().map_err(db_error)?;
            tx.execute_batch(include_str!("../migrations/011_catalogue_pages.sql"))
                .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
        }
        if version < 12 {
            let tx = conn.transaction().map_err(db_error)?;
            tx.execute_batch(include_str!(
                "../migrations/012_flexible_catalogue_columns.sql"
            ))
            .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
        }
        if version < 13 {
            let tx = conn.transaction().map_err(db_error)?;
            tx.execute_batch(include_str!("../migrations/013_theme_pages.sql"))
                .map_err(db_error)?;
            tx.commit().map_err(db_error)?;
        }
        let expiring:bool=conn.query_row("SELECT EXISTS(SELECT 1 FROM history_batches WHERE created_at<datetime('now','-30 days') UNION ALL SELECT 1 FROM portrait_trash WHERE expires_at<=datetime('now'))",[],|r|r.get(0)).map_err(db_error)?;
        let expired_media = if expiring {
            crate::tools::recovery_paths(&conn)?
        } else {
            Vec::new()
        };
        conn.execute_batch("DELETE FROM history_batches WHERE created_at < datetime('now','-30 days'); DELETE FROM portrait_trash WHERE expires_at <= datetime('now'); PRAGMA journal_mode=WAL;")
            .map_err(db_error)?;
        if path
            .file_name()
            .is_some_and(|name| name == "catalogue.sqlite3")
        {
            if let Ok(actual) = std::fs::canonicalize(path) {
                if let Some(root) = actual.parent() {
                    for media in expired_media {
                        crate::thumbnails::cleanup(root, &media);
                    }
                }
            }
        }
        crate::history::install(&conn)?;
        Ok(Self { conn })
    }
    pub fn snapshot(&self) -> DbResult<Snapshot> {
        let mut sections=self.conn.prepare("SELECT id,name,color,position,is_visible,created_at,updated_at FROM sections ORDER BY position,id").map_err(db_error)?;
        let sections = sections
            .query_map([], |r| {
                Ok(Section {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    color: r.get(2)?,
                    position: r.get(3)?,
                    is_visible: r.get(4)?,
                    created_at: r.get(5)?,
                    updated_at: r.get(6)?,
                })
            })
            .map_err(db_error)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_error)?;
        let mut portraits=self.conn.prepare("SELECT id,section_id,display_name,thumbnail_path,linked_folder_path,notes,sort_order,last_folder_status,last_opened_at,created_at,updated_at FROM portraits ORDER BY section_id,sort_order,id").map_err(db_error)?;
        let mut portraits = portraits
            .query_map([], |r| {
                Ok(Portrait {
                    tag_ids: Vec::new(),
                    id: r.get(0)?,
                    section_id: r.get(1)?,
                    display_name: r.get(2)?,
                    thumbnail_path: r.get(3)?,
                    linked_folder_path: r.get(4)?,
                    notes: r.get(5)?,
                    sort_order: r.get(6)?,
                    last_folder_status: r.get(7)?,
                    last_opened_at: r.get(8)?,
                    created_at: r.get(9)?,
                    updated_at: r.get(10)?,
                })
            })
            .map_err(db_error)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_error)?;
        let mut links = self
            .conn
            .prepare("SELECT portrait_id,tag_id FROM portrait_tags ORDER BY tag_id")
            .map_err(db_error)?;
        let mut tag_ids: std::collections::HashMap<String, Vec<String>> =
            std::collections::HashMap::new();
        for link in links
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(db_error)?
        {
            let (person, tag) = link.map_err(db_error)?;
            tag_ids.entry(person).or_default().push(tag);
        }
        for portrait in &mut portraits {
            portrait.tag_ids = tag_ids.remove(&portrait.id).unwrap_or_default();
        }
        let mut settings = self
            .conn
            .prepare("SELECT key,value_json FROM settings WHERE key NOT GLOB 'director_board:*'")
            .map_err(db_error)?;
        let settings = settings
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(db_error)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_error)?
            .into_iter()
            .map(|(k, v)| {
                serde_json::from_str(&v).map(|v| (k, v)).map_err(|_| {
                    "A saved setting is invalid. Restore a database backup.".to_string()
                })
            })
            .collect::<Result<_, _>>()?;
        let pages = self.catalogue_pages()?;
        Ok(Snapshot {
            pages,
            workspace: crate::tools::snapshot(self)?,
            sections,
            portraits,
            tags: self.tags_snapshot()?,
            theme_pages: self.theme_pages()?,
            settings,
        })
    }
    pub fn save(&mut self, p: PortraitInput) -> DbResult<String> {
        self.save_with_thumbnail(p, None)
    }
    pub fn save_with_thumbnail(
        &mut self,
        p: PortraitInput,
        thumbnail: Option<&str>,
    ) -> DbResult<String> {
        self.save_with_crop(p, thumbnail, None)
    }
    pub fn save_with_crop(
        &mut self,
        p: PortraitInput,
        thumbnail: Option<&str>,
        crop: Option<(&str, &str)>,
    ) -> DbResult<String> {
        if p.display_name.trim().is_empty() || p.display_name.chars().count() > 300 {
            return Err("Enter a portrait name of 1–300 characters.".into());
        }
        if p.notes.len() > 20000 {
            return Err("Notes are limited to 20,000 characters.".into());
        }
        let id = p.id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        let tx = self.conn.transaction().map_err(db_error)?;
        let old: Option<String> = tx
            .query_row("SELECT section_id FROM portraits WHERE id=?1", [&id], |r| {
                r.get(0)
            })
            .optional()
            .map_err(db_error)?;
        let order: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(sort_order)+1,0) FROM portraits WHERE section_id=?1",
                [&p.section_id],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if let Some(old) = old {
            tx.execute("UPDATE portraits SET display_name=?2,notes=?3,last_folder_status=CASE WHEN linked_folder_path IS ?4 THEN last_folder_status ELSE NULL END,linked_folder_path=?4,sort_order=CASE WHEN section_id=?5 THEN sort_order ELSE ?6 END,section_id=?5,updated_at=datetime('now') WHERE id=?1",params![id,p.display_name.trim(),p.notes,p.linked_folder_path,p.section_id,order]).map_err(db_error)?;
            if old != p.section_id {
                renumber(&tx, &old)?;
            }
        } else {
            tx.execute("INSERT INTO portraits (id,section_id,display_name,linked_folder_path,notes,sort_order,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,datetime('now'),datetime('now'))",params![id,p.section_id,p.display_name.trim(),p.linked_folder_path,p.notes,order]).map_err(db_error)?;
        }
        if let Some(path) = thumbnail {
            tx.execute(
                "UPDATE portraits SET thumbnail_path=?2 WHERE id=?1",
                params![id, path],
            )
            .map_err(db_error)?;
            tx.execute("DELETE FROM portrait_crops WHERE portrait_id=?1", [&id])
                .map_err(db_error)?;
        }
        if let Some((source, transform)) = crop {
            tx.execute(
                "INSERT INTO portrait_crops VALUES (?1,?2,?3)",
                params![id, source, transform],
            )
            .map_err(db_error)?;
        }
        if let Some(tags) = p.tag_ids {
            crate::tags::change_memberships(
                &tx,
                std::slice::from_ref(&id),
                &tags,
                crate::tags::MembershipMode::Replace,
            )?;
        }
        tx.commit().map_err(db_error)?;
        Ok(id)
    }
    pub fn delete(&mut self, id: &str) -> DbResult<Option<String>> {
        let tx = self.conn.transaction().map_err(db_error)?;
        let row: Option<(String, Option<String>)> = tx
            .query_row(
                "SELECT section_id,thumbnail_path FROM portraits WHERE id=?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(db_error)?;
        let Some((section, thumbnail)) = row else {
            return Err("This portrait no longer exists.".into());
        };
        crate::tools::archive(&tx, id)?;
        tx.execute("DELETE FROM portraits WHERE id=?1", [id])
            .map_err(db_error)?;
        renumber(&tx, &section)?;
        tx.commit().map_err(db_error)?;
        Ok(thumbnail)
    }
    pub fn settings(
        &mut self,
        sections: Vec<Section>,
        values: std::collections::HashMap<String, serde_json::Value>,
    ) -> DbResult<()> {
        self.settings_with_restores(sections, values, &[])
    }
    pub fn settings_with_restores(
        &mut self,
        sections: Vec<Section>,
        values: std::collections::HashMap<String, serde_json::Value>,
        restore_ids: &[String],
    ) -> DbResult<()> {
        settings::validate_sections(&sections)?;
        let tx = self.conn.transaction().map_err(db_error)?;
        for id in restore_ids {
            let slot: i64 = tx
                .query_row(
                    "SELECT position FROM catalogue_slots WHERE section_id=?1",
                    [id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(db_error)?
                .ok_or("Unknown column slot.")?;
            let draft = sections
                .iter()
                .find(|s| s.id == *id)
                .ok_or("Missing column details.")?;
            let inserted = tx.execute("INSERT INTO sections(id,name,color,position,is_visible,created_at,updated_at) SELECT ?1,?2,?3,?4,1,datetime('now'),datetime('now') WHERE NOT EXISTS(SELECT 1 FROM sections WHERE id=?1)",params![id,draft.name.trim(),draft.color,slot]).map_err(db_error)?;
            if inserted != 1 {
                return Err(
                    "This column slot is already in use. Reopen Catalogue settings.".into(),
                );
            }
        }
        if !sections.is_empty() {
            let page = crate::catalogue_pages::section_page(&sections[0].id);
            if sections
                .iter()
                .any(|s| crate::catalogue_pages::section_page(&s.id) != page)
            {
                return Err("Edit one catalogue page at a time.".into());
            }
            let count: i64 = tx
                .query_row(
                    "SELECT count(*) FROM catalogue_sections WHERE page_id=?1",
                    [page],
                    |r| r.get(0),
                )
                .map_err(db_error)?;
            let ids: std::collections::HashSet<_> =
                sections.iter().map(|section| &section.id).collect();
            if sections.len() as i64 != count || ids.len() as i64 != count {
                return Err("The categories changed. Close this dialog and try again.".into());
            }
        }
        for s in sections {
            let changed = tx
                .execute(
                    "UPDATE sections SET name=?2,color=?3,updated_at=CASE WHEN name!=?2 OR color!=?3 THEN datetime('now') ELSE updated_at END WHERE id=?1",
                    params![s.id, s.name.trim(), s.color],
                )
                .map_err(db_error)?;
            if changed != 1 {
                return Err("Unknown section.".into());
            }
        }
        for (key, value) in values {
            settings::validate_value(&key, &value)?;
            if key == "active_catalogue_page"
                && !tx
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM catalogue_pages WHERE id=?1)",
                        [value.as_str()],
                        |r| r.get::<_, bool>(0),
                    )
                    .map_err(db_error)?
            {
                return Err("This catalogue page no longer exists.".into());
            }
            tx.execute("INSERT INTO settings VALUES (?1,?2,datetime('now')) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at",params![key,value.to_string()]).map_err(db_error)?;
        }
        tx.commit().map_err(db_error)
    }
}
pub fn renumber(conn: &Connection, section: &str) -> DbResult<()> {
    let mut stmt = conn
        .prepare("SELECT id FROM portraits WHERE section_id=?1 ORDER BY sort_order,id")
        .map_err(db_error)?;
    let ids = stmt
        .query_map([section], |r| r.get::<_, String>(0))
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    for (i, id) in ids.iter().enumerate() {
        conn.execute(
            "UPDATE portraits SET sort_order=?2 WHERE id=?1",
            params![id, i as i64],
        )
        .map_err(db_error)?;
    }
    Ok(())
}

#[cfg(test)]
#[path = "repository_tests.rs"]
mod tests;
