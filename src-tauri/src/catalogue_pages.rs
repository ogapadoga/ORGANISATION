use crate::commands::AppState;
use crate::repository::{db_error, DbResult, Repository};
use rusqlite::{params, Connection, Transaction};
use serde::Serialize;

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

pub fn valid_section_id(id: &str) -> bool {
    let slot = match id.split_once("--") {
        Some((page, slot)) if page != "main" && valid_page_id(page) => slot,
        Some(_) => return false,
        None => id,
    };
    matches!(slot, "blush" | "powder" | "cream")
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

    fn create_page(&mut self, name: &str) -> DbResult<String> {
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
        tx.execute("INSERT INTO sections(id,name,color,position,is_visible,created_at,updated_at)
            SELECT section_id, CASE position WHEN 0 THEN 'Blush' WHEN 1 THEN 'Powder' ELSE 'Cream' END,
            CASE position WHEN 0 THEN '#FAE0EE' WHEN 1 THEN '#E3EBF1' ELSE '#F5EEDB' END, position,1,datetime('now'),datetime('now')
            FROM catalogue_slots WHERE page_id=?1", [&id]).map_err(db_error)?;
        tx.execute("INSERT OR REPLACE INTO settings VALUES ('active_catalogue_page',?1,datetime('now')),('last_view_mode','\"all\"',datetime('now')),('last_focused_section_id','null',datetime('now'))",[serde_json::json!(id).to_string()]).map_err(db_error)?;
        tx.commit().map_err(db_error)?;
        Ok(id)
    }
}

#[tauri::command]
pub fn create_catalogue_page(state: tauri::State<AppState>, name: String) -> DbResult<String> {
    state.with_db_label("Create catalogue page", |db| db.create_page(&name))
}

// Existing pages retain their local columns. New pages carry their surviving columns.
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
        if added == 0 {
            continue;
        }
        let mut columns = source
            .prepare(
                "SELECT id,name,color,s.position,is_visible,created_at,updated_at
             FROM sections s JOIN catalogue_slots ON section_id=id WHERE page_id=?1",
            )
            .map_err(db_error)?;
        let mut rows = columns.query([&id]).map_err(db_error)?;
        let mut count = 0;
        while let Some(row) = rows.next().map_err(db_error)? {
            let fields = (0..7)
                .map(|n| row.get::<_, rusqlite::types::Value>(n))
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_error)?;
            tx.execute(
                "INSERT INTO sections VALUES(?,?,?,?,?,?,?)",
                rusqlite::params_from_iter(fields),
            )
            .map_err(db_error)?;
            count += 1;
        }
        if count == 0 {
            return Err("A catalogue page has no remaining columns.".into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn columns_are_independent_and_new_pages_merge_once() {
        let directory = tempfile::tempdir().unwrap();
        let mut source = Repository::open(&directory.path().join("source")).unwrap();
        assert!(source.create_page("  ").is_err());
        let page = source.create_page("  Casting  ").unwrap();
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
