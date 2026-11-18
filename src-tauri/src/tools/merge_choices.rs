use super::*;
use rusqlite::Connection;
use std::collections::BTreeMap;

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Candidate {
    name: String,
    cover: Option<String>,
    folder: Option<String>,
    notes: String,
    fields: BTreeMap<String, String>,
    links: BTreeMap<String, (String, String)>,
}

impl Candidate {
    fn read(conn: &Connection, id: &str) -> DbResult<Self> {
        let mut row=conn.query_row("SELECT display_name,thumbnail_path,linked_folder_path,notes FROM portraits WHERE id=?1",[id],|r|Ok(Self{name:r.get(0)?,cover:r.get(1)?,folder:r.get(2)?,notes:r.get(3)?,fields:BTreeMap::new(),links:BTreeMap::new()})).map_err(db_error)?;
        row.fields = conn
            .prepare("SELECT field_id,value FROM portrait_fields WHERE portrait_id=?1")
            .map_err(db_error)?
            .query_map([id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(db_error)?
            .collect::<Result<_, _>>()
            .map_err(db_error)?;
        row.links = conn
            .prepare("SELECT id,label,path FROM portrait_links WHERE portrait_id=?1")
            .map_err(db_error)?
            .query_map([id], |r| Ok((r.get(0)?, (r.get(1)?, r.get(2)?))))
            .map_err(db_error)?
            .collect::<Result<_, _>>()
            .map_err(db_error)?;
        Ok(row)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MergeChoices {
    expected: BTreeMap<String, Candidate>,
    name_id: String,
    cover_id: String,
    default_folder: Option<String>,
    fields: BTreeMap<String, String>,
}

impl MergeChoices {
    pub(super) fn apply(&self, tx: &Connection, keep: &str, ids: &[String]) -> DbResult<()> {
        if self.expected.len() != ids.len() {
            return Err("Review the duplicate group again.".into());
        }
        for id in ids {
            if self.expected.get(id) != Some(&Candidate::read(tx, id)?) {
                return Err("A portrait changed. Cancel and review the merge again.".into());
            }
        }
        let source = |id: &str| {
            self.expected
                .get(id)
                .ok_or("Choose a portrait from this group.")
        };
        let name = &source(&self.name_id)?.name;
        let cover = &source(&self.cover_id)?.cover;
        let mut folders = BTreeMap::new();
        for id in ids {
            let row = source(id)?;
            if let Some(path) = &row.folder {
                folders.entry(path).or_insert(&row.name);
            }
            for (label, path) in row.links.values() {
                folders.insert(path, label);
            }
        }
        if self
            .default_folder
            .as_ref()
            .is_some_and(|p| !folders.contains_key(p))
        {
            return Err("Choose a reviewed folder.".into());
        }
        for (path, label) in folders {
            if Some(path) != self.default_folder.as_ref() {
                tx.execute("INSERT INTO portrait_links(id,portrait_id,label,path) SELECT ?1,?2,?3,?4 WHERE NOT EXISTS(SELECT 1 FROM portrait_links WHERE portrait_id=?2 AND path=?4)",params![uuid::Uuid::new_v4().to_string(),keep,label,path]).map_err(db_error)?;
            }
        }
        for (field, id) in &self.fields {
            let value = source(id)?
                .fields
                .get(field)
                .ok_or("Review the custom field again.")?;
            tx.execute("INSERT INTO portrait_fields(portrait_id,field_id,value) VALUES(?1,?2,?3) ON CONFLICT(portrait_id,field_id) DO UPDATE SET value=excluded.value",params![keep,field,value]).map_err(db_error)?;
        }
        if self.cover_id != keep {
            crate::power::preserve_cover(tx, keep)?;
            tx.execute("DELETE FROM portrait_crops WHERE portrait_id=?1", [keep])
                .map_err(db_error)?;
            tx.execute("INSERT INTO portrait_crops SELECT ?1,source_path,transform_json FROM portrait_crops WHERE portrait_id=?2",params![keep,self.cover_id]).map_err(db_error)?;
        }
        tx.execute("UPDATE portraits SET display_name=?2,thumbnail_path=?3,last_folder_status=CASE WHEN linked_folder_path IS ?4 THEN last_folder_status END,linked_folder_path=?4 WHERE id=?1",params![keep,name,cover,self.default_folder]).map_err(db_error)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn merge_uses_reviewed_fields_and_cover_then_restores_both_records() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&dir.path().join("catalogue.sqlite3")).unwrap();
        db.conn.execute_batch("INSERT INTO portraits(id,section_id,display_name,thumbnail_path,linked_folder_path,created_at,updated_at) VALUES('a','blush','Alice','cover-a','X:/A','',''),('b','blush','Beth','cover-b','X:/B','','');
        INSERT INTO custom_fields VALUES('job','Job','text',0);INSERT INTO portrait_fields VALUES('a','job','First'),('b','job','Second');
        INSERT INTO portrait_crops VALUES('b','source-b','{}'); INSERT INTO portrait_links VALUES('extra','b','Props','X:/Props');").unwrap();
        let choice = |db: &Repository| MergeChoices {
            expected: ["a", "b"]
                .into_iter()
                .map(|id| (id.to_string(), Candidate::read(&db.conn, id).unwrap()))
                .collect(),
            name_id: "a".into(),
            cover_id: "b".into(),
            default_folder: Some("X:/B".into()),
            fields: BTreeMap::from([("job".into(), "b".into())]),
        };
        let merge = |c| ToolsAction::Merge {
            keep_id: "a".into(),
            other_ids: vec!["b".into()],
            choices: Some(c),
        };
        let stale = choice(&db);
        db.conn
            .execute("UPDATE portraits SET notes='Updated' WHERE id='b'", [])
            .unwrap();
        assert!(execute(&mut db, merge(stale)).is_err());
        let choices = choice(&db);
        history::scope(&mut db, "Merge", |db| execute(db, merge(choices))).unwrap();
        let merged = Candidate::read(&db.conn, "a").unwrap();
        assert_eq!(merged.name, "Alice");
        assert_eq!(merged.cover.as_deref(), Some("cover-b"));
        assert_eq!(merged.folder.as_deref(), Some("X:/B"));
        assert_eq!(merged.fields["job"], "Second");
        assert_eq!(merged.links.len(), 2);
        assert_eq!(
            db.conn
                .query_row(
                    "SELECT source_path FROM portrait_crops WHERE portrait_id='a'",
                    [],
                    |r| r.get::<_, String>(0)
                )
                .unwrap(),
            "source-b"
        );
        history::travel(&mut db, false).unwrap();
        assert_eq!(
            Candidate::read(&db.conn, "a").unwrap().cover.as_deref(),
            Some("cover-a")
        );
        assert_eq!(
            Candidate::read(&db.conn, "b").unwrap().links["extra"].1,
            "X:/Props"
        );
        assert_eq!(
            Candidate::read(&db.conn, "a").unwrap().fields["job"],
            "First"
        );
    }
}
