use super::*;
fn fixture() -> tempfile::TempDir {
    let parent = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("test-data/restore-durable/fixtures");
    fs::create_dir_all(&parent).unwrap();
    tempfile::tempdir_in(parent).unwrap()
}
fn state(root: &Path) -> AppState {
    fs::create_dir_all(root.join("thumbnails")).unwrap();
    AppState {
        root: root.into(),
        db: std::sync::Mutex::new(Repository::open(&root.join("catalogue.sqlite3"))),
        crops: Default::default(),
    }
}
fn add(state: &AppState, name: &str) -> String {
    let image = state
        .root
        .join("thumbnails")
        .join(format!("{}.png", uuid::Uuid::new_v4()));
    fs::write(&image, name.as_bytes()).unwrap();
    state
        .with_db(|db| {
            db.save_with_thumbnail(
                crate::models::PortraitInput {
                    id: None,
                    tag_ids: None,
                    section_id: "blush".into(),
                    display_name: name.into(),
                    linked_folder_path: Some("D:\\Personal reference only".into()),
                    notes: "keep relationship".into(),
                },
                Some(image.to_str().unwrap()),
            )
        })
        .unwrap()
}
#[test]
fn restore_rejects_a_checksummed_catalogue_with_a_missing_parent() {
    let dir = fixture();
    let path = dir.path().join("fixture.sqlite3");
    let repo = Repository::open(&path).unwrap();
    repo.conn.execute_batch("PRAGMA foreign_keys=OFF; INSERT INTO portrait_reviews(portrait_id,rating,decision) VALUES('missing-person',4,'pick'); PRAGMA wal_checkpoint(TRUNCATE);").unwrap();
    assert_eq!(
        repo.conn
            .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "ok"
    );
    drop(repo);
    let archive = dir.path().join("fixture.organisation-backup");
    write_archive(dir.path(), &path, &archive, "manual", 0).unwrap();
    validate(&archive, true).unwrap();
    assert!(extract(&archive, &dir.path().join("staged"))
        .unwrap_err()
        .contains("missing related records"));
}

#[test]
fn real_replace_round_trip_reopens_and_retains_previous_matching_pair() {
    let dir = fixture();
    let source = state(&dir.path().join("source"));
    let original = add(&source, "from archive");
    let archive = create_internal(&source, "manual").unwrap();
    let digest = sha256_path(Path::new(&archive.path)).unwrap();
    let target = state(&dir.path().join("target"));
    let previous = add(&target, "previous library");
    let previous_photo = target
        .with_db(|db| Ok(db.snapshot()?.portraits[0].thumbnail_path.clone().unwrap()))
        .unwrap();
    let owner = crate::library_lock::LibraryLock::acquire(&target.root).unwrap();
    let stage = temp_dir(&target.root, "restore").unwrap();
    extract(Path::new(&archive.path), &stage).unwrap();
    target
        .with_db(|db| {
            db.conn
                .execute(
                    "UPDATE portraits SET notes='last edit before replacement' WHERE id=?1",
                    [&previous],
                )
                .map_err(crate::repository::db_error)?;
            Ok(())
        })
        .unwrap();
    let safety = replace_restore(&target, &stage, &owner).unwrap();
    let prior = temp_dir(&target.root, "inspect").unwrap();
    extract(Path::new(&safety.path), &prior).unwrap();
    let saved = Connection::open(prior.join("catalogue.sqlite3")).unwrap();
    assert_eq!(
        saved
            .query_row(
                "SELECT notes FROM portraits WHERE id=?1",
                [&previous],
                |r| r.get::<_, String>(0)
            )
            .unwrap(),
        "last edit before replacement"
    );
    drop(saved);
    cleanup_temp(&target.root, &prior);
    target
        .with_db(|db| {
            let snapshot = db.snapshot()?;
            assert_eq!(snapshot.portraits.len(), 1);
            let p = &snapshot.portraits[0];
            assert_eq!(p.id, original);
            assert_eq!(p.display_name, "from archive");
            assert_eq!(
                p.linked_folder_path.as_deref(),
                Some("D:\\Personal reference only")
            );
            assert_eq!(
                fs::read(p.thumbnail_path.as_ref().unwrap()).unwrap(),
                b"from archive"
            );
            Ok(())
        })
        .unwrap();
    let entries: Vec<_> = fs::read_dir(&target.root)
        .unwrap()
        .map(|e| e.unwrap().path())
        .collect();
    let old_db = entries
        .iter()
        .find(|p| {
            p.file_name()
                .unwrap()
                .to_string_lossy()
                .ends_with("previous-catalogue.sqlite3")
        })
        .unwrap();
    let old_media = entries
        .iter()
        .find(|p| {
            p.file_name()
                .unwrap()
                .to_string_lossy()
                .ends_with("previous-thumbnails")
        })
        .unwrap();
    let old =
        Connection::open_with_flags(old_db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
    assert_eq!(
        old.query_row("SELECT id FROM portraits", [], |r| r.get::<_, String>(0))
            .unwrap(),
        previous
    );
    assert_eq!(
        fs::read(old_media.join(Path::new(&previous_photo).file_name().unwrap())).unwrap(),
        b"previous library"
    );
    drop(old);
    assert_eq!(sha256_path(Path::new(&archive.path)).unwrap(), digest);
    cleanup_temp(&target.root, &stage);
    drop(target);
    let db = crate::restore_recovery::startup(&dir.path().join("target"), &owner).unwrap();
    assert_eq!(db.snapshot().unwrap().portraits[0].id, original);
}
#[test]
fn lock_from_another_library_cannot_authorize_replace_and_foreign_formats_are_unchanged() {
    let dir = fixture();
    let target = state(&dir.path().join("target"));
    add(&target, "keep");
    let other = dir.path().join("other");
    fs::create_dir(&other).unwrap();
    let owner = crate::library_lock::LibraryLock::acquire(&other).unwrap();
    assert!(replace_restore(&target, &dir.path().join("nonexistent stage"), &owner).is_err());
    assert_eq!(
        target
            .with_db(|db| Ok(db.snapshot()?.portraits[0].display_name.clone()))
            .unwrap(),
        "keep"
    );
    for (name, bytes) in [
        ("collage", b"COLLAGEATELIERBK1".as_slice()),
        ("clothes", b"CLOTHESATELIERBK1".as_slice()),
    ] {
        let path = dir.path().join(name);
        fs::write(&path, bytes).unwrap();
        assert!(validate(&path, true).is_err());
        assert_eq!(fs::read(path).unwrap(), bytes);
    }
}
#[test]
fn existing_sqlite_reader_refuses_replace_before_a_swap_or_intent() {
    let dir = fixture();
    let source = state(&dir.path().join("source"));
    add(&source, "archive");
    let archive = create_internal(&source, "manual").unwrap();
    let target = state(&dir.path().join("target"));
    add(&target, "keep");
    let owner = crate::library_lock::LibraryLock::acquire(&target.root).unwrap();
    let stage = temp_dir(&target.root, "restore").unwrap();
    extract(Path::new(&archive.path), &stage).unwrap();
    let reader = Connection::open(target.root.join("catalogue.sqlite3")).unwrap();
    reader
        .execute_batch("BEGIN; SELECT * FROM portraits;")
        .unwrap();
    target
        .with_db(|db| {
            db.conn
                .execute("UPDATE portraits SET notes='new retained work'", [])
                .map_err(crate::repository::db_error)?;
            Ok(())
        })
        .unwrap();
    assert!(replace_restore(&target, &stage, &owner)
        .unwrap_err()
        .contains("in use"));
    assert!(!target.root.join(crate::restore_recovery::JOURNAL).exists());
    assert_eq!(
        target
            .with_db(|db| Ok(db.snapshot()?.portraits[0].notes.clone()))
            .unwrap(),
        "new retained work"
    );
    reader.execute_batch("ROLLBACK").unwrap();
    // Ending a transaction does not close its Windows file handle. The failed
    // rename must still recover the previous pair, then a real close permits retry.
    assert!(replace_restore(&target, &stage, &owner)
        .unwrap_err()
        .contains("reopened after recovery"));
    assert_eq!(
        target
            .with_db(|db| Ok(db.snapshot()?.portraits[0].notes.clone()))
            .unwrap(),
        "new retained work"
    );
    drop(reader);
    replace_restore(&target, &stage, &owner).unwrap();
}
