CREATE TABLE IF NOT EXISTS portrait_crops (
    portrait_id TEXT PRIMARY KEY REFERENCES portraits(id) ON DELETE CASCADE,
    source_path TEXT NOT NULL,
    transform_json TEXT NOT NULL
);
PRAGMA user_version=3;
