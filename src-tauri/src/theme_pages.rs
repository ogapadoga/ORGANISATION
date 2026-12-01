//! Theme Pages are saved tag filters shown beside the catalogue pages.
//! They never own portraits: people stay in their home page and column, and a
//! Theme Page only stores which tags to show or hide and how the page looks.
use crate::commands::AppState;
use crate::repository::{db_error, DbResult, Repository};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

const MAX_TAGS: usize = 100;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ThemePage {
    pub id: String,
    pub name: String,
    pub match_mode: String,
    pub theme_id: Option<String>,
    pub show_tag_ids: Vec<String>,
    pub hide_tag_ids: Vec<String>,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ThemePageInput {
    pub id: Option<String>,
    pub name: String,
    pub match_mode: String,
    pub theme_id: Option<String>,
    pub show_tag_ids: Vec<String>,
    pub hide_tag_ids: Vec<String>,
}

fn theme_available(conn: &Connection, theme_id: &str) -> DbResult<bool> {
    if crate::tags::THEMES.contains(&theme_id) {
        return Ok(true);
    }
    Ok(conn
        .query_row(
            "SELECT 1 FROM tag_theme_presets WHERE id=?1",
            [theme_id],
            |r| r.get::<_, i64>(0),
        )
        .optional()
        .map_err(db_error)?
        .is_some())
}

fn tag_exists(conn: &Connection, id: &str) -> DbResult<bool> {
    conn.query_row("SELECT EXISTS(SELECT 1 FROM tags WHERE id=?1)", [id], |r| {
        r.get(0)
    })
    .map_err(db_error)
}

fn load(conn: &Connection) -> DbResult<Vec<ThemePage>> {
    let mut stmt = conn
        .prepare("SELECT id,name,match_mode,theme_id FROM theme_pages ORDER BY position,id")
        .map_err(db_error)?;
    let mut pages = stmt
        .query_map([], |r| {
            Ok(ThemePage {
                id: r.get(0)?,
                name: r.get(1)?,
                match_mode: r.get(2)?,
                theme_id: r.get(3)?,
                show_tag_ids: Vec::new(),
                hide_tag_ids: Vec::new(),
            })
        })
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    let mut links = conn
        .prepare("SELECT page_id,tag_id,role FROM theme_page_tags ORDER BY page_id,position,tag_id")
        .map_err(db_error)?;
    let mut by_page: HashMap<String, (Vec<String>, Vec<String>)> = HashMap::new();
    for link in links
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })
        .map_err(db_error)?
    {
        let (page, tag, role) = link.map_err(db_error)?;
        let entry = by_page.entry(page).or_default();
        if role == "hide" {
            entry.1.push(tag);
        } else {
            entry.0.push(tag);
        }
    }
    for page in &mut pages {
        if let Some((show, hide)) = by_page.remove(&page.id) {
            page.show_tag_ids = show;
            page.hide_tag_ids = hide;
        }
    }
    Ok(pages)
}

fn insert_links(
    tx: &Transaction<'_>,
    page_id: &str,
    show: &[String],
    hide: &[String],
) -> DbResult<()> {
    for (role, ids) in [("show", show), ("hide", hide)] {
        for (position, tag) in ids.iter().enumerate() {
            tx.execute(
                "INSERT OR IGNORE INTO theme_page_tags(page_id,tag_id,role,position) VALUES(?1,?2,?3,?4)",
                params![page_id, tag, role, position as i64],
            )
            .map_err(db_error)?;
        }
    }
    Ok(())
}

impl Repository {
    pub fn theme_pages(&self) -> DbResult<Vec<ThemePage>> {
        load(&self.conn)
    }

    fn validate_theme_page(&self, input: &ThemePageInput) -> DbResult<ThemePage> {
        let name = input.name.trim();
        if name.is_empty() || name.chars().count() > 60 || name.chars().any(char::is_control) {
            return Err("Use a Theme Page name between 1 and 60 characters.".into());
        }
        if input.match_mode != "any" && input.match_mode != "all" {
            return Err("Choose whether people need any or all of the tags.".into());
        }
        if input.show_tag_ids.is_empty() {
            return Err("Choose at least one tag to show.".into());
        }
        if input.show_tag_ids.len() > MAX_TAGS || input.hide_tag_ids.len() > MAX_TAGS {
            return Err("A Theme Page can use up to 100 tags in each list.".into());
        }
        let mut seen = HashSet::new();
        for id in input.show_tag_ids.iter().chain(&input.hide_tag_ids) {
            if !seen.insert(id.as_str()) {
                return Err("A tag can be shown or hidden, not both.".into());
            }
            if !tag_exists(&self.conn, id)? {
                return Err("A chosen tag no longer exists. Refresh and try again.".into());
            }
        }
        let theme_id = match input.theme_id.as_deref().map(str::trim) {
            None | Some("") => None,
            Some(theme) => {
                if !theme_available(&self.conn, theme)? {
                    return Err("Choose an available theme preset.".into());
                }
                Some(theme.to_string())
            }
        };
        if let Some(id) = &input.id {
            if uuid::Uuid::parse_str(id).is_err() {
                return Err("This Theme Page no longer exists.".into());
            }
        }
        Ok(ThemePage {
            id: input.id.clone().unwrap_or_default(),
            name: name.to_string(),
            match_mode: input.match_mode.clone(),
            theme_id,
            show_tag_ids: input.show_tag_ids.clone(),
            hide_tag_ids: input.hide_tag_ids.clone(),
        })
    }

    pub fn save_theme_page(&mut self, input: ThemePageInput) -> DbResult<String> {
        let mut page = self.validate_theme_page(&input)?;
        if input.id.is_some() {
            let current = load(&self.conn)?
                .into_iter()
                .find(|p| p.id == page.id)
                .ok_or("This Theme Page no longer exists.")?;
            if current == page {
                return Ok(page.id);
            }
        }
        let tx = self.conn.transaction().map_err(db_error)?;
        if input.id.is_some() {
            tx.execute(
                "UPDATE theme_pages SET name=?2,match_mode=?3,theme_id=?4,updated_at=datetime('now') WHERE id=?1",
                params![page.id, page.name, page.match_mode, page.theme_id],
            )
            .map_err(db_error)?;
            tx.execute("DELETE FROM theme_page_tags WHERE page_id=?1", [&page.id])
                .map_err(db_error)?;
        } else {
            page.id = uuid::Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO theme_pages(id,name,position,match_mode,theme_id,created_at,updated_at)
                 SELECT ?1,?2,COALESCE(MAX(position),-1)+1,?3,?4,datetime('now'),datetime('now') FROM theme_pages",
                params![page.id, page.name, page.match_mode, page.theme_id],
            )
            .map_err(db_error)?;
        }
        insert_links(&tx, &page.id, &page.show_tag_ids, &page.hide_tag_ids)?;
        tx.commit().map_err(db_error)?;
        Ok(page.id)
    }

    /// Removes only the saved filter. People, tags and catalogue pages are untouched.
    pub fn delete_theme_page(&mut self, id: &str) -> DbResult<()> {
        let changed = self
            .conn
            .execute("DELETE FROM theme_pages WHERE id=?1", [id])
            .map_err(db_error)?;
        if changed != 1 {
            return Err("This Theme Page no longer exists.".into());
        }
        Ok(())
    }
}

#[tauri::command]
pub fn save_theme_page(state: tauri::State<AppState>, input: ThemePageInput) -> DbResult<String> {
    state.with_db_label("Save Theme Page", |db| db.save_theme_page(input))
}

#[tauri::command]
pub fn delete_theme_page(state: tauri::State<AppState>, page_id: String) -> DbResult<()> {
    state.with_db_label("Delete Theme Page", |db| db.delete_theme_page(&page_id))
}

/// Additive backup merge: pages already in this catalogue win, new pages are
/// appended, and their tags follow the merged tag identities.
pub fn merge(
    source: &Connection,
    tx: &Transaction<'_>,
    tag_map: &HashMap<String, String>,
) -> DbResult<()> {
    let present: bool = source
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='theme_pages')",
            [],
            |r| r.get(0),
        )
        .map_err(db_error)?;
    if !present {
        return Ok(());
    }
    for page in load(source)? {
        if uuid::Uuid::parse_str(&page.id).is_err() {
            return Err("Invalid Theme Page in backup.".into());
        }
        let exists: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM theme_pages WHERE id=?1)",
                [&page.id],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if exists {
            continue;
        }
        let theme_id = match page.theme_id {
            Some(theme) if theme_available(tx, &theme)? => Some(theme),
            _ => None,
        };
        let match_mode = if page.match_mode == "all" {
            "all"
        } else {
            "any"
        };
        tx.execute(
            "INSERT INTO theme_pages(id,name,position,match_mode,theme_id,created_at,updated_at)
             SELECT ?1,?2,COALESCE(MAX(position),-1)+1,?3,?4,datetime('now'),datetime('now') FROM theme_pages",
            params![page.id, page.name, match_mode, theme_id],
        )
        .map_err(db_error)?;
        let mapped = |ids: &[String]| -> DbResult<Vec<String>> {
            let mut out = Vec::new();
            for id in ids {
                let target = tag_map.get(id).unwrap_or(id);
                if tag_exists(tx, target)? {
                    out.push(target.clone());
                }
            }
            Ok(out)
        };
        let show = mapped(&page.show_tag_ids)?;
        let hide = mapped(&page.hide_tag_ids)?;
        insert_links(tx, &page.id, &show, &hide)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tag(db: &Repository, id: &str) {
        db.conn
            .execute(
                "INSERT INTO tags(id,name,name_key,slug,sort_order,created_at,updated_at) VALUES(?1,?1,?1,?1,0,'','')",
                [id],
            )
            .unwrap();
    }

    fn input(id: Option<String>, show: &[&str], hide: &[&str]) -> ThemePageInput {
        ThemePageInput {
            id,
            name: "  Gothic  ".into(),
            match_mode: "any".into(),
            theme_id: Some("gothic".into()),
            show_tag_ids: show.iter().map(|s| s.to_string()).collect(),
            hide_tag_ids: hide.iter().map(|s| s.to_string()).collect(),
        }
    }

    #[test]
    fn theme_pages_validate_save_and_undo_without_touching_people() {
        let directory = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&directory.path().join("db")).unwrap();
        for id in ["a", "b", "c"] {
            tag(&db, id);
        }
        db.conn
            .execute(
                "INSERT INTO portraits(id,section_id,display_name,created_at,updated_at) VALUES('p','blush','Ada','','')",
                [],
            )
            .unwrap();
        db.conn
            .execute("INSERT INTO portrait_tags VALUES('p','a',0)", [])
            .unwrap();

        assert!(db.save_theme_page(input(None, &[], &[])).is_err());
        assert!(db.save_theme_page(input(None, &["a"], &["a"])).is_err());
        assert!(db.save_theme_page(input(None, &["missing"], &[])).is_err());
        let mut bad_theme = input(None, &["a"], &[]);
        bad_theme.theme_id = Some("nope".into());
        assert!(db.save_theme_page(bad_theme).is_err());
        let mut bad_mode = input(None, &["a"], &[]);
        bad_mode.match_mode = "some".into();
        assert!(db.save_theme_page(bad_mode).is_err());
        let mut long = input(None, &["a"], &[]);
        long.name = "x".repeat(61);
        assert!(db.save_theme_page(long).is_err());

        let id = crate::history::scope(&mut db, "Save Theme Page", |db| {
            db.save_theme_page(input(None, &["a", "b"], &["c"]))
        })
        .unwrap();
        let pages = db.theme_pages().unwrap();
        assert_eq!(pages.len(), 1);
        assert_eq!(pages[0].name, "Gothic");
        assert_eq!(pages[0].show_tag_ids, ["a", "b"]);
        assert_eq!(pages[0].hide_tag_ids, ["c"]);
        assert_eq!(db.snapshot().unwrap().theme_pages, pages);

        let mut edit = input(Some(id.clone()), &["b"], &[]);
        edit.match_mode = "all".into();
        edit.theme_id = None;
        crate::history::scope(&mut db, "Save Theme Page", |db| db.save_theme_page(edit)).unwrap();
        let edited = &db.theme_pages().unwrap()[0];
        assert_eq!(
            (edited.match_mode.as_str(), edited.theme_id.as_deref()),
            ("all", None)
        );
        assert_eq!(edited.show_tag_ids, ["b"]);
        crate::history::travel(&mut db, false).unwrap();
        assert_eq!(db.theme_pages().unwrap(), pages);

        // Deleting a tag removes it from pages; undo brings it back.
        crate::history::scope(&mut db, "Delete tag", |db| db.delete_tag("b")).unwrap();
        assert_eq!(db.theme_pages().unwrap()[0].show_tag_ids, ["a"]);
        crate::history::travel(&mut db, false).unwrap();
        assert_eq!(db.theme_pages().unwrap()[0].show_tag_ids, ["a", "b"]);

        // Merging tags keeps the page filtering by the surviving tag.
        db.merge_tags("a", "c").unwrap();
        let merged = &db.theme_pages().unwrap()[0];
        assert_eq!(merged.show_tag_ids, ["b"]);
        assert_eq!(merged.hide_tag_ids, ["c"]);

        crate::history::scope(&mut db, "Delete Theme Page", |db| db.delete_theme_page(&id))
            .unwrap();
        assert!(db.theme_pages().unwrap().is_empty());
        assert!(db.delete_theme_page(&id).is_err());
        let snapshot = db.snapshot().unwrap();
        assert_eq!(snapshot.portraits.len(), 1);
        assert_eq!(snapshot.tags.tags.len(), 2);
        crate::history::travel(&mut db, false).unwrap();
        assert_eq!(db.theme_pages().unwrap().len(), 1);
    }

    #[test]
    fn backups_merge_new_theme_pages_once_and_map_tags() {
        let directory = tempfile::tempdir().unwrap();
        let mut source = Repository::open(&directory.path().join("source")).unwrap();
        for id in ["a", "b"] {
            tag(&source, id);
        }
        let id = source
            .save_theme_page(input(None, &["a", "b"], &[]))
            .unwrap();
        let mut destination = Repository::open(&directory.path().join("destination")).unwrap();
        tag(&destination, "local-a");
        let map = HashMap::from([("a".to_string(), "local-a".to_string())]);
        let tx = destination.conn.transaction().unwrap();
        merge(&source.conn, &tx, &map).unwrap();
        merge(&source.conn, &tx, &map).unwrap();
        tx.commit().unwrap();
        let pages = destination.theme_pages().unwrap();
        assert_eq!(pages.len(), 1);
        assert_eq!(pages[0].id, id);
        assert_eq!(pages[0].show_tag_ids, ["local-a"]);
    }

    #[test]
    fn version_twelve_catalogues_gain_theme_pages() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("db");
        {
            let db = Repository::open(&path).unwrap();
            db.conn
                .execute_batch(
                    "DROP TABLE theme_page_tags; DROP TABLE theme_pages; PRAGMA user_version=12;",
                )
                .unwrap();
        }
        let db = Repository::open(&path).unwrap();
        assert!(db.theme_pages().unwrap().is_empty());
        let version: i64 = db
            .conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(version, crate::repository::SCHEMA_VERSION);
    }
}
