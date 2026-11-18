use super::*;
use crate::library_lock::LibraryLock;
fn fixture() -> tempfile::TempDir {
    let parent = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("test-data/restore-durable/fixtures");
    fs::create_dir_all(&parent).unwrap();
    tempfile::tempdir_in(parent).unwrap()
}
fn setup(root: &Path) -> Transaction {
    fs::write(root.join(DB), b"old database").unwrap();
    for suffix in ["wal", "shm"] {
        fs::write(root.join(format!("{DB}-{suffix}")), format!("old {suffix}")).unwrap();
    }
    fs::create_dir(root.join("thumbnails")).unwrap();
    fs::write(root.join("thumbnails/old.png"), b"old pixels").unwrap();
    let mut tx = Transaction::new(root).unwrap();
    fs::write(tx.path(root, 0, false), b"replacement database").unwrap();
    fs::create_dir(tx.path(root, 3, false)).unwrap();
    fs::write(tx.path(root, 3, false).join("new.png"), b"new pixels").unwrap();
    tx.prepare(root).unwrap();
    tx
}
fn old_pair(root: &Path) {
    assert_eq!(fs::read(root.join(DB)).unwrap(), b"old database");
    for suffix in ["wal", "shm"] {
        assert_eq!(
            fs::read(root.join(format!("{DB}-{suffix}"))).unwrap(),
            format!("old {suffix}").as_bytes()
        );
    }
    assert_eq!(
        fs::read(root.join("thumbnails/old.png")).unwrap(),
        b"old pixels"
    );
    assert!(!root.join("thumbnails/new.png").exists());
}
fn snapshot(root: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    fn walk(root: &Path, path: &Path, out: &mut Vec<(PathBuf, Vec<u8>)>) {
        for item in fs::read_dir(path).unwrap() {
            let p = item.unwrap().path();
            // The coordination file is OS-locked, not saved catalogue content.
            if p.file_name().is_some_and(|n| n == "library.lock") {
                continue;
            }
            if p.is_dir() {
                walk(root, &p, out)
            } else {
                out.push((p.strip_prefix(root).unwrap().into(), fs::read(p).unwrap()));
            }
        }
    }
    let mut out = vec![];
    walk(root, root, &mut out);
    out.sort();
    out
}
#[test]
fn interruption_at_every_swap_boundary_rolls_back_the_exact_pair_and_sidecars() {
    for boundary in 0..=6 {
        let dir = fixture();
        let root = dir.path();
        let tx = setup(root);
        for (i, part) in PARTS.iter().enumerate().take(boundary.min(4)) {
            move_new(&root.join(part), &tx.path(root, i, true)).unwrap();
        }
        if boundary >= 5 {
            move_new(&tx.path(root, 0, false), &root.join(DB)).unwrap();
        }
        if boundary >= 6 {
            move_new(&tx.path(root, 3, false), &root.join("thumbnails")).unwrap();
        }
        recover(root).unwrap();
        old_pair(root);
        let before = snapshot(root);
        recover(root).unwrap();
        assert_eq!(snapshot(root), before);
    }
}
#[test]
fn committed_completion_retains_previous_pair_and_is_idempotent() {
    let dir = fixture();
    let root = dir.path();
    let tx = setup(root);
    tx.swap(root).unwrap();
    tx.commit(root).unwrap();
    recover(root).unwrap();
    tx.matches(root, true).unwrap();
    for i in 0..4 {
        assert_eq!(
            identity(&tx.path(root, i, true), i == 3).unwrap(),
            tx.previous[i]
        );
    }
    let before = snapshot(root);
    recover(root).unwrap();
    assert_eq!(snapshot(root), before);
}
#[test]
fn interruption_during_rollback_is_replayable_without_guessing_identity() {
    for boundary in 0..=8 {
        let dir = fixture();
        let root = dir.path();
        let tx = setup(root);
        tx.swap(root).unwrap();
        // Simulate interruption before/after each quarantine and prior-component rename.
        let mut operations = 0;
        for (i, part) in PARTS.iter().enumerate() {
            if operations == boundary {
                break;
            }
            let live = root.join(part);
            if metadata(&live).unwrap().is_some() {
                move_new(&live, &root.join(format!("restore-retained-test-{i}"))).unwrap();
            }
            operations += 1;
            if operations == boundary {
                break;
            }
            move_new(&tx.path(root, i, true), &live).unwrap();
            operations += 1;
        }
        recover(root).unwrap();
        old_pair(root);
        let before = snapshot(root);
        recover(root).unwrap();
        assert_eq!(snapshot(root), before);
    }
}
#[test]
fn incomplete_prior_pair_or_changed_media_refuses_before_any_mutation() {
    for part in 0..4 {
        let dir = fixture();
        let root = dir.path();
        let tx = setup(root);
        tx.swap(root).unwrap();
        let old = tx.path(root, part, true);
        if part == 3 {
            fs::write(old.join("old.png"), b"unexpected change").unwrap();
        } else {
            fs::write(old, b"unexpected change").unwrap();
        }
        let before = snapshot(root);
        assert!(recover(root).is_err());
        assert_eq!(snapshot(root), before);
        assert!(root.join(JOURNAL).is_file());
        let _retained = dir.keep();
    }
}
#[test]
fn malformed_intent_and_markers_retain_all_bytes() {
    for invalid in [b"".as_slice(), b"{", b"{}", b"{\"version\":99}"] {
        let dir = fixture();
        let root = dir.path();
        setup(root);
        fs::write(root.join(JOURNAL), invalid).unwrap();
        let before = snapshot(root);
        assert!(recover(root).is_err());
        assert_eq!(snapshot(root), before);
        let _retained = dir.keep();
    }
    for marker in [b"".as_slice(), b"committed?", b"garbage!\n\n"] {
        let dir = fixture();
        let root = dir.path();
        let tx = setup(root);
        tx.swap(root).unwrap();
        fs::write(tx.marker(root), marker).unwrap();
        let before = snapshot(root);
        assert!(recover(root).is_err());
        assert_eq!(snapshot(root), before);
        let _retained = dir.keep();
    }
}
#[test]
fn missing_or_empty_catalogue_never_initializes_over_retained_work() {
    for empty in [false, true] {
        for name in [
            "thumbnails/photo.png",
            "backups/keep.organisation-backup",
            "catalogue.sqlite3-wal",
            "catalogue.sqlite3-shm",
            "restore-retained-files/photo.png",
            "catalogue.restore-previous-fixture.sqlite3",
            "recovery-database/keep",
            "catalogue.pre-v7.sqlite3",
            "catalogue.backup-v6-test.sqlite3",
            "export.organisation-backup",
        ] {
            let dir = fixture();
            let root = dir.path();
            if empty {
                fs::write(root.join(DB), []).unwrap();
            }
            let retained = root.join(name);
            fs::create_dir_all(retained.parent().unwrap()).unwrap();
            fs::write(&retained, b"saved work").unwrap();
            let owner = LibraryLock::acquire(root).unwrap();
            let before = snapshot(root);
            assert!(startup(root, &owner).is_err(), "{name}");
            assert_eq!(snapshot(root), before);
        }
    }
}
#[test]
fn fresh_storage_and_repeated_real_startup_keep_the_expected_catalogue() {
    for empty in [false, true] {
        let dir = fixture();
        let root = dir.path();
        for p in ["thumbnails", "backups"] {
            fs::create_dir(root.join(p)).unwrap();
        }
        if empty {
            fs::write(root.join(DB), []).unwrap();
        }
        let owner = LibraryLock::acquire(root).unwrap();
        let db = startup(root, &owner).unwrap();
        db.conn
            .execute(
                "INSERT INTO settings VALUES('restore_test','123',datetime('now'))",
                [],
            )
            .unwrap();
        drop(db);
        let db = startup(root, &owner).unwrap();
        assert_eq!(
            db.conn
                .query_row(
                    "SELECT value_json FROM settings WHERE key='restore_test'",
                    [],
                    |r| r.get::<_, String>(0)
                )
                .unwrap(),
            "123"
        );
        assert_eq!(
            db.conn
                .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            crate::repository::SCHEMA_VERSION
        );
    }
}
#[test]
fn only_not_found_is_absence_and_invalid_ancestors_are_refused() {
    use std::io::{Error, ErrorKind};
    assert!(metadata_result(Err(Error::from(ErrorKind::NotFound)))
        .unwrap()
        .is_none());
    for kind in [
        ErrorKind::PermissionDenied,
        ErrorKind::Other,
        ErrorKind::NotADirectory,
    ] {
        assert!(metadata_result(Err(Error::from(kind))).is_err());
    }
    let dir = fixture();
    fs::write(dir.path().join("file"), b"keep").unwrap();
    assert!(metadata(&dir.path().join("file/child")).is_err());
    assert!(metadata(&dir.path().join("../escape")).is_err());
    for part in [
        DB,
        "backups",
        "thumbnails",
        JOURNAL,
        "catalogue.sqlite3-wal",
        "library.lock",
    ] {
        let dir = fixture();
        let root = dir.path();
        if matches!(part, "backups" | "thumbnails") {
            fs::write(root.join(part), b"invalid type").unwrap();
        } else {
            fs::create_dir(root.join(part)).unwrap();
        }
        assert!(validate_root(root).is_err());
    }
}
#[cfg(windows)]
#[test]
fn unreadable_intent_and_commit_are_retained_without_mutation() {
    use std::os::windows::fs::OpenOptionsExt;
    for commit in [false, true] {
        let dir = fixture();
        let root = dir.path();
        let tx = setup(root);
        tx.swap(root).unwrap();
        if commit {
            tx.commit(root).unwrap();
        }
        let path = if commit {
            tx.marker(root)
        } else {
            root.join(JOURNAL)
        };
        let before = snapshot(root);
        let denied = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&path)
            .unwrap();
        assert!(recover(root).is_err());
        drop(denied);
        assert_eq!(snapshot(root), before);
    }
}
#[cfg(windows)]
fn junction(link: &Path, target: &Path) {
    let output = std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(link.to_string_lossy().replace('/', "\\"))
        .arg(target.to_string_lossy().replace('/', "\\"))
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}
#[cfg(windows)]
#[test]
fn junction_boundaries_do_not_touch_redirected_saved_work() {
    for part in [
        "thumbnails",
        "backups",
        "library.lock",
        JOURNAL,
        "catalogue.sqlite3-wal",
    ] {
        let dir = fixture();
        let external = fixture();
        let root = dir.path();
        fs::write(external.path().join("keep"), b"keep").unwrap();
        junction(&root.join(part), external.path());
        assert!(validate_root(root).is_err());
        assert_eq!(fs::read(external.path().join("keep")).unwrap(), b"keep");
        fs::remove_dir(root.join(part)).unwrap();
    }
    let dir = fixture();
    let external = fixture();
    junction(&dir.path().join("alias"), external.path());
    assert!(resolve_root(&dir.path().join("alias/library")).is_err());
    assert!(!external.path().join("library").exists());
    fs::remove_dir(dir.path().join("alias")).unwrap();
    let dir = fixture();
    let external = fixture();
    let root = dir.path();
    let tx = setup(root);
    tx.swap(root).unwrap();
    fs::remove_file(tx.path(root, 1, true)).unwrap();
    junction(&tx.path(root, 1, true), external.path());
    assert!(recover(root).is_err());
    assert!(root.join(JOURNAL).is_file());
    fs::remove_dir(tx.path(root, 1, true)).unwrap();
}
#[test]
fn library_owner_is_exclusive_scoped_and_released_on_drop() {
    let a = fixture();
    let b = fixture();
    let owner = LibraryLock::acquire(a.path()).unwrap();
    assert!(LibraryLock::acquire(a.path()).is_err());
    let other = LibraryLock::acquire(b.path()).unwrap();
    assert!(owner.require(b.path()).is_err());
    assert!(startup(a.path(), &other).is_err());
    drop(owner);
    assert!(LibraryLock::acquire(a.path()).is_ok());
}
#[test]
fn file_operations_are_excluded_while_restore_owns_the_writer() {
    let writer = crate::library_lock::exclusive().unwrap();
    let (send, recv) = std::sync::mpsc::channel();
    let task = std::thread::spawn(move || {
        let _read = crate::library_lock::operation().unwrap();
        send.send(()).unwrap();
    });
    assert!(recv
        .recv_timeout(std::time::Duration::from_millis(80))
        .is_err());
    drop(writer);
    recv.recv_timeout(std::time::Duration::from_secs(2))
        .unwrap();
    task.join().unwrap();
}
#[test]
fn real_sqlite_wal_rows_survive_interrupted_replacement_before_startup_open() {
    let source = fixture();
    let db = crate::repository::Repository::open(&source.path().join(DB)).unwrap();
    db.conn.execute_batch("PRAGMA wal_autocheckpoint=0; PRAGMA wal_checkpoint(TRUNCATE); INSERT INTO settings VALUES('wal_saved','456',datetime('now'));").unwrap();
    let dir = fixture();
    let root = dir.path();
    for part in &PARTS[..3] {
        fs::copy(source.path().join(part), root.join(part)).unwrap();
    }
    fs::create_dir(root.join("thumbnails")).unwrap();
    fs::write(root.join("thumbnails/wal.png"), b"matching media").unwrap();
    let before: Vec<_> = PARTS[..3]
        .iter()
        .map(|p| fs::read(root.join(p)).unwrap())
        .collect();
    let mut tx = Transaction::new(root).unwrap();
    fs::write(tx.path(root, 0, false), b"new unfinished db").unwrap();
    fs::create_dir(tx.path(root, 3, false)).unwrap();
    tx.prepare(root).unwrap();
    tx.swap(root).unwrap();
    recover(root).unwrap();
    for (i, part) in PARTS[..3].iter().enumerate() {
        assert_eq!(fs::read(root.join(part)).unwrap(), before[i]);
    }
    let owner = LibraryLock::acquire(root).unwrap();
    let reopened = startup(root, &owner).unwrap();
    assert_eq!(
        reopened
            .conn
            .query_row(
                "SELECT value_json FROM settings WHERE key='wal_saved'",
                [],
                |r| r.get::<_, String>(0)
            )
            .unwrap(),
        "456"
    );
    assert_eq!(
        fs::read(root.join("thumbnails/wal.png")).unwrap(),
        b"matching media"
    );
}
#[test]
fn committed_missing_or_modified_replacement_is_not_guessed_into_rollback() {
    for part in [0, 3] {
        let dir = fixture();
        let root = dir.path();
        let tx = setup(root);
        tx.swap(root).unwrap();
        tx.commit(root).unwrap();
        if part == 0 {
            fs::write(root.join(DB), []).unwrap();
        } else {
            fs::write(root.join("thumbnails/new.png"), b"changed").unwrap();
        }
        let before = snapshot(root);
        assert!(recover(root).is_err());
        assert_eq!(snapshot(root), before);
        let _retained = dir.keep();
    }
}
#[test]
fn lock_child_probe() {
    let Some(root) = std::env::var_os("ORGANISATION_RESTORE_LOCK_PROBE") else {
        return;
    };
    let root = PathBuf::from(root);
    let expected = std::env::var("ORGANISATION_RESTORE_LOCK_EXPECT").unwrap();
    assert_eq!(LibraryLock::acquire(&root).is_ok(), expected == "owned");
}
#[test]
fn separate_native_process_is_excluded_until_owner_exits() {
    let dir = fixture();
    let owner = LibraryLock::acquire(dir.path()).unwrap();
    let probe = |expected: &str| {
        let output = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "restore_recovery::tests::lock_child_probe",
                "--nocapture",
            ])
            .env("ORGANISATION_RESTORE_LOCK_PROBE", dir.path())
            .env("ORGANISATION_RESTORE_LOCK_EXPECT", expected)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{} {}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    };
    probe("refused");
    drop(owner);
    probe("owned");
}
#[cfg(windows)]
#[test]
fn readable_but_unflushable_commit_retains_intent_until_durability_can_be_established() {
    use std::os::windows::fs::OpenOptionsExt;
    let dir = fixture();
    let root = dir.path();
    let tx = setup(root);
    tx.swap(root).unwrap();
    tx.commit(root).unwrap();
    let before = snapshot(root);
    let deny_write = fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(tx.marker(root))
        .unwrap();
    assert_eq!(fs::read(tx.marker(root)).unwrap(), b"committed\n");
    assert!(recover(root).is_err());
    drop(deny_write);
    assert_eq!(snapshot(root), before);
    recover(root).unwrap();
    tx.matches(root, true).unwrap();
    assert!(!root.join(JOURNAL).exists());
}
