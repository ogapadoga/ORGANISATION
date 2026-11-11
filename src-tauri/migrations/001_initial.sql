PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sections (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    position INTEGER NOT NULL,
    is_visible INTEGER NOT NULL DEFAULT 1 CHECK (is_visible IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS portraits (
    id TEXT PRIMARY KEY NOT NULL,
    section_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    thumbnail_path TEXT,
    linked_folder_path TEXT,
    notes TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    last_folder_status TEXT,
    last_opened_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (section_id) REFERENCES sections(id)
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY NOT NULL,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_portraits_section_sort
    ON portraits(section_id, sort_order);

CREATE INDEX IF NOT EXISTS idx_portraits_display_name
    ON portraits(display_name COLLATE NOCASE);

CREATE INDEX IF NOT EXISTS idx_sections_position
    ON sections(position);

-- Seeding should be done in application migration logic so timestamps can be
-- generated consistently and the seed runs exactly once.
