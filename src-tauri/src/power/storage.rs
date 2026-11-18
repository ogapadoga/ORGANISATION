use super::*;
use serde_json::json;
use std::fs;
fn references(db: &Connection) -> DbResult<HashSet<String>> {
    let mut result = HashSet::new();
    for (table, col) in [
        ("portraits", "thumbnail_path"),
        ("portrait_crops", "source_path"),
        ("portrait_photos", "source_path"),
        ("portrait_photos", "thumbnail_path"),
        ("board_items", "thumbnail_path"),
    ] {
        for path in db
            .prepare(&format!(
                "SELECT {col} FROM {table} WHERE {col} IS NOT NULL"
            ))
            .map_err(db_error)?
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(db_error)?
        {
            result.insert(path.map_err(db_error)?);
        }
    }
    result.extend(crate::tools::recovery_paths(db)?);
    for table in ["tags", "tag_theme_presets"] {
        for name in db.prepare(&format!("SELECT json_extract(overrides_json,'$.backgroundImage') FROM {table} WHERE json_extract(overrides_json,'$.backgroundImage') IS NOT NULL")).map_err(db_error)?.query_map([],|r|r.get::<_,String>(0)).map_err(db_error)?{result.insert(format!("thumbnails/{}",name.map_err(db_error)?));}
    }
    // Settings can retain Room background drafts/preferences. Conservative retention is intentional.
    for raw in db
        .prepare("SELECT value_json FROM settings")
        .map_err(db_error)?
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(db_error)?
    {
        result.insert(raw.map_err(db_error)?);
    }
    Ok(result)
}
pub fn report(state: &AppState, cleanup: Option<Vec<String>>) -> DbResult<Value> {
    report_with_scan(state, cleanup, || {})
}
fn report_with_scan(
    state: &AppState,
    cleanup: Option<Vec<String>>,
    before_scan: impl FnOnce(),
) -> DbResult<Value> {
    let (refs, images) = state.with_db(|db| {
        Ok((
            references(&db.conn)?,
            image_repair::entries(&db.conn, None, None)?,
        ))
    })?;
    // Filesystem discovery can be slow. A read-only preview must not hold the
    // catalogue mutex while enumerating media or checking filesystem metadata.
    before_scan();
    let mut candidates = Vec::new();
    let mut total = 0u64;
    let mut count = 0usize;
    let media_directory =
        fs::canonicalize(state.root.join("thumbnails")).map_err(|e| e.to_string())?;
    // These names come directly from enumeration of the canonical directory,
    // not a caller-supplied path. Validate regular/non-link entries here without
    // reopening every ancestor directory twice per file. Deletion still uses
    // safe_owned_path under the database lock for every selected file.
    for entry in fs::read_dir(&media_directory).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let kind = entry.file_type().map_err(|e| e.to_string())?;
        if !kind.is_file()
            || kind.is_symlink()
            || !crate::thumbnails::is_owned_media_name(Path::new(&entry.file_name()))
        {
            continue;
        }
        let metadata = entry.metadata().map_err(|e| e.to_string())?;
        total += metadata.len();
        count += 1;
        if old_enough(&metadata) {
            candidates.push((
                entry.file_name().to_string_lossy().into_owned(),
                metadata.len(),
            ));
        }
    }
    let candidate_names: Vec<_> = candidates.iter().map(|(name, _)| name.clone()).collect();
    let retained = retained_names(&refs, &candidate_names)?;
    let unused: Vec<_> = candidates
        .into_iter()
        .filter(|(name, _)| !retained.contains(name))
        .map(|(name, bytes)| json!({ "name": name, "bytes": bytes }))
        .collect();
    let removed = if let Some(names) = cleanup {
        if names.len() > 10000 {
            return Err("Clean at most 10,000 files per batch.".into());
        }
        // Edits may have added references while the unlocked preview scanned.
        // Revalidate the complete selection under the database/draft locks
        // before removing any file, and retain those locks through deletion.
        state.with_db(|db| {
            let drafts = state.crops.lock().map_err(|_| "Photo editor is busy.")?;
            if !drafts.is_empty() {
                return Err("Close photo editors before cleaning unused media.".into());
            }
            let current_retained = retained_names(&references(&db.conn)?, &names)?;
            let mut paths = Vec::new();
            for name in &names {
                if current_retained.contains(name)
                    || !unused.iter().any(|v| v["name"].as_str() == Some(name))
                {
                    return Err("The cleanup preview changed. Inspect storage again.".into());
                }
                let path = state.root.join("thumbnails").join(name);
                let safe = crate::thumbnails::safe_owned_path(&state.root, &path.to_string_lossy())
                    .ok_or("Unsafe cleanup target.")?;
                if !old_enough(&fs::metadata(&safe).map_err(|e| e.to_string())?) {
                    return Err("The cleanup preview changed. Inspect storage again.".into());
                }
                paths.push(safe);
            }
            let removed = paths.len();
            for path in paths {
                fs::remove_file(path).map_err(|e| e.to_string())?;
            }
            Ok(removed)
        })?
    } else {
        0
    };
    let missing: HashSet<String> = refs
        .into_iter()
        .filter(|raw| {
            let p = Path::new(raw);
            if !p
                .extension()
                .is_some_and(|ext| ext == "jpg" || ext == "png")
            {
                return false;
            }
            let path = if p.is_absolute() {
                p.to_path_buf()
            } else {
                state.root.join(p)
            };
            // Only inspect direct children of this profile's media directory.
            path.parent().map(dunce::simplified)
                != Some(dunce::simplified(&state.root.join("thumbnails")))
                || !path.is_file()
        })
        .collect();
    let affected = image_repair::list(&state.root, &images, &missing);
    let mut backups = 0u64;
    match fs::read_dir(state.root.join("backups")) {
        Ok(entries) => {
            for item in entries {
                let item = item.map_err(|e| e.to_string())?;
                if item
                    .path()
                    .extension()
                    .is_some_and(|s| s == "organisation-backup")
                {
                    backups += item.metadata().map_err(|e| e.to_string())?.len();
                }
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error.to_string()),
    }
    Ok(
        json!({"mediaBytes":total,"mediaCount":count,"backupBytes":backups,"databaseBytes":fs::metadata(state.root.join("catalogue.sqlite3")).map_err(|e|e.to_string())?.len(),"missing":missing.len(),"affected":affected,"unused":unused,"removed":removed}),
    )
}

fn old_enough(metadata: &fs::Metadata) -> bool {
    metadata
        .modified()
        .ok()
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|age| age.as_secs() >= 86400)
}

fn retained_names(refs: &HashSet<String>, names: &[String]) -> DbResult<HashSet<String>> {
    let mut retained = HashSet::new();
    if names.is_empty() {
        return Ok(retained);
    }
    // Preserve conservative substring retention, including filenames embedded
    // in JSON and overlapping filenames, without files × references searches.
    let matcher = aho_corasick::AhoCorasick::new(names)
        .map_err(|e| format!("Unable to index media retention: {e}"))?;
    for reference in refs {
        for matched in matcher.find_overlapping_iter(reference) {
            retained.insert(names[matched.pattern().as_usize()].clone());
        }
    }
    Ok(retained)
}

pub fn dominant(path: &Path) -> DbResult<String> {
    let image = crate::crops::read(path, 256 * 1024 * 1024)?
        .thumbnail(40, 40)
        .to_rgba8();
    type QuantizedRgb = (u8, u8, u8);
    type ChannelTotals = (u64, u64, u64, u64);
    let mut bins: std::collections::BTreeMap<QuantizedRgb, ChannelTotals> =
        std::collections::BTreeMap::new();
    for pixel in image.pixels() {
        if pixel[3] < 128 {
            continue;
        }
        let key = (pixel[0] / 32, pixel[1] / 32, pixel[2] / 32);
        let slot = bins.entry(key).or_default();
        slot.0 += pixel[0] as u64;
        slot.1 += pixel[1] as u64;
        slot.2 += pixel[2] as u64;
        slot.3 += 1;
    }
    let (r, g, b, n) = bins
        .values()
        .max_by_key(|v| v.3)
        .copied()
        .ok_or("The photo is fully transparent.")?;
    Ok(format!("#{:02X}{:02X}{:02X}", r / n, g / n, b / n))
}
pub fn colours(state: &AppState, ids: Vec<String>) -> DbResult<Value> {
    if ids.len() > 50 {
        return Err("Index at most 50 portraits per batch.".into());
    }
    let mut values = Vec::new();
    for id in ids {
        let path: Option<String> = state.with_db(|db| {
            db.conn
                .query_row(
                    "SELECT thumbnail_path FROM portraits WHERE id=?1",
                    [&id],
                    |r| r.get(0),
                )
                .map_err(db_error)
        })?;
        if let Some(path) = path {
            if let Some(safe) = crate::thumbnails::safe_owned_path(&state.root, &path) {
                match dominant(&safe) {
                    Ok(colour) => {
                        state.with_db(|db|{db.conn.execute("INSERT INTO image_colours VALUES(?1,?2,?3) ON CONFLICT(portrait_id) DO UPDATE SET thumbnail_path=excluded.thumbnail_path,colour=excluded.colour",params![id,path,colour]).map_err(db_error)?;Ok(())})?;
                        values.push(json!({"id":id,"colour":colour}));
                    }
                    Err(e) => values.push(json!({"id":id,"error":e})),
                }
            }
        }
    }
    Ok(Value::Array(values))
}

#[cfg(test)]
mod storage_tests {
    use super::*;
    #[test]
    fn read_only_storage_scan_releases_catalogue_lock() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("thumbnails")).unwrap();
        let state = AppState {
            db: std::sync::Mutex::new(Repository::open(&dir.path().join("catalogue.sqlite3"))),
            root: dir.path().to_path_buf(),
            crops: std::sync::Mutex::new(std::collections::HashMap::new()),
        };
        report_with_scan(&state, None, || {
            assert!(
                state.db.try_lock().is_ok(),
                "A slow storage scan must not block unrelated catalogue reads or writes"
            );
            state.with_db(|db| db.snapshot()).unwrap();
        })
        .unwrap();
    }

    #[test]
    fn conservative_retention_keeps_json_and_overlapping_filename_matches() {
        let refs = HashSet::from([
            r"C:\owned\photo-old.jpg".to_string(),
            r#"{"backgroundImage":"quoted Ω.png"}"#.to_string(),
        ]);
        let names: Vec<String> = ["old.jpg", "photo-old.jpg", "quoted Ω.png", "unused.png"]
            .into_iter()
            .map(String::from)
            .collect();
        let actual = retained_names(&refs, &names).unwrap();
        let expected: HashSet<_> = names
            .iter()
            .filter(|name| refs.iter().any(|r| r.contains(name.as_str())))
            .cloned()
            .collect();
        assert_eq!(actual, expected);
        assert_eq!(actual.len(), 3);
    }

    #[test]
    fn cleanup_rechecks_references_added_during_unlocked_scan() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("thumbnails")).unwrap();
        let name = "00000000-0000-4000-8000-000000000001.png";
        let path = dir.path().join("thumbnails").join(name);
        fs::write(&path, b"preserved media").unwrap();
        fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_times(fs::FileTimes::new().set_modified(
                std::time::SystemTime::now() - std::time::Duration::from_secs(172800),
            ))
            .unwrap();
        let state = AppState {
            db: std::sync::Mutex::new(Repository::open(&dir.path().join("catalogue.sqlite3"))),
            root: dir.path().to_path_buf(),
            crops: std::sync::Mutex::new(std::collections::HashMap::new()),
        };
        let preview = report(&state, None).unwrap();
        assert_eq!(
            preview["unused"][0]["name"], name,
            "The fixture must actually be eligible before acquiring a new reference"
        );
        let error = report_with_scan(&state, Some(vec![name.into()]), || {
            state
                .with_db(|db| {
                    db.conn
                        .execute(
                            "INSERT INTO settings(key,value_json,updated_at) VALUES('retention-race',?1,datetime('now'))",
                            [serde_json::to_string(&path.to_string_lossy()).unwrap()],
                        )
                        .map_err(db_error)?;
                    Ok(())
                })
                .unwrap();
        })
        .unwrap_err();
        assert!(error.contains("preview changed"));
        assert_eq!(fs::read(path).unwrap(), b"preserved media");
    }

    #[test]
    fn preview_and_cleanup_accept_only_owned_names_and_preserve_other_files() {
        let dir = tempfile::tempdir().unwrap();
        let media = dir.path().join("thumbnails");
        fs::create_dir(&media).unwrap();
        let name = "00000000-0000-4000-8000-000000000002.jpg";
        let owned = media.join(name);
        fs::write(&owned, b"unused owned media").unwrap();
        fs::File::options()
            .write(true)
            .open(&owned)
            .unwrap()
            .set_times(fs::FileTimes::new().set_modified(
                std::time::SystemTime::now() - std::time::Duration::from_secs(172800),
            ))
            .unwrap();
        fs::write(media.join("personal.jpg"), b"preserve unrelated file").unwrap();
        fs::create_dir(media.join("00000000-0000-4000-8000-000000000003.png")).unwrap();
        let state = AppState {
            db: std::sync::Mutex::new(Repository::open(&dir.path().join("catalogue.sqlite3"))),
            root: dir.path().to_path_buf(),
            crops: std::sync::Mutex::new(std::collections::HashMap::new()),
        };
        assert_eq!(report(&state, None).unwrap()["mediaCount"], 1);
        assert!(report(&state, Some(vec![name.into(), "personal.jpg".into()])).is_err());
        assert!(
            owned.exists(),
            "Validate the entire cleanup batch before deleting any file"
        );
        assert_eq!(
            report(&state, Some(vec![name.into()])).unwrap()["removed"],
            1
        );
        assert!(!owned.exists());
        assert_eq!(
            fs::read(media.join("personal.jpg")).unwrap(),
            b"preserve unrelated file"
        );
    }
}
