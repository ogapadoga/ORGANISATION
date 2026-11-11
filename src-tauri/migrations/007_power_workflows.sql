CREATE TABLE IF NOT EXISTS portrait_photos (
 id TEXT PRIMARY KEY, portrait_id TEXT NOT NULL REFERENCES portraits(id) ON DELETE CASCADE,
 label TEXT NOT NULL, source_path TEXT NOT NULL, thumbnail_path TEXT NOT NULL,
 transform_json TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS photos_person ON portrait_photos(portrait_id,position);
CREATE TABLE IF NOT EXISTS portrait_links (
 id TEXT PRIMARY KEY, portrait_id TEXT NOT NULL REFERENCES portraits(id) ON DELETE CASCADE,
 label TEXT NOT NULL, path TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS links_person ON portrait_links(portrait_id);
CREATE TABLE IF NOT EXISTS portrait_reviews (
 portrait_id TEXT PRIMARY KEY REFERENCES portraits(id) ON DELETE CASCADE,
 rating INTEGER NOT NULL DEFAULT 0 CHECK(rating BETWEEN 0 AND 5),
 decision TEXT NOT NULL DEFAULT 'undecided' CHECK(decision IN ('undecided','pick','reject'))
);
CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS project_people (
 project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 portrait_id TEXT NOT NULL REFERENCES portraits(id) ON DELETE CASCADE,
 position INTEGER NOT NULL, rating INTEGER NOT NULL DEFAULT 0 CHECK(rating BETWEEN 0 AND 5),
 decision TEXT NOT NULL DEFAULT 'undecided' CHECK(decision IN ('undecided','pick','reject')),
 notes TEXT NOT NULL DEFAULT '', PRIMARY KEY(project_id,portrait_id)
);
CREATE TABLE IF NOT EXISTS smart_rooms (id TEXT PRIMARY KEY, name TEXT NOT NULL, rule_json TEXT NOT NULL, colour TEXT NOT NULL DEFAULT '#E3EBF1');
CREATE TABLE IF NOT EXISTS intake_batches (id TEXT PRIMARY KEY, root TEXT NOT NULL, section_id TEXT NOT NULL REFERENCES sections(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS intake_entries (
 id TEXT PRIMARY KEY, batch_id TEXT NOT NULL REFERENCES intake_batches(id) ON DELETE CASCADE,
 path TEXT NOT NULL, fingerprint TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending'
 CHECK(status IN ('pending','imported','skipped','error')), error TEXT NOT NULL DEFAULT '',
 portrait_id TEXT REFERENCES portraits(id) ON DELETE SET NULL,
 UNIQUE(batch_id,path,fingerprint)
);
CREATE TABLE IF NOT EXISTS image_colours (portrait_id TEXT PRIMARY KEY REFERENCES portraits(id) ON DELETE CASCADE, thumbnail_path TEXT NOT NULL, colour TEXT NOT NULL);
PRAGMA user_version=7;
