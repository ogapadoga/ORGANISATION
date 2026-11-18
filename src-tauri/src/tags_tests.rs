use super::*;
use crate::models::PortraitInput;
fn tag(name: &str) -> TagInput {
    TagInput {
        id: None,
        name: name.into(),
        description: "A curated collection".into(),
        theme_id: "minimal".into(),
        overrides: BTreeMap::new(),
        pinned: false,
    }
}
#[test]
fn old_collections_start_unfiled_and_folder_history_preserves_memberships() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let mut db = Repository::open(&path).unwrap();
    let id = db.save_tag(tag("Spring")).unwrap();
    let p = person(&mut db, 1);
    db.assign_tags(vec![p], vec![id.clone()], MembershipMode::Add)
        .unwrap();
    db.conn.execute_batch("DROP TABLE collection_folder_members; DROP TABLE collection_folders; PRAGMA user_version=7;").unwrap();
    drop(db);
    let mut db = Repository::open(&path).unwrap();
    let old = db.tags_snapshot().unwrap();
    assert!(old.folders.is_empty());
    assert!(old.tags[0].folder_id.is_none());
    assert!(db
        .save_tag_with_folder(tag("Cancelled"), Some("missing"))
        .is_err());
    db.conn
        .execute(
            "INSERT INTO collection_folders VALUES('editorial','Editorial','editorial')",
            [],
        )
        .unwrap();
    crate::history::scope(&mut db, "Move collection", |db| {
        crate::collection_folders::assign(&db.conn, &id, "editorial")
    })
    .unwrap();
    assert_eq!(
        db.tags_snapshot().unwrap().tags[0].folder_id.as_deref(),
        Some("editorial")
    );
    crate::history::scope(&mut db, "Remove folder", |db| {
        db.conn
            .execute("DELETE FROM collection_folders WHERE id='editorial'", [])
            .unwrap();
        Ok(())
    })
    .unwrap();
    assert!(db.tags_snapshot().unwrap().tags[0].folder_id.is_none());
    crate::history::travel(&mut db, false).unwrap();
    assert_eq!(
        db.tags_snapshot().unwrap().tags[0].folder_id.as_deref(),
        Some("editorial")
    );
    crate::history::travel(&mut db, true).unwrap();
    let now = db.tags_snapshot().unwrap();
    assert!(now.folders.is_empty());
    assert_eq!(
        serde_json::to_value(now).unwrap(),
        serde_json::to_value(old).unwrap()
    );
}

fn person(db: &mut Repository, index: usize) -> String {
    db.save(PortraitInput {
        id: None,
        tag_ids: None,
        section_id: ["blush", "powder", "cream"][index % 3].into(),
        display_name: format!("Person {index}"),
        notes: "Original notes".into(),
        linked_folder_path: Some("D:\\Unchanged folder".into()),
    })
    .unwrap()
}
#[test]
fn cross_column_membership_rename_merge_delete_preserve_people() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Repository::open(&dir.path().join("db")).unwrap();
    let ids: Vec<_> = (0..120).map(|n| person(&mut db, n)).collect();
    let before = serde_json::to_value(db.snapshot().unwrap().portraits).unwrap();
    let a = db.save_tag(tag("Wiccan")).unwrap();
    let b = db.save_tag(tag("Editorial")).unwrap();
    db.assign_tags(ids.clone(), vec![a.clone()], MembershipMode::Add)
        .unwrap();
    db.assign_tags(vec![ids[0].clone()], vec![b.clone()], MembershipMode::Add)
        .unwrap();
    assert_eq!(db.tags_snapshot().unwrap().memberships.len(), 121);
    let mut renamed = tag("Witchy / Wiccan");
    renamed.id = Some(a.clone());
    db.save_tag(renamed).unwrap();
    assert_eq!(
        db.snapshot()
            .unwrap()
            .portraits
            .iter()
            .filter(|p| p.tag_ids.contains(&a))
            .count(),
        120
    );
    db.assign_tags(
        vec![ids[0].clone()],
        vec![a.clone()],
        MembershipMode::Remove,
    )
    .unwrap();
    assert_eq!(
        db.snapshot()
            .unwrap()
            .portraits
            .iter()
            .find(|p| p.id == ids[0])
            .unwrap()
            .tag_ids,
        vec![b.clone()]
    );
    db.merge_tags(&a, &b).unwrap();
    assert_eq!(db.tags_snapshot().unwrap().memberships.len(), 120);
    db.delete_tag(&b).unwrap();
    assert!(db.tags_snapshot().unwrap().memberships.is_empty());
    assert_eq!(
        before,
        serde_json::to_value(db.snapshot().unwrap().portraits).unwrap()
    );
}
#[test]
fn many_tags_bulk_is_atomic_and_does_not_remove_unrelated_memberships() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Repository::open(&dir.path().join("db")).unwrap();
    let p = person(&mut db, 0);
    let ids: Vec<_> = (0..12)
        .map(|n| db.save_tag(tag(&format!("Tag {n}"))).unwrap())
        .collect();
    db.assign_tags(vec![p.clone()], ids.clone(), MembershipMode::Add)
        .unwrap();
    db.assign_tags(vec![p.clone()], ids.clone(), MembershipMode::Add)
        .unwrap();
    assert_eq!(db.snapshot().unwrap().portraits[0].tag_ids.len(), 12);
    assert!(db
        .assign_tags(
            vec![p.clone(), "gone".into()],
            vec![ids[0].clone()],
            MembershipMode::Remove
        )
        .is_err());
    assert_eq!(db.snapshot().unwrap().portraits[0].tag_ids.len(), 12);
    assert!(db
        .assign_tags(
            vec![p.clone()],
            vec!["gone".into()],
            MembershipMode::Replace
        )
        .is_err());
    db.assign_tags(
        vec![p.clone()],
        vec![ids[0].clone()],
        MembershipMode::Remove,
    )
    .unwrap();
    assert_eq!(db.snapshot().unwrap().portraits[0].tag_ids.len(), 11);
    assert!(db.save_tag(tag(" tag 1 ")).is_err());
    db.delete(&p).unwrap();
    assert!(db.tags_snapshot().unwrap().memberships.is_empty());
    assert_eq!(db.tags_snapshot().unwrap().tags.len(), 12);
}
#[test]
fn restart_keeps_independent_themes_memberships_pins_and_order() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let mut db = Repository::open(&path).unwrap();
    let p = person(&mut db, 0);
    let a = db.save_tag(tag("First")).unwrap();
    let b = db.save_tag(tag("Second")).unwrap();
    let overrides: BTreeMap<_, _> = [
        ("accent".into(), Value::from("#aabbcc")),
        ("headingSize".into(), Value::from(72)),
    ]
    .into();
    let preset = db
        .save_tag_preset("My theme".into(), "lunar".into(), overrides.clone())
        .unwrap();
    let mut edited = tag("First");
    edited.id = Some(a.clone());
    edited.theme_id = preset.clone();
    edited.overrides = overrides.clone();
    edited.pinned = true;
    db.save_tag(edited).unwrap();
    db.assign_tags(vec![p], vec![a.clone(), b.clone()], MembershipMode::Add)
        .unwrap();
    db.order_tags(vec![b.clone(), a.clone()]).unwrap();
    drop(db);
    let db = Repository::open(&path).unwrap();
    let data = db.tags_snapshot().unwrap();
    assert_eq!(data.tags[0].id, b);
    assert!(data.tags[0].overrides.is_empty());
    assert_eq!(data.tags[1].id, a);
    assert!(data.tags[1].pinned);
    assert_eq!(data.tags[1].overrides, overrides);
    assert_eq!(data.tags[1].theme_id, preset);
    assert_eq!(data.memberships.len(), 2);
    assert_eq!(data.presets.len(), 1);
    assert!(validate_overrides(
        &[("background".into(), Value::from("url(https://example.com)"))].into()
    )
    .is_err());
    assert!(validate_overrides(&[("cardSize".into(), Value::from(9999))].into()).is_err());
}
#[test]
fn room_background_is_copied_and_crop_settings_survive_restart() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    std::fs::create_dir_all(root.join("thumbnails")).unwrap();
    let source = root.join("user-photo.png");
    image::RgbImage::from_pixel(800, 600, image::Rgb([25, 80, 140]))
        .save(&source)
        .unwrap();
    let imported = crate::thumbnails::import_background(root, &source).unwrap();
    let name = imported.file_name().unwrap().to_str().unwrap().to_owned();
    assert!(valid_background_name(&name));
    assert!(validate_background_reference(
        root,
        &[("backgroundImage".into(), Value::from(name.clone()))].into(),
    )
    .is_ok());
    let db_path = root.join("catalogue.sqlite3");
    let mut db = Repository::open(&db_path).unwrap();
    let mut input = tag("My Room");
    input.overrides = [
        ("backgroundImage".into(), Value::from(name.clone())),
        ("backgroundX".into(), Value::from(20)),
        ("backgroundY".into(), Value::from(80)),
        ("backgroundZoom".into(), Value::from(175)),
        ("backgroundDim".into(), Value::from(40)),
    ]
    .into();
    db.save_tag(input).unwrap();
    drop(db);
    let db = Repository::open(&db_path).unwrap();
    let saved = &db.tags_snapshot().unwrap().tags[0].overrides;
    assert_eq!(saved.get("backgroundImage"), Some(&Value::from(name)));
    assert_eq!(saved.get("backgroundZoom"), Some(&Value::from(175)));
    assert!(source.exists());
    assert!(imported.exists());
    let mut snapshot = db.tags_snapshot().unwrap();
    snapshot.background_root = Some(root.join("thumbnails").to_string_lossy().into_owned());
    assert!(serde_json::to_value(snapshot)
        .unwrap()
        .get("backgroundRoot")
        .is_some());
    assert!(validate_overrides(
        &[("backgroundImage".into(), Value::from("../private.jpg"))].into()
    )
    .is_err());
    assert!(validate_background_reference(
        root,
        &[(
            "backgroundImage".into(),
            Value::from("123e4567-e89b-42d3-a456-426614174001.jpg")
        )]
        .into()
    )
    .is_err());
}
#[test]
fn migration_backs_up_v3_without_rewriting_original_rows() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("catalogue.sqlite3");
    let mut db = Repository::open(&path).unwrap();
    person(&mut db, 0);
    let before = serde_json::to_value(db.snapshot().unwrap()).unwrap();
    db.conn.execute_batch("DROP TABLE feedback_notes; DROP TABLE portrait_tags; DROP TABLE tags; DROP TABLE tag_theme_presets; PRAGMA user_version=3;").unwrap();
    drop(db);
    let db = Repository::open(&path).unwrap();
    assert_eq!(
        before,
        serde_json::to_value(db.snapshot().unwrap()).unwrap()
    );
    let backups: Vec<_> = std::fs::read_dir(dir.path())
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.to_string_lossy().contains("backup-v3-tags"))
        .collect();
    assert_eq!(backups.len(), 1);
    let backup = Connection::open(&backups[0]).unwrap();
    assert_eq!(
        backup
            .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        3
    );
}

#[test]
fn portrait_edit_and_tag_memberships_commit_together_and_reorder_is_scoped() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Repository::open(&dir.path().join("db")).unwrap();
    let ids: Vec<_> = (0..3).map(|n| person(&mut db, n)).collect();
    let t = db.save_tag(tag("Archive")).unwrap();
    db.assign_tags(ids.clone(), vec![t.clone()], MembershipMode::Add)
        .unwrap();
    let before = serde_json::to_value(db.snapshot().unwrap().portraits).unwrap();
    let result = db.save_with_thumbnail(
        PortraitInput {
            id: Some(ids[0].clone()),
            tag_ids: Some(vec!["stale tag".into()]),
            section_id: "cream".into(),
            display_name: "Must roll back".into(),
            notes: "changed".into(),
            linked_folder_path: None,
        },
        Some("new-thumbnail"),
    );
    assert!(result.is_err());
    assert_eq!(
        before,
        serde_json::to_value(db.snapshot().unwrap().portraits).unwrap()
    );
    db.move_tag_person(&t, &ids[2], &ids[0]).unwrap();
    db.assign_tags(
        vec![ids[2].clone()],
        vec![t.clone()],
        MembershipMode::Replace,
    )
    .unwrap();
    assert_eq!(
        db.tags_snapshot().unwrap().memberships[0].portrait_id,
        ids[2]
    );
    assert_eq!(
        before,
        serde_json::to_value(db.snapshot().unwrap().portraits).unwrap()
    );
    assert!(db.move_tag_person(&t, &ids[0], "stale person").is_err());
    assert_eq!(
        db.tags_snapshot().unwrap().memberships[0].portrait_id,
        ids[2]
    );
}

#[test]
fn tag_view_preferences_are_validated_and_survive_restart() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let mut db = Repository::open(&path).unwrap();
    let id = db.save_tag(tag("View")).unwrap();
    let preferences = serde_json::json!({id.clone():{"size":172,"sort":"manual"}});
    db.settings(
        vec![],
        [("tag_view_preferences".into(), preferences.clone())].into(),
    )
    .unwrap();
    assert!(db
        .settings(
            vec![],
            [(
                "tag_view_preferences".into(),
                serde_json::json!({id.clone():{"size":999}})
            )]
            .into()
        )
        .is_err());
    drop(db);
    let db = Repository::open(&path).unwrap();
    assert_eq!(
        db.snapshot().unwrap().settings["tag_view_preferences"],
        preferences
    );
}
