use super::*;
use crate::models::PortraitInput;
use std::sync::Mutex;

fn state(root: &Path) -> AppState {
    fs::create_dir_all(root.join("thumbnails")).unwrap();
    AppState {
        db: Mutex::new(Repository::open(&root.join("catalogue.sqlite3"))),
        root: root.into(),
        crops: Default::default(),
    }
}
fn add(state: &AppState, name: &str, section: &str) -> String {
    state
        .with_db(|db| {
            db.save(PortraitInput {
                id: None,
                tag_ids: None,
                section_id: section.into(),
                display_name: name.into(),
                linked_folder_path: Some("D:\\Desktop Ω".into()),
                notes: "desktop note".into(),
            })
        })
        .unwrap()
}
fn publish(source: &AppState, parent: &Path, label: &str) -> std::path::PathBuf {
    let copy = parent.join(format!("{label}.sqlite3"));
    source
        .with_db(|db| super::super::copy_database(db, &copy))
        .unwrap();
    super::super::normalize_database(&copy, &source.root).unwrap();
    let archive = parent.join(format!("{label}.organisation-backup"));
    super::super::write_archive(&source.root, &copy, &archive, "manual", 0).unwrap();
    let stage = parent.join(format!("{label}-stage"));
    super::super::extract(&archive, &stage).unwrap();
    stage
}
#[test]
fn desktop_laptop_round_trip_updates_order_and_crops_but_preserves_desktop_details() {
    let temp = tempfile::tempdir().unwrap();
    let desktop = state(&temp.path().join("desktop"));
    let laptop = state(&temp.path().join("laptop"));
    let a = add(&desktop, "A", "blush");
    let b = add(&desktop, "B", "blush");
    let sentinel = temp.path().join("external-original.png");
    fs::write(&sentinel, b"unchanged external image").unwrap();
    let initial = publish(&desktop, temp.path(), "outbound");
    assert_eq!(restore(&laptop, &initial).unwrap(), (2, 0));
    let extra = add(&desktop, "desktop only", "cream");
    desktop
        .with_db(|db| {
            db.conn
                .execute(
                    "INSERT INTO portrait_links VALUES('link',?1,'Local folder','E:\\Sentinel')",
                    [&a],
                )
                .unwrap();
            db.conn
                .execute("INSERT INTO portrait_reviews VALUES(?1,5,'pick')", [&a])
                .unwrap();
            db.conn
                .execute(
                    "UPDATE portraits SET notes='new desktop note' WHERE id=?1",
                    [&a],
                )
                .unwrap();
            Ok(())
        })
        .unwrap();
    let photo = laptop
        .root
        .join("thumbnails")
        .join(format!("{}.png", uuid::Uuid::new_v4()));
    fs::write(&photo, b"portable cover and original").unwrap();
    laptop.with_db(|db| {
        db.conn.execute("UPDATE portraits SET display_name='Élodie 新',section_id='cream',thumbnail_path=?2,linked_folder_path='Z:\\laptop',notes='laptop note' WHERE id=?1", params![a,photo.to_string_lossy()]).unwrap();
        db.conn.execute("INSERT INTO portrait_crops VALUES(?1,?2,'{}')", params![a,photo.to_string_lossy()]).unwrap();
        db.conn.execute("UPDATE portraits SET section_id='cream',sort_order=-1 WHERE id=?1", [&b]).unwrap();
        db.settings(Vec::new(), [("portrait_columns_cream".into(), serde_json::json!(4))].into())
    }).unwrap();
    let c = add(&laptop, "new laptop photo", "powder");
    let returning = publish(&laptop, temp.path(), "returning");
    fs::remove_file(&photo).unwrap(); // Transfer is independent of laptop originals.
    assert_eq!(restore(&desktop, &returning).unwrap(), (1, 2));
    desktop
        .with_db(|db| {
            let data = db.snapshot()?;
            assert_eq!(data.portraits.len(), 4);
            let p = data.portraits.iter().find(|p| p.id == a).unwrap();
            assert_eq!(p.display_name, "Élodie 新");
            assert_eq!(p.linked_folder_path.as_deref(), Some("D:\\Desktop Ω"));
            assert_eq!(p.notes, "new desktop note");
            assert_eq!(
                fs::read(p.thumbnail_path.as_ref().unwrap()).unwrap(),
                b"portable cover and original"
            );
            assert_eq!(
                data.portraits
                    .iter()
                    .filter(|p| p.section_id == "cream")
                    .map(|p| &p.id)
                    .collect::<Vec<_>>(),
                vec![&b, &a, &extra]
            );
            assert!(data.portraits.iter().any(|p| p.id == c));
            assert_eq!(data.settings["portrait_columns_cream"], 4);
            assert_eq!(
                db.conn
                    .query_row(
                        "SELECT rating FROM portrait_reviews WHERE portrait_id=?1",
                        [&a],
                        |r| r.get::<_, i64>(0)
                    )
                    .unwrap(),
                5
            );
            assert_eq!(
                db.conn
                    .query_row(
                        "SELECT path FROM portrait_links WHERE portrait_id=?1",
                        [&a],
                        |r| r.get::<_, String>(0)
                    )
                    .unwrap(),
                "E:\\Sentinel"
            );
            crate::history::travel(db, false)?;
            assert_eq!(db.snapshot()?.portraits.len(), 3);
            crate::history::travel(db, true)?;
            Ok(())
        })
        .unwrap();
    assert_eq!(restore(&desktop, &returning).unwrap(), (0, 3));
    assert_eq!(fs::read(sentinel).unwrap(), b"unchanged external image");
    drop(desktop.db.into_inner().unwrap());
    assert_eq!(
        Repository::open(&desktop.root.join("catalogue.sqlite3"))
            .unwrap()
            .snapshot()
            .unwrap()
            .portraits
            .len(),
        4
    );
}
#[test]
fn missing_photo_invalid_setting_and_deleted_category_leave_destination_intact() {
    let temp = tempfile::tempdir().unwrap();
    let source = state(&temp.path().join("source"));
    let destination = state(&temp.path().join("destination"));
    let id = add(&source, "Incoming", "blush");
    let stage = publish(&source, temp.path(), "bad");
    let conn = rusqlite::Connection::open(stage.join("catalogue.sqlite3")).unwrap();
    conn.execute(
        "UPDATE portraits SET thumbnail_path='thumbnails/missing.png' WHERE id=?1",
        [&id],
    )
    .unwrap();
    assert!(restore(&destination, &stage)
        .unwrap_err()
        .contains("missing"));
    conn.execute("UPDATE portraits SET thumbnail_path=NULL", [])
        .unwrap();
    conn.execute(
        "INSERT INTO settings VALUES('portrait_columns_blush','25',datetime('now'))",
        [],
    )
    .unwrap();
    assert!(restore(&destination, &stage)
        .unwrap_err()
        .contains("photos-per-row"));
    conn.execute(
        "DELETE FROM settings WHERE key='portrait_columns_blush'",
        [],
    )
    .unwrap();
    destination
        .with_db(|db| {
            db.conn
                .execute("DELETE FROM sections WHERE id='cream'", [])
                .map_err(db_error)?;
            Ok(())
        })
        .unwrap();
    assert!(restore(&destination, &stage)
        .unwrap_err()
        .contains("missing starter column"));
    assert_eq!(
        destination
            .with_db(|db| Ok(db.snapshot()?.portraits.len()))
            .unwrap(),
        0
    );
    assert_eq!(
        fs::read_dir(destination.root.join("thumbnails"))
            .unwrap()
            .count(),
        0
    );
}
#[test]
fn trashed_id_conflict_rolls_back_entire_batch_and_new_media() {
    let temp = tempfile::tempdir().unwrap();
    let source = state(&temp.path().join("source"));
    let destination = state(&temp.path().join("destination"));
    let id = add(&source, "Will be trashed", "blush");
    let stage = publish(&source, temp.path(), "first");
    restore(&destination, &stage).unwrap();
    destination.with_db(|db| db.delete(&id)).unwrap();
    let additional = add(&source, "Additional", "cream");
    let image = source
        .root
        .join("thumbnails")
        .join(format!("{}.png", uuid::Uuid::new_v4()));
    fs::write(&image, b"new copied media must roll back").unwrap();
    source
        .with_db(|db| {
            db.conn
                .execute(
                    "UPDATE portraits SET thumbnail_path=?2 WHERE id=?1",
                    params![additional, image.to_string_lossy()],
                )
                .map_err(db_error)?;
            Ok(())
        })
        .unwrap();
    let stage = publish(&source, temp.path(), "again");
    assert!(restore(&destination, &stage)
        .unwrap_err()
        .contains("Recently Deleted"));
    assert_eq!(
        destination
            .with_db(|db| Ok(db.snapshot()?.portraits.len()))
            .unwrap(),
        0
    );
    assert_eq!(
        fs::read_dir(destination.root.join("thumbnails"))
            .unwrap()
            .count(),
        0
    );
    assert_eq!(fs::read(image).unwrap(), b"new copied media must roll back");
}
