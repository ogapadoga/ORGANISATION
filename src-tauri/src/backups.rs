//! Backup application operations: ownership, snapshot creation, restore dispatch
//! and native commands. Container parsing and portable SQL transformations are
//! separated below; the existing restore/lock order remains here.
mod archive;
mod legacy_workspace;
mod merge;
pub(crate) mod mirror;
mod portable_database;
pub(crate) mod portrait;
use archive::{
    sha256_reader, validate, ArchiveEntry, BackupManifest, FORMAT_VERSION, MAGIC, MAX_MANIFEST,
};
use merge::merge_restore;
use portable_database::{
    absolute_database, copy_database, database_counts, feedback_count, normalize_database,
    referenced_media,
};

use crate::{
    commands::AppState,
    repository::{DbResult, Repository},
};
#[cfg(test)]
use rusqlite::Connection;
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;

#[path = "roster_transfer.rs"]
mod roster_transfer;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSummary {
    last_verified_at: Option<u64>,
    id: String,
    path: String,
    file_name: String,
    created_at: u64,
    size: u64,
    kind: String,
    portrait_count: i64,
    board_count: i64,
    tag_count: i64,
    linked_folder_count: i64,
    image_count: usize,
    missing_managed_files: usize,
    format_version: u32,
    integrity: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreResult {
    mode: String,
    safety_backup: BackupSummary,
    portraits_added: i64,
    portraits_skipped: i64,
    portraits_updated: i64,
    boards_added: i64,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn io_error(context: &str, error: impl std::fmt::Display) -> String {
    format!("{context}: {error}")
}
fn sha256_path(path: &Path) -> DbResult<String> {
    let mut file = File::open(path).map_err(|e| io_error("Unable to read a backup file", e))?;
    let mut hash = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|e| io_error("Unable to verify a backup file", e))?;
        if read == 0 {
            break;
        }
        hash.update(&buffer[..read]);
    }
    Ok(format!("{:x}", hash.finalize()))
}
fn backup_dir(root: &Path) -> DbResult<PathBuf> {
    let path = root.join("backups");
    crate::restore_recovery::kind(&path, true)?;
    fs::create_dir_all(&path).map_err(|e| io_error("Unable to create the backup folder", e))?;
    Ok(path)
}
fn safe_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 120
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}
fn managed_path(root: &Path, id: &str) -> DbResult<PathBuf> {
    if !safe_id(id) {
        return Err("That backup identifier is invalid.".into());
    }
    Ok(backup_dir(root)?.join(format!("{id}.organisation-backup")))
}
fn temp_dir(root: &Path, label: &str) -> DbResult<PathBuf> {
    let path = backup_dir(root)?.join(format!(".{label}-{}", uuid::Uuid::new_v4()));
    fs::create_dir(&path).map_err(|e| io_error("Unable to prepare backup storage", e))?;
    Ok(path)
}
fn cleanup_temp(root: &Path, path: &Path) {
    if path.parent() == Some(&root.join("backups"))
        && path
            .file_name()
            .and_then(|v| v.to_str())
            .is_some_and(|v| v.starts_with('.'))
    {
        let _ = fs::remove_dir_all(path);
    }
}

fn write_archive(
    root: &Path,
    database: &Path,
    destination: &Path,
    kind: &str,
    missing: usize,
) -> DbResult<BackupManifest> {
    let counts = database_counts(database)?;
    let mut sources = vec![("catalogue.sqlite3".to_string(), database.to_path_buf())];
    let media = root.join("thumbnails");
    for name in referenced_media(database)? {
        let path = media.join(&name);
        if path.is_file() {
            sources.push((format!("media/{name}"), path));
        }
    }
    sources.sort_by(|a, b| a.0.cmp(&b.0));
    let mut offset = 0u64;
    let mut entries = Vec::with_capacity(sources.len());
    for (name, path) in &sources {
        let size = fs::metadata(path)
            .map_err(|e| io_error("Unable to inspect a backup file", e))?
            .len();
        entries.push(ArchiveEntry {
            name: name.clone(),
            offset,
            size,
            sha256: sha256_path(path)?,
        });
        offset = offset.checked_add(size).ok_or("The backup is too large.")?;
    }
    let manifest = BackupManifest {
        format_version: FORMAT_VERSION,
        created_at: now(),
        app_version: env!("CARGO_PKG_VERSION").into(),
        schema_version: counts.schema_version,
        kind: kind.into(),
        portrait_count: counts.portraits,
        board_count: counts.boards,
        tag_count: counts.tags,
        feedback_count: feedback_count(database)?,
        linked_folder_count: counts.linked_folders,
        image_count: sources.len().saturating_sub(1),
        missing_managed_files: missing,
        entries,
    };
    let json = serde_json::to_vec(&manifest)
        .map_err(|e| io_error("Unable to create the backup manifest", e))?;
    if json.len() as u64 > MAX_MANIFEST {
        return Err("The backup manifest is unexpectedly large.".into());
    }
    let parent = destination
        .parent()
        .ok_or("Choose a valid backup destination.")?;
    if !parent.is_dir() {
        return Err("The selected backup folder is unavailable.".into());
    }
    let partial = parent.join(format!(
        ".organisation-backup-{}.partial",
        uuid::Uuid::new_v4()
    ));
    let result = (|| {
        let mut out = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&partial)
            .map_err(|e| io_error("Unable to create the backup archive", e))?;
        out.write_all(MAGIC)
            .and_then(|_| out.write_all(&(json.len() as u64).to_le_bytes()))
            .and_then(|_| out.write_all(&json))
            .map_err(|e| io_error("Unable to write the backup manifest", e))?;
        for (_, path) in &sources {
            let mut input =
                File::open(path).map_err(|e| io_error("Unable to read backup data", e))?;
            std::io::copy(&mut input, &mut out)
                .map_err(|e| io_error("Unable to write backup data", e))?;
        }
        out.sync_all()
            .map_err(|e| io_error("Unable to finish the backup archive", e))?;
        fs::rename(&partial, destination)
            .map_err(|e| io_error("Unable to place the completed backup", e))?;
        Ok(manifest.clone())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&partial);
    }
    result
}

fn summary(path: &Path, integrity: &str) -> DbResult<BackupSummary> {
    let (m, _, size) = validate(path, false)?;
    let file_name = path
        .file_name()
        .and_then(|v| v.to_str())
        .unwrap_or("backup")
        .to_string();
    let id = file_name
        .strip_suffix(".organisation-backup")
        .unwrap_or(&file_name)
        .to_string();
    Ok(BackupSummary {
        last_verified_at: None,
        id,
        path: path.to_string_lossy().to_string(),
        file_name,
        created_at: m.created_at,
        size,
        kind: m.kind,
        portrait_count: m.portrait_count,
        board_count: m.board_count,
        tag_count: m.tag_count,
        linked_folder_count: m.linked_folder_count,
        image_count: m.image_count,
        missing_managed_files: m.missing_managed_files,
        format_version: m.format_version,
        integrity: integrity.into(),
    })
}
fn extract(path: &Path, stage: &Path) -> DbResult<BackupManifest> {
    let (manifest, payload, _) = validate(path, true)?;
    fs::create_dir_all(stage.join("media"))
        .map_err(|e| io_error("Unable to prepare restore storage", e))?;
    let mut input = File::open(path).map_err(|e| io_error("Unable to open the backup", e))?;
    for entry in &manifest.entries {
        let destination = if entry.name == "catalogue.sqlite3" {
            stage.join("catalogue.sqlite3")
        } else {
            stage
                .join("media")
                .join(entry.name.strip_prefix("media/").unwrap())
        };
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&destination)
            .map_err(|e| io_error("Unable to extract the backup", e))?;
        input
            .seek(SeekFrom::Start(payload + entry.offset))
            .map_err(|e| io_error("Unable to read backup data", e))?;
        let mut limited = std::io::Read::by_ref(&mut input).take(entry.size);
        let copied = std::io::copy(&mut limited, &mut output)
            .map_err(|e| io_error("Unable to extract backup data", e))?;
        if copied != entry.size || sha256_path(&destination)? != entry.sha256 {
            return Err("A backup file is incomplete.".into());
        }
        output
            .sync_all()
            .map_err(|e| io_error("Unable to finish restored data", e))?;
    }
    let counts = database_counts(&stage.join("catalogue.sqlite3"))?;
    if counts.portraits != manifest.portrait_count
        || counts.boards != manifest.board_count
        || counts.tags != manifest.tag_count
    {
        return Err("The backup record counts do not match its manifest.".into());
    }
    if feedback_count(&stage.join("catalogue.sqlite3"))? != manifest.feedback_count {
        return Err("A legacy record count does not match the backup manifest.".into());
    }
    // Upgrade only the extracted copy, so older backups remain importable.
    let staged = Repository::open(&stage.join("catalogue.sqlite3"))?;
    let broken: bool = staged
        .conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_foreign_key_check)",
            [],
            |row| row.get(0),
        )
        .map_err(|e| io_error("Unable to verify catalogue relationships", e))?;
    if broken {
        return Err(
            "The backup catalogue has missing related records. Choose another backup.".into(),
        );
    }
    Ok(manifest)
}

fn create_internal(state: &AppState, kind: &str) -> DbResult<BackupSummary> {
    let dir = temp_dir(&state.root, "backup")?;
    let db = dir.join("catalogue.sqlite3");
    let result = (|| {
        state.with_db(|repo| copy_database(repo, &db))?;
        archive_database_copy(&state.root, &db, kind)
    })();
    cleanup_temp(&state.root, &dir);
    result
}

fn archive_database_copy(root: &Path, database: &Path, kind: &str) -> DbResult<BackupSummary> {
    let missing = normalize_database(database, root)?;
    let id = format!("{}-{}-{}", kind, now(), uuid::Uuid::new_v4().simple());
    let destination = managed_path(root, &id)?;
    write_archive(root, database, &destination, kind, missing)?;
    if let Err(error) = validate(&destination, true) {
        let _ = fs::remove_file(&destination);
        return Err(error);
    }
    summary(&destination, "verified")
}

/// Called with the catalogue mutex held so in-app edits cannot race the snapshot.
pub(crate) fn create_safety_backup(repo: &Repository, root: &Path) -> DbResult<BackupSummary> {
    let dir = temp_dir(root, "backup")?;
    let database = dir.join("catalogue.sqlite3");
    let result = copy_database(repo, &database)
        .and_then(|()| archive_database_copy(root, &database, "safety"));
    cleanup_temp(root, &dir);
    result
}

#[tauri::command]
pub fn list_backups(state: tauri::State<AppState>) -> DbResult<Vec<BackupSummary>> {
    let dir = backup_dir(&state.root)?;
    let mut values = Vec::new();
    for item in fs::read_dir(dir).map_err(|e| io_error("Unable to list backups", e))? {
        let path = item
            .map_err(|e| io_error("Unable to list backups", e))?
            .path();
        if path.extension().and_then(|v| v.to_str()) == Some("organisation-backup") {
            if let Ok(mut value) = summary(&path, "not checked") {
                value.last_verified_at = state.with_db(|db| {
                    let raw: Option<String> = db
                        .conn
                        .query_row(
                            "SELECT value_json FROM settings WHERE key=?1",
                            [format!("backup_verified_{}", value.id)],
                            |r| r.get(0),
                        )
                        .optional()
                        .map_err(crate::repository::db_error)?;
                    Ok(raw.and_then(|s| serde_json::from_str::<u64>(&s).ok()))
                })?;
                values.push(value);
            }
        }
    }
    values.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(values)
}
#[tauri::command]
pub async fn create_backup(app: tauri::AppHandle) -> DbResult<BackupSummary> {
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        create_internal(&app.state::<AppState>(), "manual")
    })
    .await
    .map_err(|_| "The backup task was interrupted.".to_string())?
}
#[tauri::command]
pub fn export_backup(
    state: tauri::State<AppState>,
    id: String,
    destination: String,
) -> DbResult<()> {
    let source = managed_path(&state.root, &id)?;
    validate(&source, true)?;
    let target = PathBuf::from(destination);
    if target.extension().and_then(|v| v.to_str()) != Some("organisation-backup") {
        return Err("Use the .organisation-backup file extension.".into());
    }
    fs::copy(source, target).map_err(|e| io_error("Unable to export the backup", e))?;
    Ok(())
}
#[tauri::command]
pub fn inspect_backup(path: String) -> DbResult<BackupSummary> {
    let path = PathBuf::from(path);
    validate(&path, true)?;
    summary(&path, "verified")
}
#[tauri::command]
pub async fn verify_managed_backup(app: tauri::AppHandle, id: String) -> DbResult<BackupSummary> {
    tauri::async_runtime::spawn_blocking(move||{
  let state=app.state::<AppState>();let path=managed_path(&state.root,&id)?;validate(&path,true)?;
  let checked=now();state.with_db(|db|{db.conn.execute("INSERT INTO settings(key,value_json,updated_at) VALUES(?1,?2,datetime('now')) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at",params![format!("backup_verified_{id}"),checked.to_string()]).map_err(crate::repository::db_error)?;Ok(())})?;
  let mut result=summary(&path,"verified")?;result.last_verified_at=Some(checked);Ok(result)
 }).await.map_err(|_|"Backup verification interrupted.".to_string())?
}
#[tauri::command]
pub fn delete_backup(state: tauri::State<AppState>, id: String) -> DbResult<()> {
    let path = managed_path(&state.root, &id)?;
    if path.is_file() {
        fs::remove_file(path).map_err(|e| io_error("Unable to delete the backup", e))?;
    }
    Ok(())
}

fn replace_restore(
    state: &AppState,
    stage: &Path,
    owner: &crate::library_lock::LibraryLock,
) -> DbResult<BackupSummary> {
    owner.require(&state.root)?;
    let _files = crate::library_lock::exclusive()?;
    let drafts = state
        .crops
        .lock()
        .map_err(|_| "The image editor is busy.")?;
    if !drafts.is_empty() {
        return Err("Finish or cancel open photo edits before replacing the library.".into());
    }
    crate::restore_recovery::validate_root(&state.root)?;
    let mut guard = state.db.lock().map_err(|_| "The catalogue is busy.")?;
    let repo = guard.as_ref().map_err(Clone::clone)?;
    // Refuse busy/checkpoint failures, rather than dropping required WAL data.
    let (busy, _, _): (i64, i64, i64) = repo
        .conn
        .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })
        .map_err(crate::repository::db_error)?;
    if busy != 0 {
        return Err("The library is in use. Close other readers before restoring.".into());
    }
    let safety = create_safety_backup(repo, &state.root)?;
    drop(std::mem::replace(
        &mut *guard,
        Err("Restore in progress; restart to recover if interrupted.".into()),
    ));
    let result: DbResult<()> = (|| {
        use crate::restore_recovery::{copy_sync, kind, Transaction};
        let mut tx = Transaction::new(&state.root)?;
        let staged = stage.join("catalogue.sqlite3");
        kind(&staged, false)?.ok_or("The staged catalogue is missing.")?;
        kind(&stage.join("media"), true)?.ok_or("The staged photos are missing.")?;
        absolute_database(&staged, &state.root)?;
        copy_sync(&staged, &tx.path(&state.root, 0, false))?;
        let media = tx.path(&state.root, 3, false);
        fs::create_dir(&media).map_err(|e| io_error("Unable to prepare restored photos", e))?;
        for entry in fs::read_dir(stage.join("media")).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            copy_sync(&entry.path(), &media.join(entry.file_name()))?;
        }
        tx.prepare(&state.root)?;
        tx.swap(&state.root)?;
        // All replacement bytes are present and match the validated staged pair.
        tx.commit(&state.root)?;
        Ok(())
    })();
    // The SAME startup boundary is used on error, success and the next launch.
    // A partial/malformed marker is never guessed into a rollback or commit.
    *guard = crate::restore_recovery::startup(&state.root, owner);
    match (result, guard.as_ref()) {
        (Ok(()), Ok(_)) => Ok(safety),
        (Err(e), Ok(_)) => Err(format!(
            "Restore reported an error; saved files were retained and the library was reopened after recovery. Review the loaded library before retrying. {e}"
        )),
        (_, Err(e)) => Err(e.clone()),
    }
}

fn import_backup_media(
    root: &Path,
    name: &str,
    source: &Path,
    created: &mut Vec<PathBuf>,
) -> DbResult<PathBuf> {
    let target = unique_media_destination(root, name, source)?;
    if crate::restore_recovery::kind(&target, false)?.is_some() {
        return Ok(target);
    }
    let mut copy = tempfile::NamedTempFile::new_in(root.join("thumbnails"))
        .map_err(|e| io_error("Unable to stage a backup photo", e))?;
    let mut input = File::open(source).map_err(|e| io_error("Unable to read a backup photo", e))?;
    std::io::copy(&mut input, &mut copy)
        .and_then(|_| copy.as_file().sync_all())
        .map_err(|e| io_error("Unable to copy a backup photo", e))?;
    copy.persist_noclobber(&target)
        .map_err(|e| io_error("Unable to publish a backup photo", e))?;
    created.push(target.clone());
    Ok(target)
}

fn finish_media_import<T>(result: DbResult<T>, created: Vec<PathBuf>) -> DbResult<T> {
    result.map_err(|mut error| {
        for path in created {
            if let Err(cleanup) = fs::remove_file(path) {
                error.push_str(&format!(
                    " Unable to remove an unused imported copy: {cleanup}."
                ));
            }
        }
        error
    })
}

fn unique_media_destination(root: &Path, name: &str, source: &Path) -> DbResult<PathBuf> {
    let dir = root.join("thumbnails");
    let candidate = dir.join(name);
    if crate::restore_recovery::kind(&candidate, false)?.is_none() {
        return Ok(candidate);
    }
    if sha256_path(&candidate)? == sha256_path(source)? {
        return Ok(candidate);
    }
    let extension = Path::new(name)
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or("bin");
    Ok(dir.join(format!("{}.{}", uuid::Uuid::new_v4(), extension)))
}

#[tauri::command]
pub async fn restore_backup(
    app: tauri::AppHandle,
    path: String,
    mode: String,
) -> DbResult<RestoreResult> {
    tauri::async_runtime::spawn_blocking(move || {
        if !["replace", "merge", "roster"].contains(&mode.as_str()) {
            return Err("Choose Replace, Merge or column arrangement.".into());
        }
        let state = app.state::<AppState>();
        let files = crate::library_lock::operation()?;
        let stage = temp_dir(&state.root, "restore")?;
        let result = (|| {
            extract(Path::new(&path), &stage)?;
            drop(files);
            let mut updated = 0;
            let (safety, (added, skipped, boards)) = if mode == "replace" {
                let portraits = database_counts(&stage.join("catalogue.sqlite3"))?.portraits;
                let safety = replace_restore(
                    &state,
                    &stage,
                    &app.state::<crate::library_lock::LibraryLock>(),
                )?;
                (safety, (portraits, 0, 0))
            } else {
                let _files = crate::library_lock::exclusive()?;
                let safety = create_internal(&state, "safety")?;
                let counts = if mode == "roster" {
                    let (added, changed) = roster_transfer::restore(&state, &stage)?;
                    updated = changed;
                    (added, 0, 0)
                } else {
                    merge_restore(&state, &stage)?
                };
                (safety, counts)
            };
            Ok(RestoreResult {
                mode,
                safety_backup: safety,
                portraits_added: added,
                portraits_skipped: skipped,
                portraits_updated: updated,
                boards_added: boards,
            })
        })();
        cleanup_temp(&state.root, &stage);
        result
    })
    .await
    .map_err(|_| "The restore task was interrupted.".to_string())?
}

#[tauri::command]
pub async fn ensure_automatic_backup(
    app: tauri::AppHandle,
    schedule: String,
    retention: u32,
) -> DbResult<Option<BackupSummary>> {
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        if !["daily", "weekly", "changes"].contains(&schedule.as_str()) {
            return Ok(None);
        }
        let state = app.state::<AppState>();
        let retention = retention.clamp(1, 30) as usize;
        let mut autos = list_backups(app.state::<AppState>())?
            .into_iter()
            .filter(|b| b.kind == "automatic")
            .collect::<Vec<_>>();
        let due = match autos.first() {
            None => true,
            Some(latest) => match schedule.as_str() {
                "daily" => now().saturating_sub(latest.created_at) >= 86_400,
                "weekly" => now().saturating_sub(latest.created_at) >= 604_800,
                "changes" => {
                    let dir = temp_dir(&state.root, "compare")?;
                    let db = dir.join("catalogue.sqlite3");
                    let comparison = (|| {
                        state.with_db(|repo| copy_database(repo, &db))?;
                        normalize_database(&db, &state.root)?;
                        sha256_path(&db)
                    })();
                    cleanup_temp(&state.root, &dir);
                    let current = comparison?;
                    let path = PathBuf::from(&latest.path);
                    let (manifest, payload, _) = validate(&path, false)?;
                    let db_entry = manifest
                        .entries
                        .iter()
                        .find(|e| e.name == "catalogue.sqlite3")
                        .ok_or("The previous automatic backup has no catalogue.")?;
                    let mut file = File::open(path)
                        .map_err(|e| io_error("Unable to compare automatic backups", e))?;
                    current != sha256_reader(&mut file, payload + db_entry.offset, db_entry.size)?
                }
                _ => false,
            },
        };
        if !due {
            return Ok(None);
        }
        let created = create_internal(&state, "automatic")?;
        autos.insert(0, created.clone());
        for old in autos.into_iter().skip(retention) {
            if !mirror::may_rotate(&state.root, &old.id)? {
                continue;
            }
            if let Ok(path) = managed_path(&state.root, &old.id) {
                let _ = fs::remove_file(path);
            }
        }
        Ok(Some(created))
    })
    .await
    .map_err(|_| "The automatic backup task was interrupted.".to_string())?
}

#[cfg(test)]
mod tests;

#[cfg(test)]
#[path = "backups_restore_tests.rs"]
mod durable_tests;
