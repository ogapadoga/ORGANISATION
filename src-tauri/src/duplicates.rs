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
    /// Portraits with an indexed face that were compared for "same person", when requested.
    pub faces: Option<usize>,
}
/// Two perceptual hashes of one photo: a DCT hash of its overall light pattern and a gradient
/// hash of left-to-right brightness changes.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Visual {
    dct: u64,
    gradient: u64,
}
/// Similar photos must agree on both hashes, which keeps different photos with a similar
/// layout apart while tolerating resizing, recompression and small colour changes.
const MAX_DCT_DISTANCE: u32 = 8;
const MAX_GRADIENT_DISTANCE: u32 = 10;

impl Visual {
    fn of(image: &image::DynamicImage) -> Option<Self> {
        let small = crate::resize::fit(image, 256, 256, crate::resize::Filter::Bilinear);
        let gray = |w, h| {
            small
                .resize_exact(w, h, image::imageops::FilterType::Triangle)
                .to_luma8()
        };
        let preview = gray(8, 8);
        let min = preview.pixels().map(|p| p[0]).min().unwrap_or(0);
        let max = preview.pixels().map(|p| p[0]).max().unwrap_or(0);
        // Flat or nearly flat images carry no pattern to compare.
        if max.saturating_sub(min) < 15 {
            return None;
        }
        let gradient = gray(9, 8);
        let gradient = (0..8u32)
            .flat_map(|y| (0..8u32).map(move |x| (x, y)))
            .enumerate()
            .fold(0u64, |bits, (i, (x, y))| {
                let left = gradient.get_pixel(x, y)[0];
                let right = gradient.get_pixel(x + 1, y)[0];
                bits | (u64::from(left < right) << i)
            });
        Some(Self {
            dct: dct_hash(&gray(32, 32)),
            gradient,
        })
    }
    fn matches(self, other: Self) -> bool {
        (self.dct ^ other.dct).count_ones() <= MAX_DCT_DISTANCE
            && (self.gradient ^ other.gradient).count_ones() <= MAX_GRADIENT_DISTANCE
    }
}

/// pHash: the 8×8 lowest frequencies of a 32×32 DCT, each compared with their median.
fn dct_hash(gray: &image::GrayImage) -> u64 {
    const N: usize = 32;
    let cosines: Vec<f64> = (0..8 * N)
        .map(|i| {
            let (k, n) = (i / N, i % N);
            (std::f64::consts::PI / N as f64 * (n as f64 + 0.5) * k as f64).cos()
        })
        .collect();
    let pixel = |x: usize, y: usize| f64::from(gray.get_pixel(x as u32, y as u32)[0]);
    // Rows first, then columns, keeping only the 8 lowest frequencies each way.
    let rows: Vec<f64> = (0..N)
        .flat_map(|y| (0..8).map(move |k| (y, k)))
        .map(|(y, k)| (0..N).map(|x| pixel(x, y) * cosines[k * N + x]).sum())
        .collect();
    let coefficients: Vec<f64> = (0..8)
        .flat_map(|v| (0..8).map(move |u| (v, u)))
        .map(|(v, u)| (0..N).map(|y| rows[y * 8 + u] * cosines[v * N + y]).sum())
        .collect();
    // The first coefficient is the average brightness, so it is left out of the median.
    let mut sorted = coefficients[1..].to_vec();
    sorted.sort_by(f64::total_cmp);
    let median = (sorted[31] + sorted[32]) / 2.0;
    coefficients
        .iter()
        .enumerate()
        .fold(0u64, |bits, (i, c)| bits | (u64::from(*c > median) << i))
}

struct Fingerprint {
    id: String,
    hash: String,
    visual: Option<Visual>,
}
fn fingerprint(root: &Path, id: String, path: &str, similar: bool) -> DbResult<Fingerprint> {
    let path = crate::thumbnails::safe_owned_path(root, path)
        .ok_or("Photo is outside managed storage or unavailable.")?;
    let meta = std::fs::metadata(&path).map_err(|_| "Photo is unavailable.")?;
    if meta.len() > crate::photo_formats::max_bytes(&path) {
        return Err("Photo exceeds image size limit.".into());
    }
    let bytes = std::fs::read(path).map_err(|_| "Unable to read managed photo.")?;
    let hash = format!("{:x}", Sha256::digest(&bytes));
    let visual = if similar {
        Visual::of(&crate::crops::decode(&bytes).map_err(|_| "Managed image cannot be decoded.")?)
    } else {
        None
    };
    Ok(Fingerprint { id, hash, visual })
}
#[tauri::command]
pub async fn find_duplicates(
    app: tauri::AppHandle,
    similar: bool,
    people: Option<bool>,
) -> DbResult<DuplicateReport> {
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
                            if a.matches(b) {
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
        let mut faces = None;
        if people == Some(true) {
            let (found, compared) = crate::faces::same_person_groups(&state)?;
            faces = Some(compared);
            groups.extend(found.into_iter().map(|ids| DuplicateGroup {
                kind: "person".into(),
                ids,
            }));
        }
        Ok(DuplicateReport {
            groups,
            scanned: fingerprints.len(),
            skipped,
            faces,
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

    /// A portrait-like test photo: a soft gradient with a face-sized oval and a shoulder band.
    fn photo(seed: u32) -> image::DynamicImage {
        let (cx, cy) = (
            80.0 + seed as f64 * 37.0 % 60.0,
            70.0 + seed as f64 * 23.0 % 40.0,
        );
        image::DynamicImage::ImageRgb8(image::RgbImage::from_fn(200, 250, |x, y| {
            let (fx, fy) = (f64::from(x), f64::from(y));
            let oval = ((fx - cx) / 45.0).powi(2) + ((fy - cy) / 60.0).powi(2) < 1.0;
            let band = fy > 170.0 + f64::from(seed % 3) * 15.0;
            let base = ((fx + fy * f64::from(seed % 4 + 1)) / 3.0) as u8;
            let v = if oval {
                230
            } else if band {
                40
            } else {
                base
            };
            image::Rgb([v, v.saturating_sub(20), v / 2])
        }))
    }
    fn jpeg(image: &image::DynamicImage, quality: u8) -> image::DynamicImage {
        let mut bytes = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut bytes, quality)
            .encode_image(image)
            .unwrap();
        image::load_from_memory(&bytes).unwrap()
    }

    #[test]
    fn similar_photos_survive_resizing_recompression_and_brightness() {
        let original = photo(1);
        let hash = Visual::of(&original).unwrap();
        let smaller = jpeg(
            &original.resize(120, 150, image::imageops::FilterType::Lanczos3),
            60,
        );
        let brighter = original.brighten(14);
        let cropped = original.crop_imm(4, 5, 192, 240);
        for variant in [smaller, brighter, cropped] {
            assert!(hash.matches(Visual::of(&variant).unwrap()));
        }
    }

    #[test]
    fn different_photos_with_a_similar_layout_stay_apart() {
        let hashes: Vec<_> = (1..7)
            .map(|seed| Visual::of(&photo(seed)).unwrap())
            .collect();
        for (i, a) in hashes.iter().enumerate() {
            for b in &hashes[i + 1..] {
                assert!(!a.matches(*b), "{a:?} matched {b:?}");
            }
        }
        // A mirrored photo is a different picture for this check.
        let original = photo(2);
        assert!(!Visual::of(&original)
            .unwrap()
            .matches(Visual::of(&original.fliph()).unwrap()));
    }
}
