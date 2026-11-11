use crate::{
    commands::AppState,
    repository::{db_error, DbResult, Repository},
};
use rusqlite::params;
use serde::Deserialize;

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NameKind {
    Portrait,
    Board,
}

impl Repository {
    pub fn rename_card(
        &mut self,
        kind: NameKind,
        id: &str,
        previous: &str,
        name: &str,
    ) -> DbResult<String> {
        let name = name.trim();
        let limit = match kind {
            NameKind::Portrait => 300,
            NameKind::Board => 90,
        };
        if name.is_empty() || name.chars().count() > limit || name.contains(['\n', '\r', '\t']) {
            return Err(format!("Enter a name of 1–{limit} characters on one line."));
        }
        let sql = match kind {
            NameKind::Portrait => "UPDATE portraits SET display_name=?2,updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=?1 AND display_name=?3",
            NameKind::Board => "UPDATE board_items SET display_title=?2,updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=?1 AND display_title=?3",
        };
        let changed = self
            .conn
            .execute(sql, params![id, name, previous])
            .map_err(db_error)?;
        if changed != 1 {
            return Err("This card was removed or its name changed elsewhere. Refresh the page and try again.".into());
        }
        Ok(name.into())
    }
}

#[tauri::command]
pub fn rename_card(
    state: tauri::State<AppState>,
    kind: NameKind,
    id: String,
    previous: String,
    name: String,
) -> DbResult<String> {
    state.with_db_label("Rename card", |db| {
        db.rename_card(kind, &id, &previous, &name)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::PortraitInput;
    fn input() -> PortraitInput {
        PortraitInput {
            tag_ids: None,
            id: None,
            section_id: "blush".into(),
            display_name: "Original Name".into(),
            notes: "Keep notes".into(),
            linked_folder_path: Some("D:\\User folder Ω".into()),
        }
    }
    #[test]
    fn rename_preserves_all_other_fields_and_survives_restart() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("db");
        let mut db = Repository::open(&path).unwrap();
        let id = db.save(input()).unwrap();
        let before = serde_json::to_value(&db.snapshot().unwrap().portraits[0]).unwrap();
        assert_eq!(
            db.rename_card(NameKind::Portrait, &id, "Original Name", "  Amélie 林  ")
                .unwrap(),
            "Amélie 林"
        );
        let mut after = serde_json::to_value(&db.snapshot().unwrap().portraits[0]).unwrap();
        after["displayName"] = before["displayName"].clone();
        after["updatedAt"] = before["updatedAt"].clone();
        assert_eq!(before, after);
        drop(db);
        let db = Repository::open(&path).unwrap();
        assert_eq!(
            db.snapshot().unwrap().portraits[0].display_name,
            "Amélie 林"
        );
    }
    #[test]
    fn invalid_or_stale_rename_cannot_overwrite_existing_data() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&dir.path().join("db")).unwrap();
        let id = db.save(input()).unwrap();
        for value in [" ".to_string(), "x".repeat(301), "Two\nLines".into()] {
            assert!(db
                .rename_card(NameKind::Portrait, &id, "Original Name", &value)
                .is_err());
        }
        assert!(db
            .rename_card(NameKind::Portrait, "deleted", "Original Name", "Wrong")
            .is_err());
        assert!(db
            .rename_card(NameKind::Portrait, &id, "Stale Name", "Wrong")
            .is_err());
        assert_eq!(
            db.snapshot().unwrap().portraits[0].display_name,
            "Original Name"
        );
        let board = db
            .save_board(input(), "Original Title", Some("retained.png"))
            .unwrap();
        assert!(db
            .rename_card(NameKind::Board, &board, "Original Title", &"x".repeat(91))
            .is_err());
        db.rename_card(
            NameKind::Board,
            &board,
            "Original Title",
            "New Visible Title",
        )
        .unwrap();
        let b = &db.boards().unwrap()[0];
        assert_eq!(b.display_title, "New Visible Title");
        assert_eq!(b.item.display_name, "Original Name");
        assert_eq!(b.item.thumbnail_path.as_deref(), Some("retained.png"));
        assert_eq!(b.item.notes, "Keep notes");
    }
}
