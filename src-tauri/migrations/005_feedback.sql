CREATE TABLE feedback_notes (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 200),
    body TEXT NOT NULL DEFAULT '' CHECK(length(body) <= 100000),
    category TEXT NOT NULL CHECK(category IN ('ideas','problems','design','workflow','next-release')),
    priority INTEGER NOT NULL DEFAULT 1 CHECK(priority BETWEEN 0 AND 3),
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','considering','planned','in-progress','done')),
    archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
    sort_order INTEGER NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX feedback_category_order ON feedback_notes(category, archived, sort_order);
PRAGMA user_version=5;
