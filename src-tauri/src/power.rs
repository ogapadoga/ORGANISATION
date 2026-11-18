pub(crate) mod image_repair;
mod intake;
mod storage;
#[cfg(test)]
mod tests;
use crate::{
    commands::AppState,
    repository::{db_error, DbResult, Repository},
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    path::Path,
};
pub const TABLES: &[&str] = &[
    "projects",
    "portrait_photos",
    "portrait_links",
    "portrait_reviews",
    "project_people",
    "project_rounds",
    "project_board_items",
    "smart_rooms",
];
pub const EXTRA_TABLES: &[&str] = &["intake_batches", "intake_entries", "image_colours"];
#[tauri::command]
pub async fn power_reference_colour(app: tauri::AppHandle, token: String) -> DbResult<String> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        let state = app.state::<AppState>();
        let draft = state
            .crops
            .lock()
            .map_err(|_| "Photo editor is busy.")?
            .get(&token)
            .cloned()
            .ok_or("The reference photo expired. Choose it again.")?;
        storage::dominant(&draft.source)
    })
    .await
    .map_err(|_| "Reference colour inspection interrupted.")?
}
#[tauri::command]
pub async fn power_open_link(app: tauri::AppHandle, id: String) -> DbResult<()> {
    use tauri::Manager;
    let path: String = app.state::<AppState>().with_db(|db| {
        db.conn
            .query_row("SELECT path FROM portrait_links WHERE id=?1", [id], |r| {
                r.get(0)
            })
            .map_err(db_error)
    })?;
    tokio::time::timeout(
        std::time::Duration::from_secs(4),
        tauri::async_runtime::spawn_blocking(move || crate::folders::open_path(&path)),
    )
    .await
    .map_err(|_| "Folder is taking too long to respond.")?
    .map_err(|_| "Folder opening interrupted.")?
}
pub fn rows(conn: &Connection, table: &str) -> DbResult<Vec<Value>> {
    read_rows(conn, table, true)
}
fn read_rows(conn: &Connection, table: &str, include_snapshots: bool) -> DbResult<Vec<Value>> {
    if !TABLES.contains(&table) && !EXTRA_TABLES.contains(&table) {
        return Err("Unknown workflow table.".into());
    }
    let names = conn
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(db_error)?
        .query_map([], |r| r.get::<_, String>(1))
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    if names
        .iter()
        .any(|n| n.is_empty() || !n.bytes().all(|c| c.is_ascii_lowercase() || c == b'_'))
    {
        return Err("Invalid workflow schema in backup.".into());
    }
    let fields = names
        .iter()
        .filter(|n| include_snapshots || n.as_str() != "members_json")
        .map(|n| format!("'{n}',{n}"))
        .collect::<Vec<_>>()
        .join(",");
    conn.prepare(&format!(
        "SELECT json_object({fields}) FROM {table} ORDER BY rowid"
    ))
    .map_err(db_error)?
    .query_map([], |r| r.get::<_, String>(0))
    .map_err(db_error)?
    .map(|s| {
        serde_json::from_str(&s.map_err(db_error)?).map_err(|_| "Invalid workflow data.".into())
    })
    .collect()
}
#[derive(Deserialize, Serialize)]
pub struct RoundMember {
    id: String,
    name: String,
    rating: i64,
    decision: String,
    notes: String,
}

#[tauri::command]
pub fn project_round_members(
    state: tauri::State<AppState>,
    project_id: String,
    id: String,
) -> DbResult<Vec<RoundMember>> {
    state.with_db(|db| {
        let json: String = db
            .conn
            .query_row(
                "SELECT members_json FROM project_rounds WHERE project_id=?1 AND id=?2",
                params![project_id, id],
                |row| row.get(0),
            )
            .optional()
            .map_err(db_error)?
            .ok_or("This project round is no longer available.")?;
        serde_json::from_str(&json).map_err(|_| "This saved round could not be read.".into())
    })
}
#[tauri::command]
pub fn power_load(state: tauri::State<AppState>) -> DbResult<Value> {
    state.with_db(|db| {
        let mut result = serde_json::Map::new();
        for table in TABLES.iter().chain(EXTRA_TABLES) {
            result.insert(
                (*table).into(),
                Value::Array(read_rows(&db.conn, table, false)?),
            );
        }
        Ok(Value::Object(result))
    })
}
fn name(value: &str) -> DbResult<&str> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > 120 {
        Err("Use a name of 1–120 characters.".into())
    } else {
        Ok(value)
    }
}
pub fn decision(value: &str, rating: i64) -> DbResult<()> {
    if !(0..=5).contains(&rating) || !["pick", "reject", "undecided"].contains(&value) {
        Err("Choose a rating of 0–5 and a valid review decision.".into())
    } else {
        Ok(())
    }
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FieldRange {
    field_id: String,
    min: String,
    max: String,
}

impl FieldRange {
    fn validate(&self, conn: &Connection) -> DbResult<()> {
        let kind: String = conn
            .query_row(
                "SELECT kind FROM custom_fields WHERE id=?1",
                [&self.field_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(db_error)?
            .ok_or("A range field no longer exists.")?;
        let valid = match kind.as_str() {
            "number" => {
                let parse = |value: &str, unbounded: f64| {
                    if value.is_empty() { Some(unbounded) } else { value.parse::<f64>().ok().filter(|n| n.is_finite()) }
                };
                parse(&self.min, f64::NEG_INFINITY).zip(parse(&self.max, f64::INFINITY)).is_some_and(|(min,max)| min <= max)
            }
            "date" => conn.query_row(
                "SELECT (?1='' OR (length(?1)=10 AND date(?1) IS ?1)) AND (?2='' OR (length(?2)=10 AND date(?2) IS ?2)) AND (?1='' OR ?2='' OR ?1<=?2)",
                params![self.min,self.max], |row| row.get(0)
            ).map_err(db_error)?,
            _ => false,
        };
        if !valid || (self.min.is_empty() && self.max.is_empty()) {
            return Err("Enter a valid number or date range with the lower bound first.".into());
        }
        Ok(())
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RoomRule {
    #[serde(default)]
    field_ranges: Vec<FieldRange>,
    #[serde(default)]
    excluded_tag_ids: Vec<String>,
    pub query: String,
    pub min_rating: i64,
    pub decision: String,
    pub tag_ids: Vec<String>,
    pub tag_mode: String,
    pub folder: String,
    pub project_id: Option<String>,
}
impl RoomRule {
    fn validate(&self, conn: &Connection) -> DbResult<()> {
        if self.query.len() > 500
            || !(0..=5).contains(&self.min_rating)
            || !["any", "pick", "reject", "undecided"].contains(&self.decision.as_str())
            || !["any", "all"].contains(&self.tag_mode.as_str())
            || !["any", "available", "unlinked", "unavailable"].contains(&self.folder.as_str())
            || self.field_ranges.len() > 50
            || self.excluded_tag_ids.len() > 100
            || self.tag_ids.len() > 100
        {
            return Err("Invalid Smart Room rules.".into());
        }
        let mut fields = HashSet::new();
        for range in &self.field_ranges {
            if !fields.insert(&range.field_id) {
                return Err("Use one range per field.".into());
            }
            range.validate(conn)?;
        }
        for id in self.tag_ids.iter().chain(&self.excluded_tag_ids) {
            if !conn
                .query_row("SELECT EXISTS(SELECT 1 FROM tags WHERE id=?1)", [id], |r| {
                    r.get::<_, bool>(0)
                })
                .map_err(db_error)?
            {
                return Err("A selected tag no longer exists.".into());
            }
        }
        if let Some(id) = &self.project_id {
            if !conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM projects WHERE id=?1)",
                    [id],
                    |r| r.get::<_, bool>(0),
                )
                .map_err(db_error)?
            {
                return Err("The project no longer exists.".into());
            }
        }
        Ok(())
    }
}
#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    Review {
        portrait_id: String,
        project_id: Option<String>,
        rating: i64,
        decision: String,
        notes: String,
    },
    Project {
        id: Option<String>,
        name: String,
        notes: String,
    },
    ProjectBoard {
        project_id: String,
        board_id: String,
        attached: bool,
    },
    SaveRound {
        id: String,
        project_id: String,
        name: String,
    },
    AppendProjectSelection {
        project_id: String,
        new_name: Option<String>,
        ids: Vec<String>,
    },
    DeleteProject {
        id: String,
    },
    Members {
        project_id: String,
        ids: Vec<String>,
    },
    Link {
        id: Option<String>,
        portrait_id: String,
        label: String,
        path: String,
    },
    DeleteLink {
        id: String,
    },
    DefaultLink {
        id: String,
    },
    PhotoLabel {
        id: String,
        label: String,
    },
    DeletePhoto {
        id: String,
    },
    Cover {
        id: String,
    },
    Room {
        id: Option<String>,
        name: String,
        rule: RoomRule,
        colour: String,
    },
    DeleteRoom {
        id: String,
    },
    Sheet {
        rows: Vec<SheetRow>,
    },
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SheetRow {
    pub id: String,
    pub previous_name: Option<String>,
    pub previous: Option<SheetPrevious>,
    pub name: String,
    pub section_id: String,
    pub folder: Option<String>,
    pub notes: String,
    pub tags: Vec<String>,
    pub fields: HashMap<String, String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SheetPrevious {
    pub section_id: String,
    pub folder: Option<String>,
    pub notes: String,
    pub tags: Vec<String>,
    pub fields: HashMap<String, String>,
}
fn validate_sheet_previous(conn: &Connection, row: &SheetRow) -> DbResult<()> {
    let changed = "A spreadsheet portrait changed after preview. Preview again.";
    let Some(previous) = &row.previous else {
        return Err(changed.into());
    };
    let (section, folder, notes): (String, Option<String>, String) = conn
        .query_row(
            "SELECT section_id,linked_folder_path,notes FROM portraits WHERE id=?1",
            [&row.id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(db_error)?;
    let mut stmt = conn
        .prepare("SELECT tag_id FROM portrait_tags WHERE portrait_id=?1")
        .map_err(db_error)?;
    let tags: HashSet<String> = stmt
        .query_map([&row.id], |r| r.get(0))
        .map_err(db_error)?
        .collect::<Result<_, _>>()
        .map_err(db_error)?;
    if section != previous.section_id
        || folder != previous.folder
        || notes != previous.notes
        || tags != previous.tags.iter().cloned().collect()
        || row.fields.len() != previous.fields.len()
    {
        return Err(changed.into());
    }
    // Only fields explicitly mapped for this batch will be written.
    for key in row.fields.keys() {
        let current: String = conn
            .query_row(
                "SELECT value FROM portrait_fields WHERE portrait_id=?1 AND field_id=?2",
                params![row.id, key],
                |r| r.get(0),
            )
            .optional()
            .map_err(db_error)?
            .unwrap_or_default();
        if previous.fields.get(key) != Some(&current) {
            return Err(changed.into());
        }
    }
    Ok(())
}
pub fn execute(db: &mut Repository, action: Action) -> DbResult<String> {
    let tx = db.conn.transaction().map_err(db_error)?;
    match action {
        Action::Review {
            portrait_id,
            project_id,
            rating,
            decision: status,
            notes,
        } => {
            decision(&status, rating)?;
            if notes.len() > 20000 {
                return Err("Project notes are too long.".into());
            }
            if let Some(project) = project_id {
                if tx.execute("UPDATE project_people SET rating=?3,decision=?4,notes=?5 WHERE project_id=?1 AND portrait_id=?2",params![project,portrait_id,rating,status,notes]).map_err(db_error)?!=1 {return Err("Add this portrait to the project first.".into());}
            } else {
                tx.execute("INSERT INTO portrait_reviews VALUES(?1,?2,?3) ON CONFLICT(portrait_id) DO UPDATE SET rating=excluded.rating,decision=excluded.decision",params![portrait_id,rating,status]).map_err(db_error)?;
            }
        }
        Action::Project {
            id,
            name: label,
            notes,
        } => {
            let label = name(&label)?;
            if notes.len() > 20000 {
                return Err("Project notes are too long.".into());
            }
            tx.execute("INSERT INTO projects VALUES(?1,?2,?3) ON CONFLICT(id) DO UPDATE SET name=excluded.name,notes=excluded.notes",params![id.unwrap_or_else(||uuid::Uuid::new_v4().to_string()),label,notes]).map_err(db_error)?;
        }
        Action::ProjectBoard {
            project_id,
            board_id,
            attached,
        } => {
            if attached {
                tx.execute("INSERT INTO project_board_items(project_id,board_id) VALUES(?1,?2) ON CONFLICT(project_id,board_id) DO NOTHING",params![project_id,board_id]).map_err(db_error)?;
            } else {
                tx.execute(
                    "DELETE FROM project_board_items WHERE project_id=?1 AND board_id=?2",
                    params![project_id, board_id],
                )
                .map_err(db_error)?;
            }
        }
        Action::SaveRound {
            id,
            project_id,
            name: label,
        } => {
            let label = name(&label)?;
            let existing: Option<(String, String)> = tx
                .query_row(
                    "SELECT project_id,name FROM project_rounds WHERE id=?1",
                    [&id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(db_error)?;
            if let Some((project, saved_name)) = existing {
                if project != project_id || saved_name != label {
                    return Err("This round already exists.".into());
                }
            } else {
                tx.execute("INSERT INTO project_rounds(id,project_id,name,members_json)
                    SELECT ?1,?2,?3,json_group_array(json_object('id',p.id,'name',p.display_name,'rating',m.rating,'decision',m.decision,'notes',m.notes) ORDER BY m.position,p.id)
                    FROM project_people m JOIN portraits p ON p.id=m.portrait_id WHERE m.project_id=?2", params![id,project_id,label]).map_err(db_error)?;
            }
        }
        Action::AppendProjectSelection {
            project_id,
            new_name,
            ids,
        } => {
            crate::tools::validate_ids(&tx, &ids)?;
            let existing: Option<String> = tx
                .query_row(
                    "SELECT name FROM projects WHERE id=?1",
                    [&project_id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(db_error)?;
            if let Some(label) = new_name {
                let label = name(&label)?;
                match existing {
                    Some(current) if current != label => {
                        return Err(
                            "The project changed. Reopen the selection and try again.".into()
                        )
                    }
                    None => {
                        tx.execute(
                            "INSERT INTO projects(id,name) VALUES(?1,?2)",
                            params![project_id, label],
                        )
                        .map_err(db_error)?;
                    }
                    _ => {}
                }
            } else if existing.is_none() {
                return Err("This project no longer exists. Choose another project.".into());
            }
            let (mut position,count): (i64,i64) = tx.query_row(
                "SELECT COALESCE(MAX(position)+1,0), COUNT(*) FROM project_people WHERE project_id=?1",
                [&project_id], |row| Ok((row.get(0)?, row.get(1)?))
            ).map_err(db_error)?;
            let mut insert = tx
                .prepare(
                    "INSERT INTO project_people(project_id,portrait_id,position) VALUES(?1,?2,?3)
                 ON CONFLICT(project_id,portrait_id) DO NOTHING",
                )
                .map_err(db_error)?;
            let mut added = 0;
            for id in ids {
                let inserted = insert
                    .execute(params![project_id, id, position])
                    .map_err(db_error)?;
                added += inserted;
                position += inserted as i64;
            }
            if count + added as i64 > 10_000 {
                return Err("A project can contain up to 10,000 portraits.".into());
            }
        }
        Action::DeleteProject { id } => {
            tx.execute("DELETE FROM projects WHERE id=?1", [id])
                .map_err(db_error)?;
        }
        Action::Members { project_id, ids } => {
            if !ids.is_empty() {
                crate::tools::validate_ids(&tx, &ids)?;
            }
            tx.execute("DELETE FROM project_people WHERE project_id=?1 AND portrait_id NOT IN (SELECT value FROM json_each(?2))",params![project_id,serde_json::to_string(&ids).map_err(|e|e.to_string())?]).map_err(db_error)?;
            for (i, id) in ids.iter().enumerate() {
                tx.execute("INSERT INTO project_people(project_id,portrait_id,position) VALUES(?1,?2,?3) ON CONFLICT(project_id,portrait_id) DO UPDATE SET position=excluded.position",params![project_id,id,i as i64]).map_err(db_error)?;
            }
        }
        Action::Link {
            id,
            portrait_id,
            label,
            path,
        } => {
            let label = name(&label)?;
            if !Path::new(&path).is_absolute() || path.len() > 32760 || path.contains('\0') {
                return Err("Choose an absolute folder path.".into());
            }
            tx.execute("INSERT INTO portrait_links VALUES(?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET label=excluded.label,path=excluded.path WHERE portrait_links.portrait_id=excluded.portrait_id",params![id.unwrap_or_else(||uuid::Uuid::new_v4().to_string()),portrait_id,label,path]).map_err(db_error)?;
        }
        Action::DeleteLink { id } => {
            tx.execute("DELETE FROM portrait_links WHERE id=?1", [id])
                .map_err(db_error)?;
        }
        Action::DefaultLink { id } => {
            tx.execute("INSERT INTO portrait_links(id,portrait_id,label,path) SELECT ?2,p.id,'Previous default',p.linked_folder_path FROM portraits p JOIN portrait_links chosen ON chosen.portrait_id=p.id WHERE chosen.id=?1 AND p.linked_folder_path IS NOT NULL AND NOT EXISTS(SELECT 1 FROM portrait_links existing WHERE existing.portrait_id=p.id AND existing.path=p.linked_folder_path)",params![id,uuid::Uuid::new_v4().to_string()]).map_err(db_error)?;
            tx.execute("UPDATE portraits SET linked_folder_path=(SELECT path FROM portrait_links WHERE id=?1),last_folder_status=NULL WHERE id=(SELECT portrait_id FROM portrait_links WHERE id=?1)",[id]).map_err(db_error)?;
        }
        Action::PhotoLabel { id, label } => {
            tx.execute(
                "UPDATE portrait_photos SET label=?2 WHERE id=?1",
                params![id, name(&label)?],
            )
            .map_err(db_error)?;
        }
        Action::DeletePhoto { id } => {
            tx.execute("DELETE FROM portrait_photos WHERE id=?1 AND thumbnail_path NOT IN (SELECT thumbnail_path FROM portraits WHERE thumbnail_path IS NOT NULL)",[id]).map_err(db_error)?;
        }
        Action::Cover { id } => {
            let p:Option<(String,String,String,String)>=tx.query_row("SELECT portrait_id,source_path,thumbnail_path,transform_json FROM portrait_photos WHERE id=?1",[&id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).optional().map_err(db_error)?;
            let (p, source, thumb, transform) = p.ok_or("This photo no longer exists.")?;
            preserve_cover(&tx, &p)?;
            tx.execute(
                "UPDATE portraits SET thumbnail_path=?2 WHERE id=?1",
                params![p, thumb],
            )
            .map_err(db_error)?;
            tx.execute("INSERT INTO portrait_crops VALUES(?1,?2,?3) ON CONFLICT(portrait_id) DO UPDATE SET source_path=excluded.source_path,transform_json=excluded.transform_json",params![p,source,transform]).map_err(db_error)?;
        }
        Action::Room {
            id,
            name: label,
            rule,
            colour,
        } => {
            rule.validate(&tx)?;
            if colour.len() != 7
                || !colour.starts_with('#')
                || !colour[1..].bytes().all(|c| c.is_ascii_hexdigit())
            {
                return Err("Choose a valid Room colour.".into());
            }
            tx.execute("INSERT INTO smart_rooms VALUES(?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET name=excluded.name,rule_json=excluded.rule_json,colour=excluded.colour",params![id.unwrap_or_else(||uuid::Uuid::new_v4().to_string()),name(&label)?,serde_json::to_string(&rule).map_err(|e|e.to_string())?,colour]).map_err(db_error)?;
        }
        Action::DeleteRoom { id } => {
            tx.execute("DELETE FROM smart_rooms WHERE id=?1", [id])
                .map_err(db_error)?;
        }
        Action::Sheet { rows } => {
            if rows.is_empty() || rows.len() > 10000 {
                return Err("Import 1–10,000 rows at a time.".into());
            }
            let mut seen = HashSet::new();
            for row in rows {
                if !seen.insert(row.id.clone()) || uuid::Uuid::parse_str(&row.id).is_err() {
                    return Err("Every imported row needs a distinct stable UUID.".into());
                }
                let current: Option<String> = tx
                    .query_row(
                        "SELECT display_name FROM portraits WHERE id=?1",
                        [&row.id],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(db_error)?;
                if current != row.previous_name {
                    return Err(
                        "A spreadsheet portrait changed after preview. Preview again.".into(),
                    );
                }
                if current.is_some() {
                    validate_sheet_previous(&tx, &row)?;
                } else if row.previous.is_some() {
                    return Err(
                        "A spreadsheet portrait changed after preview. Preview again.".into(),
                    );
                }
                let input = crate::models::PortraitInput {
                    id: current.map(|_| row.id.clone()),
                    display_name: row.name,
                    section_id: row.section_id,
                    linked_folder_path: row.folder,
                    notes: row.notes,
                    tag_ids: Some(row.tags),
                };
                // Validate using the same domain boundary as the portrait editor.
                if input.display_name.trim().is_empty()
                    || input.display_name.chars().count() > 300
                    || input.notes.len() > 20000
                    || input
                        .linked_folder_path
                        .as_ref()
                        .is_some_and(|p| !Path::new(p).is_absolute() || p.contains('\0'))
                {
                    return Err("Invalid spreadsheet name, notes or absolute folder path.".into());
                }
                tx.execute("INSERT INTO portraits(id,section_id,display_name,linked_folder_path,notes,sort_order,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,(SELECT COALESCE(MAX(sort_order),-1)+1 FROM portraits WHERE section_id=?2),datetime('now'),datetime('now')) ON CONFLICT(id) DO UPDATE SET section_id=excluded.section_id,display_name=excluded.display_name,linked_folder_path=excluded.linked_folder_path,notes=excluded.notes,last_folder_status=NULL,sort_order=CASE WHEN portraits.section_id=excluded.section_id THEN portraits.sort_order ELSE excluded.sort_order END,updated_at=datetime('now')",params![row.id,input.section_id,input.display_name,input.linked_folder_path,input.notes]).map_err(db_error)?;
                crate::tags::change_memberships(
                    &tx,
                    std::slice::from_ref(&row.id),
                    input.tag_ids.as_deref().unwrap_or(&[]),
                    crate::tags::MembershipMode::Replace,
                )?;
                crate::tools::save_sheet_fields(&tx, &row.id, &row.fields)?;
            }
        }
    }
    tx.commit().map_err(db_error)?;
    Ok("Saved. Undo is available in Catalogue tools.".into())
}
pub fn preserve_cover(conn: &Connection, id: &str) -> DbResult<()> {
    conn.execute("INSERT INTO portrait_photos(id,portrait_id,label,source_path,thumbnail_path,transform_json,position) SELECT ?2,p.id,'Previous cover',COALESCE(c.source_path,p.thumbnail_path),p.thumbnail_path,COALESCE(c.transform_json,?3),-1 FROM portraits p LEFT JOIN portrait_crops c ON c.portrait_id=p.id WHERE p.id=?1 AND p.thumbnail_path IS NOT NULL AND NOT EXISTS(SELECT 1 FROM portrait_photos a WHERE a.portrait_id=p.id AND a.thumbnail_path=p.thumbnail_path)",params![id,uuid::Uuid::new_v4().to_string(),r#"{"zoom":1,"x":0,"y":0,"rotation":0,"flipX":false,"flipY":false,"mode":"fill","frame":1}"#]).map_err(db_error)?;
    Ok(())
}
#[tauri::command]
pub fn power_edit(state: tauri::State<AppState>, action: Action) -> DbResult<String> {
    state.with_db_label("Update catalogue workflow", |db| execute(db, action))
}
#[tauri::command]
pub async fn power_storage(app: tauri::AppHandle, cleanup: Option<Vec<String>>) -> DbResult<Value> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        storage::report(app.state::<AppState>().inner(), cleanup)
    })
    .await
    .map_err(|_| "Storage inspection interrupted.")?
}
#[tauri::command]
pub async fn power_scan(
    app: tauri::AppHandle,
    root: String,
    section_id: String,
    batch_id: Option<String>,
) -> DbResult<String> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        intake::scan(
            app.state::<AppState>().inner(),
            &root,
            &section_id,
            batch_id,
        )
    })
    .await
    .map_err(|_| "Import scan interrupted.")?
}
#[tauri::command]
pub async fn power_intake(
    app: tauri::AppHandle,
    id: String,
    skip: bool,
    allow_duplicate: bool,
) -> DbResult<String> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        intake::process(app.state::<AppState>().inner(), &id, skip, allow_duplicate)
    })
    .await
    .map_err(|_| "Import interrupted; retry the pending item.")?
}
#[tauri::command]
pub async fn power_colours(app: tauri::AppHandle, ids: Vec<String>) -> DbResult<Value> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        storage::colours(app.state::<AppState>().inner(), ids)
    })
    .await
    .map_err(|_| "Colour indexing interrupted.")?
}
#[tauri::command]
pub fn power_sheet_io(path: String, text: Option<String>) -> DbResult<String> {
    let path = Path::new(&path);
    if !path.is_absolute()
        || !path
            .extension()
            .and_then(|s| s.to_str())
            .is_some_and(|s| s.eq_ignore_ascii_case("csv"))
    {
        return Err("Choose an absolute .csv filename.".into());
    }
    if let Some(text) = text {
        if text.len() > 8 * 1024 * 1024 {
            return Err("CSV files are limited to 8 MB.".into());
        }
        crate::contact_sheet::write_new_export(path, text.as_bytes())?;
        Ok("Exported.".into())
    } else {
        if std::fs::metadata(path).map_err(|e| e.to_string())?.len() > 8 * 1024 * 1024 {
            return Err("CSV files are limited to 8 MB.".into());
        }
        std::fs::read_to_string(path).map_err(|e| e.to_string())
    }
}
pub fn merge(
    source: &Connection,
    dest: &Connection,
    added: &HashSet<String>,
    paths: &HashMap<String, String>,
    tags: &HashMap<String, String>,
    sections: &HashMap<String, String>,
    fields: &HashMap<String, String>,
) -> DbResult<()> {
    for table in TABLES.iter().chain(EXTRA_TABLES) {
        for mut row in rows(source, table)? {
            if let Some(p) = row["portrait_id"].as_str() {
                if !added.contains(p) {
                    continue;
                }
            }
            for key in ["source_path", "thumbnail_path"] {
                if let Some(p) = row[key].as_str().and_then(|p| paths.get(p)).cloned() {
                    row[key] = p.into();
                }
            }
            if let Some(s) = row["section_id"]
                .as_str()
                .and_then(|s| sections.get(s))
                .cloned()
            {
                row["section_id"] = s.into();
            }
            if *table == "smart_rooms" {
                let mut rule: RoomRule =
                    serde_json::from_str(row["rule_json"].as_str().ok_or("Invalid room.")?)
                        .map_err(|_| "Invalid room.")?;
                for id in rule.tag_ids.iter_mut().chain(&mut rule.excluded_tag_ids) {
                    if let Some(mapped) = tags.get(id) {
                        id.clone_from(mapped);
                    }
                }
                for range in &mut rule.field_ranges {
                    if let Some(mapped) = fields.get(&range.field_id) {
                        range.field_id.clone_from(mapped);
                    }
                }
                row["rule_json"] = serde_json::to_string(&rule)
                    .map_err(|e| e.to_string())?
                    .into();
            }
            let object = row.as_object().ok_or("Invalid workflow record.")?;
            let names = object.keys().cloned().collect::<Vec<_>>();
            let values = names
                .iter()
                .map(|n| match &object[n] {
                    Value::Null => Ok(rusqlite::types::Value::Null),
                    Value::String(s) => Ok(rusqlite::types::Value::Text(s.clone())),
                    Value::Number(n) => n
                        .as_i64()
                        .map(rusqlite::types::Value::Integer)
                        .ok_or("Invalid number."),
                    _ => Err("Invalid workflow value."),
                })
                .collect::<Result<Vec<_>, _>>()?;
            dest.execute(
                &format!(
                    "INSERT OR IGNORE INTO {table}({}) VALUES({})",
                    names.join(","),
                    vec!["?"; names.len()].join(",")
                ),
                rusqlite::params_from_iter(values),
            )
            .map_err(db_error)?;
        }
    }
    Ok(())
}
