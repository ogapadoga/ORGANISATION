-- Theme Pages are saved tag filters. They never own portraits: deleting a page
-- leaves people and tags untouched, and deleting a tag removes it from pages.
CREATE TABLE IF NOT EXISTS theme_pages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  match_mode TEXT NOT NULL DEFAULT 'any' CHECK(match_mode IN ('any','all')),
  theme_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS theme_page_tags (
  page_id TEXT NOT NULL REFERENCES theme_pages(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('show','hide')),
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (page_id, tag_id)
);
CREATE INDEX IF NOT EXISTS theme_page_tags_tag ON theme_page_tags(tag_id);

PRAGMA user_version=13;
