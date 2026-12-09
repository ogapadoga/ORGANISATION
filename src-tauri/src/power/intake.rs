use super::*;
use std::fs;
const DUPLICATE_MESSAGE: &str =
    "Exact photo already exists. Choose Import duplicate explicitly, or Skip.";
fn source_paths(conn: &Connection) -> DbResult<Vec<String>> {
    conn.prepare("SELECT COALESCE(c.source_path,p.thumbnail_path) FROM portraits p LEFT JOIN portrait_crops c ON c.portrait_id=p.id WHERE COALESCE(c.source_path,p.thumbnail_path) IS NOT NULL UNION SELECT source_path FROM portrait_photos ORDER BY 1").map_err(db_error)?.query_map([],|r|r.get(0)).map_err(db_error)?.collect::<Result<Vec<_>,_>>().map_err(db_error)
}
#[cfg(test)]
fn fill_source(image: &image::DynamicImage, width: u32, height: u32) -> image::DynamicImage {
    fill_source_at(image, width, height, None)
}
/// Like `fill_source`, but keeps the face in frame: centred across, and a little above the
/// middle, as in a portrait. Without a face the crop stays centred.
fn fill_source_at(
    image: &image::DynamicImage,
    width: u32,
    height: u32,
    face: Option<crate::faces::FaceBox>,
) -> image::DynamicImage {
    let (source_width, source_height) = (image.width(), image.height());
    // resize_to_fill first allocates the entire scaled image, including discarded
    // sides. Crop to the enclosing integer source region first: a thin accepted
    // image must never expand to a multi-gigapixel intermediate. The final Fill
    // still preserves aspect ratio and uses the same configured filter.
    let (crop_width, crop_height) = if u64::from(source_width) * u64::from(height)
        > u64::from(width) * u64::from(source_height)
    {
        (
            (u64::from(source_height) * u64::from(width))
                .div_ceil(u64::from(height))
                .clamp(1, u64::from(source_width)) as u32,
            source_height,
        )
    } else {
        (
            source_width,
            (u64::from(source_width) * u64::from(height))
                .div_ceil(u64::from(width))
                .clamp(1, u64::from(source_height)) as u32,
        )
    };
    let place = |centre: f32, source: u32, crop: u32, anchor: f32| -> u32 {
        let start = centre * source as f32 - anchor * crop as f32;
        start.round().clamp(0.0, (source - crop) as f32) as u32
    };
    let (x, y) = match face {
        Some(f) => (
            place(f.x + f.width / 2.0, source_width, crop_width, 0.5),
            place(f.y + f.height / 2.0, source_height, crop_height, 0.4),
        ),
        None => (
            (source_width - crop_width) / 2,
            (source_height - crop_height) / 2,
        ),
    };
    image.crop_imm(x, y, crop_width, crop_height)
}
pub fn scan(
    state: &AppState,
    root: &str,
    section: &str,
    batch: Option<String>,
) -> DbResult<String> {
    let directory = Path::new(root);
    if !directory.is_absolute() || !directory.is_dir() {
        return Err("Choose an available intake folder.".into());
    }
    let sources = state.with_db(|db| source_paths(&db.conn))?;
    let paths = sources
        .iter()
        .filter_map(|s| crate::thumbnails::safe_owned_path(&state.root, s))
        .collect();
    let existing: HashSet<String> = crate::fingerprints::many(&state.root, paths)?
        .into_iter()
        .filter_map(Result::ok)
        .collect();
    let mut candidates = Vec::new();
    for item in fs::read_dir(directory).map_err(|e| format!("Unable to scan intake folder: {e}"))? {
        let item = item.map_err(|e| e.to_string())?;
        let path = item.path();
        if item.file_type().map_err(|e| e.to_string())?.is_file()
            && crate::photo_formats::supported(&path)
        {
            if candidates.len() >= 10000 {
                return Err("Use intake folders with at most 10,000 images.".into());
            }
            candidates.push(path);
        }
    }
    candidates.sort();
    let hashes = crate::fingerprints::many(&state.root, candidates.clone())?;
    let candidates: Vec<_> = candidates.into_iter().zip(hashes).collect();
    crate::fingerprints::flush(&state.root);
    state.with_db_label("Scan import inbox", |db| {
        let tx = db.conn.transaction().map_err(db_error)?;
        let id = if let Some(id) = batch {
            let (saved_root, saved_section): (String, String) = tx.query_row(
                "SELECT root,section_id FROM intake_batches WHERE id=?1", [&id],
                |r| Ok((r.get(0)?,r.get(1)?)),
            ).optional().map_err(db_error)?.ok_or("This saved intake no longer exists. Create a new intake.")?;
            if saved_root != root || saved_section != section {
                return Err("The intake folder or category changed. Select the saved intake again.".into());
            }
            id
        } else {
            let id = uuid::Uuid::new_v4().to_string();
            tx.execute("INSERT INTO intake_batches(id,root,section_id) VALUES(?1,?2,?3)", params![id, root, section]).map_err(db_error)?;
            id
        };
        for (path, result) in candidates {
            let (hash, status, error) = match result {
                Ok(hash) if existing.contains(&hash) => (hash, "error", DUPLICATE_MESSAGE.into()),
                Ok(hash) => (hash, "pending", String::new()),
                Err(e) => ("invalid".into(), "error", e),
            };
            tx.execute("INSERT OR IGNORE INTO intake_entries(id,batch_id,path,fingerprint,status,error) VALUES(?1,?2,?3,?4,?5,?6)",params![uuid::Uuid::new_v4().to_string(), id, path.to_string_lossy(), hash, status, error]).map_err(db_error)?;
        }
        tx.commit().map_err(db_error)?;
        Ok(id)
    })
}
pub fn process(state: &AppState, id: &str, skip: bool, allow_duplicate: bool) -> DbResult<String> {
    let (path, hash, status): (String, String, String) = state.with_db(|db| {
        db.conn
            .query_row(
                "SELECT path,fingerprint,status FROM intake_entries WHERE id=?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .map_err(db_error)
    })?;
    if status == "imported" || status == "skipped" {
        return Ok("Already processed.".into());
    }
    if skip {
        return state.with_db_label("Skip inbox photo", |db| {
            let changed = db.conn
                .execute(
                    "UPDATE intake_entries SET status='skipped',error='' WHERE id=?1 AND status IN ('pending','error')",
                    [id],
                )
                .map_err(db_error)?;
            Ok(if changed == 1 { "Skipped." } else { "Already processed." }.into())
        });
    }
    let result = (|| -> DbResult<String> {
        let sources = if !allow_duplicate {
            state.with_db(|db| source_paths(&db.conn))?
        } else {
            Vec::new()
        };
        let duplicate = if !allow_duplicate {
            let paths = sources
                .iter()
                .filter_map(|s| crate::thumbnails::safe_owned_path(&state.root, s))
                .collect();
            crate::fingerprints::many(&state.root, paths)?
                .into_iter()
                .any(|value| value.is_ok_and(|value| value == hash))
        } else {
            false
        };
        let _memory = crate::compute::file_memory(Path::new(&path))?;
        let image = crate::crops::read(
            Path::new(&path),
            crate::photo_formats::max_bytes(Path::new(&path)),
        )?;
        if crate::fingerprints::pixels(&image) != hash {
            return Err("Image changed after scan. Rescan this folder before importing.".into());
        }
        if duplicate {
            return Err(DUPLICATE_MESSAGE.into());
        }
        let source = crate::crops::write(&state.root, &image)?;
        let thumb = match crate::crops::write(
            &state.root,
            &crate::resize::fill(
                &fill_source_at(&image, 620, 800, crate::faces::focus(&image)),
                620,
                800,
                crate::resize::Filter::Sharp,
            ),
        ) {
            Ok(p) => p,
            Err(e) => {
                crate::thumbnails::cleanup(&state.root, &source.to_string_lossy());
                return Err(e);
            }
        };
        let person = uuid::Uuid::new_v4().to_string();
        let label = Path::new(&path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Imported photo");
        let saved = state.with_db_label("Import inbox photo", |db| {
            let tx = db.conn.transaction().map_err(db_error)?;
            let (current, section): (String, String) = tx.query_row(
                "SELECT e.status,b.section_id FROM intake_entries e JOIN intake_batches b ON e.batch_id=b.id WHERE e.id=?1",
                [id], |r| Ok((r.get(0)?, r.get(1)?)),
            ).map_err(db_error)?;
            if current == "imported" || current == "skipped" {
                return Err("This inbox entry was already processed.".into());
            }
            if !allow_duplicate {
                if source_paths(&tx)? != sources {
                    return Err("Catalogue photos changed during duplicate checking. Retry this inbox item.".into());
                }
                if tx.query_row("SELECT EXISTS(SELECT 1 FROM intake_entries WHERE fingerprint=?1 AND status='imported')", [&hash], |r| r.get::<_,bool>(0)).map_err(db_error)? {
                    return Err(DUPLICATE_MESSAGE.into());
                }
            }
            tx.execute("INSERT INTO portraits(id,section_id,display_name,thumbnail_path,notes,sort_order,created_at,updated_at) VALUES(?1,?2,?3,?4,'',(SELECT COALESCE(MAX(sort_order),-1)+1 FROM portraits WHERE section_id=?2),datetime('now'),datetime('now'))", params![person, section, label, thumb.to_string_lossy()]).map_err(db_error)?;
            tx.execute("INSERT INTO portrait_crops VALUES(?1,?2,?3)", params![person,source.to_string_lossy(),r#"{"zoom":1,"x":0,"y":0,"rotation":0,"flipX":false,"flipY":false,"mode":"fill","frame":1}"#]).map_err(db_error)?;
            tx.execute("UPDATE intake_entries SET status='imported',portrait_id=?2,error='' WHERE id=?1", params![id, person]).map_err(db_error)?;
            tx.commit().map_err(db_error)?;
            Ok("Imported.".into())
        });
        if saved.is_err() {
            for p in [source, thumb] {
                crate::thumbnails::cleanup(&state.root, &p.to_string_lossy());
            }
        }
        saved
    })();
    if let Err(error) = &result {
        state.with_db(|db| {
            db.conn.execute("UPDATE intake_entries SET status='error',error=?2 WHERE id=?1 AND status IN ('pending','error')", params![id, error]).map_err(db_error)?;
            Ok(())
        })?;
    }
    crate::fingerprints::flush(&state.root);
    result
}

#[cfg(test)]
#[path = "intake_fill_tests.rs"]
mod fill_tests;
