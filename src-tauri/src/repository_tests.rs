use super::*;
fn input() -> PortraitInput {
    PortraitInput {
        tag_ids: None,
        id: None,
        section_id: "blush".into(),
        display_name: "Élodie O'Neil".into(),
        linked_folder_path: Some("D:\\Absent Ω\\Portraits".into()),
        notes: "Editorial".into(),
    }
}
#[test]
fn persistence_crud_and_seed_once() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("catalogue.sqlite3");
    let mut db = Repository::open(&path).unwrap();
    let id = db.save(input()).unwrap();
    let mut sections = db.snapshot().unwrap().sections;
    sections[0].name = "Rose".into();
    db.settings(sections, [("portrait_size".into(), 128.into())].into())
        .unwrap();
    drop(db);
    let mut db = Repository::open(&path).unwrap();
    let data = db.snapshot().unwrap();
    assert_eq!(data.sections.len(), 3);
    assert_eq!(data.sections[0].name, "Rose");
    assert_eq!(data.settings["portrait_size"], 128);
    assert_eq!(data.portraits[0].display_name, "Élodie O'Neil");
    let mut edit = input();
    edit.id = Some(id.clone());
    edit.display_name = "New name".into();
    edit.notes = "Changed".into();
    edit.section_id = "cream".into();
    db.save(edit).unwrap();
    assert_eq!(db.snapshot().unwrap().portraits[0].section_id, "cream");
    db.delete(&id).unwrap();
    assert!(db.snapshot().unwrap().portraits.is_empty());
}
#[test]
fn invalid_writes_roll_back() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Repository::open(&dir.path().join("db")).unwrap();
    let mut p = input();
    p.display_name = "  ".into();
    assert!(db.save(p).is_err());
    let mut p = input();
    p.section_id = "invalid".into();
    assert!(db.save(p).is_err());
    assert!(db.snapshot().unwrap().portraits.is_empty());
    assert!(db
        .settings(vec![], [("portrait_size".into(), 0.into())].into())
        .is_err());
    db.settings(vec![], [("portrait_size".into(), 1.into())].into())
        .unwrap();
    assert_eq!(db.snapshot().unwrap().settings["portrait_size"], 1);
    db.settings(vec![], [("portrait_size".into(), 40.into())].into())
        .unwrap();
    assert_eq!(db.snapshot().unwrap().settings["portrait_size"], 40);
    assert!(db
        .settings(
            vec![],
            [("portrait_size".into(), serde_json::json!(1.5))].into()
        )
        .is_err());
    db.settings(vec![], [("portrait_size".into(), 1600.into())].into())
        .unwrap();
    assert_eq!(db.snapshot().unwrap().settings["portrait_size"], 1600);
    assert!(db
        .settings(vec![], [("portrait_size".into(), 1601.into())].into())
        .is_err());
}
#[test]
fn appearance_settings_validate_persist_and_preserve_catalogue() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let mut db = Repository::open(&path).unwrap();
    db.save(input()).unwrap();
    let before = serde_json::to_value(db.snapshot().unwrap().portraits).unwrap();
    db.settings(vec![], [("portrait_size".into(), 128.into())].into())
        .unwrap();
    let values: std::collections::HashMap<String, serde_json::Value> = [
        ("appearance_heading_font", serde_json::json!("tenez")),
        ("appearance_body_font", serde_json::json!("inter")),
        ("thumbnail_overlay_enabled", serde_json::json!(false)),
        ("thumbnail_overlay_colour", serde_json::json!("#FAD7CE")),
        ("thumbnail_overlay_strength", serde_json::json!(0)),
        ("thumbnail_corner_radius", serde_json::json!(32)),
        ("thumbnail_shadow", serde_json::json!(30)),
        ("backup_schedule", serde_json::json!("changes")),
        ("backup_retention", serde_json::json!(12)),
    ]
    .into_iter()
    .map(|(k, v)| (k.into(), v))
    .collect();
    db.settings(vec![], values.clone()).unwrap();
    for (key, value) in [
        ("thumbnail_shadow", serde_json::json!(31)),
        ("thumbnail_corner_radius", serde_json::json!(-1)),
        ("thumbnail_overlay_strength", serde_json::json!(101)),
        ("thumbnail_overlay_colour", serde_json::json!("#bad")),
        ("appearance_heading_font", serde_json::json!("remote")),
        ("backup_schedule", serde_json::json!("hourly")),
        ("backup_retention", serde_json::json!(31)),
    ] {
        assert!(db.settings(vec![], [(key.into(), value)].into()).is_err());
    }
    drop(db);
    let db = Repository::open(&path).unwrap();
    let after = db.snapshot().unwrap();
    assert_eq!(before, serde_json::to_value(after.portraits).unwrap());
    assert_eq!(after.settings["portrait_size"], 128);
    for (key, value) in values {
        assert_eq!(after.settings[&key], value);
    }
}
#[test]
fn navigator_preferences_are_validated_and_retained() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let mut db = Repository::open(&path).unwrap();
    db.settings(
        vec![],
        [
            ("navigator_visible".into(), true.into()),
            ("navigator_width".into(), 300.into()),
        ]
        .into(),
    )
    .unwrap();
    for value in [
        serde_json::json!(179),
        serde_json::json!(361),
        serde_json::json!(240.5),
        serde_json::json!("240"),
    ] {
        assert!(db
            .settings(vec![], [("navigator_width".into(), value)].into())
            .is_err());
    }
    assert!(db
        .settings(
            vec![],
            [("navigator_visible".into(), serde_json::json!("yes"))].into()
        )
        .is_err());
    drop(db);
    let db = Repository::open(&path).unwrap();
    let snapshot = db.snapshot().unwrap();
    assert_eq!(snapshot.settings["navigator_width"], 300);
    assert_eq!(snapshot.settings["navigator_visible"], true);
}
#[test]
fn sidebar_preferences_validate_independently_and_persist() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let mut db = Repository::open(&path).unwrap();
    db.settings(
        vec![],
        [
            ("sidebar_width".into(), 300.into()),
            ("sidebar_collapsed".into(), true.into()),
        ]
        .into(),
    )
    .unwrap();
    for value in [
        serde_json::json!(179),
        serde_json::json!(421),
        serde_json::json!(200.5),
        serde_json::json!("200"),
    ] {
        assert!(db
            .settings(
                vec![],
                [
                    ("sidebar_width".into(), value),
                    ("sidebar_collapsed".into(), false.into())
                ]
                .into()
            )
            .is_err());
    }
    assert!(db
        .settings(
            vec![],
            [("sidebar_collapsed".into(), serde_json::json!(1))].into()
        )
        .is_err());
    drop(db);
    let db = Repository::open(&path).unwrap();
    let snapshot = db.snapshot().unwrap();
    assert_eq!(snapshot.settings["sidebar_width"], 300);
    assert_eq!(snapshot.settings["sidebar_collapsed"], true);
}
#[test]
fn ui_theme_validates_persists_and_preserves_catalogue() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let mut db = Repository::open(&path).unwrap();
    db.save(input()).unwrap();
    let before = db.snapshot().unwrap();
    assert!(!before.settings.contains_key("ui_theme"));
    db.settings(
        vec![],
        [("ui_theme".into(), serde_json::json!("dark"))].into(),
    )
    .unwrap();
    for invalid in [
        serde_json::json!("system"),
        serde_json::json!("Dark"),
        serde_json::json!(true),
        serde_json::Value::Null,
    ] {
        assert!(db
            .settings(
                vec![],
                [
                    ("ui_theme".into(), invalid),
                    ("portrait_size".into(), 128.into())
                ]
                .into()
            )
            .is_err());
    }
    drop(db);
    let mut db = Repository::open(&path).unwrap();
    let after = db.snapshot().unwrap();
    assert_eq!(after.settings["ui_theme"], "dark");
    assert_eq!(
        before.settings.get("portrait_size"),
        after.settings.get("portrait_size")
    );
    assert_eq!(
        serde_json::to_value(before.portraits).unwrap(),
        serde_json::to_value(after.portraits).unwrap()
    );
    assert_eq!(
        serde_json::to_value(before.sections).unwrap(),
        serde_json::to_value(after.sections).unwrap()
    );
    db.settings(
        vec![],
        [("ui_theme".into(), serde_json::json!("light"))].into(),
    )
    .unwrap();
    assert_eq!(db.snapshot().unwrap().settings["ui_theme"], "light");
}
#[test]
fn newer_schema_preserved() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let db = Repository::open(&path).unwrap();
    db.conn.execute_batch("PRAGMA user_version=99;").unwrap();
    drop(db);
    assert!(Repository::open(&path).is_err());
    let conn = Connection::open(&path).unwrap();
    assert_eq!(
        conn.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        99
    );
}
#[test]
fn photo_columns_validate_independently_persist_and_preserve_portraits() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let mut db = Repository::open(&path).unwrap();
    db.save(input()).unwrap();
    let before = serde_json::to_value(db.snapshot().unwrap().portraits).unwrap();
    db.settings(
        vec![],
        [
            ("portrait_columns_blush".into(), serde_json::json!(5)),
            ("portrait_columns_powder".into(), serde_json::json!(7)),
            ("portrait_columns_cream".into(), serde_json::json!(24)),
        ]
        .into(),
    )
    .unwrap();
    for invalid in [
        serde_json::json!(0),
        serde_json::json!(25),
        serde_json::json!(-1),
        serde_json::json!(2.5),
        serde_json::json!("5"),
        serde_json::json!(true),
        serde_json::json!({}),
    ] {
        assert!(db
            .settings(
                vec![],
                [
                    ("portrait_columns_blush".into(), invalid),
                    ("portrait_columns_powder".into(), serde_json::json!(9)),
                ]
                .into()
            )
            .is_err());
    }
    assert_eq!(
        db.snapshot().unwrap().settings["portrait_columns_powder"],
        7
    );
    db.settings(
        vec![],
        [("portrait_columns_cream".into(), serde_json::json!(1))].into(),
    )
    .unwrap();
    db.settings(
        vec![],
        [("portrait_columns_powder".into(), serde_json::Value::Null)].into(),
    )
    .unwrap();
    drop(db);
    let db = Repository::open(&path).unwrap();
    let snapshot = db.snapshot().unwrap();
    assert_eq!(snapshot.settings["portrait_columns_blush"], 5);
    assert!(snapshot.settings["portrait_columns_powder"].is_null());
    assert_eq!(snapshot.settings["portrait_columns_cream"], 1);
    assert_eq!(serde_json::to_value(snapshot.portraits).unwrap(), before);
}
#[test]
fn focus_columns_default_to_auto_and_persist_independently_with_atomic_validation() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let mut db = Repository::open(&path).unwrap();
    db.save(input()).unwrap();
    let before = serde_json::to_value(db.snapshot().unwrap().portraits).unwrap();
    assert!(!db
        .snapshot()
        .unwrap()
        .settings
        .contains_key("portrait_focus_columns_blush"));
    db.settings(
        vec![],
        [
            ("portrait_columns_blush".into(), serde_json::json!(4)),
            ("portrait_focus_columns_blush".into(), serde_json::json!(12)),
            ("portrait_focus_columns_powder".into(), serde_json::json!(9)),
            ("portrait_focus_columns_cream".into(), serde_json::json!(24)),
        ]
        .into(),
    )
    .unwrap();
    for invalid in [
        serde_json::json!(0),
        serde_json::json!(25),
        serde_json::json!(1.5),
        serde_json::json!("9"),
        serde_json::json!(true),
    ] {
        assert!(db
            .settings(
                vec![],
                [
                    ("portrait_focus_columns_blush".into(), invalid),
                    ("portrait_columns_blush".into(), serde_json::json!(8)),
                ]
                .into()
            )
            .is_err());
    }
    db.settings(
        vec![],
        [(
            "portrait_focus_columns_powder".into(),
            serde_json::Value::Null,
        )]
        .into(),
    )
    .unwrap();
    drop(db);
    let db = Repository::open(&path).unwrap();
    let snapshot = db.snapshot().unwrap();
    assert_eq!(snapshot.settings["portrait_columns_blush"], 4);
    assert_eq!(snapshot.settings["portrait_focus_columns_blush"], 12);
    assert!(snapshot.settings["portrait_focus_columns_powder"].is_null());
    assert_eq!(snapshot.settings["portrait_focus_columns_cream"], 24);
    assert_eq!(serde_json::to_value(snapshot.portraits).unwrap(), before);
}
#[test]
fn momentum_settings_validate_atomically_persist_and_preserve_portraits() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let mut db = Repository::open(&path).unwrap();
    db.save(input()).unwrap();
    let before = serde_json::to_value(db.snapshot().unwrap().portraits).unwrap();
    let previous_size = db.snapshot().unwrap().settings["portrait_size"].clone();
    let values: std::collections::HashMap<String, serde_json::Value> = [
        ("momentum_enabled".into(), serde_json::json!(false)),
        ("momentum_speed".into(), serde_json::json!(175)),
        ("momentum_deceleration".into(), serde_json::json!(20)),
        ("momentum_max_speed".into(), serde_json::json!(300)),
    ]
    .into();
    db.settings(vec![], values.clone()).unwrap();
    for (key, invalid) in [
        ("momentum_enabled", serde_json::json!("true")),
        ("momentum_speed", serde_json::json!(24)),
        ("momentum_speed", serde_json::json!(301)),
        ("momentum_deceleration", serde_json::json!(9)),
        ("momentum_deceleration", serde_json::json!(101)),
        ("momentum_max_speed", serde_json::json!(3.5)),
        ("momentum_max_speed", serde_json::json!(301)),
    ] {
        assert!(db
            .settings(
                vec![],
                [(key.into(), invalid), ("portrait_size".into(), 240.into())].into()
            )
            .is_err());
    }
    drop(db);
    let db = Repository::open(&path).unwrap();
    let after = db.snapshot().unwrap();
    assert_eq!(before, serde_json::to_value(after.portraits).unwrap());
    assert_eq!(after.settings["portrait_size"], previous_size);
    for (key, value) in values {
        assert_eq!(after.settings[&key], value);
    }
}
