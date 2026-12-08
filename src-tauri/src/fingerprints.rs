//! Rebuildable content-keyed decoded-pixel cache; never trusts timestamps alone.
use crate::repository::DbResult;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex},
};
const ALGORITHM: &str = "oriented-rgba-v1-image-0.25.10";
const LIMIT: usize = 20000;
#[derive(Serialize, Deserialize)]
struct Disk {
    algorithm: String,
    entries: HashMap<String, String>,
}
#[derive(Default)]
struct Cache {
    entries: HashMap<String, String>,
    dirty: bool,
    hits: usize,
    misses: usize,
}
static ROOTS: LazyLock<Mutex<HashMap<PathBuf, Arc<Mutex<Cache>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
fn cache(root: &Path) -> DbResult<Arc<Mutex<Cache>>> {
    let mut roots = ROOTS.lock().map_err(|_| "Fingerprint cache unavailable.")?;
    if let Some(cache) = roots.get(root) {
        return Ok(cache.clone());
    }
    let path = root.join("performance-cache").join("fingerprints.json");
    let mut value = Cache::default();
    if crate::restore_recovery::kind(&path, false)
        .is_ok_and(|m| m.is_some_and(|m| m.len() <= 4 * 1024 * 1024))
    {
        if let Ok(bytes) = std::fs::read(&path) {
            if let Ok(disk) = serde_json::from_slice::<Disk>(&bytes) {
                let hex = |s: &str| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit());
                if disk.algorithm == ALGORITHM
                    && disk.entries.len() <= LIMIT
                    && disk.entries.iter().all(|(k, v)| hex(k) && hex(v))
                {
                    value.entries = disk.entries;
                }
            }
        }
    }
    if roots.len() >= 16 {
        roots.clear();
    }
    let value = Arc::new(Mutex::new(value));
    roots.insert(root.to_path_buf(), value.clone());
    Ok(value)
}
pub fn pixels(image: &image::DynamicImage) -> String {
    let rgba = image.to_rgba8();
    let mut hash = Sha256::new();
    hash.update(rgba.width().to_le_bytes());
    hash.update(rgba.height().to_le_bytes());
    hash.update(rgba.as_raw());
    format!("{:x}", hash.finalize())
}
pub fn fingerprint(root: &Path, path: &Path) -> DbResult<String> {
    let metadata =
        std::fs::symlink_metadata(path).map_err(|e| format!("Image unavailable: {e}"))?;
    let limit = crate::photo_formats::max_bytes(path);
    if !metadata.is_file() || metadata.file_type().is_symlink() || metadata.len() > limit {
        return Err("Use a regular photo up to 32 MB (camera RAW up to 128 MB).".into());
    }
    let _memory = crate::compute::file_memory(path)?;
    let mut bytes = Vec::new();
    std::fs::File::open(path)
        .map_err(|e| e.to_string())?
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > limit {
        return Err("Image grew beyond the size limit.".into());
    }
    let key = format!("{:x}", Sha256::digest(&bytes));
    let cache = cache(root)?;
    {
        let mut state = cache.lock().map_err(|_| "Fingerprint cache unavailable.")?;
        if let Some(value) = state.entries.get(&key).cloned() {
            state.hits += 1;
            return Ok(value);
        }
    }
    let value = pixels(&crate::crops::decode(&bytes)?);
    let mut state = cache.lock().map_err(|_| "Fingerprint cache unavailable.")?;
    if state.entries.len() >= LIMIT {
        state.entries.clear();
    }
    state.entries.insert(key, value.clone());
    state.dirty = true;
    state.misses += 1;
    Ok(value)
}
pub fn many(root: &Path, paths: Vec<PathBuf>) -> DbResult<Vec<DbResult<String>>> {
    let root = root.to_path_buf();
    crate::compute::pool()?.map(paths, move |path| fingerprint(&root, &path))
}
pub fn flush(root: &Path) {
    if let Err(error) = persist(root) {
        eprintln!("Derived fingerprint cache could not be saved: {error}");
    }
}
fn persist(root: &Path) -> DbResult<()> {
    let cache = cache(root)?;
    let mut state = cache.lock().map_err(|_| "Fingerprint cache unavailable.")?;
    if !state.dirty {
        return Ok(());
    }
    let directory = root.join("performance-cache");
    crate::restore_recovery::kind(&directory, true)?;
    std::fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    let path = directory.join("fingerprints.json");
    crate::restore_recovery::kind(&path, false)?;
    let temp = directory.join(format!("{}.tmp", uuid::Uuid::new_v4()));
    let bytes = serde_json::to_vec(&Disk {
        algorithm: ALGORITHM.into(),
        entries: state.entries.clone(),
    })
    .map_err(|e| e.to_string())?;
    let result = (|| {
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|e| e.to_string())?;
        file.write_all(&bytes)
            .and_then(|_| file.sync_all())
            .map_err(|e| e.to_string())?;
        drop(file);
        std::fs::rename(&temp, path).map_err(|e| e.to_string())
    })();
    if result.is_err() {
        if let Err(error) = std::fs::remove_file(temp) {
            eprintln!("Fingerprint temporary cleanup: {error}");
        }
    } else {
        state.dirty = false;
    }
    result
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cache_checks_contents_survives_restart_and_rebuilds_corruption() {
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("input.png");
        image::RgbImage::from_pixel(32, 32, image::Rgb([1, 2, 3]))
            .save(&source)
            .unwrap();
        let modified = std::fs::metadata(&source).unwrap().modified().unwrap();
        let first = fingerprint(temp.path(), &source).unwrap();
        assert_eq!(first, fingerprint(temp.path(), &source).unwrap());
        persist(temp.path()).unwrap();
        ROOTS.lock().unwrap().remove(temp.path());
        assert_eq!(first, fingerprint(temp.path(), &source).unwrap());
        image::RgbImage::from_pixel(32, 32, image::Rgb([3, 2, 1]))
            .save(&source)
            .unwrap();
        std::fs::File::options()
            .write(true)
            .open(&source)
            .unwrap()
            .set_times(std::fs::FileTimes::new().set_modified(modified))
            .unwrap();
        assert_ne!(first, fingerprint(temp.path(), &source).unwrap());
        ROOTS.lock().unwrap().remove(temp.path());
        std::fs::write(
            temp.path().join("performance-cache/fingerprints.json"),
            b"invalid",
        )
        .unwrap();
        assert!(fingerprint(temp.path(), &source).is_ok());
    }
}
