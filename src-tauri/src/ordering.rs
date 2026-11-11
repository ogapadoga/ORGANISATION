use crate::repository::{renumber, DbResult, Repository};
use rusqlite::params;
use std::collections::HashSet;

// Remove the whole block before finding its destination, so selected targets
// and adjacent insertion slots cannot reverse or duplicate the selection.
fn insert_block(list: &mut Vec<String>, moving: &[String], before: Option<&str>) -> DbResult<()> {
    let selected: HashSet<_> = moving.iter().map(String::as_str).collect();
    let anchor = match before {
        Some(id) => {
            let index = list
                .iter()
                .position(|p| p == id)
                .ok_or("The destination changed. Please try again.")?;
            list[index..]
                .iter()
                .find(|p| !selected.contains(p.as_str()))
                .cloned()
        }
        None => None,
    };
    list.retain(|id| !selected.contains(id.as_str()));
    let index = anchor
        .as_ref()
        .and_then(|id| list.iter().position(|p| p == id))
        .unwrap_or(list.len());
    list.splice(index..index, moving.iter().cloned());
    Ok(())
}

impl Repository {
    pub fn move_portraits(
        &mut self,
        moving: &[String],
        section: &str,
        before: Option<&str>,
    ) -> DbResult<()> {
        crate::tools::validate_ids(&self.conn, moving)?;
        let tx = self.conn.transaction().map_err(|e| e.to_string())?;
        let valid: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sections WHERE id=?1)",
                [section],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if !valid {
            return Err("Unknown destination section.".into());
        }
        let mut sources = HashSet::new();
        for id in moving {
            let source: String = tx
                .query_row("SELECT section_id FROM portraits WHERE id=?1", [id], |r| {
                    r.get(0)
                })
                .map_err(|e| e.to_string())?;
            sources.insert(source);
        }
        let mut ids = {
            let mut stmt = tx
                .prepare("SELECT id FROM portraits WHERE section_id=?1 ORDER BY sort_order,id")
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([section], |r| r.get::<_, String>(0))
                .map_err(|e| e.to_string())?;
            rows.collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?
        };
        insert_block(&mut ids, moving, before)?;
        for (index, id) in ids.iter().enumerate() {
            tx.execute("UPDATE portraits SET section_id=?2,sort_order=?3,updated_at=datetime('now') WHERE id=?1 AND (section_id!=?2 OR sort_order!=?3)", params![id,section,index as i64]).map_err(|e| e.to_string())?;
        }
        for old in sources {
            if old != section {
                renumber(&tx, &old)?;
            }
        }
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn reorder_tag_portraits(
        &mut self,
        moving: &[String],
        tag: &str,
        before: Option<&str>,
    ) -> DbResult<()> {
        crate::tools::validate_ids(&self.conn, moving)?;
        let tx = self.conn.transaction().map_err(|e| e.to_string())?;
        let mut ids = {
            let mut stmt = tx.prepare("SELECT portrait_id FROM portrait_tags WHERE tag_id=?1 ORDER BY sort_order,portrait_id").map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([tag], |r| r.get::<_, String>(0))
                .map_err(|e| e.to_string())?;
            rows.collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?
        };
        let members: HashSet<_> = ids.iter().collect();
        if moving.iter().any(|id| !members.contains(id)) {
            return Err("All selected portraits must belong to this collection.".into());
        }
        insert_block(&mut ids, moving, before)?;
        for (index, id) in ids.iter().enumerate() {
            tx.execute("UPDATE portrait_tags SET sort_order=?3 WHERE tag_id=?1 AND portrait_id=?2 AND sort_order!=?3", params![tag,id,index as i64]).map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn move_portrait(&mut self, id: &str, section: &str, before: Option<&str>) -> DbResult<()> {
        if before == Some(id) {
            return Ok(());
        }
        let tx = self.conn.transaction().map_err(|e| e.to_string())?;
        let old: String = tx
            .query_row("SELECT section_id FROM portraits WHERE id=?1", [id], |r| {
                r.get(0)
            })
            .map_err(|_| "This portrait no longer exists.".to_string())?;
        let valid: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sections WHERE id=?1)",
                [section],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if !valid {
            return Err("Unknown destination section.".into());
        }
        let mut ids = {
            let mut stmt=tx.prepare("SELECT id FROM portraits WHERE section_id=?1 AND id!=?2 ORDER BY sort_order,id").map_err(|e|e.to_string())?;
            let rows = stmt
                .query_map(params![section, id], |r| r.get::<_, String>(0))
                .map_err(|e| e.to_string())?;
            rows.collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?
        };
        let index = if let Some(before) = before {
            ids.iter()
                .position(|p| p == before)
                .ok_or_else(|| "The destination changed. Please try again.".to_string())?
        } else {
            ids.len()
        };
        ids.insert(index, id.to_string());
        for (index, id) in ids.iter().enumerate() {
            tx.execute("UPDATE portraits SET section_id=?2,sort_order=?3,updated_at=datetime('now') WHERE id=?1",params![id,section,index as i64]).map_err(|e|e.to_string())?;
        }
        if old != section {
            renumber(&tx, &old)?
        }
        tx.commit().map_err(|e| e.to_string())
    }
}
#[tauri::command]
pub fn move_portrait(
    state: tauri::State<crate::commands::AppState>,
    id: String,
    section_id: String,
    before_id: Option<String>,
) -> DbResult<()> {
    state.with_db_label("Move / reorder portrait", |db| {
        db.move_portrait(&id, &section_id, before_id.as_deref())
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    fn fixture(db: &mut Repository, section: &str, name: &str) -> String {
        db.save(crate::models::PortraitInput {
            id: None,
            tag_ids: None,
            section_id: section.into(),
            display_name: name.into(),
            notes: "Keep notes".into(),
            linked_folder_path: Some("D:\\User folders Ω".into()),
        })
        .unwrap()
    }
    fn section_ids(db: &Repository, section: &str) -> Vec<String> {
        db.snapshot()
            .unwrap()
            .portraits
            .into_iter()
            .filter(|p| p.section_id == section)
            .map(|p| p.id)
            .collect()
    }
    #[test]
    fn grouped_move_preserves_order_metadata_and_one_undo_across_restart() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("db");
        let mut db = Repository::open(&path).unwrap();
        let a = fixture(&mut db, "blush", "A");
        let b = fixture(&mut db, "blush", "B");
        let c = fixture(&mut db, "blush", "C");
        let d = fixture(&mut db, "powder", "D");
        let e = fixture(&mut db, "powder", "E");
        let before = serde_json::to_value(db.snapshot().unwrap().portraits).unwrap();
        crate::history::scope(&mut db, "Move selected portraits", |db| {
            db.move_portraits(&[a.clone(), c.clone()], "powder", Some(&e))
        })
        .unwrap();
        assert_eq!(
            section_ids(&db, "powder"),
            vec![d.clone(), a.clone(), c.clone(), e.clone()]
        );
        assert_eq!(section_ids(&db, "blush"), vec![b]);
        drop(db);
        let mut db = Repository::open(&path).unwrap();
        crate::history::travel(&mut db, false).unwrap();
        assert_eq!(
            serde_json::to_value(db.snapshot().unwrap().portraits).unwrap(),
            before
        );
        crate::history::travel(&mut db, true).unwrap();
        assert_eq!(section_ids(&db, "powder"), vec![d, a, c, e]);
        assert!(db
            .snapshot()
            .unwrap()
            .portraits
            .iter()
            .all(|p| p.notes == "Keep notes"
                && p.linked_folder_path.as_deref() == Some("D:\\User folders Ω")));
    }
    #[test]
    fn grouped_move_validates_atomically_and_handles_selected_destination() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&dir.path().join("db")).unwrap();
        let ids: Vec<_> = (0..5)
            .map(|i| fixture(&mut db, "blush", &i.to_string()))
            .collect();
        let before = serde_json::to_value(db.snapshot().unwrap().portraits).unwrap();
        for (moving, section, target) in [
            (vec![ids[0].clone(), "gone".into()], "cream", None),
            (vec![ids[0].clone(), ids[0].clone()], "cream", None),
            (vec![ids[0].clone()], "gone", None),
            (vec![ids[0].clone()], "powder", Some(ids[1].as_str())),
            (Vec::new(), "cream", None),
        ] {
            assert!(db.move_portraits(&moving, section, target).is_err());
        }
        assert_eq!(
            serde_json::to_value(db.snapshot().unwrap().portraits).unwrap(),
            before
        );
        db.move_portraits(&[ids[0].clone(), ids[2].clone()], "blush", Some(&ids[2]))
            .unwrap();
        assert_eq!(
            section_ids(&db, "blush"),
            vec![
                ids[1].clone(),
                ids[0].clone(),
                ids[2].clone(),
                ids[3].clone(),
                ids[4].clone()
            ]
        );
        db.move_portraits(&[ids[0].clone(), ids[2].clone()], "cream", None)
            .unwrap();
        assert_eq!(
            section_ids(&db, "cream"),
            vec![ids[0].clone(), ids[2].clone()]
        );
    }
    #[test]
    fn grouped_collection_reorder_is_scoped_and_undoable() {
        use crate::tags::{MembershipMode, TagInput};
        let dir = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&dir.path().join("db")).unwrap();
        let ids: Vec<_> = (0..5)
            .map(|i| fixture(&mut db, "blush", &i.to_string()))
            .collect();
        let tag = db
            .save_tag(TagInput {
                id: None,
                name: "Test".into(),
                description: String::new(),
                theme_id: "minimal".into(),
                overrides: Default::default(),
                pinned: false,
            })
            .unwrap();
        db.assign_tags(ids[..4].to_vec(), vec![tag.clone()], MembershipMode::Add)
            .unwrap();
        let before = serde_json::to_value(db.snapshot().unwrap().portraits).unwrap();
        assert!(db
            .reorder_tag_portraits(&[ids[4].clone()], &tag, None)
            .is_err());
        crate::history::scope(&mut db, "Reorder collection selection", |db| {
            db.reorder_tag_portraits(&ids[..2], &tag, None)
        })
        .unwrap();
        let ordered: Vec<_> = db
            .tags_snapshot()
            .unwrap()
            .memberships
            .into_iter()
            .map(|m| m.portrait_id)
            .collect();
        assert_eq!(
            ordered,
            vec![
                ids[2].clone(),
                ids[3].clone(),
                ids[0].clone(),
                ids[1].clone()
            ]
        );
        assert_eq!(
            serde_json::to_value(db.snapshot().unwrap().portraits).unwrap(),
            before
        );
        crate::history::travel(&mut db, false).unwrap();
        let restored: Vec<_> = db
            .tags_snapshot()
            .unwrap()
            .memberships
            .into_iter()
            .map(|m| m.portrait_id)
            .collect();
        assert_eq!(restored, ids[..4]);
    }
    #[test]
    fn all_sections_reorder_move_and_restart() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("db");
        let mut db = Repository::open(&path).unwrap();
        for section in ["blush", "powder", "cream"] {
            let ids: Vec<String> = (0..4)
                .map(|i| {
                    db.save(crate::models::PortraitInput {
                        tag_ids: None,
                        id: None,
                        section_id: section.into(),
                        display_name: format!("Portrait {i}"),
                        notes: String::new(),
                        linked_folder_path: None,
                    })
                    .unwrap()
                })
                .collect();
            db.move_portrait(&ids[3], section, Some(&ids[1])).unwrap();
            let ordered: Vec<_> = db
                .snapshot()
                .unwrap()
                .portraits
                .into_iter()
                .filter(|p| p.section_id == section)
                .map(|p| p.id)
                .collect();
            assert_eq!(
                ordered,
                vec![
                    ids[0].clone(),
                    ids[3].clone(),
                    ids[1].clone(),
                    ids[2].clone()
                ]
            );
            assert!(db
                .move_portrait(&ids[0], section, Some("missing-target"))
                .is_err());
        }
        let id = db.snapshot().unwrap().portraits[0].id.clone();
        db.move_portrait(&id, "cream", None).unwrap();
        drop(db);
        let db = Repository::open(&path).unwrap();
        let data = db.snapshot().unwrap();
        assert_eq!(
            data.portraits
                .iter()
                .filter(|p| p.section_id == "cream")
                .count(),
            5
        );
        assert_eq!(
            data.portraits
                .iter()
                .find(|p| p.id == id)
                .unwrap()
                .sort_order,
            4
        );
    }
}
