use crate::{
    backups::{create_safety_backup, BackupSummary},
    commands::AppState,
    repository::{db_error, renumber, DbResult, Repository},
};
use rusqlite::{params, Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{collections::HashSet, path::Path};
use tauri::Manager;

const PASSWORD_HASH: &str = "0374f080ff1b754313cf30cb503fe9eed6d3942becba258f5c0ffa2f3c94ee24";
const STALE: &str = "The portraits in this category or collection changed. Close this dialog and review it again. Nothing was deleted.";

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DeleteScope {
    Category { id: String },
    Collection { id: String },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteAllResult {
    pub deleted_count: usize,
    pub safety_backup: BackupSummary,
}

fn validate_password(password: &str) -> DbResult<()> {
    if password.len() > 256 || format!("{:x}", Sha256::digest(password.as_bytes())) != PASSWORD_HASH
    {
        return Err("Incorrect password. Nothing was deleted.".into());
    }
    Ok(())
}

fn scope_ids(conn: &Connection, scope: &DeleteScope) -> DbResult<Vec<String>> {
    let (id, exists_sql, ids_sql) = match scope {
        DeleteScope::Category { id } => (
            id,
            "SELECT EXISTS(SELECT 1 FROM sections WHERE id=?1)",
            "SELECT id FROM portraits WHERE section_id=?1 ORDER BY id",
        ),
        DeleteScope::Collection { id } => (
            id,
            "SELECT EXISTS(SELECT 1 FROM tags WHERE id=?1)",
            "SELECT portrait_id FROM portrait_tags WHERE tag_id=?1 ORDER BY portrait_id",
        ),
    };
    let exists: bool = conn
        .query_row(exists_sql, [id], |r| r.get(0))
        .map_err(db_error)?;
    if !exists {
        return Err("This category or collection no longer exists. Nothing was deleted.".into());
    }
    let mut query = conn.prepare(ids_sql).map_err(db_error)?;
    let result = query
        .query_map([id], |r| r.get(0))
        .map_err(db_error)?
        .collect::<Result<Vec<String>, _>>()
        .map_err(db_error)?;
    Ok(result)
}

fn review_ids(conn: &Connection, scope: &DeleteScope, expected: &[String]) -> DbResult<()> {
    let actual = scope_ids(conn, scope)?;
    if actual != expected {
        return Err(STALE.into());
    }
    if actual.is_empty() {
        return Err("There are no portraits to delete in this category or collection.".into());
    }
    Ok(())
}

fn remove_unreferenced_media(db: &Repository, root: &Path, paths: HashSet<String>) {
    for path in paths {
        let Some(owned) = crate::thumbnails::safe_owned_path(root, &path) else {
            continue;
        };
        let Some(name) = owned.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        // Match the UUID filename as well as ordinary paths, retaining shared files,
        // Room backgrounds and references with Windows extended-path spelling.
        let referenced = db.conn.query_row(
            "SELECT EXISTS(
                SELECT 1 FROM portraits WHERE instr(thumbnail_path,?1)>0
                UNION ALL SELECT 1 FROM portrait_crops WHERE instr(source_path,?1)>0
                UNION ALL SELECT 1 FROM board_items WHERE instr(thumbnail_path,?1)>0
                UNION ALL SELECT 1 FROM tags WHERE instr(overrides_json,?1)>0
                UNION ALL SELECT 1 FROM tag_theme_presets WHERE instr(overrides_json,?1)>0
                UNION ALL SELECT 1 FROM settings WHERE instr(value_json,?1)>0)",
            [name],
            |r| r.get::<_, bool>(0),
        );
        match referenced {
            Ok(false) => crate::thumbnails::cleanup(root, &path),
            Ok(true) => {}
            Err(error) => eprintln!("Unused thumbnail retained after deletion: {error}"),
        }
    }
}

fn delete_scoped(
    db: &mut Repository,
    root: &Path,
    scope: &DeleteScope,
    password: &str,
    mut expected_ids: Vec<String>,
) -> DbResult<DeleteAllResult> {
    validate_password(password)?;
    expected_ids.sort();
    if expected_ids.windows(2).any(|pair| pair[0] == pair[1]) {
        return Err(STALE.into());
    }
    review_ids(&db.conn, scope, &expected_ids)?;
    let safety_backup = create_safety_backup(db, root).map_err(|e| {
        format!("The recovery backup could not be created. Nothing was deleted. {e}")
    })?;
    let tx = db
        .conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(db_error)?;
    // Another running app may write during backup creation. Recheck exact IDs
    // under the SQLite write lock before deleting anything.
    review_ids(&tx, scope, &expected_ids)?;
    let mut media = HashSet::new();
    let mut sections = HashSet::new();
    {
        let mut old = tx.prepare("SELECT p.section_id,p.thumbnail_path,c.source_path FROM portraits p LEFT JOIN portrait_crops c ON c.portrait_id=p.id WHERE p.id=?1").map_err(db_error)?;
        let mut delete = tx
            .prepare("DELETE FROM portraits WHERE id=?1")
            .map_err(db_error)?;
        for id in &expected_ids {
            crate::tools::archive(&tx, id)?;
            let (section, thumbnail, source): (String, Option<String>, Option<String>) = old
                .query_row([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                .map_err(db_error)?;
            sections.insert(section);
            media.extend([thumbnail, source].into_iter().flatten());
            if delete.execute(params![id]).map_err(db_error)? != 1 {
                return Err(STALE.into());
            }
        }
    }
    for section in sections {
        renumber(&tx, &section)?;
    }
    tx.commit().map_err(db_error)?;
    // Failure to remove an unused copy must not report a committed deletion as a failure.
    remove_unreferenced_media(db, root, media);
    Ok(DeleteAllResult {
        deleted_count: expected_ids.len(),
        safety_backup,
    })
}

#[tauri::command]
pub async fn delete_all_portraits(
    app: tauri::AppHandle,
    scope: DeleteScope,
    password: String,
    expected_ids: Vec<String>,
) -> DbResult<DeleteAllResult> {
    validate_password(&password)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        let state = app.state::<AppState>();
        state.with_db(|db| delete_scoped(db, &state.root, &scope, &password, expected_ids))
    })
    .await
    .map_err(|_| {
        "The delete operation was interrupted. Reopen the page to check its state.".to_string()
    })?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        models::PortraitInput,
        tags::{MembershipMode, TagInput},
    };

    fn fixture() -> (tempfile::TempDir, Repository) {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("thumbnails")).unwrap();
        let db = Repository::open(&dir.path().join("catalogue.sqlite3")).unwrap();
        (dir, db)
    }
    fn media(root: &Path) -> String {
        let path = root
            .join("thumbnails")
            .join(format!("{}.png", uuid::Uuid::new_v4()));
        std::fs::write(&path, b"Original managed image bytes").unwrap();
        path.to_string_lossy().into_owned()
    }
    fn add(db: &mut Repository, section: &str, name: &str, photo: Option<&str>) -> String {
        db.save_with_thumbnail(
            PortraitInput {
                id: None,
                tag_ids: None,
                section_id: section.into(),
                display_name: name.into(),
                linked_folder_path: Some("D:\\Keep original folder Ω".into()),
                notes: "Keep notes".into(),
            },
            photo,
        )
        .unwrap()
    }
    fn tag(db: &mut Repository) -> String {
        db.save_tag(TagInput {
            id: None,
            name: "Collection".into(),
            description: "Keep description".into(),
            theme_id: "lunar".into(),
            overrides: Default::default(),
            pinned: true,
        })
        .unwrap()
    }
    fn ids(db: &Repository) -> Vec<String> {
        db.snapshot()
            .unwrap()
            .portraits
            .into_iter()
            .map(|p| p.id)
            .collect()
    }

    #[test]
    fn wrong_password_invalid_scope_and_exact_id_changes_cannot_delete_or_create_backup() {
        let (dir, mut db) = fixture();
        let a = add(&mut db, "blush", "a", None);
        let b = add(&mut db, "blush", "b", None);
        let c = add(&mut db, "powder", "outside", None);
        let before = serde_json::to_value(db.snapshot().unwrap()).unwrap();
        let scope = DeleteScope::Category { id: "blush".into() };
        assert!(delete_scoped(
            &mut db,
            dir.path(),
            &scope,
            "incorrect",
            vec![a.clone(), b.clone()]
        )
        .unwrap_err()
        .contains("Incorrect password"));
        // Same count but a different ID is also stale; counts alone are not sufficient.
        assert!(
            delete_scoped(&mut db, dir.path(), &scope, "jjk66nkn", vec![a.clone(), c]).is_err()
        );
        assert!(
            delete_scoped(&mut db, dir.path(), &scope, "jjk66nkn", vec![a.clone(), a]).is_err()
        );
        assert!(delete_scoped(
            &mut db,
            dir.path(),
            &DeleteScope::Collection {
                id: "missing".into()
            },
            "jjk66nkn",
            vec![]
        )
        .is_err());
        assert!(delete_scoped(
            &mut db,
            dir.path(),
            &DeleteScope::Category { id: "cream".into() },
            "jjk66nkn",
            vec![]
        )
        .is_err());
        assert_eq!(
            serde_json::to_value(db.snapshot().unwrap()).unwrap(),
            before
        );
        assert!(!dir.path().join("backups").exists());
    }

    #[test]
    fn category_delete_keeps_other_records_shared_media_folders_and_verified_recovery_backup() {
        let (dir, mut db) = fixture();
        let shared = media(dir.path());
        let private = media(dir.path());
        let source = media(dir.path());
        let a = add(&mut db, "blush", "a", Some(&shared));
        let keep = add(&mut db, "powder", "Keep me", Some(&shared));
        let b = add(&mut db, "blush", "b", Some(&private));
        db.conn.execute("INSERT INTO portrait_crops(portrait_id,source_path,transform_json) VALUES(?1,?2,'{}')", params![a, source]).unwrap();
        let collection = tag(&mut db);
        db.assign_tags(
            vec![a.clone(), keep.clone()],
            vec![collection],
            MembershipMode::Add,
        )
        .unwrap();
        let before = db.snapshot().unwrap();
        let folder = dir.path().join("Linked folder 空间");
        std::fs::create_dir(&folder).unwrap();
        let sentinel = folder.join("preserve.txt");
        std::fs::write(&sentinel, b"Original linked file").unwrap();
        db.conn
            .execute(
                "UPDATE portraits SET linked_folder_path=?1 WHERE id=?2",
                params![folder.to_string_lossy(), a],
            )
            .unwrap();
        let result = delete_scoped(
            &mut db,
            dir.path(),
            &DeleteScope::Category { id: "blush".into() },
            "jjk66nkn",
            vec![a, b],
        )
        .unwrap();
        assert_eq!(result.deleted_count, 2);
        let after = db.snapshot().unwrap();
        assert_eq!(after.portraits.len(), 1);
        assert_eq!(
            serde_json::to_value(&after.portraits[0]).unwrap(),
            serde_json::to_value(before.portraits.iter().find(|p| p.id == keep).unwrap()).unwrap()
        );
        assert_eq!(
            serde_json::to_value(after.sections).unwrap(),
            serde_json::to_value(before.sections).unwrap()
        );
        assert_eq!(after.tags.tags.len(), 1);
        assert_eq!(after.tags.memberships.len(), 1);
        assert!(Path::new(&shared).is_file());
        assert!(Path::new(&private).exists());
        assert!(Path::new(&source).exists());
        assert_eq!(std::fs::read(sentinel).unwrap(), b"Original linked file");
        let backup = serde_json::to_value(result.safety_backup).unwrap();
        assert_eq!(backup["portraitCount"], 3);
        assert_eq!(backup["kind"], "safety");
        assert_eq!(backup["integrity"], "verified");
        crate::backups::inspect_backup(backup["path"].as_str().unwrap().to_string()).unwrap();
        drop(db);
        let restarted = Repository::open(&dir.path().join("catalogue.sqlite3")).unwrap();
        assert_eq!(ids(&restarted), vec![keep]);
    }

    #[test]
    fn collection_delete_crosses_categories_without_deleting_its_tag_or_other_portraits() {
        let (dir, mut db) = fixture();
        let a = add(&mut db, "blush", "a", None);
        let keep = add(&mut db, "blush", "Keep", None);
        let b = add(&mut db, "cream", "b", None);
        let collection = tag(&mut db);
        db.assign_tags(
            vec![a.clone(), b.clone()],
            vec![collection.clone()],
            MembershipMode::Add,
        )
        .unwrap();
        delete_scoped(
            &mut db,
            dir.path(),
            &DeleteScope::Collection {
                id: collection.clone(),
            },
            "jjk66nkn",
            vec![a, b],
        )
        .unwrap();
        let snapshot = db.snapshot().unwrap();
        assert_eq!(ids(&db), vec![keep]);
        assert_eq!(snapshot.portraits[0].sort_order, 0);
        assert_eq!(snapshot.tags.tags[0].id, collection);
        assert!(snapshot.tags.memberships.is_empty());
        assert_eq!(snapshot.sections.len(), 3);
    }

    #[test]
    fn backup_failure_aborts_without_deleting_any_records_or_media() {
        let (dir, mut db) = fixture();
        let photo = media(dir.path());
        let a = add(&mut db, "blush", "a", Some(&photo));
        std::fs::write(dir.path().join("backups"), b"Blocked backup directory").unwrap();
        let error = delete_scoped(
            &mut db,
            dir.path(),
            &DeleteScope::Category { id: "blush".into() },
            "jjk66nkn",
            vec![a.clone()],
        )
        .unwrap_err();
        assert!(error.contains("Nothing was deleted"));
        assert_eq!(ids(&db), vec![a]);
        assert_eq!(
            std::fs::read(photo).unwrap(),
            b"Original managed image bytes"
        );
    }

    #[test]
    fn mid_transaction_failure_rolls_back_all_deletions_and_retains_images() {
        let (dir, mut db) = fixture();
        let photo = media(dir.path());
        let a = add(&mut db, "blush", "a", Some(&photo));
        let b = add(&mut db, "blush", "b", Some(&photo));
        let mut expected = vec![a, b];
        expected.sort();
        db.conn.execute_batch(&format!("CREATE TRIGGER block_bulk BEFORE DELETE ON portraits WHEN OLD.id='{}' BEGIN SELECT RAISE(ABORT,'fixture write failure'); END;", expected[1])).unwrap();
        assert!(delete_scoped(
            &mut db,
            dir.path(),
            &DeleteScope::Category { id: "blush".into() },
            "jjk66nkn",
            expected.clone()
        )
        .is_err());
        let mut remaining = ids(&db);
        remaining.sort();
        assert_eq!(remaining, expected);
        assert!(Path::new(&photo).exists());
    }
}
