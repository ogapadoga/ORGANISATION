CREATE TABLE IF NOT EXISTS catalogue_pages (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    position INTEGER NOT NULL
);
INSERT OR IGNORE INTO catalogue_pages VALUES ('main', 'Main catalogue', 0);

-- Stable slot identities also identify a deleted column when the user restores it.
CREATE VIEW IF NOT EXISTS catalogue_slots AS
WITH slots(slot, position) AS (VALUES ('blush', 0), ('powder', 1), ('cream', 2))
SELECT p.id AS page_id,
       CASE WHEN p.id='main' THEN slot ELSE p.id || '--' || slot END AS section_id,
       slots.position
FROM catalogue_pages p CROSS JOIN slots;

PRAGMA user_version=11;
