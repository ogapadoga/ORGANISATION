//! The requested example collection travels inside the executable, not a developer's database.
use crate::repository::{DbResult, Repository};
use rusqlite::{params, TransactionBehavior};
use serde::Deserialize;
use std::{io::Write, path::Path};

include!(concat!(env!("OUT_DIR"), "/demo_images.rs"));
const MARKER: &str = "demo_collection_initialized";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Example {
    key: String,
    display_name: String,
    section_id: String,
}

pub fn initialize(db: &mut Repository, root: &Path) -> DbResult<()> {
    let error = |e: rusqlite::Error| format!("Unable to prepare example portraits: {e}");
    // Lock before checking the marker so simultaneous first launches cannot duplicate rows.
    let tx = db
        .conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(error)?;
    let initialized: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM settings WHERE key=?1)",
            [MARKER],
            |r| r.get(0),
        )
        .map_err(error)?;
    if initialized {
        return Ok(());
    }
    let occupied: bool = tx
        .query_row("SELECT EXISTS(SELECT 1 FROM portraits)", [], |r| r.get(0))
        .map_err(error)?;
    let mut created = Vec::new();
    let result = (|| {
        if !occupied {
            let examples: Vec<Example> =
                serde_json::from_str(include_str!("../../demo/manifest.json"))
                    .map_err(|e| format!("Invalid embedded portrait manifest: {e}"))?;
            if examples.len() != IMAGES.len() {
                return Err("Incomplete embedded portrait collection.".into());
            }
            std::fs::create_dir_all(root.join("thumbnails"))
                .map_err(|e| format!("Unable to create thumbnail storage: {e}"))?;
            for (index, (example, bytes)) in examples.iter().zip(IMAGES).enumerate() {
                let path = root
                    .join("thumbnails")
                    .join(format!("{}.jpg", uuid::Uuid::new_v4()));
                let mut file = std::fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(&path)
                    .map_err(|e| format!("Unable to save an example thumbnail: {e}"))?;
                created.push(path.clone());
                file.write_all(bytes)
                    .and_then(|()| file.sync_all())
                    .map_err(|e| format!("Unable to save an example thumbnail: {e}"))?;
                let notes = format!("Demo portrait placeholder. Fictional name; not the identity of the person pictured. [{}]", example.key);
                tx.execute("INSERT INTO portraits (id,section_id,display_name,thumbnail_path,notes,sort_order,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,datetime('now'),datetime('now'))",
                    params![uuid::Uuid::new_v4().to_string(), example.section_id, example.display_name, path.to_string_lossy(), notes, (index / 3) as i64]).map_err(error)?;
            }
            tx.execute("UPDATE settings SET value_json='72',updated_at=datetime('now') WHERE key='portrait_size'", []).map_err(error)?;
        }
        // Mark existing catalogues too: clearing them later must not resurrect demo records.
        tx.execute(
            "INSERT INTO settings VALUES (?1,'true',datetime('now'))",
            [MARKER],
        )
        .map_err(error)?;
        tx.commit().map_err(error)
    })();
    if result.is_err() {
        for path in created {
            crate::thumbnails::cleanup(root, &path.to_string_lossy());
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::PortraitInput;

    #[test]
    fn fresh_catalogue_has_100_decodable_local_images_and_does_not_reseed() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("catalogue.sqlite3");
        let mut db = Repository::open(&path).unwrap();
        initialize(&mut db, dir.path()).unwrap();
        initialize(&mut db, dir.path()).unwrap();
        let data = db.snapshot().unwrap();
        assert_eq!(data.portraits.len(), 100);
        assert_eq!(data.settings["portrait_size"], 72);
        for (section, expected) in [("blush", 34), ("powder", 33), ("cream", 33)] {
            assert_eq!(
                data.portraits
                    .iter()
                    .filter(|p| p.section_id == section)
                    .count(),
                expected
            );
        }
        for p in &data.portraits {
            let thumbnail = p.thumbnail_path.as_ref().unwrap();
            let image = image::open(thumbnail).unwrap();
            assert!(image.width() > 0 && image.width() <= 320 && image.height() <= 400);
            assert!(p.linked_folder_path.is_none());
            assert!(crate::thumbnails::safe_owned_path(dir.path(), thumbnail).is_some());
            let owned = db.delete(&p.id).unwrap().unwrap();
            crate::thumbnails::cleanup(dir.path(), &owned);
        }
        drop(db);
        let mut db = Repository::open(&path).unwrap();
        initialize(&mut db, dir.path()).unwrap();
        assert!(db.snapshot().unwrap().portraits.is_empty());
        assert_eq!(db.snapshot().unwrap().workspace.trash.len(), 100);
        assert_eq!(
            std::fs::read_dir(dir.path().join("thumbnails"))
                .unwrap()
                .count(),
            100
        );
    }

    #[test]
    fn existing_records_and_settings_are_preserved() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&dir.path().join("db")).unwrap();
        let id = db
            .save(PortraitInput {
                tag_ids: None,
                id: None,
                section_id: "cream".into(),
                display_name: "My portrait".into(),
                notes: "Keep this".into(),
                linked_folder_path: Some("D:\\My files".into()),
            })
            .unwrap();
        db.settings(vec![], [("portrait_size".into(), 116.into())].into())
            .unwrap();
        let before = serde_json::to_value(db.snapshot().unwrap().portraits).unwrap();
        initialize(&mut db, dir.path()).unwrap();
        let after = db.snapshot().unwrap();
        assert_eq!(before, serde_json::to_value(after.portraits).unwrap());
        assert_eq!(after.settings["portrait_size"], 116);
        assert!(!dir.path().join("thumbnails").exists());
        db.delete(&id).unwrap();
        initialize(&mut db, dir.path()).unwrap();
        assert!(db.snapshot().unwrap().portraits.is_empty());
    }

    #[test]
    fn failed_import_rolls_back_and_can_retry_without_orphan_thumbnails() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&dir.path().join("db")).unwrap();
        db.conn.execute_batch("CREATE TRIGGER fail_demo BEFORE INSERT ON portraits WHEN NEW.section_id='powder' BEGIN SELECT RAISE(ABORT,'simulated failure'); END;").unwrap();
        assert!(initialize(&mut db, dir.path()).is_err());
        let data = db.snapshot().unwrap();
        assert!(data.portraits.is_empty());
        assert!(!data.settings.contains_key(MARKER));
        assert_eq!(
            std::fs::read_dir(dir.path().join("thumbnails"))
                .unwrap()
                .count(),
            0
        );
        db.conn.execute_batch("DROP TRIGGER fail_demo;").unwrap();
        initialize(&mut db, dir.path()).unwrap();
        assert_eq!(db.snapshot().unwrap().portraits.len(), 100);
    }
}
