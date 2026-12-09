//! Offline visual search prototype.
//!
//! MobileCLIP-S1 (run with candle on the CPU) turns each app-managed portrait thumbnail and each
//! text query into a 512-number embedding. Embeddings live in a rebuildable cache keyed by the
//! SHA-256 of the thumbnail bytes under `performance-cache`, so the catalogue database, history,
//! backups and restore are untouched. Deleting the cache only means indexing again.
use crate::{
    commands::AppState,
    repository::{db_error, DbResult},
};
use candle_core::{DType, Device, Tensor};
use candle_nn::VarBuilder;
use candle_transformers::models::mobileclip::{div_l2_norm, MobileClipConfig, MobileClipModel};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex},
};
use tauri::{Emitter, Manager};

const MODEL_ENV: &str = "ORGANISATION_V3_SEMANTIC_MODEL";
/// Model folders under `<library>/models`, best first. Libraries that only have MobileCLIP-S1
/// keep using it and its existing index.
const MODELS: [&str; 2] = ["mobileclip2-s2", "mobileclip-s1"];
const WEIGHTS: &str = "open_clip_model.safetensors";
const TOKENIZER: &str = "tokenizer.json";
const CONFIG: &str = "open_clip_config.json";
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

pub(crate) type Key = [u8; 32];

fn ml<T>(result: candle_core::Result<T>) -> DbResult<T> {
    result.map_err(|e| format!("Visual search model error: {e}"))
}

/// The model folder: `ORGANISATION_V3_SEMANTIC_MODEL`, else the best installed one under
/// `<library>/models`, else where MobileCLIP2-S2 belongs.
pub fn model_dir(root: &Path) -> PathBuf {
    if let Some(dir) = std::env::var_os(MODEL_ENV) {
        return PathBuf::from(dir);
    }
    let models = root.join("models");
    MODELS
        .iter()
        .map(|name| models.join(name))
        .find(|dir| model_present(dir))
        .unwrap_or_else(|| models.join(MODELS[0]))
}
/// Names the index file, so embeddings from different models never mix.
fn model_id(dir: &Path) -> String {
    let id: String = dir
        .file_name()
        .map(|name| name.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        .collect();
    if id.is_empty() {
        "model".into()
    } else {
        id
    }
}
fn model_name(dir: &Path) -> String {
    match model_id(dir).as_str() {
        "mobileclip2-s2" => "MobileCLIP2-S2".into(),
        "mobileclip-s1" => "MobileCLIP-S1".into(),
        other => other.into(),
    }
}
/// MobileCLIP-S1 uses the MCi1 image tower; MobileCLIP-S2 and MobileCLIP2-S2 use MCi2.
fn model_config(dir: &Path) -> MobileClipConfig {
    let tower = std::fs::read_to_string(dir.join(CONFIG))
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|config| {
            config["model_cfg"]["vision_cfg"]["timm_model_name"]
                .as_str()
                .map(str::to_owned)
        });
    if tower.as_deref() == Some("fastvit_mci2") {
        MobileClipConfig::s2()
    } else {
        MobileClipConfig::s1()
    }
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
    let model = ml(MobileClipModel::new(vb, &model_config(dir)))?;
    let tokenizer = tokenizers::Tokenizer::from_file(dir.join(TOKENIZER))
        .map_err(|e| format!("Visual search tokenizer cannot be loaded: {e}"))?;
    let engine = Arc::new(Engine { model, tokenizer });
    *slot = Some((dir.to_path_buf(), engine.clone()));
    Ok(engine)
}

/// Shortest side to 256, centre crop, RGB in 0..1 (MobileCLIP uses no mean/std normalisation).
fn pixels(bytes: &[u8]) -> DbResult<Tensor> {
    let image = crate::resize::fill(
        &crate::crops::decode(bytes)?,
        SIZE as u32,
        SIZE as u32,
        crate::resize::Filter::Bilinear,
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
fn cache_path(root: &Path, model: &str) -> PathBuf {
    root.join("performance-cache")
        .join(format!("semantic-{model}.bin"))
}
fn cache(root: &Path, model: &str) -> DbResult<Arc<Mutex<Cache>>> {
    let mut caches = CACHES
        .lock()
        .map_err(|_| "Visual search cache unavailable.")?;
    let path = cache_path(root, model);
    if let Some(cache) = caches.get(&path) {
        return Ok(cache.clone());
    }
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
    caches.insert(path, value.clone());
    Ok(value)
}
fn persist(root: &Path, model: &str) -> DbResult<()> {
    let _files = crate::library_lock::operation()?;
    let cache = cache(root, model)?;
    let mut state = cache
        .lock()
        .map_err(|_| "Visual search cache unavailable.")?;
    if !state.dirty {
        return Ok(());
    }
    let directory = root.join("performance-cache");
    crate::restore_recovery::kind(&directory, true)?;
    std::fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    let path = cache_path(root, model);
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
pub(crate) fn read_owned(root: &Path, path: &str) -> DbResult<(Key, Vec<u8>)> {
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
/// Content keys of thumbnails already read, so repeated lookups skip unchanged files.
type KeyMemo = HashMap<PathBuf, (u64, std::time::SystemTime, Key)>;
static KEYS: LazyLock<Mutex<KeyMemo>> = LazyLock::new(|| Mutex::new(HashMap::new()));
pub(crate) fn content_key(root: &Path, path: &str) -> DbResult<Key> {
    let owned = crate::thumbnails::safe_owned_path(root, path)
        .ok_or("Photo is outside managed storage or unavailable.")?;
    let stamp = std::fs::metadata(&owned)
        .and_then(|meta| Ok((meta.len(), meta.modified()?)))
        .map_err(|_| "Photo is unavailable.")?;
    if let Some((len, modified, key)) = KEYS.lock().ok().and_then(|m| m.get(&owned).copied()) {
        if (len, modified) == stamp {
            return Ok(key);
        }
    }
    let (key, _) = read_owned(root, path)?;
    if let Ok(mut memo) = KEYS.lock() {
        memo.insert(owned, (stamp.0, stamp.1, key));
    }
    Ok(key)
}
pub(crate) fn portrait_images(state: &AppState) -> DbResult<Vec<(String, String)>> {
    let portraits = state.with_db_label("Visual search", |db| Ok(db.snapshot()?.portraits))?;
    Ok(portraits
        .into_iter()
        .filter_map(|p| p.thumbnail_path.map(|t| (p.id, t)))
        .collect())
}
/// A portrait id with the embedding of its current thumbnail.
type Embedded = Vec<(String, Vec<f32>)>;
/// Portraits whose thumbnails are already indexed, and the number of portraits with photos.
fn indexed(state: &AppState, model: &str) -> DbResult<(Embedded, usize)> {
    let images = portrait_images(state)?;
    let total = images.len();
    let cache = cache(&state.root, model)?;
    let mut found = Vec::new();
    for (id, path) in images {
        if let Ok(key) = content_key(&state.root, &path) {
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

/// Look-alike portraits closer than this many count as neighbours for suggestions.
const NEIGHBOURS: usize = 12;
/// A collection is suggested when at least this many neighbours belong to it.
const MIN_VOTES: usize = 2;
/// Neighbours must be at least this similar, and no further than `WINDOW` below the closest.
const FLOOR: f32 = 0.5;
const WINDOW: f32 = 0.2;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CollectionSuggestion {
    pub id: String,
    /// How many of the closest look-alikes are in this collection.
    pub votes: usize,
    pub neighbours: usize,
}

/// Collections that the portrait's closest look-alikes belong to, most shared first. The
/// portrait's own collections are left out.
fn suggest(
    own: &[f32],
    others: Embedded,
    memberships: &HashMap<String, Vec<String>>,
    current: &HashSet<String>,
) -> Vec<CollectionSuggestion> {
    let mut near = rank(own, others, NEIGHBOURS);
    let closest = near.first().map_or(0.0, |m| m.score);
    near.retain(|m| m.score >= FLOOR && m.score >= closest - WINDOW);
    let mut tally: HashMap<&str, (usize, f32)> = HashMap::new();
    for found in &near {
        for tag in memberships.get(&found.id).into_iter().flatten() {
            if !current.contains(tag) {
                let entry = tally.entry(tag).or_default();
                entry.0 += 1;
                entry.1 += found.score;
            }
        }
    }
    let mut suggestions = tally
        .into_iter()
        .filter(|(_, (votes, _))| *votes >= MIN_VOTES)
        .collect::<Vec<_>>();
    suggestions.sort_by(|a, b| b.1 .0.cmp(&a.1 .0).then(b.1 .1.total_cmp(&a.1 .1)));
    suggestions
        .into_iter()
        .take(5)
        .map(|(id, (votes, _))| CollectionSuggestion {
            id: id.to_string(),
            votes,
            neighbours: near.len(),
        })
        .collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SemanticStatus {
    pub model_available: bool,
    pub model_dir: String,
    pub model_name: String,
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
        let (found, total) = indexed(&state, &model_id(&dir))?;
        Ok(SemanticStatus {
            model_available: model_present(&dir),
            model_dir: dir.display().to_string(),
            model_name: model_name(&dir),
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
        let dir = model_dir(&state.root);
        let model = model_id(&dir);
        let engine = engine(&dir)?;
        let images = portrait_images(&state)?;
        let total = images.len();
        let cache = cache(&state.root, &model)?;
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
        persist(&state.root, &model)?;
        let _ = app.emit("semantic-index-progress", SemanticProgress { done, total });
        Ok(SemanticIndexReport {
            added,
            indexed: indexed(&state, &model)?.0.len(),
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
        let dir = model_dir(&state.root);
        let engine = engine(&dir)?;
        let vector = embed_text(&engine, &query)?;
        Ok(rank(&vector, indexed(&state, &model_id(&dir))?.0, limit))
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
        let items = indexed(&state, &model_id(&model_dir(&state.root)))?.0;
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

/// Suggests collections for one portrait from its indexed look-alikes. Without a model, an
/// index or an indexed photo for this portrait there is nothing to suggest.
#[tauri::command]
pub async fn suggest_collections(
    app: tauri::AppHandle,
    id: String,
) -> DbResult<Vec<CollectionSuggestion>> {
    blocking(move || {
        let state = app.state::<AppState>();
        let items = indexed(&state, &model_id(&model_dir(&state.root)))?.0;
        let Some(own) = items
            .iter()
            .find(|(item, _)| *item == id)
            .map(|(_, v)| v.clone())
        else {
            return Ok(Vec::new());
        };
        let pairs = state.with_db_label("Visual search", |db| {
            let mut st = db
                .conn
                .prepare("SELECT portrait_id,tag_id FROM portrait_tags")
                .map_err(db_error)?;
            let rows = st
                .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
                .map_err(db_error)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_error);
            rows
        })?;
        let mut memberships: HashMap<String, Vec<String>> = HashMap::new();
        let mut current = HashSet::new();
        for (portrait, tag) in pairs {
            if portrait == id {
                current.insert(tag);
            } else {
                memberships.entry(portrait).or_default().push(tag);
            }
        }
        let others = items.into_iter().filter(|(item, _)| *item != id).collect();
        Ok(suggest(&own, others, &memberships, &current))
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
        let forget = || CACHES.lock().unwrap().clear();
        {
            let cache = cache(temp.path(), "mobileclip-s1").unwrap();
            let mut state = cache.lock().unwrap();
            state.entries.insert([1u8; 32], vector(0.25));
            state.dirty = true;
        }
        persist(temp.path(), "mobileclip-s1").unwrap();
        forget();
        assert!(cache(temp.path(), "mobileclip-s1")
            .unwrap()
            .lock()
            .unwrap()
            .entries
            .contains_key(&[1u8; 32]));
        // Another model starts with its own, empty index.
        assert!(cache(temp.path(), "mobileclip2-s2")
            .unwrap()
            .lock()
            .unwrap()
            .entries
            .is_empty());
        forget();
        std::fs::write(
            temp.path()
                .join("performance-cache")
                .join("semantic-mobileclip-s1.bin"),
            b"invalid",
        )
        .unwrap();
        assert!(cache(temp.path(), "mobileclip-s1")
            .unwrap()
            .lock()
            .unwrap()
            .entries
            .is_empty());
    }

    #[test]
    fn suggests_collections_shared_by_the_closest_look_alikes() {
        let unit = |angle: f32| {
            let mut v = vec![0.0; DIM];
            v[0] = angle.cos();
            v[1] = angle.sin();
            v
        };
        // Five close look-alikes and many distant portraits.
        let mut others: Embedded = (0..5)
            .map(|i| (format!("near{i}"), unit(0.01 * i as f32)))
            .collect();
        others.extend((0..20).map(|i| (format!("far{i}"), unit(2.0 + 0.01 * i as f32))));
        let tags = |list: &[&str]| list.iter().map(|t| t.to_string()).collect::<Vec<_>>();
        let mut memberships = HashMap::new();
        memberships.insert("near0".into(), tags(&["red", "mine"]));
        memberships.insert("near1".into(), tags(&["red", "blue"]));
        memberships.insert("near2".into(), tags(&["red", "mine"]));
        memberships.insert("near3".into(), tags(&["blue"]));
        memberships.insert("near4".into(), tags(&["solo"]));
        for i in 0..20 {
            memberships.insert(format!("far{i}"), tags(&["distant"]));
        }
        let current = HashSet::from(["mine".to_string()]);
        let found = suggest(&unit(0.0), others, &memberships, &current);
        let ids: Vec<_> = found.iter().map(|s| s.id.as_str()).collect();
        // Distant portraits do not vote, "solo" has one vote and "mine" is already assigned.
        assert_eq!(ids, ["red", "blue"]);
        assert_eq!(found[0].votes, 3);
        assert_eq!(found[0].neighbours, 5);
        assert!(suggest(&unit(0.0), Vec::new(), &memberships, &current).is_empty());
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
    fn prefers_mobileclip2_and_falls_back_to_s1() {
        if std::env::var_os(MODEL_ENV).is_some() {
            return;
        }
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let models = root.join("models");
        assert_eq!(model_dir(root), models.join("mobileclip2-s2"));
        assert!(!model_present(&model_dir(root)));
        let install = |name: &str, tower: &str| {
            let dir = models.join(name);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join(WEIGHTS), b"").unwrap();
            std::fs::write(dir.join(TOKENIZER), b"").unwrap();
            let config =
                format!(r#"{{"model_cfg":{{"vision_cfg":{{"timm_model_name":"{tower}"}}}}}}"#);
            std::fs::write(dir.join(CONFIG), config).unwrap();
            dir
        };
        let s1 = install("mobileclip-s1", "fastvit_mci1");
        assert_eq!(model_dir(root), s1);
        assert_eq!(model_name(&s1), "MobileCLIP-S1");
        assert_eq!(model_id(&s1), "mobileclip-s1");
        let s2 = install("mobileclip2-s2", "fastvit_mci2");
        assert_eq!(model_dir(root), s2);
        assert_eq!(model_name(&s2), "MobileCLIP2-S2");
        assert_eq!(
            format!("{:?}", model_config(&s2)),
            format!("{:?}", MobileClipConfig::s2())
        );
        assert_eq!(
            format!("{:?}", model_config(&s1)),
            format!("{:?}", MobileClipConfig::s1())
        );
        assert_eq!(model_id(Path::new("C:/x/My Model!")), "mymodel");
    }

    /// Runs the real model when `ORGANISATION_V3_SEMANTIC_MODEL` points at a MobileCLIP folder:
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
