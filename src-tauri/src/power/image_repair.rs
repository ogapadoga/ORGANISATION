use super::*;
use serde::Serialize;
use std::path::PathBuf;
use tauri::Manager;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ImageEntry {
    kind: String,
    id: String,
    portrait: String,
    label: String,
    thumbnail: Option<String>,
    source: Option<String>,
    transform: Option<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MissingImage<'a> {
    entry: &'a ImageEntry,
    part: &'static str,
    path: &'a str,
    rebuild: bool,
    blocked: bool,
}
pub(super) fn entries(
    db: &Connection,
    kind: Option<&str>,
    id: Option<&str>,
) -> DbResult<Vec<ImageEntry>> {
    let mut stmt=db.prepare("SELECT 'cover',p.id,p.display_name,'Portrait cover',p.thumbnail_path,COALESCE(c.source_path,a.source_path),COALESCE(c.transform_json,a.transform_json) FROM portraits p LEFT JOIN portrait_crops c ON c.portrait_id=p.id
      LEFT JOIN portrait_photos a ON c.portrait_id IS NULL AND a.id=(SELECT x.id FROM portrait_photos x WHERE x.portrait_id=p.id AND x.thumbnail_path=p.thumbnail_path ORDER BY (x.source_path != x.thumbnail_path) DESC,x.position,x.id LIMIT 1)
      WHERE (?1 IS NULL OR ?1='cover') AND (?2 IS NULL OR p.id=?2) AND (p.thumbnail_path IS NOT NULL OR c.source_path IS NOT NULL)
      UNION ALL SELECT 'album',a.id,p.display_name,a.label,a.thumbnail_path,a.source_path,a.transform_json FROM portrait_photos a JOIN portraits p ON p.id=a.portrait_id WHERE (?1 IS NULL OR ?1='album') AND (?2 IS NULL OR a.id=?2)
      ORDER BY 3,1,4,2").map_err(db_error)?;
    let rows = stmt
        .query_map(params![kind, id], |r| {
            Ok(ImageEntry {
                kind: r.get(0)?,
                id: r.get(1)?,
                portrait: r.get(2)?,
                label: r.get(3)?,
                thumbnail: r.get(4)?,
                source: r.get(5)?,
                transform: r.get(6)?,
            })
        })
        .map_err(db_error)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(db_error)
}
pub(super) fn owned(root: &Path, path: &str) -> Option<PathBuf> {
    let dir = root.join("thumbnails");
    let p = Path::new(path);
    let p = if p.is_absolute() {
        p.to_path_buf()
    } else {
        root.join(p)
    };
    (p.parent().map(dunce::simplified) == Some(dunce::simplified(&dir))
        && crate::thumbnails::is_owned_media_name(&p))
    .then_some(p)
}
pub(super) fn list<'a>(
    root: &Path,
    records: &'a [ImageEntry],
    missing: &HashSet<String>,
) -> Vec<MissingImage<'a>> {
    let mut result = Vec::new();
    for entry in records {
        for (part, path) in [
            ("source", entry.source.as_deref()),
            ("thumbnail", entry.thumbnail.as_deref()),
        ] {
            let Some(path) = path else { continue };
            if !missing.contains(path)
                || (part == "thumbnail" && entry.source.as_deref() == Some(path))
            {
                continue;
            }
            let has_source = part == "thumbnail" && entry.source.is_some();
            let rebuild = has_source
                && entry
                    .source
                    .as_deref()
                    .and_then(|p| crate::thumbnails::safe_owned_path(root, p))
                    .is_some();
            result.push(MissingImage {
                entry,
                part,
                path,
                rebuild,
                blocked: owned(root, path).is_none() || (has_source && !rebuild),
            });
        }
    }
    result
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Repair {
    entry: ImageEntry,
    part: String,
    replacement: Option<String>,
    png: Option<Vec<u8>>,
}
impl Repair {
    fn target(&self, root: &Path) -> DbResult<PathBuf> {
        let path = match self.part.as_str() {
            "source" => &self.entry.source,
            "thumbnail" => &self.entry.thumbnail,
            _ => return Err("Unknown image role.".into()),
        };
        path.as_deref()
            .and_then(|p| owned(root, p))
            .ok_or("This image is outside the managed library.".into())
    }
    fn check(&self, db: &Connection, root: &Path) -> DbResult<()> {
        if entries(db, Some(&self.entry.kind), Some(&self.entry.id))?.first() != Some(&self.entry)
            || crate::restore_recovery::kind(&self.target(root)?, false)?.is_some()
        {
            return Err("The image record changed. Refresh the storage report.".into());
        }
        Ok(())
    }
}
fn repair(state: &AppState, input: Repair) -> DbResult<()> {
    let root = &state.root;
    state.with_db(|db| input.check(&db.conn, root))?;
    let path = input.target(root)?;
    let rebuild = input.part == "thumbnail" && input.entry.source.is_some();
    let image = match (&input.replacement, &input.png, rebuild) {
        (None, Some(png), true) => {
            let source = input.entry.source.as_ref().unwrap();
            crate::thumbnails::safe_owned_path(root, source)
                .ok_or("Restore the source image first.")?;
            if png.len() > 8 * 1024 * 1024 {
                return Err("The preview is too large.".into());
            }
            let img = crate::crops::decode(png)?;
            let frame: Value =
                serde_json::from_str(include_str!("../../../src/config/portrait-frame.json"))
                    .map_err(|e| e.to_string())?;
            let dimension = |axis: &str| {
                frame[axis].as_u64().unwrap_or_default()
                    * frame["outputScale"].as_u64().unwrap_or_default()
            };
            if u64::from(img.width()) != dimension("width")
                || u64::from(img.height()) != dimension("height")
            {
                return Err("Invalid rebuilt thumbnail dimensions.".into());
            }
            img
        }
        (Some(file), None, false) => {
            let img = crate::crops::read(
                Path::new(file),
                crate::photo_formats::max_bytes(Path::new(file)),
            )?;
            if input.part == "thumbnail" {
                crate::resize::fit(&img, 1600, 1000, crate::resize::Filter::Sharp)
            } else {
                img
            }
        }
        _ => return Err("Choose the repair offered by the current report.".into()),
    };
    let dir = root.join("thumbnails");
    let mut staged = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    if path.extension().is_some_and(|ext| ext == "jpg") {
        image::codecs::jpeg::JpegEncoder::new_with_quality(staged.as_file_mut(), 92)
            .encode_image(&image.to_rgb8())
            .map_err(|e| e.to_string())?;
    } else {
        image
            .write_to(staged.as_file_mut(), image::ImageFormat::Png)
            .map_err(|e| e.to_string())?;
    }
    staged.as_file().sync_all().map_err(|e| e.to_string())?;
    state.with_db(|db| {
        input.check(&db.conn, root)?;
        staged
            .persist_noclobber(path)
            .map_err(|e| format!("Unable to restore the missing image: {e}"))?;
        Ok(())
    })
}
#[tauri::command]
pub(crate) async fn repair_missing_image(app: tauri::AppHandle, input: Repair) -> DbResult<()> {
    crate::compute::spawn_foreground(move || repair(&app.state::<AppState>(), input))
        .await
        .map_err(|_| "Image repair was interrupted.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn repair_is_create_only_and_preserves_external_input_and_shared_references() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let media = root.join("thumbnails");
        std::fs::create_dir(&media).unwrap();
        let missing = media.join(format!("{}.png", uuid::Uuid::new_v4()));
        let donor = root.join("donor.png");
        image::RgbImage::new(12, 20).save(&donor).unwrap();
        let original = std::fs::read(&donor).unwrap();
        let db = Repository::open(&root.join("catalogue.sqlite3")).unwrap();
        db.conn.execute("INSERT INTO portraits(id,section_id,display_name,thumbnail_path,created_at,updated_at) VALUES('a','blush','Alice',?1,'','')",[missing.to_str().unwrap()]).unwrap();
        db.conn
            .execute(
                "INSERT INTO portrait_photos VALUES('photo','a','Cover',?1,?1,'{}',0)",
                [missing.to_str().unwrap()],
            )
            .unwrap();
        let state = AppState {
            root: root.to_path_buf(),
            db: std::sync::Mutex::new(Ok(db)),
            crops: Default::default(),
        };
        let rows = state.with_db(|db| entries(&db.conn, None, None)).unwrap();
        let affected = list(
            root,
            &rows,
            &HashSet::from([missing.to_string_lossy().to_string()]),
        );
        assert_eq!(affected.len(), 2);
        let input = || Repair {
            entry: affected[0].entry.clone(),
            part: affected[0].part.into(),
            replacement: Some(donor.to_string_lossy().into()),
            png: None,
        };
        assert!(owned(root, donor.to_str().unwrap()).is_none());
        let mut forged = input();
        forged.entry.id = "missing".into();
        assert!(repair(&state, forged).is_err());
        repair(&state, input()).unwrap();
        assert!(repair(&state, input()).is_err());
        assert_eq!(image::open(&missing).unwrap().width(), 12);
        assert_eq!(std::fs::read(donor).unwrap(), original);
        assert_eq!(
            super::super::storage::report(&state, None).unwrap()["missing"],
            0
        );
    }
}
