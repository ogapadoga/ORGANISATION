use crate::{
    commands::AppState,
    repository::{db_error, DbResult},
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap},
    path::Path,
};
use tauri::Manager;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub kind: String,
    pub ids: Vec<String>,
}
#[derive(Serialize)]
pub struct DuplicateReport {
    pub groups: Vec<DuplicateGroup>,
    pub scanned: usize,
    pub skipped: usize,
}
struct Fingerprint {
    id: String,
    hash: String,
    visual: Option<u64>,
}
fn fingerprint(root: &Path, id: String, path: &str, similar: bool) -> DbResult<Fingerprint> {
    let path = crate::thumbnails::safe_owned_path(root, path)
        .ok_or("Photo is outside managed storage or unavailable.")?;
    let meta = std::fs::metadata(&path).map_err(|_| "Photo is unavailable.")?;
    if meta.len() > 32 * 1024 * 1024 {
        return Err("Photo exceeds image size limit.".into());
    }
    let bytes = std::fs::read(path).map_err(|_| "Unable to read managed photo.")?;
    let hash = format!("{:x}", Sha256::digest(&bytes));
    let visual = if similar {
        let mut reader = image::ImageReader::new(std::io::Cursor::new(&bytes))
            .with_guessed_format()
            .map_err(|_| "Invalid image format.")?;
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(8192);
        limits.max_image_height = Some(8192);
        limits.max_alloc = Some(256 * 1024 * 1024);
        reader.limits(limits);
        let image = reader
            .decode()
            .map_err(|_| "Managed image cannot be decoded.")?
            .resize_exact(8, 8, image::imageops::FilterType::Triangle)
            .to_luma8();
        let average = image.pixels().map(|p| u32::from(p[0])).sum::<u32>() / 64;
        let min = image.pixels().map(|p| p[0]).min().unwrap_or(0);
        let max = image.pixels().map(|p| p[0]).max().unwrap_or(0);
        if max.saturating_sub(min) < 15 {
            None
        } else {
            Some(image.pixels().enumerate().fold(0u64, |bits, (i, p)| {
                bits | ((u64::from(p[0]) >= u64::from(average)) as u64) << i
            }))
        }
    } else {
        None
    };
    Ok(Fingerprint { id, hash, visual })
}
#[tauri::command]
pub async fn find_duplicates(app: tauri::AppHandle, similar: bool) -> DbResult<DuplicateReport> {
    static LIMIT: std::sync::LazyLock<std::sync::Arc<tokio::sync::Semaphore>> =
        std::sync::LazyLock::new(|| std::sync::Arc::new(tokio::sync::Semaphore::new(1)));
    let permit = LIMIT.clone().try_acquire_owned().map_err(|_| {
        "A duplicate scan is already running. Wait for it to finish before starting another."
            .to_string()
    })?;
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        let state = app.state::<AppState>();
        let (portraits, sources) = state.with_db(|db| {
            let mut st = db
                .conn
                .prepare("SELECT portrait_id,source_path FROM portrait_crops")
                .map_err(db_error)?;
            let sources = st
                .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
                .map_err(db_error)?
                .collect::<Result<HashMap<_, _>, _>>()
                .map_err(db_error)?;
            Ok((db.snapshot()?.portraits, sources))
        })?;
        let mut fingerprints = Vec::new();
        let mut skipped = 0;
        let mut folder_groups: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for p in portraits {
            if let Some(folder) = p.linked_folder_path {
                folder_groups
                    .entry(
                        folder
                            .replace('/', "\\")
                            .trim_end_matches('\\')
                            .to_lowercase(),
                    )
                    .or_default()
                    .push(p.id.clone());
            }
            if let Some(path) = sources.get(&p.id).or(p.thumbnail_path.as_ref()) {
                match fingerprint(&state.root, p.id, path, similar) {
                    Ok(fp) => fingerprints.push(fp),
                    Err(_) => skipped += 1,
                }
            }
        }
        let mut exact: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for fp in &fingerprints {
            exact
                .entry(fp.hash.clone())
                .or_default()
                .push(fp.id.clone());
        }
        let mut groups = exact
            .into_values()
            .filter(|ids| ids.len() > 1)
            .map(|ids| DuplicateGroup {
                kind: "exact".into(),
                ids,
            })
            .collect::<Vec<_>>();
        groups.extend(
            folder_groups
                .into_values()
                .filter(|ids| ids.len() > 1)
                .map(|ids| DuplicateGroup {
                    kind: "folder".into(),
                    ids,
                }),
        );
        if similar {
            let mut parents = (0..fingerprints.len()).collect::<Vec<_>>();
            fn root(parents: &mut [usize], mut i: usize) -> usize {
                while parents[i] != i {
                    parents[i] = parents[parents[i]];
                    i = parents[i];
                }
                i
            }
            for i in 0..fingerprints.len() {
                if let Some(a) = fingerprints[i].visual {
                    for (j, fingerprint) in fingerprints.iter().enumerate().skip(i + 1) {
                        if let Some(b) = fingerprint.visual {
                            if (a ^ b).count_ones() <= 6 {
                                let x = root(&mut parents, i);
                                let y = root(&mut parents, j);
                                parents[x] = y;
                            }
                        }
                    }
                }
            }
            let mut clusters: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
            for i in 0..fingerprints.len() {
                clusters.entry(root(&mut parents, i)).or_default().push(i);
            }
            for items in clusters.into_values() {
                if items.len() > 1
                    && items
                        .iter()
                        .any(|i| fingerprints[*i].hash != fingerprints[items[0]].hash)
                {
                    groups.push(DuplicateGroup {
                        kind: "similar".into(),
                        ids: items
                            .into_iter()
                            .map(|i| fingerprints[i].id.clone())
                            .collect(),
                    });
                }
            }
        }
        Ok(DuplicateReport {
            groups,
            scanned: fingerprints.len(),
            skipped,
        })
    })
    .await
    .map_err(|_| "Duplicate scan was interrupted. No records were changed.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_hash_uses_owned_bytes_and_similarity_ignores_flat_images() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("source.png");
        image::RgbImage::from_pixel(20, 30, image::Rgb([120, 40, 80]))
            .save(&source)
            .unwrap();
        let path = crate::thumbnails::import(dir.path(), &source).unwrap();
        let a = fingerprint(dir.path(), "a".into(), path.to_str().unwrap(), true).unwrap();
        let b = fingerprint(dir.path(), "b".into(), path.to_str().unwrap(), true).unwrap();
        assert_eq!(a.hash, b.hash);
        assert!(a.visual.is_none());
        assert!(fingerprint(dir.path(), "bad".into(), source.to_str().unwrap(), true).is_err());
        assert!(source.exists());
    }
}
