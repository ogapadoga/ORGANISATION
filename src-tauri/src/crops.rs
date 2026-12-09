//! Deliberate, local image imports. Drafts own only UUID files in thumbnail storage.
use crate::{
    commands::AppState,
    models::PortraitInput,
    repository::{db_error, DbResult},
};
use image::{DynamicImage, ImageDecoder, ImageFormat};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::{
    io::Cursor,
    path::{Path, PathBuf},
    sync::Arc,
};
use tauri::Manager;
use tauri_plugin_clipboard_manager::ClipboardExt;

const INVALID: &str = "Choose a valid JPG, PNG, WebP, HEIC, AVIF, JPEG XL or camera RAW photo, up to 32 MB (RAW 128 MB).";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transform {
    zoom: f64,
    x: f64,
    y: f64,
    rotation: i32,
    flip_x: bool,
    flip_y: bool,
    mode: String,
    frame: f64,
    #[serde(default)]
    hue: f64,
    #[serde(default = "neutral_colour")]
    saturation: f64,
    #[serde(default = "neutral_colour")]
    brightness: f64,
}
fn neutral_colour() -> f64 {
    100.0
}
impl Transform {
    fn validate(&self) -> DbResult<()> {
        if !self.zoom.is_finite()
            || !(1.0..=8.0).contains(&self.zoom)
            || !self.x.is_finite()
            || !self.y.is_finite()
            || self.x.abs() > 100.0
            || self.y.abs() > 100.0
            || ![0, 90, 180, 270].contains(&self.rotation)
            || !["fit", "fill"].contains(&self.mode.as_str())
            || !self.frame.is_finite()
            || !(0.35..=1.0).contains(&self.frame)
            || !self.hue.is_finite()
            || !(-180.0..=180.0).contains(&self.hue)
            || !self.saturation.is_finite()
            || !(0.0..=200.0).contains(&self.saturation)
            || !self.brightness.is_finite()
            || !(0.0..=200.0).contains(&self.brightness)
        {
            return Err("Invalid crop settings. Reset the crop and try again.".into());
        }
        Ok(())
    }
}
pub struct Draft {
    root: PathBuf,
    pub(crate) source: PathBuf,
    preview: PathBuf,
    width: u32,
    height: u32,
}
impl Drop for Draft {
    fn drop(&mut self) {
        for path in [&self.source, &self.preview] {
            crate::thumbnails::cleanup(&self.root, &path.to_string_lossy());
        }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    token: String,
    source: String,
    preview: String,
    width: u32,
    height: u32,
    transform: Option<Transform>,
    /// Where the main face is, so a new crop can start around it.
    face: Option<crate::faces::FaceBox>,
}
pub(crate) fn decode(bytes: &[u8]) -> DbResult<DynamicImage> {
    if bytes.len() > 256 * 1024 * 1024 {
        return Err(INVALID.into());
    }
    let mut reader = image::ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| INVALID.to_string())?;
    if !matches!(
        reader.format(),
        Some(ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP)
    ) {
        // HEIC, AVIF, JPEG XL and camera RAW come from the codecs Windows provides.
        return crate::photo_formats::decode(bytes).map_err(|_| INVALID.into());
    }
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| INVALID.to_string())?;
    let orientation = decoder.orientation().map_err(|_| INVALID.to_string())?;
    let mut image = DynamicImage::from_decoder(decoder).map_err(|_| INVALID.to_string())?;
    image.apply_orientation(orientation);
    Ok(image)
}
pub(crate) fn read(path: &Path, max_bytes: u64) -> DbResult<DynamicImage> {
    let file = std::fs::File::open(path).map_err(|e| format!("Unable to read this image: {e}"))?;
    use std::io::Read;
    let mut bytes = Vec::new();
    file.take(max_bytes + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("Unable to read image: {e}"))?;
    if bytes.len() as u64 > max_bytes {
        return Err(INVALID.into());
    }
    decode(&bytes)
}
pub(crate) fn write(root: &Path, image: &DynamicImage) -> DbResult<PathBuf> {
    let path = root
        .join("thumbnails")
        .join(format!("{}.png", uuid::Uuid::new_v4()));
    let file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| format!("Unable to save image: {e}"))?;
    let mut writer = std::io::BufWriter::new(file);
    let result = image
        .write_to(&mut writer, ImageFormat::Png)
        .map_err(|e| format!("Unable to encode image: {e}"));
    use std::io::Write;
    let result = result.and_then(|()| {
        writer
            .flush()
            .map_err(|e| format!("Unable to finish saving image: {e}"))
    });
    if result.is_err() {
        drop(writer);
        crate::thumbnails::cleanup(root, &path.to_string_lossy());
    }
    result.map(|()| path)
}
pub fn old_source(db: &crate::repository::Repository, id: &str) -> DbResult<Option<String>> {
    db.conn
        .query_row(
            "SELECT source_path FROM portrait_crops WHERE portrait_id=?1",
            [id],
            |r| r.get(0),
        )
        .optional()
        .map_err(db_error)
}

#[tauri::command]
pub async fn crop_import(
    app: tauri::AppHandle,
    kind: String,
    path: Option<String>,
    bytes: Option<Vec<u8>>,
    portrait_id: Option<String>,
    photo_id: Option<String>,
    token: Option<String>,
) -> DbResult<Option<Imported>> {
    crate::compute::spawn_foreground(move || {
        let state=app.state::<AppState>();
        let mut transform=None;
        let image=match kind.as_str() {
            "clipboard" => {
                // arboard's Windows implementation handles registered PNG and DIB formats.
                let image=app.clipboard().read_image().map_err(|e|format!("No usable clipboard image. Copy a screenshot or picture and try again. Clipboard: {e}"))?;
                if image.width()>8192 || image.height()>8192 {return Err(INVALID.into());}
                let rgba=image::RgbaImage::from_raw(image.width(),image.height(),image.rgba().to_vec()).ok_or(INVALID)?;
                DynamicImage::ImageRgba8(rgba)
            },
            "file" => {let path=Path::new(path.as_deref().ok_or("Choose an image first.")?);read(path,crate::photo_formats::max_bytes(path))?},
            "bytes" => {
                let bytes=bytes.ok_or("No image data was supplied.")?;
                if bytes.len()>32*1024*1024 {return Err(INVALID.into());}
                decode(&bytes)?
            },
            "existing" => {
                let source=if let Some(token)=token {
                    let drafts=state.crops.lock().map_err(|_|"The image editor is busy.")?;
                    Some(drafts.get(&token).ok_or("This draft has expired. Choose the image again.")?.source.to_string_lossy().to_string())
                } else if let Some(photo)=photo_id {
                    state.with_db(|db| { let (source,json):(String,String)=db.conn.query_row("SELECT source_path,transform_json FROM portrait_photos WHERE id=?1",[photo],|r|Ok((r.get(0)?,r.get(1)?))).map_err(db_error)?;transform=Some(serde_json::from_str(&json).map_err(|_|"Invalid photo crop.")?);Ok(Some(source)) })?
                } else if let Some(id)=portrait_id {
                    state.with_db(|db| {
                        let saved:Option<(String,String)>=db.conn.query_row("SELECT source_path,transform_json FROM portrait_crops WHERE portrait_id=?1",[&id],|r|Ok((r.get(0)?,r.get(1)?))).optional().map_err(db_error)?;
                        if let Some((source,json))=saved {
                            transform=Some(serde_json::from_str(&json).map_err(|_|"Saved crop settings could not be read.")?);
                            Ok(Some(source))
                        }else {db.conn.query_row("SELECT thumbnail_path FROM portraits WHERE id=?1",[id],|r|r.get::<_,Option<String>>(0)).map_err(db_error)}
                    })?
                }else {None};
                let Some(source)=source else {return Ok(None)};
                let safe=crate::thumbnails::safe_owned_path(&state.root,&source).ok_or("The saved image is unavailable. Paste or choose a replacement.")?;
                read(&safe,256*1024*1024)?
            },
            _=>return Err("Unsupported image import.".into()),
        };
        let source=write(&state.root,&image)?;
        let working = if image.width()>1600 || image.height()>1600 {
            crate::resize::fit(&image,1600,1600,crate::resize::Filter::Sharp)
        } else {image.clone()};
        let preview=match write(&state.root,&working) {
            Ok(path)=>path,
            Err(e)=>{crate::thumbnails::cleanup(&state.root,&source.to_string_lossy());return Err(e);}
        };
        let draft=Arc::new(Draft{root:state.root.clone(), source,preview,width:image.width(),height:image.height()});
        let token=uuid::Uuid::new_v4().to_string();
        // Saved crops keep their framing; only new ones start around the face.
        let face=if transform.is_none() {crate::faces::focus(&working)} else {None};
        let result=Imported{token:token.clone(),source:draft.source.to_string_lossy().into_owned(),preview:draft.preview.to_string_lossy().into_owned(),width:draft.width,height:draft.height,transform,face};
        state.crops.lock().map_err(|_|"The image editor is busy.")?.insert(token,draft);
        Ok(Some(result))
    }).await.map_err(|_|"Image import was interrupted. Please retry.".to_string())?
}
#[tauri::command]
pub fn crop_release(state: tauri::State<AppState>, token: String) -> DbResult<()> {
    let _files = crate::library_lock::operation()?;
    state
        .crops
        .lock()
        .map_err(|_| "The image editor is busy.")?
        .remove(&token);
    Ok(())
}
#[derive(Deserialize)]
pub struct CropSave {
    pub token: String,
    pub transform: Transform,
    pub png: Vec<u8>,
}
/// Reuse a validated clipboard draft; callers cannot supply a filesystem path.
#[tauri::command]
pub async fn install_board_photo(app: tauri::AppHandle, id: String, token: String) -> DbResult<()> {
    crate::compute::spawn_foreground(move || {
        let state = app.state::<AppState>();
        let draft = state
            .crops
            .lock()
            .map_err(|_| "The image editor is busy.")?
            .get(&token)
            .cloned()
            .ok_or("This photo has expired. Paste it again.")?;
        let image = read(&draft.source, 256 * 1024 * 1024)?;
        let cover = write(
            &state.root,
            &crate::resize::fit(&image, 1600, 1000, crate::resize::Filter::Sharp),
        )?;
        let result = state.with_db(|db| db.replace_board_thumbnail(&id, &cover.to_string_lossy()));
        match result {
            Ok(old) => {
                if let Some(old) = old {
                    crate::thumbnails::cleanup(&state.root, &old);
                }
                Ok(())
            }
            Err(error) => {
                crate::thumbnails::cleanup(&state.root, &cover.to_string_lossy());
                Err(error)
            }
        }
    })
    .await
    .map_err(|_| "Saving the board photo was interrupted. Please retry.".to_string())?
}

#[tauri::command]
pub async fn crop_commit(
    app: tauri::AppHandle,
    id: Option<String>,
    input: Option<PortraitInput>,
    crop: CropSave,
    album: Option<bool>,
    photo_id: Option<String>,
) -> DbResult<String> {
    crate::compute::spawn_foreground(move || {
        crop.transform.validate()?;
        let state=app.state::<AppState>();
        let draft=state.crops.lock().map_err(|_|"The image editor is busy.")?.get(&crop.token).cloned().ok_or("This draft has expired. Reopen the editor.")?;
        let output=decode(&crop.png)?;
        let frame:serde_json::Value=serde_json::from_str(include_str!("../../src/config/portrait-frame.json")).map_err(|e|e.to_string())?;
        let scale=frame["outputScale"].as_u64().ok_or("Invalid portrait size")? as u32;
        if output.width()!=frame["width"].as_u64().ok_or("Invalid portrait size")? as u32*scale || output.height()!=frame["height"].as_u64().ok_or("Invalid portrait size")? as u32*scale {
            return Err("The thumbnail has an invalid size. Reopen the editor and try again.".into());
        }
        let thumbnail=write(&state.root,&output)?;
        let source=state.root.join("thumbnails").join(format!("{}.png",uuid::Uuid::new_v4()));
        if let Err(e)=std::fs::copy(&draft.source,&source) {crate::thumbnails::cleanup(&state.root,&thumbnail.to_string_lossy());crate::thumbnails::cleanup(&state.root,&source.to_string_lossy());return Err(format!("Unable to preserve the source image: {e}"));}
        let result=state.with_db(|db| {
            let existing=id.as_deref().or_else(||input.as_ref().and_then(|p|p.id.as_deref()));
            let old=if let Some(id)=existing {
                let thumbnail:Option<String>=db.conn.query_row("SELECT thumbnail_path FROM portraits WHERE id=?1",[id],|r|r.get(0)).map_err(|_|"This portrait no longer exists.")?;
                (thumbnail,old_source(db,id)?)
            }else {(None,None)};
            let json=serde_json::to_string(&crop.transform).map_err(|e|e.to_string())?;
            let result=if album==Some(true) {
                let portrait=id.ok_or("Choose a portrait.")?;
                let tx=db.conn.transaction().map_err(db_error)?;
                crate::power::preserve_cover(&tx,&portrait)?;
                let photo=photo_id.unwrap_or_else(||uuid::Uuid::new_v4().to_string());
                let was_cover:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM portrait_photos a JOIN portraits p ON p.id=a.portrait_id WHERE a.id=?1 AND a.portrait_id=?2 AND a.thumbnail_path=p.thumbnail_path)",params![photo,portrait],|r|r.get(0)).map_err(db_error)?;
                tx.execute("INSERT INTO portrait_photos(id,portrait_id,label,source_path,thumbnail_path,transform_json,position) VALUES(?1,?2,'Photo',?3,?4,?5,(SELECT COALESCE(MAX(position),0)+1 FROM portrait_photos WHERE portrait_id=?2)) ON CONFLICT(id) DO UPDATE SET source_path=excluded.source_path,thumbnail_path=excluded.thumbnail_path,transform_json=excluded.transform_json WHERE portrait_photos.portrait_id=excluded.portrait_id",params![photo,portrait,source.to_string_lossy(),thumbnail.to_string_lossy(),json]).map_err(db_error)?;
                if was_cover {tx.execute("UPDATE portraits SET thumbnail_path=?2,updated_at=datetime('now') WHERE id=?1",params![portrait,thumbnail.to_string_lossy()]).map_err(db_error)?;tx.execute("INSERT INTO portrait_crops VALUES(?1,?2,?3) ON CONFLICT(portrait_id) DO UPDATE SET source_path=excluded.source_path,transform_json=excluded.transform_json",params![portrait,source.to_string_lossy(),json]).map_err(db_error)?;}
                tx.commit().map_err(db_error)?;photo
            }else if let Some(input)=input {
                db.save_with_crop(input,Some(&thumbnail.to_string_lossy()),Some((&source.to_string_lossy(),&json)))?
            }else {
                let id=id.ok_or("No portrait was selected.")?;
                let tx=db.conn.transaction().map_err(db_error)?;
                let changed=tx.execute("UPDATE portraits SET thumbnail_path=?2,updated_at=datetime('now') WHERE id=?1",params![id,thumbnail.to_string_lossy()]).map_err(db_error)?;
                if changed!=1 {return Err("This portrait no longer exists.".into());}
                tx.execute("INSERT INTO portrait_crops VALUES (?1,?2,?3) ON CONFLICT(portrait_id) DO UPDATE SET source_path=excluded.source_path,transform_json=excluded.transform_json",params![id,source.to_string_lossy(),json]).map_err(db_error)?;
                tx.commit().map_err(db_error)?;
                id
            };
            Ok((result,old))
        });
        match result {
            Ok((id,(old_thumbnail,old_source)))=>{
                for path in [old_thumbnail,old_source].into_iter().flatten(){crate::thumbnails::cleanup(&state.root,&path);}
                // The caller releases the draft after success; failed saves remain retryable.
                Ok(id)
            },
            Err(e)=>{for path in [thumbnail,source]{crate::thumbnails::cleanup(&state.root,&path.to_string_lossy());}Err(e)}
        }
    }).await.map_err(|_|"Saving the crop was interrupted. Your draft is still open.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repository::Repository;
    #[test]
    fn migration_preserves_existing_rows_and_backs_up_v2() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("catalogue.sqlite3");
        let db = Repository::open(&path).unwrap();
        let before = serde_json::to_value(db.snapshot().unwrap()).unwrap();
        db.conn
            .execute_batch("DROP TABLE feedback_notes; DROP TABLE portrait_tags; DROP TABLE tags; DROP TABLE tag_theme_presets; DROP TABLE portrait_crops; PRAGMA user_version=2;")
            .unwrap();
        drop(db);
        let db = Repository::open(&path).unwrap();
        assert_eq!(
            serde_json::to_value(db.snapshot().unwrap()).unwrap(),
            before
        );
        let backup = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|p| p.unwrap().path())
            .find(|p| p.to_string_lossy().contains("backup-v2-crop"))
            .unwrap();
        let backup = rusqlite::Connection::open(backup).unwrap();
        assert_eq!(
            backup
                .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            2
        );
        assert_eq!(
            db.conn
                .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            crate::repository::SCHEMA_VERSION
        );
    }
    #[test]
    fn crop_parent_save_is_atomic_and_deletion_cascades() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&dir.path().join("db.sqlite3")).unwrap();
        let input = |section: &str| PortraitInput {
            tag_ids: None,
            id: None,
            section_id: section.into(),
            display_name: "Photo".into(),
            notes: "keep".into(),
            linked_folder_path: Some("D:\\User Files".into()),
        };
        assert!(db
            .save_with_crop(input("invalid"), Some("preview"), Some(("source", "{}")))
            .is_err());
        assert!(db.snapshot().unwrap().portraits.is_empty());
        assert_eq!(
            db.conn
                .query_row("SELECT count(*) FROM portrait_crops", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            0
        );
        let id = db
            .save_with_crop(input("blush"), Some("preview"), Some(("source", "{}")))
            .unwrap();
        assert_eq!(old_source(&db, &id).unwrap().as_deref(), Some("source"));
        db.delete(&id).unwrap();
        assert!(old_source(&db, &id).unwrap().is_none());
    }
    #[test]
    fn owned_png_drafts_are_cleaned_but_originals_are_not() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("thumbnails")).unwrap();
        let image = DynamicImage::new_rgba8(40, 60);
        let source = write(dir.path(), &image).unwrap();
        let preview = write(dir.path(), &image).unwrap();
        let original = dir.path().join("user.png");
        image.save(&original).unwrap();
        let original_bytes = std::fs::read(&original).unwrap();
        let draft = Draft {
            root: dir.path().to_path_buf(),
            source: source.clone(),
            preview: preview.clone(),
            width: 40,
            height: 60,
        };
        assert_eq!(read(&source, 32 * 1024 * 1024).unwrap().width(), 40);
        drop(draft);
        assert!(!source.exists() && !preview.exists());
        crate::thumbnails::cleanup(dir.path(), original.to_str().unwrap());
        assert_eq!(std::fs::read(original).unwrap(), original_bytes);
        assert!(decode(b"corrupt image").is_err());
        assert!(read(&dir.path().join("missing"), 32 * 1024 * 1024).is_err());
    }
    #[test]
    fn invalid_transform_rejected() {
        let mut t = Transform {
            zoom: 1.0,
            x: 0.0,
            y: 0.0,
            rotation: 90,
            flip_x: false,
            flip_y: true,
            mode: "fill".into(),
            frame: 0.84,
            hue: 0.0,
            saturation: 100.0,
            brightness: 100.0,
        };
        assert!(t.validate().is_ok());
        t.zoom = f64::NAN;
        assert!(t.validate().is_err());
        t.zoom = 1.0;
        t.rotation = 45;
        assert!(t.validate().is_err());
        t.rotation = 90;
        t.hue = 181.0;
        assert!(t.validate().is_err());
        t.hue = 0.0;
        t.saturation = f64::NAN;
        assert!(t.validate().is_err());
        t.saturation = 100.0;
        t.brightness = -1.0;
        assert!(t.validate().is_err());
    }
    #[test]
    fn old_crop_settings_open_with_neutral_colour() {
        let transform: Transform = serde_json::from_str(r#"{"zoom":1,"x":0,"y":0,"rotation":0,"flipX":false,"flipY":false,"mode":"fill","frame":0.84}"#).unwrap();
        assert_eq!(transform.hue, 0.0);
        assert_eq!(transform.saturation, 100.0);
        assert_eq!(transform.brightness, 100.0);
        assert!(transform.validate().is_ok());
    }
}
