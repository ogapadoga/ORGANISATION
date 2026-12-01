use crate::{
    commands::AppState,
    repository::{db_error, DbResult, Repository},
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use tauri::Manager;

pub const THEMES: [&str; 10] = [
    "lunar",
    "crimson",
    "gothic",
    "celestial",
    "editorial",
    "romantic",
    "corporate",
    "vault",
    "earth",
    "minimal",
];
pub type Overrides = BTreeMap<String, Value>;
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub folder_id: Option<String>,
    pub id: String,
    pub name: String,
    pub slug: String,
    pub description: String,
    pub theme_id: String,
    pub overrides: Overrides,
    pub pinned: bool,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}
#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TagInput {
    pub id: Option<String>,
    pub name: String,
    pub description: String,
    pub theme_id: String,
    pub overrides: Overrides,
    pub pinned: bool,
}
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ThemePreset {
    pub id: String,
    pub name: String,
    pub base_theme_id: String,
    pub overrides: Overrides,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TagMembership {
    pub portrait_id: String,
    pub tag_id: String,
    pub sort_order: i64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TagSnapshot {
    pub folders: Vec<crate::collection_folders::Folder>,
    pub tags: Vec<Tag>,
    pub memberships: Vec<TagMembership>,
    pub presets: Vec<ThemePreset>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background_root: Option<String>,
}
#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum MembershipMode {
    Add,
    Remove,
    Replace,
}

pub fn validate_overrides(values: &Overrides) -> DbResult<()> {
    if values.len() > 60 {
        return Err("Too many theme options.".into());
    }
    for (key, value) in values {
        let range = match key.as_str() {
            "headingSize" => Some((24.0, 120.0)),
            "fontSize" | "nameSize" => Some((11.0, 24.0)),
            "letterSpacing" => Some((-2.0, 12.0)),
            "borderWidth" => Some((0.0, 6.0)),
            "radius" => Some((0.0, 32.0)),
            "cardSize" => Some((72.0, 240.0)),
            "columns" => Some((0.0, 16.0)),
            "gap" => Some((8.0, 48.0)),
            "padding" => Some((0.0, 24.0)),
            "margins" => Some((12.0, 64.0)),
            "hoverScale" => Some((1.0, 1.04)),
            "transition" => Some((0.0, 400.0)),
            "shadow" | "textureOpacity" | "overlayStrength" | "imageOpacity" | "motifOpacity"
            | "glow" | "backgroundX" | "backgroundY" | "backgroundDim" => Some((0.0, 100.0)),
            "backgroundZoom" => Some((100.0, 300.0)),
            _ => None,
        };
        let valid = if let Some((lo, hi)) = range {
            value.as_f64().is_some_and(|n| {
                n.is_finite() && (lo..=hi).contains(&n) && (key != "columns" || n.fract() == 0.0)
            })
        } else {
            let text = value.as_str().unwrap_or("");
            match key.as_str() {
                "background" | "surface" | "card" | "text" | "muted" | "accent"
                | "secondaryAccent" | "border" | "icon" | "selected" | "hover" | "gradient"
                | "overlay" => {
                    text.len() == 7
                        && text.starts_with('#')
                        && text[1..].bytes().all(|b| b.is_ascii_hexdigit())
                }
                "headingFont" | "bodyFont" | "nameFont" => [
                    "tenez", "playfair", "bodoni", "georgia", "inter", "segoe", "woodford", "mono",
                ]
                .contains(&text),
                "header" => {
                    ["centered", "architectural", "editorial", "compact", "quiet"].contains(&text)
                }
                "frame" => [
                    "silver",
                    "cathedral",
                    "gallery",
                    "light",
                    "editorial",
                    "soft",
                    "structured",
                    "technical",
                    "organic",
                    "bare",
                ]
                .contains(&text),
                "texture" => ["none", "grain", "grid", "linen"].contains(&text),
                "motif" => [
                    "none",
                    "moon",
                    "arches",
                    "halo",
                    "botanical",
                    "floral",
                    "geometry",
                ]
                .contains(&text),
                "ornament" => ["off", "low", "medium", "high"].contains(&text),
                "density" => ["compact", "standard", "spacious"].contains(&text),
                "aspect" => ["portrait", "square", "tall"].contains(&text),
                "divider" => ["none", "solid", "double", "dashed"].contains(&text),
                "easing" => ["ease", "ease-in-out", "linear"].contains(&text),
                "showSource" | "showId" | "gradientEnabled" => value.is_boolean(),
                "backgroundImage" => text.is_empty() || valid_background_name(text),
                _ => false,
            }
        };
        if !valid {
            return Err(format!("Invalid theme option: {key}."));
        }
    }
    Ok(())
}
pub(crate) fn valid_background_name(value: &str) -> bool {
    let path = std::path::Path::new(value);
    if path.file_name().and_then(|v| v.to_str()) != Some(value) {
        return false;
    }
    let extension = path.extension().and_then(|v| v.to_str());
    matches!(extension, Some("jpg" | "png"))
        && path
            .file_stem()
            .and_then(|v| v.to_str())
            .is_some_and(|v| uuid::Uuid::parse_str(v).is_ok())
}
fn validate_background_reference(root: &std::path::Path, values: &Overrides) -> DbResult<()> {
    if let Some(name) = values.get("backgroundImage").and_then(Value::as_str) {
        if !name.is_empty() {
            let path = root.join("thumbnails").join(name);
            if crate::thumbnails::safe_owned_path(root, &path.to_string_lossy()).is_none() {
                return Err("That Room background is unavailable. Choose it again.".into());
            }
        }
    }
    Ok(())
}
fn existing(conn: &Connection, table: &str, id: &str) -> DbResult<()> {
    let sql = match table {
        "tags" => "SELECT 1 FROM tags WHERE id=?1",
        _ => "SELECT 1 FROM portraits WHERE id=?1",
    };
    if conn
        .query_row(sql, [id], |r| r.get::<_, i64>(0))
        .optional()
        .map_err(db_error)?
        .is_none()
    {
        return Err("A selected person or tag no longer exists. Refresh and try again.".into());
    }
    Ok(())
}
pub fn change_memberships(
    conn: &Connection,
    portraits: &[String],
    tags: &[String],
    mode: MembershipMode,
) -> DbResult<()> {
    if portraits.len() > 10000 || tags.len() > 1000 {
        return Err("Select at most 10,000 people and 1,000 tags at once.".into());
    }
    for id in portraits {
        existing(conn, "portraits", id)?;
    }
    for id in tags {
        existing(conn, "tags", id)?;
    }
    for portrait in portraits {
        if matches!(mode, MembershipMode::Replace) {
            let old = {
                let mut stmt = conn
                    .prepare("SELECT tag_id FROM portrait_tags WHERE portrait_id=?1")
                    .map_err(db_error)?;
                let rows = stmt
                    .query_map([portrait], |r| r.get::<_, String>(0))
                    .map_err(db_error)?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(db_error)?;
                rows
            };
            for tag in old.iter().filter(|id| !tags.contains(id)) {
                conn.execute(
                    "DELETE FROM portrait_tags WHERE portrait_id=?1 AND tag_id=?2",
                    params![portrait, tag],
                )
                .map_err(db_error)?;
            }
        }
        for tag in tags {
            if matches!(mode, MembershipMode::Remove) {
                conn.execute(
                    "DELETE FROM portrait_tags WHERE portrait_id=?1 AND tag_id=?2",
                    params![portrait, tag],
                )
                .map_err(db_error)?;
            } else {
                conn.execute("INSERT OR IGNORE INTO portrait_tags(portrait_id,tag_id,sort_order) SELECT ?1,?2,COALESCE(MAX(sort_order)+1,0) FROM portrait_tags WHERE tag_id=?2",params![portrait,tag]).map_err(db_error)?;
            }
        }
    }
    Ok(())
}
impl Repository {
    pub fn tags_snapshot(&self) -> DbResult<TagSnapshot> {
        let mut stmt=self.conn.prepare("SELECT id,name,slug,description,theme_id,overrides_json,pinned,sort_order,created_at,updated_at,folder_id FROM tags LEFT JOIN collection_folder_members ON tag_id=id ORDER BY sort_order,id").map_err(db_error)?;
        let raw = stmt
            .query_map([], |r| {
                Ok((
                    Tag {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        slug: r.get(2)?,
                        folder_id: r.get(10)?,
                        description: r.get(3)?,
                        theme_id: r.get(4)?,
                        overrides: BTreeMap::new(),
                        pinned: r.get(6)?,
                        sort_order: r.get(7)?,
                        created_at: r.get(8)?,
                        updated_at: r.get(9)?,
                    },
                    r.get::<_, String>(5)?,
                ))
            })
            .map_err(db_error)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_error)?;
        let tags = raw
            .into_iter()
            .map(|(mut t, json)| {
                t.overrides = serde_json::from_str(&json).map_err(|_| {
                    "A tag theme is invalid. Restore a catalogue backup.".to_string()
                })?;
                Ok(t)
            })
            .collect::<DbResult<Vec<_>>>()?;
        let mut stmt=self.conn.prepare("SELECT portrait_id,tag_id,sort_order FROM portrait_tags ORDER BY tag_id,sort_order,portrait_id").map_err(db_error)?;
        let memberships = stmt
            .query_map([], |r| {
                Ok(TagMembership {
                    portrait_id: r.get(0)?,
                    tag_id: r.get(1)?,
                    sort_order: r.get(2)?,
                })
            })
            .map_err(db_error)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_error)?;
        let mut stmt=self.conn.prepare("SELECT id,name,base_theme_id,overrides_json FROM tag_theme_presets ORDER BY created_at,id").map_err(db_error)?;
        let raw = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            })
            .map_err(db_error)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_error)?;
        let presets = raw
            .into_iter()
            .map(|(id, name, base_theme_id, json)| {
                Ok(ThemePreset {
                    id,
                    name,
                    base_theme_id,
                    overrides: serde_json::from_str(&json)
                        .map_err(|_| "A saved theme is invalid.".to_string())?,
                })
            })
            .collect::<DbResult<Vec<_>>>()?;
        Ok(TagSnapshot {
            folders: crate::collection_folders::list(&self.conn)?,
            tags,
            memberships,
            presets,
            background_root: None,
        })
    }
    pub fn save_tag(&mut self, input: TagInput) -> DbResult<String> {
        self.save_tag_with_folder(input, None)
    }
    pub fn save_tag_with_folder(
        &mut self,
        input: TagInput,
        folder: Option<&str>,
    ) -> DbResult<String> {
        let name = input.name.trim();
        if name.is_empty()
            || name.chars().count() > 80
            || name.chars().any(char::is_control)
            || input.description.chars().count() > 2000
        {
            return Err(
                "Use a tag name of 1–80 characters and a description up to 2,000 characters."
                    .into(),
            );
        }
        validate_overrides(&input.overrides)?;
        if !THEMES.contains(&input.theme_id.as_str())
            && self
                .conn
                .query_row(
                    "SELECT 1 FROM tag_theme_presets WHERE id=?1",
                    [&input.theme_id],
                    |r| r.get::<_, i64>(0),
                )
                .optional()
                .map_err(db_error)?
                .is_none()
        {
            return Err("Choose an available theme preset.".into());
        }
        let key = name.to_lowercase();
        let duplicate: Option<String> = self
            .conn
            .query_row("SELECT id FROM tags WHERE name_key=?1", [&key], |r| {
                r.get(0)
            })
            .optional()
            .map_err(db_error)?;
        if duplicate.is_some() && duplicate != input.id {
            return Err(
                "A tag with this name already exists. Open it or choose another name.".into(),
            );
        }
        let json = serde_json::to_string(&input.overrides)
            .map_err(|_| "Unable to save theme.".to_string())?;
        let tx = self.conn.transaction().map_err(db_error)?;
        let saved = if let Some(id) = input.id {
            existing(&tx, "tags", &id)?;
            tx.execute("UPDATE tags SET name=?2,name_key=?3,description=?4,theme_id=?5,overrides_json=?6,pinned=?7,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?1",params![id,name,key,input.description,input.theme_id,json,input.pinned]).map_err(db_error)?;
            id
        } else {
            let id = uuid::Uuid::new_v4().to_string();
            let slug = format!(
                "{}-{}",
                name.to_lowercase()
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join("-"),
                &id[..8]
            );
            tx.execute("INSERT INTO tags SELECT ?1,?2,?3,?4,?5,?6,?7,?8,COALESCE(MAX(sort_order)+1,0),strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM tags",params![id,name,key,slug,input.description,input.theme_id,json,input.pinned]).map_err(db_error)?;
            id
        };
        if let Some(folder) = folder {
            crate::collection_folders::assign(&tx, &saved, folder)?;
        }
        tx.commit().map_err(db_error)?;
        Ok(saved)
    }
    pub fn assign_tags(
        &mut self,
        portraits: Vec<String>,
        tags: Vec<String>,
        mode: MembershipMode,
    ) -> DbResult<()> {
        let tx = self.conn.transaction().map_err(db_error)?;
        change_memberships(&tx, &portraits, &tags, mode)?;
        tx.commit().map_err(db_error)
    }
    pub fn delete_tag(&mut self, id: &str) -> DbResult<()> {
        existing(&self.conn, "tags", id)?;
        self.conn
            .execute("DELETE FROM tags WHERE id=?1", [id])
            .map_err(db_error)?;
        Ok(())
    }
    pub fn merge_tags(&mut self, source: &str, target: &str) -> DbResult<()> {
        if source == target {
            return Err("Choose two different tags.".into());
        }
        let tx = self.conn.transaction().map_err(db_error)?;
        existing(&tx, "tags", source)?;
        existing(&tx, "tags", target)?;
        tx.execute("INSERT OR IGNORE INTO portrait_tags SELECT portrait_id,?2,sort_order+(SELECT COALESCE(MAX(sort_order)+1,0) FROM portrait_tags WHERE tag_id=?2) FROM portrait_tags WHERE tag_id=?1",params![source,target]).map_err(db_error)?;
        // Theme Pages keep filtering by the merged tag instead of losing it.
        tx.execute(
            "INSERT OR IGNORE INTO theme_page_tags(page_id,tag_id,role,position)
             SELECT page_id,?2,role,position FROM theme_page_tags WHERE tag_id=?1",
            params![source, target],
        )
        .map_err(db_error)?;
        tx.execute("DELETE FROM tags WHERE id=?1", [source])
            .map_err(db_error)?;
        tx.commit().map_err(db_error)
    }
    pub fn order_tags(&mut self, ids: Vec<String>) -> DbResult<()> {
        let all = self.tags_snapshot()?.tags;
        let unique: HashSet<_> = ids.iter().collect();
        if ids.len() != all.len()
            || unique.len() != ids.len()
            || all.iter().any(|t| !unique.contains(&t.id))
        {
            return Err("The tag list changed. Refresh before reordering.".into());
        }
        let tx = self.conn.transaction().map_err(db_error)?;
        for (index, id) in ids.iter().enumerate() {
            tx.execute(
                "UPDATE tags SET sort_order=?2 WHERE id=?1",
                params![id, index as i64],
            )
            .map_err(db_error)?;
        }
        tx.commit().map_err(db_error)
    }
    pub fn move_tag_person(&mut self, tag: &str, portrait: &str, before: &str) -> DbResult<()> {
        let tx = self.conn.transaction().map_err(db_error)?;
        existing(&tx, "tags", tag)?;
        let mut ids = {
            let mut stmt = tx.prepare("SELECT portrait_id FROM portrait_tags WHERE tag_id=?1 ORDER BY sort_order,portrait_id").map_err(db_error)?;
            let rows = stmt
                .query_map([tag], |r| r.get::<_, String>(0))
                .map_err(db_error)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_error)?;
            rows
        };
        if !ids.iter().any(|id| id == portrait) || !ids.iter().any(|id| id == before) {
            return Err("Both people must belong to this tag before reordering.".into());
        }
        if portrait != before {
            ids.retain(|id| id != portrait);
            let index = ids
                .iter()
                .position(|id| id == before)
                .ok_or("The destination person is no longer in this tag.")?;
            ids.insert(index, portrait.into());
            for (index, id) in ids.iter().enumerate() {
                tx.execute(
                    "UPDATE portrait_tags SET sort_order=?3 WHERE tag_id=?1 AND portrait_id=?2",
                    params![tag, id, index as i64],
                )
                .map_err(db_error)?;
            }
        }
        tx.commit().map_err(db_error)
    }
    pub fn save_tag_preset(
        &mut self,
        name: String,
        base: String,
        overrides: Overrides,
    ) -> DbResult<String> {
        if name.trim().is_empty() || name.chars().count() > 80 || !THEMES.contains(&base.as_str()) {
            return Err("Use a preset name of 1–80 characters and a built-in base theme.".into());
        }
        validate_overrides(&overrides)?;
        let id = uuid::Uuid::new_v4().to_string();
        let json =
            serde_json::to_string(&overrides).map_err(|_| "Unable to save theme.".to_string())?;
        self.conn
            .execute(
                "INSERT INTO tag_theme_presets VALUES (?1,?2,?3,?4,datetime('now'))",
                params![id, name.trim(), base, json],
            )
            .map_err(db_error)?;
        Ok(id)
    }
}
#[tauri::command]
pub fn load_tags(state: tauri::State<AppState>) -> DbResult<TagSnapshot> {
    let mut snapshot = state.with_db(|db| db.tags_snapshot())?;
    snapshot.background_root = Some(state.root.join("thumbnails").to_string_lossy().into_owned());
    Ok(snapshot)
}
#[tauri::command]
pub fn save_tag(
    state: tauri::State<AppState>,
    input: TagInput,
    folder_id: Option<String>,
) -> DbResult<String> {
    validate_background_reference(&state.root, &input.overrides)?;
    state.with_db(|db| match folder_id {
        Some(id) => db.save_tag_with_folder(input, Some(&id)),
        None => db.save_tag(input),
    })
}
#[tauri::command]
pub fn assign_tags(
    state: tauri::State<AppState>,
    portrait_ids: Vec<String>,
    tag_ids: Vec<String>,
    mode: MembershipMode,
) -> DbResult<()> {
    state.with_db_label("Change portrait tags", |db| {
        db.assign_tags(portrait_ids, tag_ids, mode)
    })
}
#[tauri::command]
pub fn delete_tag(state: tauri::State<AppState>, id: String) -> DbResult<()> {
    state.with_db(|db| db.delete_tag(&id))
}
#[tauri::command]
pub fn merge_tags(state: tauri::State<AppState>, source: String, target: String) -> DbResult<()> {
    state.with_db(|db| db.merge_tags(&source, &target))
}
#[tauri::command]
pub fn order_tags(state: tauri::State<AppState>, ids: Vec<String>) -> DbResult<()> {
    state.with_db(|db| db.order_tags(ids))
}
#[tauri::command]
pub fn move_tag_person(
    state: tauri::State<AppState>,
    tag: String,
    portrait: String,
    before: String,
) -> DbResult<()> {
    state.with_db(|db| db.move_tag_person(&tag, &portrait, &before))
}
#[tauri::command]
pub fn save_tag_preset(
    state: tauri::State<AppState>,
    name: String,
    base: String,
    overrides: Overrides,
) -> DbResult<String> {
    validate_background_reference(&state.root, &overrides)?;
    state.with_db(|db| db.save_tag_preset(name, base, overrides))
}

#[tauri::command]
pub async fn import_room_background(app: tauri::AppHandle, path: String) -> DbResult<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        let state = app.state::<AppState>();
        let imported =
            crate::thumbnails::import_background(&state.root, std::path::Path::new(&path))?;
        imported
            .file_name()
            .and_then(|name| name.to_str())
            .map(str::to_owned)
            .ok_or_else(|| "Unable to use the Room background image.".to_string())
    })
    .await
    .map_err(|_| "The background import was interrupted. Please retry.".to_string())?
}

#[cfg(test)]
#[path = "tags_tests.rs"]
mod tests;
