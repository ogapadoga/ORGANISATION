use rusqlite::{Connection, OptionalExtension};
use std::{path::Path, sync::Mutex, time::Duration};

pub struct ViewerCache(Mutex<Connection>);

impl ViewerCache {
    pub fn open(directory: &Path) -> Option<Self> {
        std::fs::create_dir_all(directory).ok()?;
        let connection = Connection::open(directory.join("viewer-thumbnails-v1.sqlite3")).ok()?;
        connection.busy_timeout(Duration::from_millis(35)).ok()?;
        connection
            .execute_batch(
                "PRAGMA journal_mode=WAL;
                 PRAGMA synchronous=NORMAL;
                 PRAGMA wal_autocheckpoint=256;
                 PRAGMA journal_size_limit=2097152;
                 PRAGMA max_page_count=40960;
                 CREATE TABLE IF NOT EXISTS previews (
                     id INTEGER PRIMARY KEY,
                     fingerprint BLOB NOT NULL UNIQUE,
                     jpeg BLOB NOT NULL CHECK(length(jpeg) <= 65536)
                 );
                 CREATE TRIGGER IF NOT EXISTS trim_previews AFTER INSERT ON previews BEGIN
                     DELETE FROM previews WHERE id <= (
                         SELECT id FROM previews ORDER BY id DESC LIMIT 1 OFFSET 2048
                     );
                 END;",
            )
            .ok()?;
        Some(Self(Mutex::new(connection)))
    }

    pub fn get(&self, key: u64) -> Option<Vec<u8>> {
        self.0
            .lock()
            .ok()?
            .query_row(
                "SELECT jpeg FROM previews WHERE fingerprint = ?1",
                [key.to_le_bytes()],
                |row| row.get(0),
            )
            .optional()
            .ok()
            .flatten()
    }

    pub fn insert(&self, key: u64, jpeg: &[u8]) {
        if jpeg.len() > 65_536 {
            return;
        }
        if let Ok(connection) = self.0.lock() {
            let _ = connection.execute(
                "INSERT OR IGNORE INTO previews (fingerprint, jpeg) VALUES (?1, ?2)",
                (&key.to_le_bytes(), jpeg),
            );
        }
    }
}
