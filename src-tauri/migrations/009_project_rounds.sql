CREATE TABLE IF NOT EXISTS project_rounds (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    members_json TEXT NOT NULL CHECK (json_valid(members_json))
);
PRAGMA user_version=9;
