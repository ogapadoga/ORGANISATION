use super::*;
use std::collections::HashMap;

#[test]
fn merge_rolls_back_rows_and_new_media_then_retries_without_overwriting_existing_work() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("destination");
    let stage = temp.path().join("stage");
    fs::create_dir_all(root.join("thumbnails")).unwrap();
    fs::create_dir_all(stage.join("media")).unwrap();
    let photo_name = format!("{}.png", uuid::Uuid::new_v4());
    let existing_photo = root.join("thumbnails").join(&photo_name);
    fs::write(&existing_photo, b"existing photo must survive").unwrap();
    fs::write(
        stage.join("media").join(&photo_name),
        b"incoming different photo",
    )
    .unwrap();
    let portrait = |name: &str| PortraitInput {
        id: None,
        tag_ids: None,
        section_id: "blush".into(),
        display_name: name.into(),
        linked_folder_path: Some("D:\\Synthetic external folder".into()),
        notes: "retained notes".into(),
    };
    let mut destination = Repository::open(&root.join("catalogue.sqlite3")).unwrap();
    let existing_id = destination
        .save_with_thumbnail(portrait("Keep current name"), existing_photo.to_str())
        .unwrap();
    destination.conn.execute_batch(
        "CREATE TRIGGER reject_merge_board BEFORE INSERT ON board_items BEGIN SELECT RAISE(ABORT, 'synthetic merge failure'); END;",
    ).unwrap();
    let mut source = Repository::open(&stage.join("catalogue.sqlite3")).unwrap();
    let conflicting_id = source.save(portrait("Older incoming name")).unwrap();
    source
        .conn
        .execute(
            "UPDATE portraits SET id=?1 WHERE id=?2",
            params![existing_id, conflicting_id],
        )
        .unwrap();
    let incoming_id = source
        .save_with_thumbnail(
            portrait("Incoming person"),
            Some(&format!("thumbnails/{photo_name}")),
        )
        .unwrap();
    source
        .save_board(portrait("Incoming board"), "Reference board", None)
        .unwrap();
    drop(source);
    let state = AppState {
        db: std::sync::Mutex::new(Ok(destination)),
        root: root.clone(),
        crops: Default::default(),
    };

    assert!(merge_restore(&state, &stage)
        .unwrap_err()
        .contains("Unable to merge a board"));
    state
        .with_db(|db| {
            let snapshot = db.snapshot()?;
            assert_eq!(snapshot.portraits.len(), 1);
            assert_eq!(snapshot.portraits[0].display_name, "Keep current name");
            assert!(db.boards()?.is_empty());
            Ok(())
        })
        .unwrap();
    assert_eq!(fs::read_dir(root.join("thumbnails")).unwrap().count(), 1);
    assert_eq!(
        fs::read(&existing_photo).unwrap(),
        b"existing photo must survive"
    );
    assert_eq!(
        fs::read(stage.join("media").join(&photo_name)).unwrap(),
        b"incoming different photo"
    );

    state
        .with_db(|db| {
            db.conn
                .execute_batch("DROP TRIGGER reject_merge_board;")
                .map_err(crate::repository::db_error)
        })
        .unwrap();
    assert_eq!(merge_restore(&state, &stage).unwrap(), (1, 1, 1));
    state
        .with_db(|db| {
            let snapshot = db.snapshot()?;
            let existing = snapshot
                .portraits
                .iter()
                .find(|portrait| portrait.id == existing_id)
                .unwrap();
            assert_eq!(existing.display_name, "Keep current name");
            assert_eq!(existing.thumbnail_path.as_deref(), existing_photo.to_str());
            let incoming = snapshot
                .portraits
                .iter()
                .find(|portrait| portrait.id == incoming_id)
                .unwrap();
            assert_eq!(
                incoming.linked_folder_path.as_deref(),
                Some("D:\\Synthetic external folder")
            );
            let imported_photo = Path::new(incoming.thumbnail_path.as_ref().unwrap());
            assert_ne!(imported_photo, existing_photo);
            assert_eq!(
                imported_photo.parent(),
                Some(root.join("thumbnails").as_path())
            );
            assert_eq!(
                fs::read(imported_photo).unwrap(),
                b"incoming different photo"
            );
            assert_eq!(db.boards()?.len(), 1);
            Ok(())
        })
        .unwrap();
    assert_eq!(
        fs::read(&existing_photo).unwrap(),
        b"existing photo must survive"
    );
}

#[test]
fn media_staging_failure_removes_new_copies_and_preserves_existing_files() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("app");
    let stage = temp.path().join("stage");
    fs::create_dir_all(root.join("thumbnails")).unwrap();
    fs::create_dir_all(stage.join("media")).unwrap();
    let source = Repository::open(&stage.join("catalogue.sqlite3")).unwrap();
    drop(source);
    for name in ["one.png", "two.png"] {
        fs::write(stage.join("media").join(name), b"incoming").unwrap();
    }
    let blocked = fs::read_dir(stage.join("media"))
        .unwrap()
        .last()
        .unwrap()
        .unwrap()
        .file_name();
    let conflict = root.join("thumbnails").join(blocked);
    fs::create_dir(&conflict).unwrap();
    let state = AppState {
        db: std::sync::Mutex::new(Repository::open(&root.join("catalogue.sqlite3"))),
        root: root.clone(),
        crops: Default::default(),
    };
    assert!(merge_restore(&state, &stage).is_err());
    assert_eq!(fs::read_dir(root.join("thumbnails")).unwrap().count(), 1);
    assert!(conflict.is_dir());
    fs::remove_dir(conflict).unwrap();
    assert!(merge_restore(&state, &stage).is_ok());
    assert_eq!(fs::read_dir(root.join("thumbnails")).unwrap().count(), 2);
}

#[test]
fn additive_merge_keeps_locally_deleted_portraits_in_trash() {
    let temp = tempfile::tempdir().unwrap();
    let stage = temp.path().join("stage");
    fs::create_dir_all(stage.join("media")).unwrap();
    let mut source = Repository::open(&stage.join("catalogue.sqlite3")).unwrap();
    let portrait = PortraitInput {
        id: None,
        section_id: "blush".into(),
        display_name: "Archived".into(),
        notes: "keep my notes".into(),
        linked_folder_path: None,
        tag_ids: None,
    };
    let id = source.save(portrait.clone()).unwrap();
    drop(source);
    let path = temp.path().join("destination");
    let mut db = Repository::open(&path).unwrap();
    db.save(PortraitInput {
        id: Some(id.clone()),
        ..portrait
    })
    .unwrap();
    db.delete(&id).unwrap();
    let state = AppState {
        db: std::sync::Mutex::new(Ok(db)),
        root: temp.path().into(),
        crops: Default::default(),
    };
    for _ in 0..2 {
        assert_eq!(merge_restore(&state, &stage).unwrap(), (0, 1, 0));
    }
    drop(state);
    let snapshot = Repository::open(&path).unwrap().snapshot().unwrap();
    assert!(snapshot.portraits.is_empty());
    assert_eq!(snapshot.workspace.trash[0].id, id);
}

#[test]
fn legacy_workspace_media_round_trips_to_another_root() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("source");
    fs::create_dir_all(root.join("thumbnails")).unwrap();
    let path = root
        .join("thumbnails")
        .join(format!("{}.png", uuid::Uuid::new_v4()));
    fs::write(&path, b"retained Director reference").unwrap();
    let repo = Repository::open(&root.join("catalogue.sqlite3")).unwrap();
    let key = "director_board:legacy";
    let saved = serde_json::json!({
        "document":{"id":"legacy","nodes":[]},
        "undo":[{"nodes":[{"source_path":path}]}],
        "redo":[],
        "revision":2,
    });
    repo.conn
        .execute(
            "INSERT INTO settings VALUES (?1,?2,datetime('now'))",
            params![key, saved.to_string()],
        )
        .unwrap();
    assert!(!repo.snapshot().unwrap().settings.contains_key(key));
    assert!(crate::tools::recovery_paths(&repo.conn)
        .unwrap()
        .contains(&path.to_string_lossy().into_owned()));
    let copy = temp.path().join("copy.sqlite3");
    copy_database(&repo, &copy).unwrap();
    normalize_database(&copy, &root).unwrap();
    let archive = temp.path().join("desk.organisation-backup");
    let manifest = write_archive(&root, &copy, &archive, "manual", 0).unwrap();
    assert_eq!(manifest.image_count, 1);
    let stage = temp.path().join("stage");
    extract(&archive, &stage).unwrap();
    let merge_root = temp.path().join("merged");
    fs::create_dir_all(merge_root.join("thumbnails")).unwrap();
    let merge_db = Repository::open(&merge_root.join("catalogue.sqlite3")).unwrap();
    let state = AppState {
        db: std::sync::Mutex::new(Ok(merge_db)),
        root: merge_root.clone(),
        crops: Default::default(),
    };
    merge_restore(&state, &stage).unwrap();
    merge_restore(&state, &stage).unwrap();
    state
        .with_db(|db| {
            let paths = crate::tools::recovery_paths(&db.conn)?;
            assert_eq!(paths.len(), 1);
            assert!(std::path::Path::new(&paths[0]).starts_with(&merge_root));
            assert_eq!(fs::read(&paths[0]).unwrap(), b"retained Director reference");
            assert!(!db.snapshot()?.settings.contains_key(key));
            Ok(())
        })
        .unwrap();
    let destination = temp.path().join("destination");
    fs::create_dir_all(destination.join("thumbnails")).unwrap();
    for item in fs::read_dir(stage.join("media")).unwrap() {
        let item = item.unwrap();
        fs::copy(
            item.path(),
            destination.join("thumbnails").join(item.file_name()),
        )
        .unwrap();
    }
    let restored = destination.join("catalogue.sqlite3");
    fs::copy(stage.join("catalogue.sqlite3"), &restored).unwrap();
    absolute_database(&restored, &destination).unwrap();
    let db = Repository::open(&restored).unwrap();
    let raw: String = db
        .conn
        .query_row("SELECT value_json FROM settings WHERE key=?1", [key], |r| {
            r.get(0)
        })
        .unwrap();
    let restored: serde_json::Value = serde_json::from_str(&raw).unwrap();
    let image = restored["undo"][0]["nodes"][0]["source_path"]
        .as_str()
        .unwrap();
    assert!(std::path::Path::new(image).starts_with(&destination));
    assert_eq!(fs::read(image).unwrap(), b"retained Director reference");
}
use crate::models::PortraitInput;
#[test]
fn merge_after_category_deletion_preserves_existing_and_maps_missing_categories() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("destination");
    let stage = dir.path().join("stage");
    fs::create_dir_all(root.join("thumbnails")).unwrap();
    fs::create_dir_all(stage.join("media")).unwrap();
    let mut source = Repository::open(&stage.join("catalogue.sqlite3")).unwrap();
    for section in ["blush", "powder", "cream"] {
        source
            .save(PortraitInput {
                id: None,
                tag_ids: None,
                section_id: section.into(),
                display_name: section.into(),
                notes: "Keep backup notes".into(),
                linked_folder_path: Some("D:\\Keep external files".into()),
            })
            .unwrap();
    }
    drop(source);
    let mut destination = Repository::open(&root.join("catalogue.sqlite3")).unwrap();
    destination.delete_section("blush", None, 0).unwrap();
    let state = AppState {
        db: std::sync::Mutex::new(Ok(destination)),
        root,
        crops: Default::default(),
    };
    assert_eq!(merge_restore(&state, &stage).unwrap().0, 3);
    state
        .with_db(|db| {
            let snapshot = db.snapshot()?;
            assert_eq!(snapshot.sections.len(), 2);
            for portrait in &snapshot.portraits {
                assert_eq!(
                    portrait.section_id,
                    if portrait.display_name == "cream" {
                        "cream"
                    } else {
                        "powder"
                    }
                );
                assert_eq!(
                    portrait.linked_folder_path.as_deref(),
                    Some("D:\\Keep external files")
                );
            }
            db.delete_section("powder", Some("cream"), 2)?;
            Ok(())
        })
        .unwrap();
    assert_eq!(merge_restore(&state, &stage).unwrap(), (0, 3, 0));
    assert_eq!(
        state
            .with_db(|db| Ok(db.snapshot()?.portraits.len()))
            .unwrap(),
        3
    );
}
#[test]
fn archive_round_trip_is_portable_and_detects_corruption() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    fs::create_dir(root.join("thumbnails")).unwrap();
    let image = root.join("thumbnails").join("face.png");
    fs::write(&image, b"not a real image but preserved bytes").unwrap();
    fs::write(root.join("thumbnails").join("orphan.png"), b"unused").unwrap();
    let db_path = root.join("catalogue.sqlite3");
    let mut repo = Repository::open(&db_path).unwrap();
    repo.conn.execute(
        "INSERT INTO feedback_notes VALUES('legacy-note','Saved draft','Keep draft','ideas',1,'open',0,0,1,'x','x')",
        [],
    ).unwrap();
    repo.save_with_thumbnail(
        PortraitInput {
            id: None,
            tag_ids: None,
            section_id: "blush".into(),
            display_name: "Backup Person".into(),
            linked_folder_path: Some("D:\\People Î©".into()),
            notes: "kept".into(),
        },
        Some(image.to_str().unwrap()),
    )
    .unwrap();
    let temp = root.join("copy.sqlite3");
    copy_database(&repo, &temp).unwrap();
    assert_eq!(normalize_database(&temp, root).unwrap(), 0);
    let archive = root.join("test.organisation-backup");
    let manifest = write_archive(root, &temp, &archive, "manual", 0).unwrap();
    assert_eq!(manifest.portrait_count, 1);
    assert_eq!(manifest.linked_folder_count, 1);
    assert_eq!(manifest.image_count, 1);
    assert_eq!(manifest.feedback_count, 1);
    validate(&archive, true).unwrap();
    let extract_to = root.join("extracted");
    extract(&archive, &extract_to).unwrap();
    let conn = Connection::open(extract_to.join("catalogue.sqlite3")).unwrap();
    assert_eq!(
        feedback_count(&extract_to.join("catalogue.sqlite3")).unwrap(),
        1
    );
    let values: (String, String) = conn
        .query_row(
            "SELECT thumbnail_path,linked_folder_path FROM portraits",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!(values.0, "thumbnails/face.png");
    assert_eq!(values.1, "D:\\People Î©");
    let mut bytes = fs::read(&archive).unwrap();
    *bytes.last_mut().unwrap() ^= 1;
    fs::write(&archive, bytes).unwrap();
    assert!(validate(&archive, true).unwrap_err().contains("integrity"));
}
#[test]
fn merging_foldered_collections_reuses_folder_names_and_keeps_local_placement() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("destination");
    let stage = temp.path().join("stage");
    fs::create_dir_all(root.join("thumbnails")).unwrap();
    fs::create_dir_all(stage.join("media")).unwrap();
    let mut source = Repository::open(&stage.join("catalogue.sqlite3")).unwrap();
    let mut destination = Repository::open(&root.join("catalogue.sqlite3")).unwrap();
    let tag = |name: &str| crate::tags::TagInput {
        id: None,
        name: name.into(),
        description: String::new(),
        theme_id: "minimal".into(),
        overrides: Default::default(),
        pinned: false,
    };
    source.conn.execute_batch("INSERT INTO collection_folders VALUES ('source','Editorial','editorial'),('empty','Empty','empty')").unwrap();
    let imported = source
        .save_tag_with_folder(tag("Import me"), Some("source"))
        .unwrap();
    source
        .save_tag_with_folder(tag("Shared name"), Some("source"))
        .unwrap();
    destination
        .conn
        .execute_batch("INSERT INTO collection_folders VALUES ('local','EDITORIAL','editorial')")
        .unwrap();
    let existing = destination.save_tag(tag("Shared name")).unwrap();
    drop(source);
    let state = AppState {
        db: std::sync::Mutex::new(Ok(destination)),
        root,
        crops: Default::default(),
    };
    for _ in 0..2 {
        merge_restore(&state, &stage).unwrap();
        state
            .with_db(|db| {
                let snapshot = db.tags_snapshot()?;
                assert_eq!(snapshot.tags.len(), 2);
                assert_eq!(snapshot.folders.len(), 2);
                assert!(snapshot.folders.iter().any(|f| f.id == "empty"));
                assert_eq!(
                    snapshot
                        .tags
                        .iter()
                        .find(|t| t.id == imported)
                        .unwrap()
                        .folder_id
                        .as_deref(),
                    Some("local")
                );
                assert!(snapshot
                    .tags
                    .iter()
                    .find(|t| t.id == existing)
                    .unwrap()
                    .folder_id
                    .is_none());
                Ok(())
            })
            .unwrap();
    }
}

#[test]
fn version_four_archives_upgrade_without_changing_original_archive() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    fs::create_dir(root.join("thumbnails")).unwrap();
    let path = root.join("old.sqlite3");
    let repo = Repository::open(&path).unwrap();
    repo.conn.execute_batch("DROP TABLE feedback_notes; DROP TABLE history_rows; DROP TABLE history_batches; DROP TABLE portrait_trash; DROP TABLE portrait_fields; DROP TABLE custom_fields; DROP TABLE portrait_shortlist; DROP TABLE saved_views; PRAGMA user_version=4; PRAGMA wal_checkpoint(TRUNCATE);").unwrap();
    drop(repo);
    let archive = root.join("old.organisation-backup");
    write_archive(root, &path, &archive, "manual", 0).unwrap();
    let digest = sha256_path(&archive).unwrap();
    let stage = root.join("stage");
    extract(&archive, &stage).unwrap();
    let conn = Connection::open(stage.join("catalogue.sqlite3")).unwrap();
    assert_eq!(feedback_count(&stage.join("catalogue.sqlite3")).unwrap(), 0);
    assert_eq!(
        conn.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        crate::repository::SCHEMA_VERSION
    );
    assert_eq!(sha256_path(&archive).unwrap(), digest);
}
#[test]
fn recovery_history_and_photos_round_trip_to_a_different_data_root() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("original");
    fs::create_dir_all(root.join("thumbnails")).unwrap();
    let image = root
        .join("thumbnails")
        .join(format!("{}.png", uuid::Uuid::new_v4()));
    fs::write(&image, b"managed photo bytes").unwrap();
    let mut repo = Repository::open(&root.join("catalogue.sqlite3")).unwrap();
    let id = crate::history::scope(&mut repo, "Create", |db| {
        db.save_with_thumbnail(
            crate::models::PortraitInput {
                id: None,
                tag_ids: None,
                section_id: "blush".into(),
                display_name: "Portable Î©".into(),
                linked_folder_path: Some("D:\\User folder".into()),
                notes: "Preserved".into(),
            },
            image.to_str(),
        )
    })
    .unwrap();
    crate::history::scope(&mut repo, "Delete", |db| db.delete(&id)).unwrap();
    crate::history::scope(&mut repo, "Restore", |db| {
        crate::tools::execute(
            db,
            crate::tools::ToolsAction::Restore {
                id: id.clone(),
                destination: "blush".into(),
            },
        )
    })
    .unwrap();
    let copied = dir.path().join("copy.sqlite3");
    copy_database(&repo, &copied).unwrap();
    normalize_database(&copied, &root).unwrap();
    let archive = dir.path().join("portable.organisation-backup");
    let manifest = write_archive(&root, &copied, &archive, "manual", 0).unwrap();
    assert_eq!(manifest.image_count, 1);
    let stage = dir.path().join("stage");
    extract(&archive, &stage).unwrap();
    let new_root = dir.path().join("new-computer");
    fs::create_dir_all(new_root.join("thumbnails")).unwrap();
    for item in fs::read_dir(stage.join("media")).unwrap() {
        let item = item.unwrap();
        fs::copy(
            item.path(),
            new_root.join("thumbnails").join(item.file_name()),
        )
        .unwrap();
    }
    let restored = new_root.join("catalogue.sqlite3");
    fs::copy(stage.join("catalogue.sqlite3"), &restored).unwrap();
    absolute_database(&restored, &new_root).unwrap();
    let mut restored = Repository::open(&restored).unwrap();
    crate::history::travel(&mut restored, false).unwrap();
    assert_eq!(restored.snapshot().unwrap().workspace.trash.len(), 1);
    crate::tools::execute(
        &mut restored,
        crate::tools::ToolsAction::Restore {
            id: id.clone(),
            destination: "cream".into(),
        },
    )
    .unwrap();
    let p = &restored.snapshot().unwrap().portraits[0];
    let photo = Path::new(p.thumbnail_path.as_ref().unwrap());
    assert!(photo.starts_with(&new_root));
    assert_eq!(fs::read(photo).unwrap(), b"managed photo bytes");
    assert_eq!(p.linked_folder_path.as_deref(), Some("D:\\User folder"));
    assert!(image.exists());
}

#[test]
fn portable_archives_include_active_and_undo_only_room_backgrounds() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    fs::create_dir(root.join("thumbnails")).unwrap();
    let names: Vec<String> = (0..3)
        .map(|_| format!("{}.png", uuid::Uuid::new_v4()))
        .collect();
    for name in &names {
        fs::write(root.join("thumbnails").join(name), name.as_bytes()).unwrap();
    }
    let mut repo = Repository::open(&root.join("catalogue.sqlite3")).unwrap();
    let tag = repo
        .conn
        .query_row("SELECT id FROM tags LIMIT 1", [], |r| r.get::<_, String>(0))
        .optional()
        .unwrap();
    let id = if let Some(id) = tag {
        id
    } else {
        repo.conn.execute("INSERT INTO tags(id,name,name_key,slug,description,theme_id,overrides_json,pinned,sort_order,created_at,updated_at) VALUES('room','Room','room','room','','soft-romantic','{}',0,0,datetime('now'),datetime('now'))", []).unwrap();
        "room".into()
    };
    for name in &names[..2] {
        crate::history::scope(&mut repo, "Change background", |db| {
            db.conn
                .execute(
                    "UPDATE tags SET overrides_json=?2 WHERE id=?1",
                    params![id, serde_json::json!({"backgroundImage":name}).to_string()],
                )
                .map_err(crate::repository::db_error)?;
            Ok(())
        })
        .unwrap();
    }
    let copy = root.join("copy.sqlite3");
    copy_database(&repo, &copy).unwrap();
    normalize_database(&copy, root).unwrap();
    let archive = root.join("rooms.organisation-backup");
    let manifest = write_archive(root, &copy, &archive, "manual", 0).unwrap();
    assert_eq!(manifest.image_count, 2);
    let stage = root.join("stage");
    extract(&archive, &stage).unwrap();
    for name in &names[..2] {
        assert_eq!(
            fs::read(stage.join("media").join(name)).unwrap(),
            name.as_bytes()
        );
    }
    assert!(!stage.join("media").join(&names[2]).exists());
    let mapped = crate::tools::remap_background(
        &serde_json::json!({"backgroundImage":names[1],"backgroundOpacity":0.5}).to_string(),
        &[(
            format!("thumbnails/{}", names[1]),
            root.join("thumbnails")
                .join(&names[2])
                .to_string_lossy()
                .into_owned(),
        )]
        .into(),
    )
    .unwrap();
    let value: serde_json::Value = serde_json::from_str(&mapped).unwrap();
    assert_eq!(value["backgroundImage"], names[2]);
    assert_eq!(value["backgroundOpacity"], 0.5);
}
#[test]
fn merge_includes_custom_values_views_shortlist_and_trash_without_overwriting_current_records() {
    let dir = tempfile::tempdir().unwrap();
    let mut source = Repository::open(&dir.path().join("source")).unwrap();
    let mut dest = Repository::open(&dir.path().join("destination")).unwrap();
    let p = crate::models::PortraitInput {
        id: None,
        tag_ids: None,
        section_id: "blush".into(),
        display_name: "Person".into(),
        linked_folder_path: None,
        notes: "Keep".into(),
    };
    let id = source.save(p.clone()).unwrap();
    dest.save(crate::models::PortraitInput {
        id: Some(id.clone()),
        ..p.clone()
    })
    .unwrap();
    crate::tools::execute(
        &mut source,
        crate::tools::ToolsAction::SaveField {
            id: Some("project".into()),
            name: "Project".into(),
            field_type: "text".into(),
        },
    )
    .unwrap();
    crate::tools::execute(
        &mut source,
        crate::tools::ToolsAction::SaveFields {
            portrait_id: id.clone(),
            values: [("project".into(), "Autumn".into())].into(),
        },
    )
    .unwrap();
    crate::tools::execute(
        &mut source,
        crate::tools::ToolsAction::Shortlist {
            ids: vec![id.clone()],
        },
    )
    .unwrap();
    crate::tools::execute(
        &mut source,
        crate::tools::ToolsAction::SaveView {
            id: Some("view".into()),
            name: "View".into(),
            view_type: "view".into(),
            value: serde_json::json!({"page":"portraits","size":72,"left":0,"top":0}),
        },
    )
    .unwrap();
    let deleted = source.save(p).unwrap();
    source.delete(&deleted).unwrap();
    let tx = dest.conn.transaction().unwrap();
    crate::tools::merge_workspace(
        &source.conn,
        &tx,
        &[id.clone()].into(),
        &HashMap::new(),
        &HashMap::new(),
        &[("blush".into(), "blush".into())].into(),
    )
    .unwrap();
    tx.commit().unwrap();
    let data = dest.snapshot().unwrap().workspace;
    assert_eq!(data.values[&id]["project"], "Autumn");
    assert_eq!(data.shortlist, vec![id]);
    assert_eq!(data.views.len(), 1);
    assert_eq!(data.trash[0].id, deleted);
}
