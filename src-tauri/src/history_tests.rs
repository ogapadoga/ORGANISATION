use super::*;
use crate::{
    models::PortraitInput,
    tools::{execute, BulkEdit, ToolsAction},
};

fn input(id: Option<String>, name: &str) -> PortraitInput {
    PortraitInput {
        id,
        tag_ids: None,
        section_id: "blush".into(),
        display_name: name.into(),
        linked_folder_path: Some("D:\\People Ω".into()),
        notes: "Keep notes".into(),
    }
}

#[test]
fn version_five_upgrade_preserves_catalogue_and_creates_readable_safety_backup() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("catalogue.sqlite3");
    let mut db = Repository::open(&path).unwrap();
    db.save(input(None, "Existing Ω")).unwrap();
    let before = serde_json::to_value(db.snapshot().unwrap().portraits).unwrap();
    drop(db);
    let old = rusqlite::Connection::open(&path).unwrap();
    old.execute_batch("DROP TABLE history_rows; DROP TABLE history_batches; DROP TABLE portrait_trash; DROP TABLE portrait_fields; DROP TABLE custom_fields; DROP TABLE portrait_shortlist; DROP TABLE saved_views; PRAGMA user_version=5;").unwrap();
    drop(old);
    let db = Repository::open(&path).unwrap();
    assert_eq!(
        serde_json::to_value(db.snapshot().unwrap().portraits).unwrap(),
        before
    );
    assert_eq!(
        db.conn
            .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        crate::repository::SCHEMA_VERSION
    );
    let backups: Vec<_> = std::fs::read_dir(dir.path())
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.to_string_lossy().contains("backup-v5-tools-"))
        .collect();
    assert_eq!(backups.len(), 1);
    let backup = rusqlite::Connection::open(&backups[0]).unwrap();
    assert_eq!(
        backup
            .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        5
    );
    assert_eq!(
        backup
            .query_row("SELECT display_name FROM portraits", [], |r| r
                .get::<_, String>(0))
            .unwrap(),
        "Existing Ω"
    );
}

#[test]
fn undo_redo_photo_name_and_deletion_survive_restart_and_keep_owned_media() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("catalogue.sqlite3");
    let mut db = Repository::open(&path).unwrap();
    let old = dir
        .path()
        .join("thumbnails")
        .join(format!("{}.png", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(old.parent().unwrap()).unwrap();
    std::fs::write(&old, b"owned original").unwrap();
    let id = scope(&mut db, "Add portrait", |db| {
        db.save_with_thumbnail(input(None, "Original"), old.to_str())
    })
    .unwrap();
    scope(&mut db, "Rename", |db| {
        db.save(input(Some(id.clone()), "Changed"))
    })
    .unwrap();
    travel(&mut db, false).unwrap();
    assert_eq!(db.snapshot().unwrap().portraits[0].display_name, "Original");
    travel(&mut db, true).unwrap();
    assert_eq!(db.snapshot().unwrap().portraits[0].display_name, "Changed");
    scope(&mut db, "Delete", |db| db.delete(&id)).unwrap();
    crate::thumbnails::cleanup(dir.path(), old.to_str().unwrap());
    assert!(old.exists());
    assert_eq!(db.snapshot().unwrap().workspace.trash.len(), 1);
    drop(db);
    let mut db = Repository::open(&path).unwrap();
    travel(&mut db, false).unwrap();
    assert_eq!(db.snapshot().unwrap().portraits[0].id, id);
    assert!(db.snapshot().unwrap().workspace.trash.is_empty());
    travel(&mut db, true).unwrap();
    scope(&mut db, "Restore", |db| {
        execute(
            db,
            ToolsAction::Restore {
                id: id.clone(),
                destination: "cream".into(),
            },
        )
    })
    .unwrap();
    let p = &db.snapshot().unwrap().portraits[0];
    assert_eq!(p.section_id, "cream");
    assert_eq!(p.linked_folder_path.as_deref(), Some("D:\\People Ω"));
    assert!(old.exists());
}

#[test]
fn a_new_edit_clears_redo_and_failed_bulk_updates_are_atomic() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Repository::open(&dir.path().join("db")).unwrap();
    let a = scope(&mut db, "Create A", |db| db.save(input(None, "A"))).unwrap();
    let b = scope(&mut db, "Create B", |db| db.save(input(None, "B"))).unwrap();
    travel(&mut db, false).unwrap();
    scope(&mut db, "Rename A", |db| {
        db.save(input(Some(a.clone()), "A edited"))
    })
    .unwrap();
    assert!(travel(&mut db, true).is_err());
    assert!(scope(&mut db, "Invalid batch", |db| execute(
        db,
        ToolsAction::Bulk {
            edit: BulkEdit {
                ids: vec![a.clone(), b],
                name_prefix: Some("Changed".into()),
                ..Default::default()
            }
        }
    ))
    .is_err());
    assert_eq!(db.snapshot().unwrap().portraits[0].display_name, "A edited");
    let before = db.snapshot().unwrap().workspace.history.len();
    assert!(scope(&mut db, "Bad tag", |db| execute(
        db,
        ToolsAction::Bulk {
            edit: BulkEdit {
                ids: vec![a],
                name_prefix: Some("Changed".into()),
                tag_ids: Some(vec!["missing".into()]),
                ..Default::default()
            }
        }
    ))
    .is_err());
    assert_eq!(db.snapshot().unwrap().portraits[0].display_name, "A edited");
    assert_eq!(db.snapshot().unwrap().workspace.history.len(), before);
}

#[test]
fn group_memberships_fields_reorder_and_shortlist_undo_as_one_batch() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Repository::open(&dir.path().join("db")).unwrap();
    let a = db.save(input(None, "A")).unwrap();
    let b = db.save(input(None, "B")).unwrap();
    scope(&mut db, "Field", |db| {
        execute(
            db,
            ToolsAction::SaveField {
                id: Some("status".into()),
                name: "Status".into(),
                field_type: "text".into(),
            },
        )
    })
    .unwrap();
    scope(&mut db, "Batch", |db| {
        execute(
            db,
            ToolsAction::Bulk {
                edit: BulkEdit {
                    ids: vec![a.clone(), b.clone()],
                    section_id: Some("powder".into()),
                    name_prefix: Some("Person".into()),
                    fields: Some([("status".into(), "Ready".into())].into()),
                    ..Default::default()
                },
            },
        )
    })
    .unwrap();
    assert!(db
        .snapshot()
        .unwrap()
        .portraits
        .iter()
        .all(|p| p.section_id == "powder"));
    travel(&mut db, false).unwrap();
    assert!(db
        .snapshot()
        .unwrap()
        .portraits
        .iter()
        .all(|p| p.section_id == "blush"));
    assert!(db.snapshot().unwrap().workspace.values.is_empty());
    travel(&mut db, true).unwrap();
    assert_eq!(
        db.snapshot().unwrap().workspace.values[&a]["status"],
        "Ready"
    );
    scope(&mut db, "Shortlist", |db| {
        execute(
            db,
            ToolsAction::Shortlist {
                ids: vec![a.clone(), b],
            },
        )
    })
    .unwrap();
    scope(&mut db, "Delete", |db| db.delete(&a)).unwrap();
    travel(&mut db, false).unwrap();
    assert_eq!(db.snapshot().unwrap().workspace.shortlist.len(), 2);
}

#[test]
fn failed_replay_rolls_back_and_does_not_disable_future_history() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Repository::open(&dir.path().join("db")).unwrap();
    let id = scope(&mut db, "Create", |db| db.save(input(None, "A"))).unwrap();
    db.conn.execute_batch("CREATE TRIGGER fail_undo BEFORE DELETE ON portraits BEGIN SELECT RAISE(ABORT,'fixture'); END;").unwrap();
    assert!(travel(&mut db, false).is_err());
    assert_eq!(db.snapshot().unwrap().portraits.len(), 1);
    db.conn.execute_batch("DROP TRIGGER fail_undo;").unwrap();
    scope(&mut db, "Rename", |db| db.save(input(Some(id), "B"))).unwrap();
    travel(&mut db, false).unwrap();
    assert_eq!(db.snapshot().unwrap().portraits[0].display_name, "A");
}

#[test]
fn bounded_history_and_expired_recovery_clean_only_unreferenced_managed_files() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let path = root.join("catalogue.sqlite3");
    let mut db = Repository::open(&path).unwrap();
    std::fs::create_dir(root.join("thumbnails")).unwrap();
    let owned = root
        .join("thumbnails")
        .join(format!("{}.png", uuid::Uuid::new_v4()));
    std::fs::write(&owned, b"expired managed photo").unwrap();
    let outside = root.join("source.png");
    std::fs::write(&outside, b"untouched source").unwrap();
    let id = db
        .save_with_thumbnail(input(None, "A"), owned.to_str())
        .unwrap();
    for i in 0..105 {
        scope(&mut db, "Rename", |db| {
            db.save(input(Some(id.clone()), &format!("A {i}")))
        })
        .unwrap();
    }
    assert_eq!(db.snapshot().unwrap().workspace.history.len(), 100);
    scope(&mut db, "Delete", |db| db.delete(&id)).unwrap();
    db.conn.execute_batch("UPDATE history_batches SET created_at=datetime('now','-31 days'); UPDATE portrait_trash SET expires_at=datetime('now','-1 day');").unwrap();
    assert!(execute(
        &mut db,
        ToolsAction::Restore {
            id,
            destination: "blush".into()
        }
    )
    .is_err());
    drop(db);
    let db = Repository::open(&path).unwrap();
    assert!(db.snapshot().unwrap().workspace.history.is_empty());
    assert!(db.snapshot().unwrap().workspace.trash.is_empty());
    assert!(!owned.exists());
    assert_eq!(std::fs::read(outside).unwrap(), b"untouched source");
}

#[test]
fn typed_field_failures_roll_back_bulk_metadata_and_definition_deletion_is_undoable() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Repository::open(&dir.path().join("db")).unwrap();
    let id = db.save(input(None, "A")).unwrap();
    for (field, kind) in [("count", "number"), ("date", "date")] {
        scope(&mut db, "Field", |db| {
            execute(
                db,
                ToolsAction::SaveField {
                    id: Some(field.into()),
                    name: field.into(),
                    field_type: kind.into(),
                },
            )
        })
        .unwrap();
    }
    for (field, value) in [("count", "NaN"), ("date", "2026-02-31")] {
        assert!(scope(&mut db, "Invalid bulk", |db| execute(
            db,
            ToolsAction::Bulk {
                edit: BulkEdit {
                    ids: vec![id.clone()],
                    name_prefix: Some("Bad".into()),
                    fields: Some([(field.into(), value.into())].into()),
                    ..Default::default()
                }
            }
        ))
        .is_err());
        assert_eq!(db.snapshot().unwrap().portraits[0].display_name, "A");
    }
    scope(&mut db, "Values", |db| {
        execute(
            db,
            ToolsAction::SaveFields {
                portrait_id: id.clone(),
                values: [
                    ("count".into(), "12.5".into()),
                    ("date".into(), "2026-10-20".into()),
                ]
                .into(),
            },
        )
    })
    .unwrap();
    scope(&mut db, "Remove field", |db| {
        execute(db, ToolsAction::DeleteField { id: "count".into() })
    })
    .unwrap();
    travel(&mut db, false).unwrap();
    assert_eq!(
        db.snapshot().unwrap().workspace.values[&id]["count"],
        "12.5"
    );
}
