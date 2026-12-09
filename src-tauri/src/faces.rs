//! On-device faces.
//!
//! YuNet (OpenCV Zoo, MIT licence, built into the app) finds faces and five landmarks. It places
//! new crops around the face. SFace (OpenCV Zoo, Apache-2.0, installed in
//! `<library>/models/sface`) turns an aligned face into 128 numbers, so two photos of the same
//! person can be recognised. Both run on the CPU through tract.
//!
//! Face descriptions live in a rebuildable cache keyed by the SHA-256 of each thumbnail, under
//! `performance-cache`, like visual search. Catalogue records, history and backups are untouched.

use crate::{
    commands::AppState,
    repository::DbResult,
    semantic::{content_key, portrait_images, read_owned, Key, SemanticMatch},
};
use image::{DynamicImage, RgbImage};
use serde::Serialize;
use std::{
    collections::HashMap,
    io::Write,
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex},
};
use tauri::{Emitter, Manager};
use tract_onnx::prelude::*;

const DETECTOR: &[u8] = include_bytes!("../resources/face/face_detection_yunet_2023mar.onnx");
const RECOGNISER: &str = "face_recognition_sface_2021dec.onnx";
const MODEL_ENV: &str = "ORGANISATION_V3_FACE_MODEL";
/// YuNet's fixed input: the photo is fitted inside this square and padded.
const SIDE: usize = 640;
const MIN_SCORE: f32 = 0.75;
const MAX_OVERLAP: f32 = 0.3;
const DIM: usize = 128;
const ALIGNED: usize = 112;
/// SFace's published cosine threshold for "same person".
pub const SAME_PERSON: f32 = 0.363;
/// A stricter bar for grouping possible duplicate entries, because every pair is compared.
pub const LIKELY_DUPLICATE: f32 = 0.55;
const MAGIC: &[u8; 8] = b"OV3FAC01";
const CACHE_FILE: &str = "faces-sface.bin";
const LIMIT: usize = 50_000;

type Plan = Arc<TypedRunnableModel>;

fn ml<T>(result: TractResult<T>) -> DbResult<T> {
    result.map_err(|e| format!("Face model error: {e}"))
}

/// A face in image pixels, with YuNet's landmarks: the eyes (left then right in the image), the
/// nose tip and the mouth corners.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Face {
    pub left: f32,
    pub top: f32,
    pub width: f32,
    pub height: f32,
    pub score: f32,
    pub landmarks: [[f32; 2]; 5],
}
impl Face {
    fn area(&self) -> f32 {
        self.width.max(0.0) * self.height.max(0.0)
    }
    fn overlap(&self, other: &Face) -> f32 {
        let width =
            (self.left + self.width).min(other.left + other.width) - self.left.max(other.left);
        let height =
            (self.top + self.height).min(other.top + other.height) - self.top.max(other.top);
        let shared = width.max(0.0) * height.max(0.0);
        shared / (self.area() + other.area() - shared).max(f32::EPSILON)
    }
}

/// The main face as fractions of the photo's width and height, for placing a crop.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceBox {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

fn detector() -> DbResult<Plan> {
    static PLAN: LazyLock<Result<Plan, String>> = LazyLock::new(|| {
        ml((|| {
            tract_onnx::onnx()
                .model_for_read(&mut std::io::Cursor::new(DETECTOR))?
                .into_optimized()?
                .into_runnable()
        })())
    });
    PLAN.clone()
}

/// Faces in the photo, most confident first, with overlapping detections removed.
pub fn detect(image: &DynamicImage) -> DbResult<Vec<Face>> {
    if image.width() == 0 || image.height() == 0 {
        return Ok(Vec::new());
    }
    let fitted = crate::resize::fit(
        image,
        SIDE as u32,
        SIDE as u32,
        crate::resize::Filter::Bilinear,
    )
    .to_rgb8();
    let back = image.width() as f32 / fitted.width() as f32;
    // YuNet reads BGR values from 0 to 255; the padding stays black.
    let mut input = tract_ndarray::Array4::<f32>::zeros((1, 3, SIDE, SIDE));
    for (x, y, pixel) in fitted.enumerate_pixels() {
        let (x, y) = (x as usize, y as usize);
        input[[0, 0, y, x]] = f32::from(pixel[2]);
        input[[0, 1, y, x]] = f32::from(pixel[1]);
        input[[0, 2, y, x]] = f32::from(pixel[0]);
    }
    let outputs = ml(detector()?.run(tvec!(Tensor::from(input).into())))?;
    let read = |index: usize| -> DbResult<Vec<f32>> {
        let value = outputs
            .get(index)
            .ok_or("Face model error: unexpected detector output.")?;
        ml(value
            .to_plain_array_view::<f32>()
            .map(|v| v.iter().copied().collect()))
    };
    let mut faces = Vec::new();
    for (level, stride) in [8usize, 16, 32].into_iter().enumerate() {
        let (cls, obj, bbox, kps) = (
            read(level)?,
            read(3 + level)?,
            read(6 + level)?,
            read(9 + level)?,
        );
        let cols = SIDE / stride;
        let cells = cols * cols;
        if cls.len() < cells
            || obj.len() < cells
            || bbox.len() < cells * 4
            || kps.len() < cells * 10
        {
            return Err("Face model error: unexpected detector output.".into());
        }
        let s = stride as f32;
        for cell in 0..cells {
            let score = (cls[cell].clamp(0.0, 1.0) * obj[cell].clamp(0.0, 1.0)).sqrt();
            if score < MIN_SCORE {
                continue;
            }
            let (row, col) = ((cell / cols) as f32, (cell % cols) as f32);
            let centre_x = (col + bbox[cell * 4]) * s;
            let centre_y = (row + bbox[cell * 4 + 1]) * s;
            let width = bbox[cell * 4 + 2].exp() * s;
            let height = bbox[cell * 4 + 3].exp() * s;
            let mut landmarks = [[0.0; 2]; 5];
            for (n, point) in landmarks.iter_mut().enumerate() {
                *point = [
                    (kps[cell * 10 + 2 * n] + col) * s * back,
                    (kps[cell * 10 + 2 * n + 1] + row) * s * back,
                ];
            }
            faces.push(Face {
                left: (centre_x - width / 2.0) * back,
                top: (centre_y - height / 2.0) * back,
                width: width * back,
                height: height * back,
                score,
                landmarks,
            });
        }
    }
    Ok(suppress(faces))
}

/// Keeps the most confident of each group of overlapping detections.
fn suppress(mut faces: Vec<Face>) -> Vec<Face> {
    faces.sort_by(|a, b| b.score.total_cmp(&a.score));
    let mut kept: Vec<Face> = Vec::new();
    for face in faces {
        if kept.iter().all(|k| k.overlap(&face) < MAX_OVERLAP) {
            kept.push(face);
        }
    }
    kept
}

/// The portrait's subject: the largest face.
fn main_face(faces: &[Face]) -> Option<Face> {
    faces
        .iter()
        .copied()
        .max_by(|a, b| a.area().total_cmp(&b.area()))
}

/// Where the main face is, for starting a crop around it. Errors only mean "no help".
pub fn focus(image: &DynamicImage) -> Option<FaceBox> {
    let face = main_face(&detect(image).ok()?)?;
    let (w, h) = (image.width() as f32, image.height() as f32);
    let left = face.left.clamp(0.0, w);
    let top = face.top.clamp(0.0, h);
    let right = (face.left + face.width).clamp(0.0, w);
    let bottom = (face.top + face.height).clamp(0.0, h);
    (right > left && bottom > top).then(|| FaceBox {
        x: left / w,
        y: top / h,
        width: (right - left) / w,
        height: (bottom - top) / h,
    })
}

/// Where SFace expects the five landmarks in its 112×112 input (the ArcFace layout).
const TEMPLATE: [[f32; 2]; 5] = [
    [38.2946, 51.6963],
    [73.5318, 51.5014],
    [56.0252, 71.7366],
    [41.5493, 92.3655],
    [70.7299, 92.2041],
];

/// The rotation, scale and shift that best moves `from` onto `to`: x' = a·x − b·y + tx,
/// y' = b·x + a·y + ty.
fn similarity(from: &[[f32; 2]; 5], to: &[[f32; 2]; 5]) -> [f32; 4] {
    let mean =
        |points: &[[f32; 2]; 5], axis: usize| points.iter().map(|p| p[axis]).sum::<f32>() / 5.0;
    let (fx, fy, tx, ty) = (mean(from, 0), mean(from, 1), mean(to, 0), mean(to, 1));
    let (mut dot, mut cross, mut norm) = (0.0, 0.0, 0.0);
    for (f, t) in from.iter().zip(to) {
        let (x, y, u, v) = (f[0] - fx, f[1] - fy, t[0] - tx, t[1] - ty);
        dot += x * u + y * v;
        cross += x * v - y * u;
        norm += x * x + y * y;
    }
    let norm = f32::max(norm, f32::EPSILON);
    let (a, b) = (dot / norm, cross / norm);
    [a, b, tx - (a * fx - b * fy), ty - (b * fx + a * fy)]
}

/// The face rotated, scaled and cropped to SFace's 112×112 layout.
fn align(image: &RgbImage, face: &Face) -> RgbImage {
    let [a, b, tx, ty] = similarity(&face.landmarks, &TEMPLATE);
    let det = (a * a + b * b).max(f32::EPSILON);
    let (width, height) = (image.width() as f32, image.height() as f32);
    RgbImage::from_fn(ALIGNED as u32, ALIGNED as u32, |u, v| {
        let (du, dv) = (u as f32 - tx, v as f32 - ty);
        let x = (a * du + b * dv) / det;
        let y = (-b * du + a * dv) / det;
        if x < 0.0 || y < 0.0 || x > width - 1.0 || y > height - 1.0 {
            return image::Rgb([0, 0, 0]);
        }
        let (x0, y0) = (x.floor() as u32, y.floor() as u32);
        let (x1, y1) = (
            (x0 + 1).min(image.width() - 1),
            (y0 + 1).min(image.height() - 1),
        );
        let (wx, wy) = (x - x0 as f32, y - y0 as f32);
        let mix = |c: usize| {
            let p = |x, y| f32::from(image.get_pixel(x, y)[c]);
            let top = p(x0, y0) * (1.0 - wx) + p(x1, y0) * wx;
            let bottom = p(x0, y1) * (1.0 - wx) + p(x1, y1) * wx;
            (top * (1.0 - wy) + bottom * wy).round().clamp(0.0, 255.0) as u8
        };
        image::Rgb([mix(0), mix(1), mix(2)])
    })
}

pub fn model_path(root: &Path) -> PathBuf {
    std::env::var_os(MODEL_ENV)
        .map(PathBuf::from)
        .unwrap_or_else(|| root.join("models").join("sface"))
        .join(RECOGNISER)
}

fn recogniser(path: &Path) -> DbResult<Plan> {
    static LOADED: LazyLock<Mutex<Option<(PathBuf, Plan)>>> = LazyLock::new(|| Mutex::new(None));
    let mut slot = LOADED
        .lock()
        .map_err(|_| "Face recognition model unavailable.")?;
    if let Some((loaded, plan)) = slot.as_ref() {
        if loaded == path {
            return Ok(plan.clone());
        }
    }
    if !path.is_file() {
        return Err(format!(
            "The face recognition model is not installed. Put {RECOGNISER} in {}.",
            path.parent().unwrap_or(path).display()
        ));
    }
    let plan = ml((|| {
        tract_onnx::onnx()
            .model_for_path(path)?
            .with_input_fact(0, f32::fact([1, 3, ALIGNED, ALIGNED]).into())?
            .into_optimized()?
            .into_runnable()
    })())?;
    *slot = Some((path.to_path_buf(), plan.clone()));
    Ok(plan)
}

/// SFace's unit-length description of one face.
fn describe(plan: &Plan, image: &RgbImage, face: &Face) -> DbResult<Vec<f32>> {
    let aligned = align(image, face);
    // OpenCV converts its BGR images to RGB for SFace, so the model reads RGB from 0 to 255.
    let mut input = tract_ndarray::Array4::<f32>::zeros((1, 3, ALIGNED, ALIGNED));
    for (x, y, pixel) in aligned.enumerate_pixels() {
        for c in 0..3 {
            input[[0, c, y as usize, x as usize]] = f32::from(pixel[c]);
        }
    }
    let outputs = ml(plan.run(tvec!(Tensor::from(input).into())))?;
    let first = outputs
        .first()
        .ok_or("Face model error: unexpected recogniser output.")?;
    let mut vector: Vec<f32> = ml(first
        .to_plain_array_view::<f32>()
        .map(|v| v.iter().copied().collect()))?;
    if vector.len() != DIM || vector.iter().any(|v| !v.is_finite()) {
        return Err("Face model error: unexpected recogniser output.".into());
    }
    let length = vector
        .iter()
        .map(|v| v * v)
        .sum::<f32>()
        .sqrt()
        .max(f32::EPSILON);
    vector.iter_mut().for_each(|v| *v /= length);
    Ok(vector)
}

/// The main face's description, or `None` when the photo shows no face.
fn describe_photo(plan: &Plan, bytes: &[u8]) -> DbResult<Option<Vec<f32>>> {
    let image = crate::crops::decode(bytes)?;
    let Some(face) = main_face(&detect(&image)?) else {
        return Ok(None);
    };
    describe(plan, &image.to_rgb8(), &face).map(Some)
}

fn dot(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

// Rebuildable cache: thumbnail key -> face description, or None when no face was found.

type Entries = HashMap<Key, Option<Vec<f32>>>;
struct Cache {
    root: PathBuf,
    entries: Entries,
    dirty: bool,
}
static CACHE: LazyLock<Mutex<Option<Cache>>> = LazyLock::new(|| Mutex::new(None));

fn encode(entries: &Entries) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(12 + entries.len() * (33 + DIM * 4));
    bytes.extend_from_slice(MAGIC);
    bytes.extend_from_slice(&(entries.len() as u32).to_le_bytes());
    for (key, vector) in entries {
        bytes.extend_from_slice(key);
        match vector {
            Some(vector) => {
                bytes.push(1);
                vector
                    .iter()
                    .for_each(|v| bytes.extend_from_slice(&v.to_le_bytes()));
            }
            None => bytes.push(0),
        }
    }
    bytes
}
fn decode(bytes: &[u8]) -> Option<Entries> {
    let count = u32::from_le_bytes(bytes.get(8..12)?.try_into().ok()?) as usize;
    if bytes.get(..8)? != MAGIC || count > LIMIT {
        return None;
    }
    let mut entries = HashMap::with_capacity(count);
    let mut at = 12;
    for _ in 0..count {
        let key: Key = bytes.get(at..at + 32)?.try_into().ok()?;
        let flag = *bytes.get(at + 32)?;
        at += 33;
        let vector = match flag {
            0 => None,
            1 => {
                let raw = bytes.get(at..at + DIM * 4)?;
                at += DIM * 4;
                let vector: Vec<f32> = raw
                    .chunks_exact(4)
                    .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
                    .collect();
                if vector.iter().any(|v| !v.is_finite()) {
                    return None;
                }
                Some(vector)
            }
            _ => return None,
        };
        entries.insert(key, vector);
    }
    (at == bytes.len()).then_some(entries)
}
fn cache_path(root: &Path) -> PathBuf {
    root.join("performance-cache").join(CACHE_FILE)
}
/// Runs `job` with the library's face cache, loading it on first use.
fn with_cache<T>(root: &Path, job: impl FnOnce(&mut Cache) -> T) -> DbResult<T> {
    let mut slot = CACHE.lock().map_err(|_| "Face cache unavailable.")?;
    if slot.as_ref().is_none_or(|cache| cache.root != root) {
        let entries = std::fs::read(cache_path(root))
            .ok()
            .and_then(|bytes| decode(&bytes))
            .unwrap_or_default();
        *slot = Some(Cache {
            root: root.to_path_buf(),
            entries,
            dirty: false,
        });
    }
    Ok(job(slot.as_mut().ok_or("Face cache unavailable.")?))
}
fn persist(root: &Path) -> DbResult<()> {
    let _files = crate::library_lock::operation()?;
    let Some(bytes) = with_cache(root, |cache| cache.dirty.then(|| encode(&cache.entries)))? else {
        return Ok(());
    };
    let directory = root.join("performance-cache");
    crate::restore_recovery::kind(&directory, true)?;
    std::fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    let path = cache_path(root);
    crate::restore_recovery::kind(&path, false)?;
    let temp = directory.join(format!("{}.tmp", uuid::Uuid::new_v4()));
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
        std::fs::rename(&temp, &path).map_err(|e| e.to_string())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    result?;
    with_cache(root, |cache| cache.dirty = false)
}

/// Portraits whose current thumbnails have been checked, with their face if one was found.
type Checked = Vec<(String, Option<Vec<f32>>)>;
fn indexed(state: &AppState) -> DbResult<(Checked, usize)> {
    let images = portrait_images(state)?;
    let total = images.len();
    let keys: Vec<(String, Key)> = images
        .into_iter()
        .filter_map(|(id, path)| content_key(&state.root, &path).ok().map(|key| (id, key)))
        .collect();
    let found = with_cache(&state.root, |cache| {
        keys.into_iter()
            .filter_map(|(id, key)| cache.entries.get(&key).map(|v| (id, v.clone())))
            .collect()
    })?;
    Ok((found, total))
}

/// Groups of portraits whose faces probably show the same person, for the duplicate finder,
/// and how many portraits with a face were compared.
pub fn same_person_groups(state: &AppState) -> DbResult<(Vec<Vec<String>>, usize)> {
    let faces: Vec<(String, Vec<f32>)> = indexed(state)?
        .0
        .into_iter()
        .filter_map(|(id, face)| face.map(|f| (id, f)))
        .collect();
    Ok((groups(&faces, LIKELY_DUPLICATE), faces.len()))
}
fn groups(faces: &[(String, Vec<f32>)], threshold: f32) -> Vec<Vec<String>> {
    fn root(parents: &mut [usize], mut i: usize) -> usize {
        while parents[i] != i {
            parents[i] = parents[parents[i]];
            i = parents[i];
        }
        i
    }
    let mut parents: Vec<usize> = (0..faces.len()).collect();
    for i in 0..faces.len() {
        for j in i + 1..faces.len() {
            if dot(&faces[i].1, &faces[j].1) >= threshold {
                let (x, y) = (root(&mut parents, i), root(&mut parents, j));
                parents[x] = y;
            }
        }
    }
    let mut clusters: std::collections::BTreeMap<usize, Vec<String>> = Default::default();
    for (i, (id, _)) in faces.iter().enumerate() {
        let r = root(&mut parents, i);
        clusters.entry(r).or_default().push(id.clone());
    }
    clusters.into_values().filter(|ids| ids.len() > 1).collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceStatus {
    pub model_available: bool,
    pub model_path: String,
    /// Portraits whose current photo has been checked for a face.
    pub checked: usize,
    pub faces: usize,
    pub total: usize,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceIndexReport {
    pub added: usize,
    pub faces: usize,
    pub skipped: usize,
    pub total: usize,
}
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FaceProgress {
    pub done: usize,
    pub total: usize,
}

static JOB: LazyLock<Arc<tokio::sync::Semaphore>> =
    LazyLock::new(|| Arc::new(tokio::sync::Semaphore::new(1)));
async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> DbResult<T> + Send + 'static,
) -> DbResult<T> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|_| "Face search was interrupted. No records were changed.".to_string())?
}

#[tauri::command]
pub async fn face_status(app: tauri::AppHandle) -> DbResult<FaceStatus> {
    blocking(move || {
        let state = app.state::<AppState>();
        let path = model_path(&state.root);
        let (found, total) = indexed(&state)?;
        Ok(FaceStatus {
            model_available: path.is_file(),
            model_path: path.display().to_string(),
            checked: found.len(),
            faces: found.iter().filter(|(_, face)| face.is_some()).count(),
            total,
        })
    })
    .await
}

/// Finds and describes the face in each portrait photo not checked yet.
#[tauri::command]
pub async fn face_index(app: tauri::AppHandle) -> DbResult<FaceIndexReport> {
    let permit = JOB
        .clone()
        .try_acquire_owned()
        .map_err(|_| "Face indexing is already running. Wait for it to finish.".to_string())?;
    blocking(move || {
        let _permit = permit;
        let state = app.state::<AppState>();
        let plan = recogniser(&model_path(&state.root))?;
        detector()?;
        let images = portrait_images(&state)?;
        let total = images.len();
        let threads = std::thread::available_parallelism()
            .map_or(2, |n| n.get())
            .clamp(1, 8);
        let (mut added, mut skipped, mut done) = (0, 0, 0);
        for chunk in images.chunks(threads * 2) {
            let mut work: Vec<(Key, Vec<u8>)> = Vec::new();
            for (_, path) in chunk {
                match read_owned(&state.root, path) {
                    Ok(found) => work.push(found),
                    Err(_) => skipped += 1,
                }
            }
            with_cache(&state.root, |cache| {
                work.retain(|(key, _)| !cache.entries.contains_key(key))
            })?;
            work.dedup_by(|a, b| a.0 == b.0);
            let results: Vec<(Key, DbResult<Option<Vec<f32>>>)> = std::thread::scope(|scope| {
                let handles: Vec<_> = work
                    .iter()
                    .map(|(key, bytes)| {
                        let plan = plan.clone();
                        scope.spawn(move || (*key, describe_photo(&plan, bytes)))
                    })
                    .collect();
                handles
                    .into_iter()
                    .filter_map(|handle| handle.join().ok())
                    .collect()
            });
            with_cache(&state.root, |cache| {
                if cache.entries.len() + results.len() > LIMIT {
                    cache.entries.clear();
                }
                for (key, result) in results {
                    match result {
                        Ok(face) => {
                            cache.entries.insert(key, face);
                            cache.dirty = true;
                            added += 1;
                        }
                        Err(_) => skipped += 1,
                    }
                }
            })?;
            done += chunk.len();
            let _ = app.emit("face-index-progress", FaceProgress { done, total });
        }
        persist(&state.root)?;
        let (found, _) = indexed(&state)?;
        Ok(FaceIndexReport {
            added,
            faces: found.iter().filter(|(_, face)| face.is_some()).count(),
            skipped,
            total,
        })
    })
    .await
}

/// Portraits whose faces probably show the same person as this portrait's, most alike first.
#[tauri::command]
pub async fn face_similar(
    app: tauri::AppHandle,
    id: String,
    limit: usize,
) -> DbResult<Vec<SemanticMatch>> {
    blocking(move || {
        let state = app.state::<AppState>();
        let items = indexed(&state)?.0;
        let own = match items.iter().find(|(item, _)| *item == id) {
            Some((_, Some(face))) => face.clone(),
            Some((_, None)) => return Err("No face was found in this portrait's photo.".into()),
            None => return Err("Index faces before finding this person.".into()),
        };
        let mut found: Vec<SemanticMatch> = items
            .into_iter()
            .filter(|(item, _)| *item != id)
            .filter_map(|(item, face)| {
                let score = dot(&own, face.as_deref()?);
                (score >= SAME_PERSON).then_some(SemanticMatch { id: item, score })
            })
            .collect();
        found.sort_by(|a, b| b.score.total_cmp(&a.score));
        found.truncate(limit.clamp(1, 500));
        Ok(found)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn face(left: f32, top: f32, size: f32, score: f32) -> Face {
        Face {
            left,
            top,
            width: size,
            height: size,
            score,
            landmarks: [[0.0; 2]; 5],
        }
    }

    #[test]
    fn overlapping_detections_keep_the_most_confident() {
        let kept = suppress(vec![
            face(0.0, 0.0, 100.0, 0.8),
            face(5.0, 5.0, 100.0, 0.95),
            face(300.0, 0.0, 50.0, 0.9),
        ]);
        assert_eq!(kept.len(), 2);
        assert_eq!(kept[0].score, 0.95);
        assert_eq!(main_face(&kept).unwrap().score, 0.95);
        assert!(main_face(&[]).is_none());
    }

    #[test]
    fn alignment_maps_landmarks_onto_the_template() {
        // A face rotated by 30 degrees, twice the template size and shifted.
        let (angle, scale) = (30f32.to_radians(), 2.0);
        let moved = TEMPLATE.map(|[x, y]| {
            [
                scale * (x * angle.cos() - y * angle.sin()) + 400.0,
                scale * (x * angle.sin() + y * angle.cos()) + 100.0,
            ]
        });
        let [a, b, tx, ty] = similarity(&moved, &TEMPLATE);
        for (m, t) in moved.iter().zip(TEMPLATE) {
            assert!((a * m[0] - b * m[1] + tx - t[0]).abs() < 1e-2);
            assert!((b * m[0] + a * m[1] + ty - t[1]).abs() < 1e-2);
        }
        // The aligned crop samples the right place: a red dot on the nose lands on the template.
        let mut image = RgbImage::new(800, 600);
        let [nx, ny] = moved[2];
        for y in ny as u32 - 3..ny as u32 + 4 {
            for x in nx as u32 - 3..nx as u32 + 4 {
                image.put_pixel(x, y, image::Rgb([255, 0, 0]));
            }
        }
        let mut subject = face(0.0, 0.0, 1.0, 1.0);
        subject.landmarks = moved;
        let aligned = align(&image, &subject);
        assert_eq!(aligned.dimensions(), (112, 112));
        assert!(aligned.get_pixel(56, 72)[0] > 200);
        assert_eq!(aligned.get_pixel(5, 5)[0], 0);
    }

    #[test]
    fn cache_round_trips_and_rejects_damage() {
        let mut entries = Entries::new();
        entries.insert([1; 32], Some((0..DIM).map(|i| i as f32 / 128.0).collect()));
        entries.insert([2; 32], None);
        let bytes = encode(&entries);
        assert_eq!(decode(&bytes), Some(entries));
        assert_eq!(decode(&bytes[..bytes.len() - 1]), None);
        let mut wrong = bytes.clone();
        wrong[0] = b'X';
        assert_eq!(decode(&wrong), None);
        assert_eq!(decode(b"short"), None);
    }

    #[test]
    fn groups_join_faces_above_the_threshold() {
        let unit = |angle: f32| {
            let mut v = vec![0.0; DIM];
            v[0] = angle.cos();
            v[1] = angle.sin();
            v
        };
        let faces = vec![
            ("a".to_string(), unit(0.0)),
            ("b".to_string(), unit(0.3)),
            ("c".to_string(), unit(1.5)),
            ("d".to_string(), unit(1.6)),
            ("e".to_string(), unit(3.0)),
        ];
        assert_eq!(
            groups(&faces, LIKELY_DUPLICATE),
            vec![vec!["a", "b"], vec!["c", "d"]]
        );
    }

    #[test]
    fn the_built_in_detector_loads_and_ignores_a_blank_photo() {
        let blank = DynamicImage::new_rgb8(300, 400);
        assert!(detect(&blank).unwrap().is_empty());
        assert!(focus(&blank).is_none());
    }

    /// With `ORGANISATION_V3_FACE_FIXTURES` pointing at a folder holding OpenCV Zoo's SFace demo
    /// image (`sface_demo.jpg`) and `ORGANISATION_V3_FACE_MODEL` at the SFace folder, the left
    /// portrait must match only the man on the far right of the group photo.
    #[test]
    fn real_faces_match_the_opencv_reference_when_available() {
        let (Some(fixtures), Some(_)) = (
            std::env::var_os("ORGANISATION_V3_FACE_FIXTURES"),
            std::env::var_os(MODEL_ENV),
        ) else {
            return;
        };
        let demo = image::open(Path::new(&fixtures).join("sface_demo.jpg")).unwrap();
        let left = demo.crop_imm(0, 0, 512, 512);
        let right = demo.crop_imm(512, 0, 512, 512);
        let plan = recogniser(&model_path(Path::new("."))).unwrap();
        let subject = main_face(&detect(&left).unwrap()).unwrap();
        let found = focus(&left).unwrap();
        assert!(
            found.x > 0.4 && found.x < 0.55 && found.y > 0.1 && found.y < 0.25,
            "{found:?}"
        );
        let own = describe(&plan, &left.to_rgb8(), &subject).unwrap();
        let mut group = detect(&right).unwrap();
        group.sort_by(|a, b| a.left.total_cmp(&b.left));
        let scores: Vec<f32> = group
            .iter()
            .map(|f| dot(&own, &describe(&plan, &right.to_rgb8(), f).unwrap()))
            .collect();
        eprintln!("faces {} scores {scores:?}", group.len());
        let (best, top) = scores
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .unwrap();
        assert_eq!(
            best,
            scores.len() - 1,
            "the far-right man should match best"
        );
        // OpenCV scores him 0.75 from the full-size group photo; in this small composite his
        // face is about 35 pixels wide, so the score is lower but still clearly the best.
        assert!(*top > 0.5);
        assert!(scores[..best].iter().all(|s| *s < SAME_PERSON));
        // The same photo at a quarter of its size is still the same person.
        let small = left.resize(128, 128, image::imageops::FilterType::Triangle);
        let again = main_face(&detect(&small).unwrap()).unwrap();
        let score = dot(&own, &describe(&plan, &small.to_rgb8(), &again).unwrap());
        eprintln!("shrunk copy {score}");
        assert!(score > LIKELY_DUPLICATE);
    }
}
