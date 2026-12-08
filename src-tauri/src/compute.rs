//! Process-wide bounded compute executor. UI image jobs take queue priority.
use crate::repository::DbResult;
use std::{
    collections::VecDeque,
    sync::{Arc, Condvar, LazyLock, Mutex},
    time::Instant,
};
type Work = Box<dyn FnOnce() + Send>;
const MEMORY: usize = 4 * 1024 * 1024 * 1024;
const QUEUED: usize = 64;
struct Queue {
    foreground: VecDeque<Work>,
    background: VecDeque<Work>,
}
struct Shared {
    queue: Mutex<Queue>,
    ready: Condvar,
    space: Condvar,
}
pub struct Pool {
    shared: Arc<Shared>,
    pub workers: usize,
}
impl Pool {
    fn new(workers: usize) -> DbResult<Self> {
        let shared = Arc::new(Shared {
            queue: Mutex::new(Queue {
                foreground: VecDeque::new(),
                background: VecDeque::new(),
            }),
            ready: Condvar::new(),
            space: Condvar::new(),
        });
        for i in 0..workers {
            let shared = shared.clone();
            std::thread::Builder::new()
                .name(format!("org-compute-{i}"))
                .spawn(move || loop {
                    let work = {
                        let Ok(mut queue) = shared.queue.lock() else {
                            return;
                        };
                        while queue.foreground.is_empty() && queue.background.is_empty() {
                            let Ok(next) = shared.ready.wait(queue) else {
                                return;
                            };
                            queue = next;
                        }
                        let work = queue
                            .foreground
                            .pop_front()
                            .or_else(|| queue.background.pop_front());
                        shared.space.notify_one();
                        work
                    };
                    if let Some(work) = work {
                        work();
                    }
                })
                .map_err(|e| format!("Cannot start CPU workers: {e}"))?;
        }
        Ok(Self { shared, workers })
    }
    fn submit(&self, foreground: bool, work: Work) -> DbResult<()> {
        let mut queue = self
            .shared
            .queue
            .lock()
            .map_err(|_| "CPU queue needs an application restart.")?;
        while queue.foreground.len() + queue.background.len() >= QUEUED {
            queue = self
                .shared
                .space
                .wait(queue)
                .map_err(|_| "CPU queue interrupted.")?;
        }
        if foreground {
            queue.foreground.push_back(work)
        } else {
            queue.background.push_back(work)
        }
        self.shared.ready.notify_one();
        Ok(())
    }
    pub fn map<T, R, F>(&self, items: Vec<T>, work: F) -> DbResult<Vec<R>>
    where
        T: Send + 'static,
        R: Send + 'static,
        F: Fn(T) -> R + Send + Sync + 'static,
    {
        let count = items.len();
        let (send, receive) = std::sync::mpsc::channel();
        let work = Arc::new(work);
        for (index, item) in items.into_iter().enumerate() {
            let send = send.clone();
            let work = work.clone();
            self.submit(
                false,
                Box::new(move || {
                    let result =
                        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| work(item)))
                            .map_err(|_| {
                                "An image worker failed; retry this operation.".to_string()
                            });
                    // A disconnected receiver owns cancellation/cleanup of returned values.
                    if let Err(error) = send.send((index, result)) {
                        drop(error.0);
                    }
                }),
            )?;
        }
        drop(send);
        let mut results = Vec::with_capacity(count);
        for result in receive {
            results.push(result);
        }
        if results.len() != count {
            return Err("CPU workers did not finish every image.".into());
        }
        results.sort_by_key(|(index, _)| *index);
        results.into_iter().map(|(_, result)| result).collect()
    }
    fn foreground<T, F>(&self, work: F) -> DbResult<T>
    where
        T: Send + 'static,
        F: FnOnce() -> DbResult<T> + Send + 'static,
    {
        let (send, receive) = std::sync::mpsc::sync_channel(1);
        self.submit(
            true,
            Box::new(move || {
                let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    let _memory = memory(1024 * 1024 * 1024)?;
                    work()
                }))
                .unwrap_or_else(|_| {
                    Err("Image editing was interrupted; retry the operation.".into())
                });
                if let Err(error) = send.send(result) {
                    drop(error.0);
                }
            }),
        )?;
        receive
            .recv()
            .map_err(|_| "Image worker interrupted.".to_string())?
    }
}
static POOL: LazyLock<DbResult<Pool>> = LazyLock::new(|| {
    let available = std::thread::available_parallelism().map_or(4, usize::from);
    let workers = std::env::var("ORGANISATION_V3_CPU_WORKERS")
        .ok()
        .and_then(|s| s.parse::<usize>().ok())
        .filter(|n| (1..=24).contains(n))
        .unwrap_or(available.min(24));
    Pool::new(workers)
});
pub fn pool() -> DbResult<&'static Pool> {
    POOL.as_ref().map_err(Clone::clone)
}
pub fn spawn_foreground<T, F>(work: F) -> tauri::async_runtime::JoinHandle<DbResult<T>>
where
    T: Send + 'static,
    F: FnOnce() -> DbResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        // Take the shared file barrier before entering the executor. Workers
        // must not wait for this barrier while a batch already holds it.
        let _files = crate::library_lock::operation()?;
        pool()?.foreground(work)
    })
}
static MEMORY_USED: Mutex<usize> = Mutex::new(0);
static MEMORY_READY: Condvar = Condvar::new();
pub struct MemoryPermit(usize);
impl Drop for MemoryPermit {
    fn drop(&mut self) {
        if let Ok(mut used) = MEMORY_USED.lock() {
            *used = used.saturating_sub(self.0);
            MEMORY_READY.notify_all();
        }
    }
}
pub fn memory(bytes: usize) -> DbResult<MemoryPermit> {
    let bytes = bytes.clamp(16 * 1024 * 1024, MEMORY);
    let mut used = MEMORY_USED
        .lock()
        .map_err(|_| "Image memory budget unavailable.")?;
    while *used > MEMORY - bytes {
        used = MEMORY_READY
            .wait(used)
            .map_err(|_| "Image memory wait interrupted.")?;
    }
    *used += bytes;
    Ok(MemoryPermit(bytes))
}
pub fn image_memory(width: u32, height: u32, encoded: usize) -> DbResult<MemoryPermit> {
    if width == 0 || height == 0 || width > 8192 || height > 8192 {
        return Err("Use images up to 8192 × 8192 pixels.".into());
    }
    memory(
        (width as usize * height as usize)
            .saturating_mul(16)
            .saturating_add(encoded.saturating_mul(2)),
    )
}
pub fn file_memory(path: &std::path::Path) -> DbResult<MemoryPermit> {
    let size = std::fs::metadata(path)
        .map_err(|e| format!("Image unavailable: {e}"))?
        .len();
    if size > crate::photo_formats::max_bytes(path) {
        return Err(
            if crate::photo_formats::max_bytes(path) > crate::photo_formats::MAX_BYTES {
                "Use camera RAW files up to 128 MB."
            } else {
                "Use images up to 32 MB."
            }
            .into(),
        );
    }
    let (w, h) = if crate::photo_formats::uses_windows(path) {
        crate::photo_formats::file_dimensions(path)?
    } else {
        image::ImageReader::open(path)
            .map_err(|e| e.to_string())?
            .with_guessed_format()
            .map_err(|e| e.to_string())?
            .into_dimensions()
            .map_err(|e| e.to_string())?
    };
    image_memory(w, h, size as usize)
}
pub fn elapsed(start: Instant) -> u128 {
    start.elapsed().as_millis()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ordered_parallel_results_and_panic_recovery() {
        let pool = Pool::new(4).unwrap();
        let active = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let peak = active.clone();
        let barrier = Arc::new(std::sync::Barrier::new(4));
        let values = pool
            .map((0..4).collect(), move |n| {
                peak.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                barrier.wait();
                std::thread::sleep(std::time::Duration::from_millis((4 - n) * 2));
                n * n
            })
            .unwrap();
        assert_eq!(values, vec![0, 1, 4, 9]);
        assert_eq!(active.load(std::sync::atomic::Ordering::SeqCst), 4);
        assert!(pool.map(vec![1], |_| panic!("fixture panic")).is_err());
        assert_eq!(pool.map(vec![7], |n| n + 1).unwrap(), vec![8]);
    }
}
