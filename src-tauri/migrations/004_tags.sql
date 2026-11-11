CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  theme_id TEXT NOT NULL DEFAULT 'minimal',
  overrides_json TEXT NOT NULL DEFAULT '{}',
  pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
  sort_order INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE portrait_tags (
  portrait_id TEXT NOT NULL REFERENCES portraits(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (portrait_id, tag_id)
);
CREATE INDEX portrait_tags_collection ON portrait_tags(tag_id, sort_order, portrait_id);
CREATE INDEX tags_order ON tags(pinned, sort_order);
CREATE TABLE tag_theme_presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  base_theme_id TEXT NOT NULL,
  overrides_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
PRAGMA user_version=4;
