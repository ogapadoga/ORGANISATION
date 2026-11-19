use super::*;

#[test]
fn board_references_are_project_scoped_and_follow_deletion_and_undo() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("catalogue.sqlite3");
    let db = Repository::open(&path).unwrap();
    db.conn.execute_batch("DROP TABLE project_board_items; PRAGMA user_version=9;
        INSERT INTO projects VALUES ('one','First',''),('two','Second','');
        INSERT INTO board_items(id,display_name,display_title,created_at,updated_at) VALUES('board','Wardrobe','Fitting','','');").unwrap();
    drop(db);
    let mut db = Repository::open(&path).unwrap();
    let attach = |project: &str, attached| Action::ProjectBoard {
        project_id: project.into(),
        board_id: "board".into(),
        attached,
    };
    for project in ["one", "two", "one"] {
        execute(&mut db, attach(project, true)).unwrap();
    }
    assert_eq!(rows(&db.conn, "project_board_items").unwrap().len(), 2);
    execute(&mut db, attach("one", false)).unwrap();
    assert_eq!(
        rows(&db.conn, "project_board_items").unwrap()[0]["project_id"],
        "two"
    );
    crate::history::scope(&mut db, "Delete board", |db| db.delete_board("board")).unwrap();
    assert!(rows(&db.conn, "project_board_items").unwrap().is_empty());
    crate::history::travel(&mut db, false).unwrap();
    assert_eq!(
        rows(&db.conn, "project_board_items").unwrap()[0]["project_id"],
        "two"
    );
}

#[test]
fn version_eight_round_upgrade_preserves_roster_and_snapshots_survive_edits() {
    let temporary = tempfile::tempdir().unwrap();
    let path = temporary.path().join("catalogue.sqlite3");
    let mut db = Repository::open(&path).unwrap();
    let first = person(&mut db);
    let second = person(&mut db);
    execute(
        &mut db,
        Action::AppendProjectSelection {
            project_id: "project".into(),
            new_name: Some("Casting".into()),
            ids: vec![second.clone(), first.clone()],
        },
    )
    .unwrap();
    db.conn
        .execute_batch("DROP TABLE project_rounds; PRAGMA user_version=8;")
        .unwrap();
    drop(db);
    let mut db = Repository::open(&path).unwrap();
    assert!(std::fs::read_dir(temporary.path()).unwrap().any(|p| p
        .unwrap()
        .file_name()
        .to_string_lossy()
        .contains("backup-v8-project-rounds")));
    let save = || Action::SaveRound {
        id: "round".into(),
        project_id: "project".into(),
        name: "Round one".into(),
    };
    crate::history::scope(&mut db, "Save round", |db| execute(db, save())).unwrap();
    crate::history::travel(&mut db, false).unwrap();
    assert!(rows(&db.conn, "project_rounds").unwrap().is_empty());
    crate::history::travel(&mut db, true).unwrap();
    db.conn
        .execute("DELETE FROM portraits WHERE id=?1", [&second])
        .unwrap();
    db.conn
        .execute(
            "UPDATE project_people SET decision='reject',notes='new'",
            [],
        )
        .unwrap();
    execute(&mut db, save()).unwrap();
    drop(db);
    let db = Repository::open(&path).unwrap();
    let rows = rows(&db.conn, "project_rounds").unwrap();
    let frozen: Vec<RoundMember> =
        serde_json::from_str(rows[0]["members_json"].as_str().unwrap()).unwrap();
    assert_eq!(frozen.len(), 2);
    assert_eq!(frozen[0].id, second);
    assert_eq!(frozen[1].id, first);
    assert_eq!(frozen[1].decision, "undecided");
    assert_eq!(frozen[1].notes, "");
    assert!(read_rows(&db.conn, "project_rounds", false).unwrap()[0]
        .get("members_json")
        .is_none());
}

#[test]
fn selection_appends_once_and_preserves_project_member_details_and_order() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Repository::open(&dir.path().join("db")).unwrap();
    let a = person(&mut db);
    let b = person(&mut db);
    let c = person(&mut db);
    let append =
        |project: &str, name: Option<&str>, ids: &[&String]| Action::AppendProjectSelection {
            project_id: project.into(),
            new_name: name.map(str::to_owned),
            ids: ids.iter().map(|id| (*id).clone()).collect(),
        };
    let create = || append("job", Some("Spring"), &[&b, &a]);
    crate::history::scope(&mut db, "Create with selection", |db| execute(db, create())).unwrap();
    crate::history::travel(&mut db, false).unwrap();
    assert!(rows(&db.conn, "projects").unwrap().is_empty());
    crate::history::travel(&mut db, true).unwrap();
    execute(
        &mut db,
        Action::Review {
            portrait_id: a.clone(),
            project_id: Some("job".into()),
            rating: 5,
            decision: "pick".into(),
            notes: "Retain me".into(),
        },
    )
    .unwrap();
    let before = rows(&db.conn, "project_people").unwrap();
    crate::history::scope(&mut db, "Append selection", |db| {
        execute(db, append("job", None, &[&a, &c]))
    })
    .unwrap();
    let after = rows(&db.conn, "project_people").unwrap();
    assert_eq!(&after[..2], &before);
    assert_eq!(after[2]["portrait_id"], c);
    assert_eq!(after[2]["position"], 2);
    execute(&mut db, append("job", None, &[&c, &a])).unwrap();
    execute(&mut db, create()).unwrap();
    assert_eq!(rows(&db.conn, "project_people").unwrap(), after);
    crate::history::travel(&mut db, false).unwrap();
    assert_eq!(rows(&db.conn, "project_people").unwrap(), before);
    let missing = "removed".to_owned();
    assert!(execute(&mut db, append("new", Some("Fails"), &[&a, &missing])).is_err());
    assert!(execute(&mut db, append("removed-project", None, &[&a])).is_err());
    assert_eq!(rows(&db.conn, "projects").unwrap().len(), 1);
}

#[test]
fn smart_room_ranges_validate_bounds_and_read_legacy_rules() {
    let temp = tempfile::tempdir().unwrap();
    let db = Repository::open(&temp.path().join("db")).unwrap();
    db.conn.execute_batch("INSERT INTO custom_fields VALUES('count','Count','number',0), ('when','When','date',1)").unwrap();
    let mut rule: RoomRule = serde_json::from_value(serde_json::json!({"query":"","minRating":0,"decision":"any","tagIds":[],"tagMode":"all","folder":"any","projectId":null})).unwrap();
    rule.validate(&db.conn).unwrap();
    for (field, min, max, expected) in [
        ("count", "-2.5", "0", true),
        ("count", "", "-100", true),
        ("count", "3", "2", false),
        ("count", "NaN", "", false),
        ("when", "2024-02-29", "", true),
        ("when", "2025-02-29", "", false),
        ("when", "", "", false),
        ("missing", "", "1", false),
    ] {
        rule.field_ranges = vec![FieldRange {
            field_id: field.into(),
            min: min.into(),
            max: max.into(),
        }];
        assert_eq!(
            rule.validate(&db.conn).is_ok(),
            expected,
            "{field} {min} {max}"
        );
    }
    rule.field_ranges.clear();
    rule.excluded_tag_ids.push("removed".into());
    assert!(rule.validate(&db.conn).is_err());
}
#[test]
fn multi_upsert_batch_uses_one_history_header_and_undo_restores_every_row() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Repository::open(&dir.path().join("db")).unwrap();
    let id = person(&mut db);
    crate::history::scope(&mut db, "Two upserts", |db| {
        execute(
            db,
            Action::Project {
                id: Some("project".into()),
                name: "Before".into(),
                notes: "".into(),
            },
        )?;
        execute(
            db,
            Action::Project {
                id: Some("project".into()),
                name: "After".into(),
                notes: "".into(),
            },
        )?;
        execute(
            db,
            Action::Review {
                portrait_id: id.clone(),
                project_id: None,
                rating: 3,
                decision: "pick".into(),
                notes: "".into(),
            },
        )?;
        Ok(())
    })
    .unwrap();
    assert_eq!(
        db.conn
            .query_row("SELECT count(*) FROM history_batches", [], |r| r
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
    crate::history::travel(&mut db, false).unwrap();
    assert!(rows(&db.conn, "projects").unwrap().is_empty());
    assert!(rows(&db.conn, "portrait_reviews").unwrap().is_empty());
}
fn person(db: &mut Repository) -> String {
    db.save(crate::models::PortraitInput {
        id: None,
        tag_ids: None,
        section_id: "blush".into(),
        display_name: "Test person".into(),
        notes: "keep".into(),
        linked_folder_path: None,
    })
    .unwrap()
}
#[test]
fn migration_is_additive_and_review_project_history_is_independent() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("catalogue.sqlite3");
    let mut db = Repository::open(&path).unwrap();
    let id = person(&mut db);
    db.conn.execute_batch("PRAGMA user_version=6").unwrap();
    drop(db);
    let mut db = Repository::open(&path).unwrap();
    assert_eq!(db.snapshot().unwrap().portraits[0].id, id);
    assert!(std::fs::read_dir(dir.path()).unwrap().any(|e| e
        .unwrap()
        .file_name()
        .to_string_lossy()
        .contains("backup-v6-workflows")));
    crate::history::scope(&mut db, "Project", |db| {
        execute(
            db,
            Action::Project {
                id: Some("job".into()),
                name: "Campaign".into(),
                notes: "".into(),
            },
        )
    })
    .unwrap();
    execute(
        &mut db,
        Action::Members {
            project_id: "job".into(),
            ids: vec![id.clone()],
        },
    )
    .unwrap();
    execute(
        &mut db,
        Action::Review {
            portrait_id: id.clone(),
            project_id: Some("job".into()),
            rating: 5,
            decision: "pick".into(),
            notes: "job only".into(),
        },
    )
    .unwrap();
    assert!(rows(&db.conn, "portrait_reviews").unwrap().is_empty());
    assert_eq!(
        rows(&db.conn, "project_people").unwrap()[0]["notes"],
        "job only"
    );
    assert!(execute(
        &mut db,
        Action::Review {
            portrait_id: id.clone(),
            project_id: None,
            rating: 9,
            decision: "pick".into(),
            notes: "".into()
        }
    )
    .is_err());
    crate::history::scope(&mut db, "Delete", |db| db.delete(&id)).unwrap();
    crate::history::travel(&mut db, false).unwrap();
    assert_eq!(rows(&db.conn, "project_people").unwrap().len(), 1);
}
#[test]
fn sheet_is_atomic_and_keeps_images_and_user_folders() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Repository::open(&dir.path().join("db")).unwrap();
    let id = person(&mut db);
    let row = |name: &str| SheetRow {
        id: id.clone(),
        previous_name: Some("Test person".into()),
        previous: Some(SheetPrevious {
            section_id: "blush".into(),
            folder: None,
            notes: "keep".into(),
            tags: vec![],
            fields: HashMap::new(),
        }),
        name: name.into(),
        section_id: "blush".into(),
        folder: None,
        notes: "CSV".into(),
        tags: vec![],
        fields: HashMap::new(),
    };
    assert!(execute(
        &mut db,
        Action::Sheet {
            rows: vec![row("Changed"), row("Duplicate ID")]
        }
    )
    .is_err());
    assert_eq!(
        db.snapshot().unwrap().portraits[0].display_name,
        "Test person"
    );
    execute(
        &mut db,
        Action::Sheet {
            rows: vec![row("Changed")],
        },
    )
    .unwrap();
    assert_eq!(db.snapshot().unwrap().portraits[0].sort_order, 0);
    assert!(execute(
        &mut db,
        Action::Sheet {
            rows: vec![row("Stale")]
        }
    )
    .is_err());
}
#[test]
fn sheet_rejects_same_name_metadata_edits_and_rolls_back_the_whole_batch() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Repository::open(&dir.path().join("db")).unwrap();
    let id = person(&mut db);
    let fresh_id = uuid::Uuid::new_v4().to_string();
    let row = |id: String, previous_name: Option<String>| SheetRow {
        previous: if previous_name.is_some() {
            Some(SheetPrevious {
                section_id: "blush".into(),
                folder: None,
                notes: "keep".into(),
                tags: vec![],
                fields: HashMap::new(),
            })
        } else {
            None
        },
        id,
        previous_name,
        name: "CSV name".into(),
        section_id: "blush".into(),
        folder: None,
        notes: "CSV notes".into(),
        tags: vec![],
        fields: HashMap::new(),
    };
    db.conn
        .execute(
            "UPDATE portraits SET notes='Newer notes' WHERE id=?1",
            [&id],
        )
        .unwrap();
    let result = crate::history::scope(&mut db, "Stale CSV", |db| {
        execute(
            db,
            Action::Sheet {
                rows: vec![
                    row(fresh_id.clone(), None),
                    row(id.clone(), Some("Test person".into())),
                ],
            },
        )
    });
    assert!(
        result.is_err(),
        "A same-name metadata change must invalidate the reviewed batch"
    );
    let people = db.snapshot().unwrap().portraits;
    assert_eq!(people.len(), 1, "An earlier new row must be rolled back");
    assert_eq!(people[0].notes, "Newer notes");
    assert_eq!(people[0].display_name, "Test person");
    assert_eq!(
        db.conn
            .query_row("SELECT count(*) FROM history_batches", [], |r| r
                .get::<_, i64>(0))
            .unwrap(),
        0
    );
}
#[test]
fn sheet_checks_each_overwritten_property_and_repreview_can_retry_and_undo() {
    for changed in ["section", "folder", "tags", "field"] {
        let dir = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&dir.path().join("db")).unwrap();
        let id = person(&mut db);
        db.conn
            .execute(
                "INSERT INTO custom_fields VALUES('field','Field','text',0)",
                [],
            )
            .unwrap();
        let tag = db
            .save_tag(crate::tags::TagInput {
                id: None,
                name: "Tag".into(),
                description: "".into(),
                theme_id: "editorial".into(),
                overrides: Default::default(),
                pinned: false,
            })
            .unwrap();
        let preview = |db: &Repository| {
            let p = &db.snapshot().unwrap().portraits[0];
            let field = db
                .conn
                .query_row(
                    "SELECT value FROM portrait_fields WHERE portrait_id=?1 AND field_id='field'",
                    [&id],
                    |r| r.get::<_, String>(0),
                )
                .optional()
                .unwrap()
                .unwrap_or_default();
            SheetRow {
                id: id.clone(),
                previous_name: Some(p.display_name.clone()),
                previous: Some(SheetPrevious {
                    section_id: p.section_id.clone(),
                    folder: p.linked_folder_path.clone(),
                    notes: p.notes.clone(),
                    tags: p.tag_ids.clone(),
                    fields: HashMap::from([("field".into(), field)]),
                }),
                name: "CSV renamed".into(),
                section_id: p.section_id.clone(),
                folder: p.linked_folder_path.clone(),
                notes: p.notes.clone(),
                tags: p.tag_ids.clone(),
                fields: HashMap::from([("field".into(), "CSV value".into())]),
            }
        };
        let stale = preview(&db);
        match changed {
            "section" => {
                db.conn
                    .execute(
                        "UPDATE portraits SET section_id='powder' WHERE id=?1",
                        [&id],
                    )
                    .unwrap();
            }
            "folder" => {
                db.conn
                    .execute(
                        "UPDATE portraits SET linked_folder_path=?2 WHERE id=?1",
                        params![id, r"C:\disposable-folder"],
                    )
                    .unwrap();
            }
            "tags" => {
                crate::tags::change_memberships(
                    &db.conn,
                    std::slice::from_ref(&id),
                    &[tag],
                    crate::tags::MembershipMode::Add,
                )
                .unwrap();
            }
            "field" => {
                db.conn
                    .execute(
                        "INSERT INTO portrait_fields VALUES(?1,'field','Newer field')",
                        [&id],
                    )
                    .unwrap();
            }
            _ => unreachable!(),
        }
        let before = serde_json::to_value(db.snapshot().unwrap()).unwrap();
        assert!(
            execute(&mut db, Action::Sheet { rows: vec![stale] })
                .unwrap_err()
                .contains("Preview again"),
            "{changed}"
        );
        assert_eq!(
            serde_json::to_value(db.snapshot().unwrap()).unwrap(),
            before,
            "Rejected {changed} must preserve authoritative state"
        );
        let fresh = preview(&db);
        crate::history::scope(&mut db, "Reviewed CSV", |db| {
            execute(db, Action::Sheet { rows: vec![fresh] })
        })
        .unwrap();
        assert_eq!(
            db.snapshot().unwrap().portraits[0].display_name,
            "CSV renamed"
        );
        crate::history::travel(&mut db, false).unwrap();
        let restored = serde_json::to_value(db.snapshot().unwrap()).unwrap();
        assert_eq!(restored["portraits"], before["portraits"]);
        assert_eq!(
            restored["workspace"]["values"],
            before["workspace"]["values"]
        );
    }
}
#[test]
fn album_retains_old_cover_and_safe_colour_index() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    std::fs::create_dir(root.join("thumbnails")).unwrap();
    let mut db = Repository::open(&root.join("catalogue.sqlite3")).unwrap();
    let id = person(&mut db);
    let photo = crate::crops::write(
        root,
        &image::DynamicImage::ImageRgb8(image::RgbImage::from_pixel(
            10,
            10,
            image::Rgb([240, 10, 30]),
        )),
    )
    .unwrap();
    db.conn
        .execute(
            "UPDATE portraits SET thumbnail_path=?2 WHERE id=?1",
            params![id, photo.to_string_lossy()],
        )
        .unwrap();
    preserve_cover(&db.conn, &id).unwrap();
    preserve_cover(&db.conn, &id).unwrap();
    assert_eq!(rows(&db.conn, "portrait_photos").unwrap().len(), 1);
    assert_eq!(storage::dominant(&photo).unwrap(), "#F00A1E");
    crate::thumbnails::cleanup(root, &photo.to_string_lossy());
    assert!(photo.exists());
}
#[test]
fn inbox_resumes_detects_duplicates_and_leaves_sources_untouched() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("app");
    std::fs::create_dir_all(root.join("thumbnails")).unwrap();
    let source = dir.path().join("intake");
    std::fs::create_dir(&source).unwrap();
    let path = source.join("Alice.png");
    image::RgbImage::from_pixel(40, 60, image::Rgb([30, 50, 80]))
        .save(&path)
        .unwrap();
    let bytes = std::fs::read(&path).unwrap();
    let state = AppState {
        db: std::sync::Mutex::new(Repository::open(&root.join("catalogue.sqlite3"))),
        root,
        crops: Default::default(),
    };
    let batch = intake::scan(&state, source.to_str().unwrap(), "blush", None).unwrap();
    let entries = state
        .with_db(|db| rows(&db.conn, "intake_entries"))
        .unwrap();
    let id = entries[0]["id"].as_str().unwrap();
    intake::process(&state, id, false, false).unwrap();
    state
        .with_db(|db| {
            crate::history::travel(db, false)?;
            let pending = rows(&db.conn, "intake_entries")?;
            assert_eq!(pending[0]["status"], "pending");
            assert!(pending[0]["portrait_id"].is_null());
            assert!(db.snapshot()?.portraits.is_empty());
            crate::history::travel(db, true)?;
            let completed = rows(&db.conn, "intake_entries")?;
            assert_eq!(completed[0]["portrait_id"], db.snapshot()?.portraits[0].id);
            Ok(())
        })
        .unwrap();
    intake::process(&state, id, false, false).unwrap();
    intake::scan(&state, source.to_str().unwrap(), "blush", Some(batch)).unwrap();
    assert_eq!(
        state
            .with_db(|db| Ok(db.snapshot()?.portraits.len()))
            .unwrap(),
        1
    );
    std::fs::copy(&path, source.join("Again.png")).unwrap();
    intake::scan(&state, source.to_str().unwrap(), "blush", None).unwrap();
    let pending = state
        .with_db(|db| rows(&db.conn, "intake_entries"))
        .unwrap();
    let duplicate = pending.iter().find(|r| r["status"] == "error").unwrap()["id"]
        .as_str()
        .unwrap();
    assert!(intake::process(&state, duplicate, false, false).is_err());
    assert_eq!(std::fs::read(path).unwrap(), bytes);
}
