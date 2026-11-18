//! Profile-local copy preferences and verification receipts never enter a portable backup.
use super::{backup_dir, managed_path, now, safe_id, sha256_path, validate};
use crate::{
    commands::AppState,
    repository::{db_error, DbResult},
    restore_recovery::kind,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::Manager;

static WORKER: Mutex<()> = Mutex::new(());
const DATABASE: &str = "backup-second-copy.sqlite3";
const MARKER: &str = ".organisation-v3-backup-destination";

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Status {
    destination: Option<String>,
    pending: usize,
    local_verified_at: Option<i64>,
    copy_verified_at: Option<i64>,
    problem: Option<String>,
}
fn database(root: &Path, create: bool) -> DbResult<Option<Connection>> {
    let path = root.join(DATABASE);
    if kind(&path, false)?.is_none() && !create {
        return Ok(None);
    }
    let db = Connection::open(path).map_err(db_error)?;
    if create {
        db.execute_batch("CREATE TABLE IF NOT EXISTS destination (id INTEGER PRIMARY KEY CHECK(id=1), path TEXT NOT NULL, marker TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS copies(id TEXT PRIMARY KEY, skipped INTEGER NOT NULL DEFAULT 0, local_hash TEXT, local_verified INTEGER, copy_verified INTEGER);").map_err(db_error)?;
    }
    Ok(Some(db))
}
fn config(db: &Connection) -> DbResult<Option<(String, String)>> {
    db.query_row("SELECT path,marker FROM destination WHERE id=1", [], |r| {
        Ok((r.get(0)?, r.get(1)?))
    })
    .optional()
    .map_err(db_error)
}
fn ids(root: &Path) -> DbResult<Vec<String>> {
    let mut files = vec![];
    for entry in fs::read_dir(backup_dir(root)?).map_err(|e| e.to_string())? {
        let path = entry.map_err(|e| e.to_string())?.path();
        if path.extension().and_then(|v| v.to_str()) == Some("organisation-backup") {
            if let Some(id) = path
                .file_stem()
                .and_then(|v| v.to_str())
                .filter(|v| safe_id(v))
            {
                files.push(id.to_string());
            }
        }
    }
    files.sort();
    Ok(files)
}
fn read_marker(path: &Path) -> DbResult<String> {
    kind(path, false)?.ok_or("Reconnect the selected backup drive to resume copying.")?;
    let mut value = String::new();
    fs::File::open(path)
        .and_then(|f| f.take(64).read_to_string(&mut value))
        .map_err(|e| e.to_string())?;
    uuid::Uuid::parse_str(&value)
        .map_err(|_| "This folder has an unrecognized backup drive marker.")?;
    Ok(value)
}
fn marker(dir: &Path) -> DbResult<String> {
    let path = dir.join(MARKER);
    if kind(&path, false)?.is_some() {
        return read_marker(&path);
    }
    let token = uuid::Uuid::new_v4().to_string();
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    tmp.write_all(token.as_bytes())
        .and_then(|()| tmp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    tmp.persist_noclobber(path).map_err(|e| e.to_string())?;
    Ok(token)
}
fn within(path: &Path, parent: &Path) -> bool {
    let key = |p: &Path| {
        p.to_string_lossy()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_lowercase()
    };
    let parent = key(parent);
    path.ancestors().any(|ancestor| key(ancestor) == parent)
}
fn allowed(state: &AppState, path: &Path) -> DbResult<()> {
    let root = dunce::canonicalize(&state.root).map_err(|e| e.to_string())?;
    if within(path, &root) || within(&root, path) {
        return Err("Choose a backup folder separate from the catalogue profile.".into());
    }
    const LINKS:&str="SELECT linked_folder_path FROM portraits WHERE linked_folder_path IS NOT NULL
                      UNION SELECT linked_folder_path FROM board_items WHERE linked_folder_path IS NOT NULL
                      UNION SELECT path FROM portrait_links";
    state.with_db(|repo| {
        let mut statement = repo.conn.prepare(LINKS).map_err(db_error)?;
        let rows = statement
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(db_error)?;
        for row in rows {
            let link = row.map_err(db_error)?;
            if !link.trim().is_empty() && within(path, Path::new(&link)) {
                return Err("Choose a backup folder outside your linked folders.".into());
            }
        }
        Ok(())
    })
}
fn configure(state: &AppState, folder: Option<String>) -> DbResult<()> {
    let Some(mut db) = database(&state.root, folder.is_some())? else {
        return Ok(());
    };
    let tx = db.transaction().map_err(db_error)?;
    let new = if let Some(folder) = folder {
        let requested = Path::new(&folder);
        if !requested.is_absolute() || kind(requested, true)?.is_none() {
            return Err("Choose an available backup folder.".into());
        }
        let dir = dunce::canonicalize(requested).map_err(|e| e.to_string())?;
        allowed(state, &dir)?;
        let token = marker(&dir)?;
        let setting = (dir.to_string_lossy().into_owned(), token);
        if config(&tx)?.as_ref() == Some(&setting) {
            return Ok(());
        }
        Some(setting)
    } else {
        None
    };
    let changing = config(&tx)?.is_some() && new.is_some();
    tx.execute("DELETE FROM destination", [])
        .map_err(db_error)?;
    if changing {
        tx.execute("UPDATE copies SET copy_verified=NULL", [])
            .map_err(db_error)?;
    } else {
        tx.execute("DELETE FROM copies", []).map_err(db_error)?;
    }
    if let Some((path, token)) = new {
        // Start with the next backup. Existing local archives remain available for manual export.
        if !changing {
            for id in ids(&state.root)? {
                tx.execute("INSERT INTO copies(id,skipped) VALUES(?1,1)", [id])
                    .map_err(db_error)?;
            }
        }
        tx.execute(
            "INSERT INTO destination VALUES(1,?1,?2)",
            params![path, token],
        )
        .map_err(db_error)?;
    }
    tx.commit().map_err(db_error)
}
// Rotation may remove earlier backups or completed copies; preserve queued automatic backups.
pub(super) fn may_rotate(root: &Path, id: &str) -> DbResult<bool> {
    let Some(db) = database(root, false)? else {
        return Ok(true);
    };
    if config(&db)?.is_none() {
        return Ok(true);
    }
    db.query_row("SELECT EXISTS(SELECT 1 FROM copies WHERE id=?1 AND (skipped=1 OR copy_verified IS NOT NULL))",[id],|r|r.get(0)).map_err(db_error)
}
fn publish(source: &Path, target: &Path, expected: &str) -> DbResult<()> {
    if kind(target, false)?.is_some() {
        if sha256_path(target)? == expected {
            return Ok(());
        }
        return Err("The destination already has a different file with this backup name. Move that file aside and retry.".into());
    }
    let mut copy = tempfile::Builder::new()
        .prefix(".organisation-copy-")
        .suffix(".partial")
        .tempfile_in(target.parent().ok_or("Invalid backup folder.")?)
        .map_err(|e| e.to_string())?;
    std::io::copy(
        &mut fs::File::open(source).map_err(|e| e.to_string())?,
        &mut copy,
    )
    .map_err(|e| format!("Unable to copy the backup: {e}"))?;
    copy.as_file().sync_all().map_err(|e| e.to_string())?;
    if sha256_path(copy.path())? != expected {
        return Err(
            "Second-copy verification failed. Retry with the backup drive connected.".into(),
        );
    }
    validate(copy.path(), true)?;
    copy.persist_noclobber(target).map_err(|e| e.to_string())?;
    Ok(())
}
fn sync(state: &AppState) -> DbResult<Status> {
    let Some(db) = database(&state.root, false)? else {
        return Ok(Status::default());
    };
    let Some((folder, token)) = config(&db)? else {
        return Ok(Status::default());
    };
    let dir = PathBuf::from(&folder);
    let connected = read_marker(&dir.join(MARKER)).and_then(|value| {
        if value != token {
            return Err(
                "Reconnect the original backup drive. A different folder is at this location."
                    .into(),
            );
        }
        allowed(state, &dir)
    });
    let mut status = Status {
        destination: Some(folder),
        problem: connected.as_ref().err().cloned(),
        ..Status::default()
    };
    for id in ids(&state.root)? {
        type Receipt = (bool, Option<String>, Option<i64>, Option<i64>);
        let record: Option<Receipt> = db
            .query_row(
                "SELECT skipped,local_hash,local_verified,copy_verified FROM copies WHERE id=?1",
                [&id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()
            .map_err(db_error)?;
        let (skip, previous, mut local, mut copied) = record.unwrap_or_default();
        if skip {
            continue;
        }
        if copied.is_none() {
            let result = (|| -> DbResult<()> {
                let source = managed_path(&state.root, &id)?;
                // Validate the local archive even while disconnected; report its own verification time.
                let digest = match previous {
                    Some(hash) => {
                        if connected.is_ok() && sha256_path(&source)? != hash {
                            return Err("The local archive changed after verification. Create a new backup.".into());
                        }
                        hash
                    }
                    None => {
                        validate(&source, true)?;
                        let hash = sha256_path(&source)?;
                        let time =
                            i64::try_from(now()).map_err(|_| "Invalid verification time.")?;
                        db.execute("INSERT INTO copies(id,local_hash,local_verified) VALUES(?1,?2,?3) ON CONFLICT(id) DO UPDATE SET local_hash=excluded.local_hash,local_verified=excluded.local_verified",params![id,hash,time]).map_err(db_error)?;
                        local = Some(time);
                        hash
                    }
                };
                connected.as_ref().map_err(Clone::clone)?;
                let target = dir.join(source.file_name().ok_or("Invalid backup name.")?);
                if read_marker(&dir.join(MARKER))? != token {
                    return Err("Reconnect the selected backup drive.".into());
                }
                publish(&source, &target, &digest)?;
                if read_marker(&dir.join(MARKER))? != token || sha256_path(&target)? != digest {
                    return Err(
                        "The second copy could not be verified on the selected drive.".into(),
                    );
                }
                let time = i64::try_from(now()).map_err(|_| "Invalid verification time.")?;
                db.execute(
                    "UPDATE copies SET copy_verified=?2 WHERE id=?1",
                    params![id, time],
                )
                .map_err(db_error)?;
                copied = Some(time);
                Ok(())
            })();
            if let Err(e) = result {
                status.problem.get_or_insert(e);
            }
        }
        status.local_verified_at = status.local_verified_at.max(local);
        status.copy_verified_at = status.copy_verified_at.max(copied);
        status.pending += usize::from(copied.is_none());
    }
    Ok(status)
}

#[tauri::command]
pub(crate) async fn configure_backup_copy(
    app: tauri::AppHandle,
    folder: Option<String>,
) -> DbResult<Status> {
    tauri::async_runtime::spawn_blocking(move || {
        let _worker = WORKER.lock().map_err(|_| "Backup copying is busy.")?;
        let state = app.state::<AppState>();
        configure(&state, folder)?;
        sync(&state)
    })
    .await
    .map_err(|_| "Changing the backup destination was interrupted.")?
}
#[tauri::command]
pub(crate) async fn sync_backup_copies(app: tauri::AppHandle) -> DbResult<Status> {
    tauri::async_runtime::spawn_blocking(move || {
        let _worker = WORKER.lock().map_err(|_| "Backup copying is busy.")?;
        sync(&app.state::<AppState>())
    })
    .await
    .map_err(|_| "Checking second copies was interrupted.")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repository::Repository;
    #[test]
    fn disconnected_copies_survive_restart_and_reject_another_drive_or_conflicting_file() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir(&root).unwrap();
        let open = || AppState {
            root: root.clone(),
            db: Mutex::new(Ok(
                Repository::open(&root.join("catalogue.sqlite3")).unwrap()
            )),
            crops: Default::default(),
        };
        let state = open();
        let drive = temp.path().join("drive");
        let away = temp.path().join("disconnected");
        fs::create_dir(&drive).unwrap();
        assert!(configure(&state, Some(root.display().to_string())).is_err());
        let old = super::super::create_internal(&state, "manual").unwrap();
        configure(&state, Some(drive.display().to_string())).unwrap();
        fs::rename(&drive, &away).unwrap();
        let item = super::super::create_internal(&state, "automatic").unwrap();
        let waiting = sync(&state).unwrap();
        assert_eq!(waiting.pending, 1);
        assert!(waiting.local_verified_at.is_some());
        assert!(waiting.copy_verified_at.is_none());
        assert!(may_rotate(&root, &old.id).unwrap());
        assert!(!may_rotate(&root, &item.id).unwrap());
        drop(state);
        let state = open();
        fs::create_dir(&drive).unwrap();
        marker(&drive).unwrap();
        assert!(sync(&state).unwrap().problem.unwrap().contains("different"));
        let target = drive.join(&item.file_name);
        assert!(!target.exists());
        fs::rename(&drive, temp.path().join("other-drive")).unwrap();
        fs::rename(&away, &drive).unwrap();
        fs::write(&target, b"existing file").unwrap();
        assert_eq!(sync(&state).unwrap().pending, 1);
        assert_eq!(fs::read(&target).unwrap(), b"existing file");
        fs::remove_file(&target).unwrap();
        let done = sync(&state).unwrap();
        assert_eq!(done.pending, 0);
        assert!(done.copy_verified_at.is_some());
        assert!(done.problem.is_none());
        assert_eq!(
            sha256_path(&target).unwrap(),
            sha256_path(Path::new(&item.path)).unwrap()
        );
        validate(&target, true).unwrap();
        assert!(may_rotate(&root, &item.id).unwrap());
        assert_eq!(sync(&state).unwrap().pending, 0);
        assert_eq!(fs::read_dir(&drive).unwrap().count(), 2);
        configure(&state, None).unwrap();
        assert!(sync(&state).unwrap().destination.is_none());
        assert!(target.is_file());
    }
}
