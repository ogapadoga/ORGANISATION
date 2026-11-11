// This module is excluded from release builds.
use crate::repository::{DbResult, Repository};
use rusqlite::params;
pub fn seed(db: &mut Repository, count: usize) -> DbResult<()> {
    if ![50, 250, 1000, 10000].contains(&count) {
        return Err("Seed count must be 50, 250, 1000, or 10000.".into());
    }
    let total: i64 = db
        .conn
        .query_row("SELECT count(*) FROM portraits", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if total > 0 {
        return Err(
            "Development seeding requires an empty catalogue; existing records were preserved."
                .into(),
        );
    }
    let tx = db.conn.transaction().map_err(|e| e.to_string())?;
    {
        let mut stmt=tx.prepare("INSERT INTO portraits (id,section_id,display_name,notes,sort_order,created_at,updated_at) VALUES (?1,?2,?3,'Development fixture',?4,datetime('now'),datetime('now'))").map_err(|e|e.to_string())?;
        for i in 0..count {
            stmt.execute(params![
                uuid::Uuid::new_v4().to_string(),
                ["blush", "powder", "cream"][i % 3],
                format!("Portrait {:04}", i + 1),
                (i / 3) as i64
            ])
            .map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())
}
#[test]
fn ten_thousand_records_and_no_duplicate_seed() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Repository::open(&dir.path().join("db")).unwrap();
    let started = std::time::Instant::now();
    seed(&mut db, 10000).unwrap();
    let data = db.snapshot().unwrap();
    assert_eq!(data.portraits.len(), 10000);
    assert!(seed(&mut db, 1000).is_err());
    println!("10,000 record seed + load: {:?}", started.elapsed());
}
