-- The starter slots remain available to restore. All other columns have
-- independent IDs qualified by their owning catalogue page.
CREATE VIEW IF NOT EXISTS catalogue_sections AS
SELECT id AS section_id,
       CASE WHEN instr(id, '--') = 0 THEN 'main'
            ELSE substr(id, 1, instr(id, '--') - 1) END AS page_id
FROM sections;

PRAGMA user_version=12;
