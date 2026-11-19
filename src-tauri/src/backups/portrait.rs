//! A reviewed archive is extracted once. Only selected fields cross into the live transaction.
use super::{backup_dir, create_safety_backup, extract};
use crate::{
    commands::AppState,
    repository::{db_error, DbResult},
};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tauri::Manager;
use tempfile::{TempDir, TempPath};

struct Stage {
    token: String,
    dir: TempDir,
}
#[derive(Default)]
pub(crate) struct Previews(Mutex<Vec<Arc<Stage>>>);
impl Previews {
    fn get(&self, token: &str) -> DbResult<Arc<Stage>> {
        self.0
            .lock()
            .map_err(|_| "Backup preview is busy.")?
            .iter()
            .find(|s| s.token == token)
            .cloned()
            .ok_or_else(|| "Reopen the backup preview.".into())
    }
}
#[derive(Serialize)]
pub(crate) struct Picker {
    token: String,
    portraits: Vec<(String, String)>,
}
#[tauri::command]
pub(crate) async fn open_portrait_backup(app: tauri::AppHandle, path: String) -> DbResult<Picker> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let dir = tempfile::Builder::new()
            .prefix(".portrait-preview-")
            .tempdir_in(backup_dir(&state.root)?)
            .map_err(|e| e.to_string())?;
        extract(Path::new(&path), dir.path())?;
        let db = Connection::open(dir.path().join("catalogue.sqlite3")).map_err(db_error)?;
        let portraits = db
            .prepare(
                "SELECT id,display_name FROM portraits ORDER BY display_name COLLATE NOCASE,id",
            )
            .map_err(db_error)?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(db_error)?
            .collect::<Result<_, _>>()
            .map_err(db_error)?;
        let token = uuid::Uuid::new_v4().to_string();
        let previews = app.state::<Previews>();
        let mut sessions = previews.0.lock().map_err(|_| "Backup preview is busy.")?;
        if sessions.len() == 4 {
            sessions.remove(0);
        }
        sessions.push(Arc::new(Stage {
            token: token.clone(),
            dir,
        }));
        Ok(Picker { token, portraits })
    })
    .await
    .map_err(|_| "Opening the portrait backup was interrupted.")?
}
#[tauri::command]
pub(crate) fn close_portrait_backup(
    previews: tauri::State<Previews>,
    token: String,
) -> DbResult<()> {
    let mut active = previews.0.lock().map_err(|_| "Backup preview is busy.")?;
    active.retain(|s| s.token != token);
    Ok(())
}

#[derive(Serialize)]
struct Photo {
    id: String,
    label: String,
    source: String,
    thumb: String,
    transform: String,
    position: i64,
}
#[derive(Serialize)]
struct Details {
    name: String,
    section: String,
    notes: String,
    cover: Option<String>,
    crop: Option<(String, String)>,
    photos: Vec<Photo>,
}
fn details(db: &Connection, id: &str) -> DbResult<Option<Details>> {
    let Some(mut v) = db
        .query_row(
            "SELECT display_name,section_id,notes,thumbnail_path FROM portraits WHERE id=?1",
            [id],
            |r| {
                Ok(Details {
                    name: r.get(0)?,
                    section: r.get(1)?,
                    notes: r.get(2)?,
                    cover: r.get(3)?,
                    crop: None,
                    photos: vec![],
                })
            },
        )
        .optional()
        .map_err(db_error)?
    else {
        return Ok(None);
    };
    v.crop = db
        .query_row(
            "SELECT source_path,transform_json FROM portrait_crops WHERE portrait_id=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(db_error)?;
    v.photos=db.prepare("SELECT id,label,source_path,thumbnail_path,transform_json,position FROM portrait_photos WHERE portrait_id=?1 ORDER BY position,id").map_err(db_error)?.query_map([id],|r|Ok(Photo{id:r.get(0)?,label:r.get(1)?,source:r.get(2)?,thumb:r.get(3)?,transform:r.get(4)?,position:r.get(5)?})).map_err(db_error)?.collect::<Result<_,_>>().map_err(db_error)?;
    Ok(Some(v))
}
fn media_path(dir: &Path, value: &str, archived: bool) -> Option<PathBuf> {
    let path = Path::new(value);
    let parent = if archived {
        Path::new("thumbnails")
    } else {
        dir
    };
    if path.parent() != Some(parent) {
        return None;
    }
    let name = path.file_name()?.to_str()?;
    if !crate::thumbnails::is_owned_media_name(Path::new(name)) {
        return None;
    }
    let path = dir.join(name);
    crate::restore_recovery::kind(&path, false)
        .ok()
        .flatten()
        .map(|_| path)
}
fn thumbnail(path: Option<PathBuf>) -> Option<String> {
    let img = crate::crops::read(&path?, 16 * 1024 * 1024)
        .ok()?
        .thumbnail(144, 144)
        .to_rgb8();
    let mut bytes = vec![];
    image::codecs::jpeg::JpegEncoder::new(&mut bytes)
        .encode_image(&img)
        .ok()?;
    Some(format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes)))
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct View {
    name: String,
    notes: String,
    cover: Option<String>,
    cover_image: Option<String>,
    album: Vec<String>,
    cover_available: bool,
    album_available: bool,
}
fn view(d: &Details, dir: &Path, archive: bool) -> View {
    let file = |s: &str| media_path(dir, s, archive);
    View {
        name: d.name.clone(),
        notes: d.notes.clone(),
        cover: d.cover.as_ref().map(|s| {
            Path::new(s)
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned()
        }),
        cover_image: thumbnail(d.cover.as_ref().and_then(|s| file(s))),
        album: d.photos.iter().map(|p| p.label.clone()).collect(),
        cover_available: d.cover.iter().all(|s| file(s).is_some())
            && d.crop.iter().all(|c| file(&c.0).is_some()),
        album_available: d
            .photos
            .iter()
            .all(|p| file(&p.thumb).is_some() && file(&p.source).is_some()),
    }
}
fn version(live: &Option<Details>) -> DbResult<String> {
    Ok(format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(live).map_err(|e| e.to_string())?)
    ))
}
#[derive(Serialize)]
pub(crate) struct Comparison {
    current: Option<View>,
    backup: View,
    revision: String,
}
fn archived(stage: &Stage, id: &str) -> DbResult<Details> {
    let db = Connection::open(stage.dir.path().join("catalogue.sqlite3")).map_err(db_error)?;
    details(&db, id)?.ok_or_else(|| "Choose a portrait in the backup.".into())
}
#[tauri::command]
pub(crate) async fn inspect_backup_portrait(
    app: tauri::AppHandle,
    token: String,
    id: String,
) -> DbResult<Comparison> {
    tauri::async_runtime::spawn_blocking(move || {
        let stage = app.state::<Previews>().get(&token)?;
        let source = archived(&stage, &id)?;
        let state = app.state::<AppState>();
        let live = state.with_db(|r| details(&r.conn, &id))?;
        Ok(Comparison {
            revision: version(&live)?,
            current: live
                .as_ref()
                .map(|v| view(v, &state.root.join("thumbnails"), false)),
            backup: view(&source, &stage.dir.path().join("media"), true),
        })
    })
    .await
    .map_err(|_| "The comparison was interrupted.")?
}
#[derive(Deserialize)]
pub(crate) struct Parts {
    cover: bool,
    album: bool,
    notes: bool,
}
fn apply(state: &AppState, stage: &Stage, id: &str, revision: &str, parts: Parts) -> DbResult<()> {
    if !(parts.cover || parts.album || parts.notes) {
        return Err("Select a part to restore.".into());
    }
    let source = archived(stage, id)?;
    let _barrier = crate::library_lock::exclusive()?;
    state.with_db_label("Restore portrait from backup", |repo| {
        apply_reviewed(repo, &state.root, stage, id, revision, parts, source)
    })
}

fn apply_reviewed(
    repo: &mut crate::repository::Repository,
    root: &Path,
    stage: &Stage,
    id: &str,
    revision: &str,
    parts: Parts,
    source: Details,
) -> DbResult<()> {
    let live = details(&repo.conn, id)?;
    if version(&live)? != revision {
        return Err(
            "This portrait changed after the preview. Compare it again before restoring.".into(),
        );
    }
    if live.is_none()
        && repo
            .conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM portrait_trash WHERE id=?1)",
                [id],
                |r| r.get::<_, bool>(0),
            )
            .map_err(db_error)?
    {
        return Err(
            "Restore this portrait from Recently Deleted first, then compare it again.".into(),
        );
    }
    create_safety_backup(repo, root)?;
    let dir = root.join("thumbnails");
    crate::restore_recovery::kind(&dir, true)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut paths = HashMap::new();
    let mut files: Vec<TempPath> = vec![];
    let mut copy = |v: &str| -> DbResult<String> {
        if let Some(path) = paths.get(v) {
            return Ok(String::clone(path));
        }
        let src = media_path(&stage.dir.path().join("media"), v, true)
            .ok_or("The backup is missing a selected photo.")?;
        let name = src
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or("Invalid managed photo name.")?;
        let original = dir.join(name);
        let target = if crate::restore_recovery::kind(&original, false)?.is_some() {
            if super::sha256_path(&original)? == super::sha256_path(&src)? {
                let path = original.to_string_lossy().into_owned();
                paths.insert(v.to_owned(), path.clone());
                return Ok(path);
            }
            format!(
                "{}.{}",
                uuid::Uuid::new_v4(),
                src.extension()
                    .and_then(|s| s.to_str())
                    .ok_or("Invalid photo extension.")?
            )
        } else {
            name.to_owned()
        };
        let mut out = tempfile::Builder::new()
            .prefix(&target)
            .rand_bytes(0)
            .tempfile_in(&dir)
            .map_err(|e| e.to_string())?;
        std::io::copy(
            &mut fs::File::open(src).map_err(|e| e.to_string())?,
            &mut out,
        )
        .map_err(|e| e.to_string())?;
        out.as_file().sync_all().map_err(|e| e.to_string())?;
        let path = out.path().to_string_lossy().into_owned();
        files.push(out.into_temp_path());
        paths.insert(v.to_owned(), path.clone());
        Ok(path)
    };
    let tx = repo.conn.transaction().map_err(db_error)?;
    if live.is_none() {
        let added=tx.execute("INSERT INTO portraits(id,section_id,display_name,sort_order,created_at,updated_at) SELECT ?1,s.id,?2,COALESCE((SELECT MAX(sort_order)+1 FROM portraits WHERE section_id=s.id),0),datetime('now'),datetime('now') FROM sections s JOIN catalogue_sections ON section_id=s.id ORDER BY (s.id=?3) DESC,(page_id=?4) DESC,(page_id='main') DESC,s.position,s.id LIMIT 1",params![id,source.name,source.section,crate::catalogue_pages::section_page(&source.section)]).map_err(db_error)?;
        if added != 1 {
            return Err("Create a colour column before restoring a portrait.".into());
        }
    }
    if parts.notes {
        tx.execute(
            "UPDATE portraits SET notes=?2 WHERE id=?1",
            params![id, source.notes],
        )
        .map_err(db_error)?;
    }
    if parts.cover {
        let cover = source.cover.as_deref().map(&mut copy).transpose()?;
        tx.execute(
            "UPDATE portraits SET thumbnail_path=?2 WHERE id=?1",
            params![id, cover],
        )
        .map_err(db_error)?;
        tx.execute("DELETE FROM portrait_crops WHERE portrait_id=?1", [id])
            .map_err(db_error)?;
        if let Some((src, transform)) = &source.crop {
            tx.execute(
                "INSERT INTO portrait_crops VALUES(?1,?2,?3)",
                params![id, copy(src)?, transform],
            )
            .map_err(db_error)?;
        }
    }
    if parts.album {
        tx.execute("DELETE FROM portrait_photos WHERE portrait_id=?1", [id])
            .map_err(db_error)?;
        for photo in &source.photos {
            let occupied: bool = tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM portrait_photos WHERE id=?1)",
                    [&photo.id],
                    |r| r.get(0),
                )
                .map_err(db_error)?;
            let photo_id = if occupied {
                uuid::Uuid::new_v4().to_string()
            } else {
                photo.id.clone()
            };
            tx.execute("INSERT INTO portrait_photos(id,portrait_id,label,source_path,thumbnail_path,transform_json,position) VALUES(?1,?2,?3,?4,?5,?6,?7)",params![photo_id,id,photo.label,copy(&photo.source)?,copy(&photo.thumb)?,photo.transform,photo.position]).map_err(db_error)?;
        }
    }
    tx.execute(
        "UPDATE portraits SET updated_at=datetime('now') WHERE id=?1",
        [id],
    )
    .map_err(db_error)?;
    // Remove new files on rollback. Publish them before committing their references.
    let mut published = vec![];
    for file in files {
        match file.keep() {
            Ok(path) => published.push(path),
            Err(error) => {
                for path in published {
                    let _ = fs::remove_file(path);
                }
                return Err(error.to_string());
            }
        }
    }
    if let Err(e) = tx.commit() {
        for path in published {
            let _ = fs::remove_file(path);
        }
        return Err(db_error(e));
    }
    Ok(())
}
#[tauri::command]
pub(crate) async fn restore_backup_portrait(
    app: tauri::AppHandle,
    token: String,
    id: String,
    revision: String,
    parts: Parts,
) -> DbResult<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let stage = app.state::<Previews>().get(&token)?;
        apply(&app.state::<AppState>(), &stage, &id, &revision, parts)
    })
    .await
    .map_err(|_| "The portrait restore was interrupted.")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repository::Repository;

    #[test]
    fn selective_restore_preserves_later_edits_and_rolls_back_missing_album() {
        let profile = tempfile::tempdir().unwrap();
        let root = profile.path();
        let library = Repository::open(&root.join("catalogue.sqlite3")).unwrap();
        library.conn.execute_batch("INSERT INTO portraits(id,section_id,display_name,notes,sort_order,created_at,updated_at) VALUES('a','blush','Edited name','new notes',0,'x','x'),('b','cream','Other','independent edit',0,'x','x');").unwrap();
        let state = AppState {
            db: Mutex::new(Ok(library)),
            root: root.into(),
            crops: Default::default(),
        };
        let stage = Stage {
            token: "test".into(),
            dir: tempfile::tempdir().unwrap(),
        };
        fs::create_dir(stage.dir.path().join("media")).unwrap();
        let source = Repository::open(&stage.dir.path().join("catalogue.sqlite3")).unwrap();
        let name = format!("{}.jpg", uuid::Uuid::new_v4());
        fs::write(stage.dir.path().join("media").join(&name), b"cover").unwrap();
        source.conn.execute("INSERT INTO portraits(id,section_id,display_name,thumbnail_path,notes,sort_order,created_at,updated_at) VALUES('a','powder','Old name',?1,'saved notes',0,'x','x')",[format!("thumbnails/{name}")]).unwrap();
        source.conn.execute("INSERT INTO portrait_photos VALUES('p','a','Unavailable','thumbnails/missing.jpg','thumbnails/missing.jpg','{}',0)",[]).unwrap();
        drop(source);
        let revision = || state.with_db(|r| version(&details(&r.conn, "a")?)).unwrap();
        let first = revision();
        apply(
            &state,
            &stage,
            "a",
            &first,
            Parts {
                cover: false,
                album: false,
                notes: true,
            },
        )
        .unwrap();
        assert!(apply(
            &state,
            &stage,
            "a",
            &first,
            Parts {
                cover: true,
                album: false,
                notes: false
            }
        )
        .unwrap_err()
        .contains("changed"));
        let reviewed = revision();
        assert!(apply(
            &state,
            &stage,
            "a",
            &reviewed,
            Parts {
                cover: true,
                album: true,
                notes: false
            }
        )
        .is_err());
        assert_eq!(revision(), reviewed);
        assert_eq!(fs::read_dir(root.join("thumbnails")).unwrap().count(), 0);
        apply(
            &state,
            &stage,
            "a",
            &reviewed,
            Parts {
                cover: true,
                album: false,
                notes: false,
            },
        )
        .unwrap();
        state
            .with_db(|r| {
                let a = details(&r.conn, "a")?.unwrap();
                assert_eq!(
                    (a.name.as_str(), a.section.as_str(), a.notes.as_str()),
                    ("Edited name", "blush", "saved notes")
                );
                let path =
                    crate::thumbnails::safe_owned_path(root, a.cover.as_ref().unwrap()).unwrap();
                assert_eq!(path.file_name().unwrap().to_str(), Some(name.as_str()));
                assert_eq!(fs::read(path).unwrap(), b"cover");
                assert_eq!(details(&r.conn, "b")?.unwrap().notes, "independent edit");
                Ok(())
            })
            .unwrap();
    }
}
