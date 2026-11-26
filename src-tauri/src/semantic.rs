//! Offline visual search prototype.
//!
//! MobileCLIP-S1 (run with candle on the CPU) turns each app-managed portrait thumbnail and each
//! text query into a 512-number embedding. Embeddings live in a rebuildable cache keyed by the
//! SHA-256 of the thumbnail bytes under `performance-cache`, so the catalogue database, history,
//! backups and restore are untouched. Deleting the cache only means indexing again.
use crate::{commands::AppState, repository::DbResult};
use candle_core::{DType, Device, Tensor};
use candle_nn::VarBuilder;
use candle_transformers::models::mobileclip::{div_l2_norm, MobileClipConfig, MobileClipModel};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex},
};
use tauri::{Emitter, Manager};

const MODEL_ENV: &str = "ORGANISATION_V3_SEMANTIC_MODEL";
const MODEL_DIR: &str = "mobileclip-s1";
const WEIGHTS: &str = "open_clip_model.safetensors";
const TOKENIZER: &str = "tokenizer.json";
const CACHE_FILE: &str = "semantic-mobileclip-s1.bin";
/// Version 02 drops caches written by the batched prototype, whose later rows were wrong.
const MAGIC: &[u8; 8] = b"OV3SEM02";
const DIM: usize = 512;
const SIZE: usize = 256;
const CONTEXT: usize = 77;
const START: u32 = 49406;
const END: u32 = 49407;
const LIMIT: usize = 50_000;
/// Images embedded in parallel, one per thread, between progress updates.
const BATCH: usize = 8;
const MAX_FILE: u64 = 32 * 1024 * 1024;

type Key = [u8; 32];

fn ml<T>(result: candle_core::Result<T>) -> DbResult<T> {
    result.map_err(|e| format!("Visual search model error: {e}"))
}

/// The model folder: `ORGANISATION_V3_SEMANTIC_MODEL`, else `<library>/models/mobileclip-s1`.
pub fn model_dir(root: &Path) -> PathBuf {
    std::env::var_os(MODEL_ENV)
        .map(PathBuf::from)
        .unwrap_or_else(|| root.join("models").join(MODEL_DIR))
}
fn model_present(dir: &Path) -> bool {
    dir.join(WEIGHTS).is_file() && dir.join(TOKENIZER).is_file()
}

struct Engine {
    model: MobileClipModel,
    tokenizer: tokenizers::Tokenizer,
}
type LoadedEngine = Option<(PathBuf, Arc<Engine>)>;
static ENGINE: LazyLock<Mutex<LoadedEngine>> = LazyLock::new(|| Mutex::new(None));

fn engine(dir: &Path) -> DbResult<Arc<Engine>> {
    let mut slot = ENGINE
        .lock()
        .map_err(|_| "Visual search model unavailable.")?;
    if let Some((loaded, engine)) = slot.as_ref() {
        if loaded == dir {
            return Ok(engine.clone());
        }
    }
    if !model_present(dir) {
        return Err(format!(
            "The visual search model is not installed. Put {WEIGHTS} and {TOKENIZER} in {}.",
            dir.display()
        ));
    }
    let tensors = ml(candle_core::safetensors::load(
        dir.join(WEIGHTS),
        &Device::Cpu,
    ))?;
    let vb = VarBuilder::from_tensors(tensors, DType::F32, &Device::Cpu);
    let model = ml(MobileClipModel::new(vb, &MobileClipConfig::s1()))?;
    let tokenizer = tokenizers::Tokenizer::from_file(dir.join(TOKENIZER))
        .map_err(|e| format!("Visual search tokenizer cannot be loaded: {e}"))?;
    let engine = Arc::new(Engine { model, tokenizer });
    *slot = Some((dir.to_path_buf(), engine.clone()));
    Ok(engine)
}

/// Shortest side to 256, centre crop, RGB in 0..1 (MobileCLIP uses no mean/std normalisation).
fn pixels(bytes: &[u8]) -> DbResult<Tensor> {
    let image = crate::crops::decode(bytes)?
        .resize_to_fill(
            SIZE as u32,
            SIZE as u32,
            image::imageops::FilterType::Triangle,
        )
        .to_rgb8();
    ml(
        Tensor::from_vec(image.into_raw(), (SIZE, SIZE, 3), &Device::Cpu)
            .and_then(|t| t.permute((2, 0, 1)))
            .and_then(|t| t.to_dtype(DType::F32))
            .and_then(|t| t.affine(1.0 / 255.0, 0.0)),
    )
}
/// Embeds exactly one image. candle 0.11.1's MobileCLIP vision tower is only correct for the
/// first image of a stacked batch (later rows drift to about 0.87 cosine), so never batch.
fn embed_image(engine: &Engine, image: &Tensor) -> DbResult<Vec<f32>> {
    let input = ml(image.unsqueeze(0))?;
    let features = ml(engine.model.get_image_features(&input))?;
    let mut rows = ml(div_l2_norm(&features).and_then(|t| t.to_vec2::<f32>()))?;
    rows.pop().ok_or_else(|| "Photo produced no result.".into())
}
/// One image per thread: candle's CPU convolutions leave most cores idle on a single image.
fn embed_parallel(engine: &Engine, images: &[Tensor]) -> DbResult<Vec<Vec<f32>>> {
    std::thread::scope(|scope| {
        let jobs = images
            .iter()
            .map(|image| scope.spawn(move || embed_image(engine, image)))
            .collect::<Vec<_>>();
        jobs.into_iter()
            .map(|job| {
                job.join()
                    .map_err(|_| "Visual search model stopped unexpectedly.".to_string())?
            })
            .collect()
    })
}
/// OpenCLIP tokens: start, text, end, then zero padding to 77 (the text tower has no causal mask).
fn tokens(tokenizer: &tokenizers::Tokenizer, text: &str) -> DbResult<Vec<u32>> {
    let encoding = tokenizer
        .encode(text, true)
        .map_err(|e| format!("Search text cannot be read: {e}"))?;
    let mut ids = encoding
        .get_ids()
        .iter()
        .copied()
        .filter(|id| *id != START && *id != END)
        .collect::<Vec<_>>();
    ids.truncate(CONTEXT - 2);
    ids.insert(0, START);
    ids.push(END);
    ids.resize(CONTEXT, 0);
    Ok(ids)
}
fn embed_text(engine: &Engine, text: &str) -> DbResult<Vec<f32>> {
    let ids = tokens(&engine.tokenizer, text)?;
    let input = ml(Tensor::new(ids.as_slice(), &Device::Cpu).and_then(|t| t.unsqueeze(0)))?;
    let features = ml(engine.model.get_text_features(&input))?;
    let mut rows = ml(div_l2_norm(&features).and_then(|t| t.to_vec2::<f32>()))?;
    rows.pop()
        .ok_or_else(|| "Search text produced no result.".into())
}

#[derive(Default)]
struct Cache {
    entries: HashMap<Key, Vec<f32>>,
    dirty: bool,
}
type Caches = HashMap<PathBuf, Arc<Mutex<Cache>>>;
static CACHES: LazyLock<Mutex<Caches>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn decode_cache(bytes: &[u8]) -> Option<HashMap<Key, Vec<f32>>> {
    let entry = 32 + DIM * 4;
    let count = u32::from_le_bytes(bytes.get(8..12)?.try_into().ok()?) as usize;
    if bytes.get(..8)? != MAGIC || count > LIMIT || bytes.len() != 12 + count * entry {
        return None;
    }
    let mut entries = HashMap::with_capacity(count);
    for chunk in bytes[12..].chunks_exact(entry) {
        let key: Key = chunk[..32].try_into().ok()?;
        let vector = chunk[32..]
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
            .collect::<Vec<_>>();
        if vector.iter().any(|v| !v.is_finite()) {
            return None;
        }
        entries.insert(key, vector);
    }
    Some(entries)
}
fn encode_cache(entries: &HashMap<Key, Vec<f32>>) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(12 + entries.len() * (32 + DIM * 4));
    bytes.extend_from_slice(MAGIC);
    bytes.extend_from_slice(&(entries.len() as u32).to_le_bytes());
    for (key, vector) in entries {
        bytes.extend_from_slice(key);
        for v in vector {
            bytes.extend_from_slice(&v.to_le_bytes());
        }
    }
    bytes
}
fn cache(root: &Path) -> DbResult<Arc<Mutex<Cache>>> {
    let mut caches = CACHES
        .lock()
        .map_err(|_| "Visual search cache unavailable.")?;
    if let Some(cache) = caches.get(root) {
        return Ok(cache.clone());
    }
    let path = root.join("performance-cache").join(CACHE_FILE);
    let mut value = Cache::default();
    let limit = (12 + LIMIT * (32 + DIM * 4)) as u64;
    if crate::restore_recovery::kind(&path, false)
        .is_ok_and(|m| m.is_some_and(|m| m.len() <= limit))
    {
        if let Some(entries) = std::fs::read(&path).ok().and_then(|b| decode_cache(&b)) {
            value.entries = entries;
        }
    }
    if caches.len() >= 16 {
        caches.clear();
    }
    let value = Arc::new(Mutex::new(value));
    caches.insert(root.to_path_buf(), value.clone());
    Ok(value)
}
fn persist(root: &Path) -> DbResult<()> {
    let _files = crate::library_lock::operation()?;
    let cache = cache(root)?;
    let mut state = cache
        .lock()
        .map_err(|_| "Visual search cache unavailable.")?;
    if !state.dirty {
        return Ok(());
    }
    let directory = root.join("performance-cache");
    crate::restore_recovery::kind(&directory, true)?;
    std::fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    let path = directory.join(CACHE_FILE);
    crate::restore_recovery::kind(&path, false)?;
    let temp = directory.join(format!("{}.tmp", uuid::Uuid::new_v4()));
    let bytes = encode_cache(&state.entries);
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
            eprintln!("Visual search temporary cleanup: {error}");
        }
    } else {
        state.dirty = false;
    }
    result
}

/// Reads one app-managed thumbnail and its content key.
fn read_owned(root: &Path, path: &str) -> DbResult<(Key, Vec<u8>)> {
    let _files = crate::library_lock::operation()?;
    let path = crate::thumbnails::safe_owned_path(root, path)
        .ok_or("Photo is outside managed storage or unavailable.")?;
    let mut bytes = Vec::new();
    std::fs::File::open(path)
        .map_err(|_| "Photo is unavailable.")?
        .take(MAX_FILE + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "Unable to read managed photo.")?;
    if bytes.len() as u64 > MAX_FILE {
        return Err("Photo exceeds image size limit.".into());
    }
    Ok((Sha256::digest(&bytes).into(), bytes))
}
fn portrait_images(state: &AppState) -> DbResult<Vec<(String, String)>> {
    let portraits = state.with_db_label("Visual search", |db| Ok(db.snapshot()?.portraits))?;
    Ok(portraits
        .into_iter()
        .filter_map(|p| p.thumbnail_path.map(|t| (p.id, t)))
        .collect())
}
/// A portrait id with the embedding of its current thumbnail.
type Embedded = Vec<(String, Vec<f32>)>;
/// Portraits whose thumbnails are already indexed, and the number of portraits with photos.
fn indexed(state: &AppState) -> DbResult<(Embedded, usize)> {
    let images = portrait_images(state)?;
    let total = images.len();
    let cache = cache(&state.root)?;
    let mut found = Vec::new();
    for (id, path) in images {
        if let Ok((key, _)) = read_owned(&state.root, &path) {
            let entries = cache
                .lock()
                .map_err(|_| "Visual search cache unavailable.")?;
            if let Some(vector) = entries.entries.get(&key) {
                found.push((id, vector.clone()));
            }
        }
    }
    Ok((found, total))
}
fn rank(query: &[f32], items: Embedded, limit: usize) -> Vec<SemanticMatch> {
    let mut scored = items
        .into_iter()
        .map(|(id, v)| SemanticMatch {
            score: v.iter().zip(query).map(|(a, b)| a * b).sum(),
            id,
        })
        .collect::<Vec<_>>();
    scored.sort_by(|a, b| b.score.total_cmp(&a.score));
    scored.truncate(limit.clamp(1, 500));
    scored
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SemanticStatus {
    pub model_available: bool,
    pub model_dir: String,
    pub indexed: usize,
    pub total: usize,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SemanticIndexReport {
    pub added: usize,
    pub indexed: usize,
    pub skipped: usize,
    pub total: usize,
}
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SemanticProgress {
    pub done: usize,
    pub total: usize,
}
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SemanticMatch {
    pub id: String,
    pub score: f32,
}

static JOB: LazyLock<Arc<tokio::sync::Semaphore>> =
    LazyLock::new(|| Arc::new(tokio::sync::Semaphore::new(1)));
async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> DbResult<T> + Send + 'static,
) -> DbResult<T> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|_| "Visual search was interrupted. No records were changed.".to_string())?
}

#[tauri::command]
pub async fn semantic_status(app: tauri::AppHandle) -> DbResult<SemanticStatus> {
    blocking(move || {
        let state = app.state::<AppState>();
        let dir = model_dir(&state.root);
        let (found, total) = indexed(&state)?;
        Ok(SemanticStatus {
            model_available: model_present(&dir),
            model_dir: dir.display().to_string(),
            indexed: found.len(),
            total,
        })
    })
    .await
}

#[tauri::command]
pub async fn semantic_index(app: tauri::AppHandle) -> DbResult<SemanticIndexReport> {
    let permit = JOB
        .clone()
        .try_acquire_owned()
        .map_err(|_| "Visual indexing is already running. Wait for it to finish.".to_string())?;
    blocking(move || {
        let _permit = permit;
        let state = app.state::<AppState>();
        let engine = engine(&model_dir(&state.root))?;
        let images = portrait_images(&state)?;
        let total = images.len();
        let cache = cache(&state.root)?;
        let (mut added, mut skipped, mut done) = (0, 0, 0);
        let mut pending: Vec<(Key, Tensor)> = Vec::new();
        let flush = |pending: &mut Vec<(Key, Tensor)>| -> DbResult<usize> {
            if pending.is_empty() {
                return Ok(0);
            }
            let tensors = pending.iter().map(|(_, t)| t.clone()).collect::<Vec<_>>();
            let vectors = embed_parallel(&engine, &tensors)?;
            let mut state = cache
                .lock()
                .map_err(|_| "Visual search cache unavailable.")?;
            if state.entries.len() + pending.len() > LIMIT {
                state.entries.clear();
            }
            let count = pending.len();
            for ((key, _), vector) in pending.drain(..).zip(vectors) {
                state.entries.insert(key, vector);
            }
            state.dirty = true;
            Ok(count)
        };
        for (_, path) in images {
            done += 1;
            match read_owned(&state.root, &path) {
                Ok((key, bytes)) => {
                    let known = cache
                        .lock()
                        .map_err(|_| "Visual search cache unavailable.")?
                        .entries
                        .contains_key(&key)
                        || pending.iter().any(|(k, _)| *k == key);
                    if !known {
                        match pixels(&bytes) {
                            Ok(tensor) => pending.push((key, tensor)),
                            Err(_) => skipped += 1,
                        }
                    }
                }
                Err(_) => skipped += 1,
            }
            if pending.len() >= BATCH {
                added += flush(&mut pending)?;
                let _ = app.emit("semantic-index-progress", SemanticProgress { done, total });
            }
        }
        added += flush(&mut pending)?;
        persist(&state.root)?;
        let _ = app.emit("semantic-index-progress", SemanticProgress { done, total });
        Ok(SemanticIndexReport {
            added,
            indexed: indexed(&state)?.0.len(),
            skipped,
            total,
        })
    })
    .await
}

#[tauri::command]
pub async fn semantic_search(
    app: tauri::AppHandle,
    query: String,
    limit: usize,
) -> DbResult<Vec<SemanticMatch>> {
    let query = query.trim().to_string();
    if query.is_empty() || query.chars().count() > 300 {
        return Err("Describe what to find in 1 to 300 characters.".into());
    }
    blocking(move || {
        let state = app.state::<AppState>();
        let engine = engine(&model_dir(&state.root))?;
        let vector = embed_text(&engine, &query)?;
        Ok(rank(&vector, indexed(&state)?.0, limit))
    })
    .await
}

#[tauri::command]
pub async fn semantic_similar(
    app: tauri::AppHandle,
    id: String,
    limit: usize,
) -> DbResult<Vec<SemanticMatch>> {
    blocking(move || {
        let state = app.state::<AppState>();
        let items = indexed(&state)?.0;
        let vector = items
            .iter()
            .find(|(item, _)| *item == id)
            .map(|(_, v)| v.clone())
            .ok_or("Index this portrait's photo before finding similar portraits.")?;
        let others = items.into_iter().filter(|(item, _)| *item != id).collect();
        Ok(rank(&vector, others, limit))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vector(seed: f32) -> Vec<f32> {
        (0..DIM).map(|i| (i as f32 * seed).sin()).collect()
    }

    #[test]
    fn cache_round_trips_and_rejects_damage() {
        let mut entries = HashMap::new();
        entries.insert([7u8; 32], vector(0.5));
        entries.insert([9u8; 32], vector(1.5));
        let bytes = encode_cache(&entries);
        assert_eq!(decode_cache(&bytes), Some(entries));
        assert_eq!(decode_cache(&bytes[..bytes.len() - 1]), None);
        let mut wrong = bytes.clone();
        wrong[0] = b'X';
        assert_eq!(decode_cache(&wrong), None);
        let mut nan = bytes;
        nan[12 + 32..12 + 36].copy_from_slice(&f32::NAN.to_le_bytes());
        assert_eq!(decode_cache(&nan), None);
        assert_eq!(decode_cache(b"short"), None);
    }

    #[test]
    fn cache_survives_restart_and_ignores_corruption() {
        let temp = tempfile::tempdir().unwrap();
        {
            let cache = cache(temp.path()).unwrap();
            let mut state = cache.lock().unwrap();
            state.entries.insert([1u8; 32], vector(0.25));
            state.dirty = true;
        }
        persist(temp.path()).unwrap();
        CACHES.lock().unwrap().remove(temp.path());
        assert!(cache(temp.path())
            .unwrap()
            .lock()
            .unwrap()
            .entries
            .contains_key(&[1u8; 32]));
        CACHES.lock().unwrap().remove(temp.path());
        std::fs::write(
            temp.path().join("performance-cache").join(CACHE_FILE),
            b"invalid",
        )
        .unwrap();
        assert!(cache(temp.path())
            .unwrap()
            .lock()
            .unwrap()
            .entries
            .is_empty());
    }

    #[test]
    fn rank_orders_by_cosine_and_clamps_limit() {
        let query = vec![1.0, 0.0];
        let items = vec![
            ("low".into(), vec![0.0, 1.0]),
            ("high".into(), vec![1.0, 0.0]),
            ("mid".into(), vec![0.7, 0.7]),
        ];
        let ranked = rank(&query, items.clone(), 2);
        assert_eq!(
            ranked.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(),
            ["high", "mid"]
        );
        assert_eq!(rank(&query, items, 0).len(), 1);
    }

    #[test]
    fn model_folder_defaults_inside_the_library() {
        if std::env::var_os(MODEL_ENV).is_none() {
            let root = Path::new("library");
            assert_eq!(model_dir(root), root.join("models").join(MODEL_DIR));
            assert!(!model_present(&model_dir(root)));
        }
    }

    /// Runs the real model when `ORGANISATION_V3_SEMANTIC_MODEL` points at MobileCLIP-S1:
    /// a red square must match "a red square" better than "a green square", and vice versa.
    #[test]
    fn real_model_matches_colours_to_text_when_installed() {
        let Some(dir) = std::env::var_os(MODEL_ENV).map(PathBuf::from) else {
            return;
        };
        let engine = engine(&dir).unwrap();
        let ids = tokens(&engine.tokenizer, "a red square").unwrap();
        assert_eq!(ids.len(), CONTEXT);
        assert_eq!(ids[0], START);
        assert!(ids.contains(&END));
        let png = |rgb: [u8; 3]| {
            let mut bytes = Vec::new();
            image::RgbImage::from_pixel(64, 64, image::Rgb(rgb))
                .write_to(
                    &mut std::io::Cursor::new(&mut bytes),
                    image::ImageFormat::Png,
                )
                .unwrap();
            pixels(&bytes).unwrap()
        };
        let tensors = [png([220, 20, 20]), png([20, 200, 40])];
        let images = embed_parallel(&engine, &tensors).unwrap();
        assert_eq!(images.len(), 2);
        assert_eq!(images[0].len(), DIM);
        // Parallel results must equal each image embedded alone, in the original order.
        for (tensor, parallel) in tensors.iter().zip(&images) {
            let alone = embed_image(&engine, tensor).unwrap();
            assert!(alone
                .iter()
                .zip(parallel)
                .all(|(x, y)| (x - y).abs() < 1e-5));
        }
        let red = embed_text(&engine, "a red square").unwrap();
        let green = embed_text(&engine, "a green square").unwrap();
        let dot = |a: &[f32], b: &[f32]| a.iter().zip(b).map(|(x, y)| x * y).sum::<f32>();
        assert!(dot(&images[0], &red) > dot(&images[0], &green));
        assert!(dot(&images[1], &green) > dot(&images[1], &red));
    }
}
