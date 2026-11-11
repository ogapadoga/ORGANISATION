use crate::{
    commands::AppState,
    repository::{db_error, DbResult, Repository},
};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FeedbackNote {
    pub id: String,
    pub title: String,
    pub body: String,
    pub category: String,
    pub priority: i64,
    pub status: String,
    pub archived: bool,
    pub sort_order: i64,
    pub revision: i64,
    pub created_at: String,
    pub updated_at: String,
}
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedbackInput {
    pub id: Option<String>,
    pub title: String,
    pub body: String,
    pub category: String,
    pub priority: i64,
    pub status: String,
    pub archived: bool,
    pub revision: i64,
}
fn read_note(row: &rusqlite::Row<'_>) -> rusqlite::Result<FeedbackNote> {
    Ok(FeedbackNote {
        id: row.get(0)?,
        title: row.get(1)?,
        body: row.get(2)?,
        category: row.get(3)?,
        priority: row.get(4)?,
        status: row.get(5)?,
        archived: row.get(6)?,
        sort_order: row.get(7)?,
        revision: row.get(8)?,
        created_at: row.get(9)?,
        updated_at: row.get(10)?,
    })
}
pub fn notes(conn: &Connection) -> DbResult<Vec<FeedbackNote>> {
    let mut statement = conn.prepare("SELECT id,title,body,category,priority,status,archived,sort_order,revision,created_at,updated_at FROM feedback_notes ORDER BY sort_order,id").map_err(db_error)?;
    let result = statement
        .query_map([], read_note)
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    Ok(result)
}
impl Repository {
    pub fn save_feedback_note(&mut self, input: FeedbackInput) -> DbResult<FeedbackNote> {
        if input.title.trim().is_empty()
            || input.title.chars().count() > 200
            || input.body.chars().count() > 100000
        {
            return Err(
                "Use a title of 1–200 characters and a note of at most 100,000 characters.".into(),
            );
        }
        if !["ideas", "problems", "design", "workflow", "next-release"]
            .contains(&input.category.as_str())
            || !(0..=3).contains(&input.priority)
            || !["open", "considering", "planned", "in-progress", "done"]
                .contains(&input.status.as_str())
        {
            return Err("Choose a valid category, priority and status.".into());
        }
        let tx = self.conn.transaction().map_err(db_error)?;
        let id = input
            .id
            .clone()
            .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        let next_order: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(sort_order)+1,0) FROM feedback_notes",
                [],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if input.id.is_some() {
            let changed = tx.execute("UPDATE feedback_notes SET title=?2,body=?3,category=?4,priority=?5,status=?6,archived=?7,sort_order=CASE WHEN category<>?4 OR archived<>?7 THEN ?9 ELSE sort_order END,revision=revision+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?1 AND revision=?8", params![id,input.title.trim(),input.body,input.category,input.priority,input.status,input.archived,input.revision,next_order]).map_err(db_error)?;
            if changed != 1 {
                return Err("This note changed elsewhere or was deleted. Your draft is still here; copy it before reopening the note.".into());
            }
        } else {
            tx.execute("INSERT INTO feedback_notes(id,title,body,category,priority,status,archived,sort_order,revision,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,1,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'))", params![id,input.title.trim(),input.body,input.category,input.priority,input.status,input.archived,next_order]).map_err(db_error)?;
        }
        let note = tx.query_row("SELECT id,title,body,category,priority,status,archived,sort_order,revision,created_at,updated_at FROM feedback_notes WHERE id=?1", [&id], read_note).map_err(db_error)?;
        tx.commit().map_err(db_error)?;
        Ok(note)
    }
    pub fn delete_feedback_note(&mut self, id: &str, revision: i64) -> DbResult<()> {
        if self
            .conn
            .execute(
                "DELETE FROM feedback_notes WHERE id=?1 AND revision=?2",
                params![id, revision],
            )
            .map_err(db_error)?
            != 1
        {
            return Err("This note changed elsewhere. Reopen it before deleting.".into());
        }
        Ok(())
    }
    pub fn move_feedback_note(&mut self, id: &str, before: &str) -> DbResult<()> {
        let tx = self.conn.transaction().map_err(db_error)?;
        let scope: Option<(String, bool)> = tx
            .query_row(
                "SELECT category,archived FROM feedback_notes WHERE id=?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(db_error)?;
        let (category, archived) = scope.ok_or("This note no longer exists.")?;
        let mut ids = {
            let mut st = tx.prepare("SELECT id FROM feedback_notes WHERE category=?1 AND archived=?2 ORDER BY sort_order,id").map_err(db_error)?;
            let result = st
                .query_map(params![category, archived], |r| r.get::<_, String>(0))
                .map_err(db_error)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_error)?;
            result
        };
        if !ids.iter().any(|value| value == before) {
            return Err("Choose another note in the same category and archive view.".into());
        }
        if id != before {
            ids.retain(|value| value != id);
            let index = ids
                .iter()
                .position(|value| value == before)
                .ok_or("The target note was removed.")?;
            ids.insert(index, id.into());
            for (index, id) in ids.iter().enumerate() {
                tx.execute(
                    "UPDATE feedback_notes SET sort_order=?2 WHERE id=?1",
                    params![id, index as i64],
                )
                .map_err(db_error)?;
            }
        }
        tx.commit().map_err(db_error)
    }
}
pub fn merge_notes(source: &Connection, target: &Transaction<'_>) -> DbResult<i64> {
    let mut added = 0;
    let mut order: i64 = target
        .query_row(
            "SELECT COALESCE(MAX(sort_order)+1,0) FROM feedback_notes",
            [],
            |r| r.get(0),
        )
        .map_err(db_error)?;
    for note in notes(source)? {
        added += target.execute("INSERT OR IGNORE INTO feedback_notes(id,title,body,category,priority,status,archived,sort_order,revision,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",params![note.id,note.title,note.body,note.category,note.priority,note.status,note.archived,order,note.revision,note.created_at,note.updated_at]).map_err(db_error)? as i64;
        order += 1;
    }
    Ok(added)
}
#[tauri::command]
pub fn load_feedback(state: tauri::State<AppState>) -> DbResult<Vec<FeedbackNote>> {
    state.with_db(|db| notes(&db.conn))
}
#[tauri::command]
pub fn save_feedback(
    state: tauri::State<AppState>,
    input: FeedbackInput,
) -> DbResult<FeedbackNote> {
    state.with_db(|db| db.save_feedback_note(input))
}
#[tauri::command]
pub fn delete_feedback(state: tauri::State<AppState>, id: String, revision: i64) -> DbResult<()> {
    state.with_db(|db| db.delete_feedback_note(&id, revision))
}
#[tauri::command]
pub fn move_feedback(state: tauri::State<AppState>, id: String, before: String) -> DbResult<()> {
    state.with_db(|db| db.move_feedback_note(&id, &before))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn input(title: &str) -> FeedbackInput {
        FeedbackInput {
            id: None,
            title: title.into(),
            body: "Detailed feedback Ω\nSecond line".into(),
            category: "ideas".into(),
            priority: 2,
            status: "planned".into(),
            archived: false,
            revision: 0,
        }
    }
    #[test]
    fn feedback_persists_reorders_and_rejects_stale_changes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("db");
        let mut db = Repository::open(&path).unwrap();
        let first = db.save_feedback_note(input("One")).unwrap();
        let second = db.save_feedback_note(input("Two")).unwrap();
        db.move_feedback_note(&second.id, &first.id).unwrap();
        let mut edit = input("Changed");
        edit.id = Some(first.id.clone());
        edit.revision = first.revision;
        let saved = db.save_feedback_note(edit.clone()).unwrap();
        assert!(db.save_feedback_note(edit).is_err());
        assert!(db.delete_feedback_note(&first.id, first.revision).is_err());
        assert!(db.save_feedback_note(input(" ")).is_err());
        drop(db);
        let mut db = Repository::open(&path).unwrap();
        let loaded = notes(&db.conn).unwrap();
        assert_eq!(loaded[0].id, second.id);
        assert_eq!(loaded[1], saved);
        db.delete_feedback_note(&saved.id, saved.revision).unwrap();
        assert_eq!(notes(&db.conn).unwrap().len(), 1);
    }
    #[test]
    fn version_four_migration_backs_up_and_preserves_portraits() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("db.sqlite3");
        let db = Repository::open(&path).unwrap();
        let before = serde_json::to_value(db.snapshot().unwrap()).unwrap();
        db.conn
            .execute_batch("DROP TABLE feedback_notes; PRAGMA user_version=4;")
            .unwrap();
        drop(db);
        let db = Repository::open(&path).unwrap();
        assert_eq!(
            serde_json::to_value(db.snapshot().unwrap()).unwrap(),
            before
        );
        assert!(notes(&db.conn).unwrap().is_empty());
        assert!(std::fs::read_dir(dir.path()).unwrap().any(|p| p
            .unwrap()
            .file_name()
            .to_string_lossy()
            .contains("backup-v4-feedback")));
    }
}
