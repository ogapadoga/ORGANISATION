use crate::{commands::AppState, models::PortraitInput, repository::DbResult};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, LazyLock, Mutex,
    },
    time::Instant,
};
use tauri::{Emitter, Manager};
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Source {
    Path { path: String },
    Bytes { bytes: Vec<u8> },
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Item {
    pub key: String,
    pub input: PortraitInput,
    pub source: Source,
}
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ItemResult {
    pub key: String,
    pub status: String,
    pub id: Option<String>,
    pub error: Option<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchResult {
    pub results: Vec<ItemResult>,
    pub workers: usize,
    pub elapsed_ms: u128,
}
#[derive(Default)]
struct Job {
    active: AtomicBool,
    cancelled: AtomicBool,
    paused: Mutex<bool>,
    ready: Condvar,
}
type Jobs = HashMap<(PathBuf, String), Arc<Job>>;
static JOBS: LazyLock<Mutex<Jobs>> = LazyLock::new(|| Mutex::new(HashMap::new()));
fn job(root: &std::path::Path, id: &str) -> DbResult<Arc<Job>> {
    uuid::Uuid::parse_str(id).map_err(|_| "Invalid import job identifier.")?;
    let mut jobs = JOBS.lock().map_err(|_| "Import jobs unavailable.")?;
    let key = (root.to_path_buf(), id.to_string());
    if !jobs.contains_key(&key) && jobs.len() >= 32 {
        return Err("Too many unfinished imports. Finish the current import first.".into());
    }
    Ok(jobs.entry(key).or_default().clone())
}
impl Job {
    fn wait(&self) -> DbResult<bool> {
        let mut paused = self
            .paused
            .lock()
            .map_err(|_| "Import pause state unavailable.")?;
        while *paused && !self.cancelled.load(Ordering::Acquire) {
            paused = self
                .ready
                .wait(paused)
                .map_err(|_| "Import wait interrupted.")?;
        }
        Ok(!self.cancelled.load(Ordering::Acquire))
    }
}
struct Active(Arc<Job>);
impl Drop for Active {
    fn drop(&mut self) {
        self.0.active.store(false, Ordering::Release);
    }
}
struct Prepared {
    root: PathBuf,
    path: Option<PathBuf>,
}
impl Drop for Prepared {
    fn drop(&mut self) {
        if let Some(path) = self.path.take() {
            crate::thumbnails::cleanup(&self.root, &path.to_string_lossy());
        }
    }
}
fn prepare(root: PathBuf, source: Source, job: &Job) -> DbResult<Prepared> {
    if job.cancelled.load(Ordering::Acquire) {
        return Err("Import stopped.".into());
    }
    let path = match source {
        Source::Path { path } => {
            let path = PathBuf::from(path);
            let _memory = crate::compute::file_memory(&path)?;
            crate::thumbnails::import(&root, &path)?
        }
        Source::Bytes { bytes } => {
            if bytes.len() > 32 * 1024 * 1024 {
                return Err("Use images up to 32 MB.".into());
            }
            let (w, h) = match image::ImageReader::new(std::io::Cursor::new(&bytes))
                .with_guessed_format()
                .map_err(|e| e.to_string())?
                .into_dimensions()
            {
                Ok(size) => size,
                // HEIC, AVIF, JPEG XL and RAW are measured by the Windows codec.
                Err(_) => crate::photo_formats::dimensions(&bytes)?,
            };
            let _memory = crate::compute::image_memory(w, h, bytes.len())?;
            crate::thumbnails::import_image_bytes(&root, &bytes)?
        }
    };
    Ok(Prepared {
        root,
        path: Some(path),
    })
}
fn commit(
    state: &AppState,
    key: &str,
    mut input: PortraitInput,
    prepared: &mut Prepared,
) -> DbResult<String> {
    input.id = Some(key.to_string());
    let path = prepared
        .path
        .as_ref()
        .ok_or("Missing prepared image.")?
        .clone();
    state.with_db_label("Import portrait", |db| {
        let exists: bool = db
            .conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM portraits WHERE id=?1)",
                [key],
                |r| r.get(0),
            )
            .map_err(crate::repository::db_error)?;
        if exists {
            return Ok(key.to_string());
        }
        let deleted: bool = db
            .conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM portrait_trash WHERE id=?1)",
                [key],
                |r| r.get(0),
            )
            .map_err(crate::repository::db_error)?;
        if deleted {
            return Err(
                "This imported portrait was deleted. Start a new import to create it again.".into(),
            );
        }
        let id = db.save_with_thumbnail(input, Some(&path.to_string_lossy()))?;
        prepared.path = None;
        Ok(id)
    })
}
fn execute(
    state: &AppState,
    job: &Arc<Job>,
    items: Vec<Item>,
    mut progress: impl FnMut(usize, usize),
) -> DbResult<BatchResult> {
    if items.is_empty() || items.len() > 24 {
        return Err("Import batches must contain 1–24 images.".into());
    }
    let mut keys = std::collections::HashSet::new();
    let mut bytes = 0usize;
    for item in &items {
        uuid::Uuid::parse_str(&item.key).map_err(|_| "Invalid import item identifier.")?;
        if !keys.insert(&item.key) || item.input.id.is_some() {
            return Err("Batch import requires unique new portrait identifiers.".into());
        }
        if let Source::Bytes { bytes: data } = &item.source {
            bytes = bytes.saturating_add(data.len());
        }
    }
    if bytes > 32 * 1024 * 1024 {
        return Err("Use at most 32 MB of dropped image bytes per batch.".into());
    }
    if job.active.swap(true, Ordering::AcqRel) {
        return Err("This import job is already running.".into());
    }
    let _active = Active(job.clone());
    let start = Instant::now();
    let pool = crate::compute::pool()?;
    let total = items.len();
    let mut results: Vec<_> = items
        .iter()
        .map(|item| ItemResult {
            key: item.key.clone(),
            status: "pending".into(),
            id: None,
            error: None,
        })
        .collect();
    let mut remaining = items.into_iter();
    let mut offset = 0usize;
    let mut last = start
        .checked_sub(std::time::Duration::from_millis(100))
        .unwrap_or(start);
    while offset < total && job.wait()? {
        let chunk: Vec<_> = remaining.by_ref().take(pool.workers).collect();
        let root = state.root.clone();
        let control = job.clone();
        let prepared = pool.map(chunk, move |item| {
            let result = prepare(root.clone(), item.source, &control);
            (item.key, item.input, result)
        })?;
        let mut failed = false;
        for (key, input, prepared) in prepared {
            if !job.wait()? {
                break;
            }
            let result =
                prepared.and_then(|mut prepared| commit(state, &key, input, &mut prepared));
            match result {
                Ok(id) => {
                    results[offset].status = "saved".into();
                    results[offset].id = Some(id);
                    offset += 1;
                    if last.elapsed().as_millis() >= 100 || offset == total {
                        progress(offset, total);
                        last = Instant::now();
                    }
                }
                Err(error) => {
                    results[offset].status = "error".into();
                    results[offset].error = Some(error);
                    failed = true;
                    break;
                }
            }
        }
        if failed || job.cancelled.load(Ordering::Acquire) {
            break;
        }
    }
    if job.cancelled.load(Ordering::Acquire) {
        for result in &mut results {
            if result.status == "pending" {
                result.status = "cancelled".into();
            }
        }
    }
    progress(offset, total);
    Ok(BatchResult {
        results,
        workers: pool.workers,
        elapsed_ms: crate::compute::elapsed(start),
    })
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    job_id: String,
    completed: usize,
    total: usize,
    workers: usize,
}
#[tauri::command]
pub async fn import_portrait_batch(
    app: tauri::AppHandle,
    job_id: String,
    items: Vec<Item>,
) -> DbResult<BatchResult> {
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        let state = app.state::<AppState>();
        let job = job(&state.root, &job_id)?;
        let workers = crate::compute::pool()?.workers;
        execute(&state, &job, items, |completed, total| {
            if let Err(error) = app.emit(
                "image-import-progress",
                Progress {
                    job_id: job_id.clone(),
                    completed,
                    total,
                    workers,
                },
            ) {
                eprintln!("Import progress delivery: {error}");
            }
        })
    })
    .await
    .map_err(|_| {
        "Image batch interrupted. Retry the same items; saved portraits are retained.".to_string()
    })?
}
#[tauri::command]
pub fn control_image_import(
    state: tauri::State<AppState>,
    job_id: String,
    action: String,
) -> DbResult<()> {
    if action == "finish" {
        let mut jobs = JOBS.lock().map_err(|_| "Import jobs unavailable.")?;
        let key = (state.root.clone(), job_id);
        if jobs
            .get(&key)
            .is_some_and(|job| job.active.load(Ordering::Acquire))
        {
            return Err("Wait for the active import before finishing.".into());
        }
        jobs.remove(&key);
        return Ok(());
    }
    let job = job(&state.root, &job_id)?;
    let mut paused = job
        .paused
        .lock()
        .map_err(|_| "Import pause state unavailable.")?;
    match action.as_str() {
        "pause" => *paused = true,
        "resume" => *paused = false,
        "cancel" => {
            job.cancelled.store(true, Ordering::Release);
            *paused = false;
        }
        _ => return Err("Unknown import control.".into()),
    };
    job.ready.notify_all();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn state(root: &std::path::Path) -> AppState {
        AppState {
            db: Mutex::new(crate::repository::Repository::open(
                &root.join("catalogue.sqlite3"),
            )),
            root: root.to_path_buf(),
            crops: Default::default(),
        }
    }
    fn item(path: &std::path::Path, n: usize) -> Item {
        Item {
            key: uuid::Uuid::new_v4().to_string(),
            input: PortraitInput {
                id: None,
                tag_ids: None,
                section_id: "blush".into(),
                display_name: format!("Item {n}"),
                linked_folder_path: None,
                notes: String::new(),
            },
            source: Source::Path {
                path: path.to_string_lossy().into_owned(),
            },
        }
    }
    #[test]
    fn partial_failure_retry_keeps_order_and_idempotency() {
        let temp = tempfile::tempdir().unwrap();
        let state = state(temp.path());
        let image = temp.path().join("source.jpg");
        image::RgbImage::from_pixel(64, 80, image::Rgb([4, 5, 6]))
            .save(&image)
            .unwrap();
        let before = std::fs::read(&image).unwrap();
        let a = item(&image, 0);
        let key = a.key.clone();
        let retry = item(&image, 1);
        let retry_key = retry.key.clone();
        let invalid = item(&temp.path().join("missing.jpg"), 2);
        let result = execute(
            &state,
            &Arc::new(Job::default()),
            vec![a, invalid, retry],
            |_, _| {},
        )
        .unwrap();
        assert_eq!(
            result
                .results
                .iter()
                .map(|r| r.status.as_str())
                .collect::<Vec<_>>(),
            vec!["saved", "error", "pending"]
        );
        let mut duplicate = item(&image, 0);
        duplicate.key = key;
        let mut retry = item(&image, 1);
        retry.key = retry_key;
        execute(
            &state,
            &Arc::new(Job::default()),
            vec![duplicate, retry],
            |_, _| {},
        )
        .unwrap();
        let snapshot = state.with_db(|db| db.snapshot()).unwrap();
        assert_eq!(
            snapshot
                .portraits
                .iter()
                .map(|p| p.display_name.as_str())
                .collect::<Vec<_>>(),
            vec!["Item 0", "Item 1"]
        );
        assert_eq!(before, std::fs::read(image).unwrap());
        let managed = std::fs::read_dir(temp.path().join("thumbnails"))
            .unwrap()
            .count();
        assert_eq!(managed, 2);
    }
    #[test]
    fn cancellation_after_first_commit_cleans_remaining_prepared_images() {
        let temp = tempfile::tempdir().unwrap();
        let state = state(temp.path());
        let image = temp.path().join("source.jpg");
        image::RgbImage::new(64, 80).save(&image).unwrap();
        let job = Arc::new(Job::default());
        let control = job.clone();
        let result = execute(
            &state,
            &job,
            (0..12).map(|n| item(&image, n)).collect(),
            move |_, _| {
                control.cancelled.store(true, Ordering::Release);
            },
        )
        .unwrap();
        assert_eq!(
            result
                .results
                .iter()
                .filter(|r| r.status == "saved")
                .count(),
            1
        );
        assert_eq!(
            state.with_db(|db| db.snapshot()).unwrap().portraits.len(),
            1
        );
        assert_eq!(
            std::fs::read_dir(temp.path().join("thumbnails"))
                .unwrap()
                .count(),
            1
        );
    }
    #[test]
    fn cancelled_job_commits_nothing_and_cleans_prepared_files() {
        let temp = tempfile::tempdir().unwrap();
        let state = state(temp.path());
        let image = temp.path().join("source.jpg");
        image::RgbImage::new(64, 80).save(&image).unwrap();
        let job = Arc::new(Job::default());
        job.cancelled.store(true, Ordering::Release);
        let result = execute(&state, &job, vec![item(&image, 0)], |_, _| {}).unwrap();
        assert_eq!(result.results[0].status, "cancelled");
        assert!(state
            .with_db(|db| db.snapshot())
            .unwrap()
            .portraits
            .is_empty());
    }
}
