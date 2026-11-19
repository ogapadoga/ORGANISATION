use crate::commands::AppState;
use crate::repository::{db_error, DbResult, Repository};
use rusqlite::{params, Connection, Transaction};
use serde::{Deserialize, Serialize};

#[derive(Serialize)]
pub struct CataloguePage {
    pub id: String,
    pub name: String,
}

pub fn section_page(id: &str) -> &str {
    id.split_once("--").map_or("main", |(page, _)| page)
}

pub fn valid_page_id(id: &str) -> bool {
    id == "main" || uuid::Uuid::parse_str(id).is_ok()
}

fn starter_slot(slot: &str) -> Option<i64> {
    match slot {
        "blush" => Some(0),
        "powder" => Some(1),
        "cream" => Some(2),
        _ => None,
    }
}

pub fn custom_section(id: &str) -> bool {
    id.split_once("--")
        .is_some_and(|(page, column)| valid_page_id(page) && uuid::Uuid::parse_str(column).is_ok())
}

pub fn valid_section_id(id: &str) -> bool {
    match id.split_once("--") {
        Some((page, slot)) => {
            custom_section(id)
                || (page != "main" && valid_page_id(page) && starter_slot(slot).is_some())
        }
        None => starter_slot(id).is_some(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewColumn {
    name: String,
    color: String,
    starter_slot: Option<String>,
}

fn insert_column(tx: &Transaction<'_>, page: &str, column: &NewColumn) -> DbResult<()> {
    crate::repository::settings::validate_column(&column.name, &column.color)?;
    let (id, position) = if let Some(slot) = column.starter_slot.as_deref() {
        let position = starter_slot(slot).ok_or("Unknown starter column.")?;
        let id = if page == "main" {
            slot.to_string()
        } else {
            format!("{page}--{slot}")
        };
        (id, position)
    } else {
        let position: i64 = tx
            .query_row(
                "SELECT MAX(COALESCE(MAX(position),2),2)+1
             FROM sections JOIN catalogue_sections ON id=section_id WHERE page_id=?1",
                [page],
                |row| row.get(0),
            )
            .map_err(db_error)?;
        (format!("{page}--{}", uuid::Uuid::new_v4()), position)
    };
    tx.execute(
        "INSERT INTO sections(id,name,color,position,is_visible,created_at,updated_at)
         VALUES(?1,?2,?3,?4,1,datetime('now'),datetime('now'))",
        params![id, column.name.trim(), column.color, position],
    )
    .map_err(db_error)?;
    Ok(())
}

impl Repository {
    pub fn catalogue_pages(&self) -> DbResult<Vec<CataloguePage>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id,name FROM catalogue_pages ORDER BY position,id")
            .map_err(db_error)?;
        let rows = stmt
            .query_map([], |r| {
                Ok(CataloguePage {
                    id: r.get(0)?,
                    name: r.get(1)?,
                })
            })
            .map_err(db_error)?;
        rows.collect::<Result<_, _>>().map_err(db_error)
    }

    fn create_page(&mut self, name: &str, columns: Option<Vec<NewColumn>>) -> DbResult<String> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 60 {
            return Err("Use a page name between 1 and 60 characters.".into());
        }
        let tx = self.conn.transaction().map_err(db_error)?;
        let id = uuid::Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO catalogue_pages(id,name,position)
             SELECT ?1,?2,COALESCE(MAX(position),-1)+1 FROM catalogue_pages",
            params![id, name],
        )
        .map_err(db_error)?;
        if let Some(columns) = columns {
            if columns.is_empty() {
                return Err("Keep at least one colour column.".into());
            }
            for column in columns {
                insert_column(&tx, &id, &column)?;
            }
        } else {
            tx.execute("INSERT INTO sections(id,name,color,position,is_visible,created_at,updated_at)
            SELECT section_id, CASE position WHEN 0 THEN 'Blush' WHEN 1 THEN 'Powder' ELSE 'Cream' END,
            CASE position WHEN 0 THEN '#FAE0EE' WHEN 1 THEN '#E3EBF1' ELSE '#F5EEDB' END, position,1,datetime('now'),datetime('now')
            FROM catalogue_slots WHERE page_id=?1", [&id]).map_err(db_error)?;
        }
        tx.execute("INSERT OR REPLACE INTO settings VALUES ('active_catalogue_page',?1,datetime('now')),('last_view_mode','\"all\"',datetime('now')),('last_focused_section_id','null',datetime('now'))",[serde_json::json!(id).to_string()]).map_err(db_error)?;
        tx.commit().map_err(db_error)?;
        Ok(id)
    }

    fn rename_page(&mut self, id: &str, name: &str) -> DbResult<()> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 60 {
            return Err("Use a page name between 1 and 60 characters.".into());
        }
        let changed = self
            .conn
            .execute(
                "UPDATE catalogue_pages SET name=?2 WHERE id=?1",
                params![id, name],
            )
            .map_err(db_error)?;
        if changed != 1 {
            return Err("This catalogue page no longer exists.".into());
        }
        Ok(())
    }

    /// Only an empty page can be deleted, so portraits and saved inboxes are never discarded.
    fn delete_page(&mut self, id: &str) -> DbResult<()> {
        if id == "main" {
            return Err("The main catalogue page cannot be deleted.".into());
        }
        let tx = self.conn.transaction().map_err(db_error)?;
        let exists: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM catalogue_pages WHERE id=?1)",
                [id],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if !exists {
            return Err("This catalogue page no longer exists.".into());
        }
        let (portraits, inboxes): (i64, i64) = tx
            .query_row(
                "SELECT (SELECT count(*) FROM portraits p JOIN catalogue_sections c ON c.section_id=p.section_id WHERE c.page_id=?1),
                        (SELECT count(*) FROM intake_batches b JOIN catalogue_sections c ON c.section_id=b.section_id WHERE c.page_id=?1)",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(db_error)?;
        if portraits > 0 {
            return Err(format!(
                "This page still has {portraits} portrait{}. Move or delete them first.",
                if portraits == 1 { "" } else { "s" }
            ));
        }
        if inboxes > 0 {
            return Err(
                "This page has saved Studio import inboxes. Move them to another column first."
                    .into(),
            );
        }
        tx.execute(
            "DELETE FROM sections WHERE id IN (SELECT section_id FROM catalogue_sections WHERE page_id=?1)",
            [id],
        )
        .map_err(db_error)?;
        tx.execute("DELETE FROM catalogue_pages WHERE id=?1", [id])
            .map_err(db_error)?;
        let active: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM settings WHERE key='active_catalogue_page' AND value_json=?1)",
                [serde_json::json!(id).to_string()],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if active {
            tx.execute("INSERT OR REPLACE INTO settings VALUES ('active_catalogue_page','\"main\"',datetime('now')),('last_view_mode','\"all\"',datetime('now')),('last_focused_section_id','null',datetime('now'))", []).map_err(db_error)?;
        }
        tx.commit().map_err(db_error)
    }

    pub(crate) fn create_column(
        &mut self,
        page_id: &str,
        name: String,
        color: String,
    ) -> DbResult<()> {
        let tx = self.conn.transaction().map_err(db_error)?;
        let exists: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM catalogue_pages WHERE id=?1)",
                [page_id],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if !exists {
            return Err("This catalogue page no longer exists.".into());
        }
        insert_column(
            &tx,
            page_id,
            &NewColumn {
                name,
                color,
                starter_slot: None,
            },
        )?;
        tx.commit().map_err(db_error)
    }
}

#[tauri::command]
pub fn create_catalogue_page(
    state: tauri::State<AppState>,
    name: String,
    columns: Option<Vec<NewColumn>>,
) -> DbResult<String> {
    state.with_db_label("Create catalogue page", |db| db.create_page(&name, columns))
}

#[tauri::command]
pub fn rename_catalogue_page(
    state: tauri::State<AppState>,
    page_id: String,
    name: String,
) -> DbResult<()> {
    state.with_db_label("Rename catalogue page", |db| {
        db.rename_page(&page_id, &name)
    })
}

#[tauri::command]
pub fn delete_catalogue_page(state: tauri::State<AppState>, page_id: String) -> DbResult<()> {
    state.with_db_label("Delete catalogue page", |db| db.delete_page(&page_id))
}

#[tauri::command]
pub fn create_catalogue_column(
    state: tauri::State<AppState>,
    page_id: String,
    name: String,
    color: String,
) -> DbResult<()> {
    state.with_db_label("Add colour column", |db| {
        db.create_column(&page_id, name, color)
    })
}

// Existing columns keep their local names, colours and order. New pages carry their full layout.
pub fn import_missing_pages(source: &Connection, tx: &Transaction<'_>) -> DbResult<()> {
    let has_pages:bool=source.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='catalogue_pages')",[],|r|r.get(0)).map_err(db_error)?;
    if !has_pages {
        return Ok(());
    }
    let mut stmt = source
        .prepare("SELECT id,name FROM catalogue_pages ORDER BY position,id")
        .map_err(db_error)?;
    let pages = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(db_error)?;
    for page in pages {
        let (id, name) = page.map_err(db_error)?;
        if !valid_page_id(&id) {
            return Err("Invalid catalogue page in backup.".into());
        }
        let added = tx
            .execute(
                "INSERT OR IGNORE INTO catalogue_pages(id,name,position)
             SELECT ?1,?2,COALESCE(MAX(position),-1)+1 FROM catalogue_pages",
                params![id, name],
            )
            .map_err(db_error)?;
        let mut columns = source
            .prepare(
                "SELECT id,name,color,s.position,is_visible,created_at,updated_at
             FROM sections s JOIN catalogue_sections ON section_id=id WHERE page_id=?1 ORDER BY s.position,id",
            )
            .map_err(db_error)?;
        let mut rows = columns.query([&id]).map_err(db_error)?;
        let mut count = 0;
        while let Some(row) = rows.next().map_err(db_error)? {
            let column_id: String = row.get(0).map_err(db_error)?;
            if added == 0 && !custom_section(&column_id) {
                continue;
            }
            let mut fields = (0..7)
                .map(|n| row.get::<_, rusqlite::types::Value>(n))
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_error)?;
            if added == 0 {
                let position: i64 = tx
                    .query_row(
                        "SELECT MAX(COALESCE(MAX(position),2),2)+1
                     FROM sections JOIN catalogue_sections ON id=section_id WHERE page_id=?1",
                        [&id],
                        |row| row.get(0),
                    )
                    .map_err(db_error)?;
                fields[3] = position.into();
            }
            tx.execute(
                "INSERT INTO sections VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
                rusqlite::params_from_iter(fields),
            )
            .map_err(db_error)?;
            count += 1;
        }
        if added != 0 && count == 0 {
            return Err("A catalogue page has no remaining columns.".into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_rename_and_only_empty_pages_delete_with_undo() {
        let directory = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&directory.path().join("db")).unwrap();
        let page = db.create_page("Casting", None).unwrap();
        let names = |db: &Repository| {
            db.catalogue_pages()
                .unwrap()
                .into_iter()
                .map(|p| p.name)
                .collect::<Vec<_>>()
        };
        assert!(db.rename_page(&page, "   ").is_err());
        assert!(db.rename_page("missing", "Gone").is_err());
        db.rename_page(&page, "  Spring casting ").unwrap();
        db.rename_page("main", "Everyone").unwrap();
        assert_eq!(names(&db), ["Everyone", "Spring casting"]);

        assert!(db.delete_page("main").is_err());
        let column = format!("{page}--blush");
        db.conn
            .execute(
                "INSERT INTO portraits(id,section_id,display_name,created_at,updated_at) VALUES('p',?1,'Ada','','')",
                [&column],
            )
            .unwrap();
        assert!(db.delete_page(&page).unwrap_err().contains("1 portrait."));
        db.conn
            .execute("DELETE FROM portraits WHERE id='p'", [])
            .unwrap();
        db.conn
            .execute(
                "INSERT INTO intake_batches(id,root,section_id) VALUES('b','inbox',?1)",
                [&column],
            )
            .unwrap();
        assert!(db.delete_page(&page).unwrap_err().contains("inboxes"));
        db.conn
            .execute("DELETE FROM intake_batches WHERE id='b'", [])
            .unwrap();

        crate::history::scope(&mut db, "Delete catalogue page", |db| db.delete_page(&page))
            .unwrap();
        assert_eq!(names(&db), ["Everyone"]);
        let snapshot = db.snapshot().unwrap();
        assert!(snapshot
            .sections
            .iter()
            .all(|s| section_page(&s.id) == "main"));
        assert_eq!(snapshot.settings["active_catalogue_page"], "main");

        crate::history::travel(&mut db, false).unwrap();
        assert_eq!(names(&db), ["Everyone", "Spring casting"]);
        assert_eq!(
            db.snapshot()
                .unwrap()
                .sections
                .iter()
                .filter(|s| section_page(&s.id) == page)
                .count(),
            3
        );
    }

    #[test]
    fn custom_columns_can_be_saved_removed_and_merged_on_existing_pages() {
        let directory = tempfile::tempdir().unwrap();
        let mut source = Repository::open(&directory.path().join("source")).unwrap();
        assert!(source.create_page("Empty", Some(vec![])).is_err());
        let page = source
            .create_page(
                "Casting",
                Some(vec![NewColumn {
                    name: "Shortlist".into(),
                    color: "#aabbee".into(),
                    starter_slot: None,
                }]),
            )
            .unwrap();
        let first = |db: &Repository| {
            db.snapshot()
                .unwrap()
                .sections
                .into_iter()
                .find(|s| section_page(&s.id) == page)
                .unwrap()
                .id
        };
        let first_id = first(&source);
        assert!(source.delete_section(&first_id, None, 0).is_err());
        for i in 2..=5 {
            source
                .create_column(&page, format!("Column {i}"), "#eeddcc".into())
                .unwrap();
        }
        let mut sections: Vec<_> = source
            .snapshot()
            .unwrap()
            .sections
            .into_iter()
            .filter(|s| section_page(&s.id) == page)
            .collect();
        assert_eq!(sections.len(), 5);
        sections[4].name = "Reviewed".into();
        let id = sections[4].id.clone();
        source
            .settings(
                sections,
                [
                    (format!("portrait_columns_{id}"), serde_json::json!(2)),
                    ("last_focused_section_id".into(), serde_json::json!(id)),
                ]
                .into(),
            )
            .unwrap();
        source.delete_section(&first_id, None, 0).unwrap();
        let mut destination = Repository::open(&directory.path().join("destination")).unwrap();
        destination
            .conn
            .execute(
                "INSERT INTO catalogue_pages VALUES(?1,'Local page',1)",
                [&page],
            )
            .unwrap();
        let tx = destination.conn.transaction().unwrap();
        import_missing_pages(&source.conn, &tx).unwrap();
        import_missing_pages(&source.conn, &tx).unwrap();
        tx.commit().unwrap();
        let copy = destination.snapshot().unwrap();
        assert_eq!(copy.sections.len(), 7);
        assert_eq!(copy.pages[1].name, "Local page");
        assert_eq!(
            copy.sections
                .iter()
                .find(|column| column.id == id)
                .unwrap()
                .name,
            "Reviewed"
        );
    }

    #[test]
    fn columns_are_independent_and_new_pages_merge_once() {
        let directory = tempfile::tempdir().unwrap();
        let mut source = Repository::open(&directory.path().join("source")).unwrap();
        assert!(source.create_page("  ", None).is_err());
        let page = source.create_page("  Casting  ", None).unwrap();
        let blush = format!("{page}--blush");
        let mut draft: Vec<_> = source
            .snapshot()
            .unwrap()
            .sections
            .into_iter()
            .filter(|s| section_page(&s.id) == page)
            .collect();
        assert_eq!(draft.len(), 3);
        draft[0].name = "Shortlist".into();
        draft[0].color = "#123456".into();
        source.settings(draft.clone(), Default::default()).unwrap();
        source.delete_section(&blush, None, 0).unwrap();
        source
            .settings_with_restores(draft, Default::default(), std::slice::from_ref(&blush))
            .unwrap();
        source
            .delete_section(&format!("{page}--cream"), None, 0)
            .unwrap();
        source
            .delete_section(&format!("{page}--powder"), None, 0)
            .unwrap();
        assert!(source.delete_section(&blush, None, 0).is_err());
        let mut dest = Repository::open(&directory.path().join("dest")).unwrap();
        let tx = dest.conn.transaction().unwrap();
        import_missing_pages(&source.conn, &tx).unwrap();
        import_missing_pages(&source.conn, &tx).unwrap();
        tx.commit().unwrap();
        let copy = dest.snapshot().unwrap();
        assert_eq!(copy.pages.len(), 2);
        assert_eq!(copy.pages[1].name, "Casting");
        assert_eq!(copy.sections.len(), 4);
        assert_eq!(
            copy.sections.iter().find(|s| s.id == blush).unwrap().color,
            "#123456"
        );
        assert_eq!(
            copy.sections.iter().find(|s| s.id == "blush").unwrap().name,
            "Blush"
        );
    }
}
