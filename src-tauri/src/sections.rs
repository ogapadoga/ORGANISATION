use crate::repository::{db_error, renumber, DbResult, Repository};
use rusqlite::params;

impl Repository {
    pub fn delete_section(
        &mut self,
        id: &str,
        destination: Option<&str>,
        expected_count: i64,
    ) -> DbResult<()> {
        let tx = self.conn.transaction().map_err(db_error)?;
        let exists: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sections WHERE id=?1)",
                [id],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if !exists {
            return Err("This category no longer exists.".into());
        }
        let sections: i64 = tx
            .query_row(
                "SELECT count(*) FROM catalogue_sections WHERE page_id=?1",
                [crate::catalogue_pages::section_page(id)],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if sections <= 1 {
            return Err("Keep at least one category for your portraits.".into());
        }
        let count: i64 = tx
            .query_row(
                "SELECT count(*) FROM portraits WHERE section_id=?1",
                [id],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if count != expected_count {
            return Err(
                "The category's portraits changed. Close this dialog and review it again.".into(),
            );
        }
        let has_intakes: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM intake_batches WHERE section_id=?1)",
                [id],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if count > 0 || has_intakes {
            let target = destination
                .ok_or("Choose a column to receive the portraits and saved import inboxes.")?;
            let valid: bool = tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM sections WHERE id=?1 AND id!=?2)",
                    params![target, id],
                    |r| r.get(0),
                )
                .map_err(db_error)?;
            if !valid
                || crate::catalogue_pages::section_page(target)
                    != crate::catalogue_pages::section_page(id)
            {
                return Err("Choose another existing category for these portraits.".into());
            }
            tx.execute(
                "UPDATE intake_batches SET section_id=?2 WHERE section_id=?1",
                params![id, target],
            )
            .map_err(db_error)?;
            let offset: i64 = tx
                .query_row(
                    "SELECT COALESCE(MAX(sort_order),-1)+1 FROM portraits WHERE section_id=?1",
                    [target],
                    |r| r.get(0),
                )
                .map_err(db_error)?;
            renumber(&tx, id)?;
            tx.execute(
                "UPDATE portraits SET section_id=?2,sort_order=sort_order+?3 WHERE section_id=?1",
                params![id, target, offset],
            )
            .map_err(db_error)?;
        }
        tx.execute("DELETE FROM sections WHERE id=?1", [id])
            .map_err(db_error)?;
        // Only reset a view pointing at the removed category; other preferences stay intact.
        let focused: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM settings WHERE key='last_focused_section_id' AND value_json=?1)", [serde_json::json!(id).to_string()], |r| r.get(0)).map_err(db_error)?;
        if focused {
            tx.execute("UPDATE settings SET value_json='\"all\"',updated_at=datetime('now') WHERE key='last_view_mode'", []).map_err(db_error)?;
            tx.execute("UPDATE settings SET value_json='null',updated_at=datetime('now') WHERE key='last_focused_section_id'", []).map_err(db_error)?;
        }
        tx.commit().map_err(db_error)
    }
}

#[tauri::command]
pub fn delete_section(
    state: tauri::State<crate::commands::AppState>,
    id: String,
    destination: Option<String>,
    expected_count: i64,
) -> DbResult<()> {
    state.with_db_label("Delete column", |db| {
        db.delete_section(&id, destination.as_deref(), expected_count)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::PortraitInput;
    fn portrait(section: &str, name: &str) -> PortraitInput {
        PortraitInput {
            id: None,
            section_id: section.into(),
            display_name: name.into(),
            notes: "Preserve notes".into(),
            linked_folder_path: Some("D:\\My linked folder".into()),
            tag_ids: None,
        }
    }
    #[test]
    fn delete_moves_cards_preserving_metadata_memberships_and_restart() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("db");
        let mut db = Repository::open(&path).unwrap();
        let first = db.save(portrait("powder", "Already here")).unwrap();
        let moved = db
            .save_with_thumbnail(portrait("blush", "Keep me"), Some("unchanged-managed.png"))
            .unwrap();
        db.conn
            .execute(
                "INSERT INTO portrait_crops VALUES (?1,'original-source.png','{}')",
                [&moved],
            )
            .unwrap();
        db.conn.execute("INSERT INTO tags(id,name,name_key,slug,sort_order,created_at,updated_at) VALUES ('test-tag','Keep tag','keep tag','keep-tag',0,'created','updated')", []).unwrap();
        db.conn
            .execute(
                "INSERT INTO portrait_tags VALUES (?1,'test-tag',4)",
                [&moved],
            )
            .unwrap();
        db.settings(
            vec![],
            [
                ("last_view_mode".into(), "focus".into()),
                ("last_focused_section_id".into(), "blush".into()),
            ]
            .into(),
        )
        .unwrap();
        let before = db.snapshot().unwrap();
        db.delete_section("blush", Some("powder"), 1).unwrap();
        drop(db);
        let db = Repository::open(&path).unwrap();
        let after = db.snapshot().unwrap();
        assert_eq!(after.sections.len(), 2);
        assert_eq!(after.portraits.len(), 2);
        let old = before.portraits.iter().find(|p| p.id == moved).unwrap();
        let new = after.portraits.iter().find(|p| p.id == moved).unwrap();
        let mut expected = serde_json::to_value(old).unwrap();
        expected["sectionId"] = "powder".into();
        expected["sortOrder"] = 1.into();
        assert_eq!(serde_json::to_value(new).unwrap(), expected);
        assert_eq!(
            serde_json::to_value(after.portraits.iter().find(|p| p.id == first).unwrap()).unwrap(),
            serde_json::to_value(before.portraits.iter().find(|p| p.id == first).unwrap()).unwrap()
        );
        assert_eq!(after.settings["last_view_mode"], "all");
        assert_eq!(
            serde_json::to_value(after.tags).unwrap(),
            serde_json::to_value(before.tags).unwrap()
        );
        assert_eq!(
            db.conn
                .query_row(
                    "SELECT source_path FROM portrait_crops WHERE portrait_id=?1",
                    [&moved],
                    |r| r.get::<_, String>(0)
                )
                .unwrap(),
            "original-source.png"
        );
    }
    #[test]
    fn inbox_follows_chosen_column_and_undo_restores_its_destination() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("db");
        let mut db = Repository::open(&path).unwrap();
        db.conn.execute("INSERT INTO intake_batches(id,root,section_id) VALUES('batch','test-intake','blush')", []).unwrap();
        assert!(db.delete_section("blush", None, 0).is_err());
        crate::history::scope(&mut db, "Delete column", |db| {
            db.delete_section("blush", Some("cream"), 0)
        })
        .unwrap();
        drop(db);
        let mut db = Repository::open(&path).unwrap();
        let target = |db: &Repository| {
            db.conn
                .query_row(
                    "SELECT section_id FROM intake_batches WHERE id='batch'",
                    [],
                    |r| r.get::<_, String>(0),
                )
                .unwrap()
        };
        assert_eq!(target(&db), "cream");
        crate::history::travel(&mut db, false).unwrap();
        assert_eq!(target(&db), "blush");
        crate::history::travel(&mut db, true).unwrap();
        assert_eq!(target(&db), "cream");
    }

    #[test]
    fn restore_empty_slot_is_atomic_and_preserves_moved_portraits() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("db");
        let mut db = Repository::open(&path).unwrap();
        db.save(portrait("powder", "Keep here")).unwrap();
        let mut slot = db.snapshot().unwrap().sections.remove(1);
        db.delete_section("powder", Some("cream"), 1).unwrap();
        let before = db.snapshot().unwrap();
        slot.name = "Campaign".into();
        slot.color = "#123456".into();
        let mut draft = before.sections.clone();
        draft.push(slot);
        let ids = vec!["powder".into()];
        assert!(db.settings(draft.clone(), Default::default()).is_err());
        assert!(db
            .settings_with_restores(
                draft.clone(),
                [("invalid".into(), true.into())].into(),
                &ids
            )
            .is_err());
        assert_eq!(db.snapshot().unwrap().sections.len(), 2);
        db.settings_with_restores(draft.clone(), Default::default(), &ids)
            .unwrap();
        assert!(db
            .settings_with_restores(draft, Default::default(), &ids)
            .is_err());
        drop(db);
        let after = Repository::open(&path).unwrap().snapshot().unwrap();
        assert_eq!(after.sections[1].id, "powder");
        assert_eq!(after.sections[1].name, "Campaign");
        assert_eq!(after.sections[1].color, "#123456");
        assert_eq!(
            serde_json::to_value(before.portraits).unwrap(),
            serde_json::to_value(after.portraits).unwrap()
        );
    }
    #[test]
    fn invalid_or_stale_delete_rolls_back_and_last_category_is_protected() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&dir.path().join("db")).unwrap();
        db.save(portrait("blush", "Keep me")).unwrap();
        let before = serde_json::to_value(db.snapshot().unwrap()).unwrap();
        for (id, target, count) in [
            ("blush", None, 1),
            ("blush", Some("blush"), 1),
            ("blush", Some("missing"), 1),
            ("blush", Some("powder"), 0),
            ("missing", Some("powder"), 0),
        ] {
            assert!(db.delete_section(id, target, count).is_err());
            assert_eq!(
                serde_json::to_value(db.snapshot().unwrap()).unwrap(),
                before
            );
        }
        db.delete_section("cream", None, 0).unwrap();
        db.delete_section("powder", None, 0).unwrap();
        assert!(db.delete_section("blush", None, 1).is_err());
        let mut sections = db.snapshot().unwrap().sections;
        sections[0].name = "Last category".into();
        db.settings(sections, Default::default()).unwrap();
        assert_eq!(db.snapshot().unwrap().sections[0].name, "Last category");
    }
}
