CREATE TABLE IF NOT EXISTS history_batches (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  applied INTEGER NOT NULL DEFAULT 1 CHECK(applied IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS history_rows (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id TEXT NOT NULL REFERENCES history_batches(id) ON DELETE CASCADE,
  table_name TEXT NOT NULL,
  old_json TEXT,
  new_json TEXT
);
CREATE INDEX IF NOT EXISTS history_rows_batch ON history_rows(batch_id, seq);
CREATE TABLE IF NOT EXISTS portrait_trash (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  section_id TEXT NOT NULL,
  thumbnail_path TEXT,
  payload_json TEXT NOT NULL,
  deleted_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL DEFAULT (datetime('now','+30 days'))
);
CREATE TABLE IF NOT EXISTS custom_fields (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kind TEXT NOT NULL CHECK(kind IN ('text','date','number')),
  position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS portrait_fields (
  portrait_id TEXT NOT NULL REFERENCES portraits(id) ON DELETE CASCADE,
  field_id TEXT NOT NULL REFERENCES custom_fields(id) ON DELETE CASCADE,
  value TEXT NOT NULL,
  PRIMARY KEY(portrait_id,field_id)
);
CREATE TABLE IF NOT EXISTS portrait_shortlist (
  portrait_id TEXT PRIMARY KEY REFERENCES portraits(id) ON DELETE CASCADE,
  position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS saved_views (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('view','filter')),
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
PRAGMA user_version=6;
