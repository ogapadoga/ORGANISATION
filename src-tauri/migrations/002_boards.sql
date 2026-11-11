CREATE TABLE board_items (
    id TEXT PRIMARY KEY NOT NULL,
    display_name TEXT NOT NULL,
    display_title TEXT NOT NULL,
    thumbnail_path TEXT,
    linked_folder_path TEXT,
    notes TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    last_folder_status TEXT,
    last_opened_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX idx_boards_order ON board_items(sort_order, id);
CREATE INDEX idx_boards_updated ON board_items(updated_at);
PRAGMA user_version=2;
