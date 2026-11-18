CREATE TABLE IF NOT EXISTS project_board_items (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES board_items(id) ON DELETE CASCADE,
    PRIMARY KEY(project_id, board_id)
);
CREATE INDEX IF NOT EXISTS idx_project_board_item ON project_board_items(board_id);
PRAGMA user_version=10;
