CREATE TABLE IF NOT EXISTS collection_folders (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    name_key TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS collection_folder_members (
    tag_id TEXT PRIMARY KEY NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    folder_id TEXT NOT NULL REFERENCES collection_folders(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS collection_folder_members_folder ON collection_folder_members(folder_id);
PRAGMA user_version=8;
