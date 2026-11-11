//! Standalone image viewer with explicit, confirmed Recycle Bin actions. No catalogue connection.
use crate::repository::DbResult;
use crate::viewer_cache::ViewerCache;
use crate::viewer_decode;
use base64::Engine;
use serde::Serialize;
use std::{
    collections::HashSet,
    hash::{DefaultHasher, Hash, Hasher},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};
use tauri::{ipc::Channel, Manager};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    id: String,
    name: String,
    extension: String,
    kind: String,
    bytes: u64,
    modified: u64,
    #[serde(skip)]
    path: PathBuf,
    #[serde(skip)]
    modified_ticks: u64,
    #[serde(skip)]
    created_ticks: u64,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Listing {
    folder: Option<String>,
    parent: Option<String>,
    breadcrumbs: Vec<FolderLocation>,
    entries: Vec<Entry>,
    selected: Option<String>,
    generation: u64,
}
#[derive(Clone, Serialize)]
pub struct FolderLocation {
    name: String,
    path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderRoots {
    desktop: Option<FolderLocation>,
    libraries: Vec<FolderLocation>,
    one_drive: Option<FolderLocation>,
    drives: Vec<FolderLocation>,
}
struct Session {
    listing: Listing,
    launch: Option<PathBuf>,
    requested: u64,
    preview_cancelled: Arc<AtomicBool>,
    pending_delete: Option<PendingDelete>,
}
struct PendingDelete {
    token: String,
    generation: u64,
    targets: Vec<(Entry, crate::image_recycle::Stamp)>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteReview {
    token: String,
    name: String,
    path: String,
    bytes: u64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recycled {
    listing: Listing,
    name: String,
    count: usize,
    delete_warning: Option<String>,
    refresh_warning: Option<String>,
}
struct ViewerState(Mutex<Session>);
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    id: String,
    data: Option<String>,
    error: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    folder_images: Vec<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FullImage {
    path: String,
    name: String,
    width: u32,
    height: u32,
    bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    preview: Option<DisplayPreview>,
    preview_only: bool,
}
#[derive(serde::Deserialize)]
pub struct PreviewSize {
    width: u32,
    height: u32,
}
#[derive(Serialize)]
struct DisplayPreview {
    data: String,
    width: u32,
    height: u32,
}
fn supported(path: &Path) -> bool {
    path.extension()
        .and_then(|s| s.to_str())
        .is_some_and(|ext| {
            ["jpg", "jpeg", "png", "webp"].contains(&ext.to_ascii_lowercase().as_str())
        })
}
pub fn launch_request(
    args: impl IntoIterator<Item = std::ffi::OsString>,
) -> Option<Option<PathBuf>> {
    let args: Vec<_> = args.into_iter().skip(1).collect();
    if args.first().is_some_and(|s| s == "--image-viewer") {
        return Some(args.get(1).map(PathBuf::from));
    }
    args.first()
        .map(PathBuf::from)
        .filter(|path| supported(path))
        .map(Some)
}
fn empty() -> Listing {
    Listing {
        folder: None,
        parent: None,
        breadcrumbs: Vec::new(),
        entries: Vec::new(),
        selected: None,
        generation: 0,
    }
}
fn display(path: &Path) -> String {
    dunce::simplified(path).to_string_lossy().into_owned()
}

#[tauri::command]
pub async fn viewer_folder_roots(app: tauri::AppHandle) -> DbResult<FolderRoots> {
    tauri::async_runtime::spawn_blocking(move || {
        use windows::Win32::Storage::FileSystem::GetLogicalDrives;
        let location = |name: &str, path: PathBuf| FolderLocation {
            name: name.into(),
            path: display(&path),
        };
        let paths = app.path();
        let libraries = [
            ("Pictures", paths.picture_dir()),
            ("Documents", paths.document_dir()),
            ("Downloads", paths.download_dir()),
            ("Music", paths.audio_dir()),
            ("Videos", paths.video_dir()),
        ]
        .into_iter()
        .filter_map(|(name, path)| path.ok().map(|path| location(name, path)))
        .collect();
        let mask = unsafe { GetLogicalDrives() };
        let drives = (0..26)
            .filter(|index| mask & (1 << index) != 0)
            .map(|index| {
                let name = format!("{}:", char::from(b'A' + index as u8));
                location(&name, PathBuf::from(format!("{name}\\")))
            })
            .collect();
        Ok(FolderRoots {
            desktop: paths
                .desktop_dir()
                .ok()
                .map(|path| location("Desktop", path)),
            libraries,
            one_drive: std::env::var_os("OneDrive")
                .map(PathBuf::from)
                .filter(|path| path.is_absolute())
                .map(|path| location("OneDrive", path)),
            drives,
        })
    })
    .await
    .map_err(|_| "Folder locations could not be loaded.".to_string())?
}

#[tauri::command]
pub async fn viewer_subfolders(path: String) -> DbResult<Vec<FolderLocation>> {
    tauri::async_runtime::spawn_blocking(move || {
        if !Path::new(&path).is_absolute() {
            return Err("Choose an absolute folder path.".into());
        }
        let entries =
            std::fs::read_dir(&path).map_err(|e| format!("Cannot open this folder: {e}"))?;
        let mut folders = Vec::new();
        for entry in entries.filter_map(Result::ok) {
            if !entry
                .file_type()
                .is_ok_and(|kind| kind.is_dir() && !kind.is_symlink())
            {
                continue;
            }
            if folders.len() == 10_000 {
                return Err("This folder has too many subfolders to expand.".into());
            }
            folders.push(FolderLocation {
                name: entry.file_name().to_string_lossy().into_owned(),
                path: display(&entry.path()),
            });
        }
        folders.sort_by_cached_key(|folder| folder.name.to_lowercase());
        Ok(folders)
    })
    .await
    .map_err(|_| "Subfolders could not be loaded.".to_string())?
}
fn scan(path: &Path, generation: u64) -> DbResult<Listing> {
    let path = dunce::canonicalize(path)
        .map_err(|_| "This file or folder is unavailable. Choose another image or folder.")?;
    let selected = if path.is_file() {
        Some(path.clone())
    } else {
        None
    };
    let folder = if selected.is_some() {
        path.parent()
            .ok_or("This image has no parent folder.")?
            .to_path_buf()
    } else {
        path
    };
    if !folder.is_dir() {
        return Err("Choose a folder or supported image.".into());
    }
    let mut entries = Vec::new();
    for entry in std::fs::read_dir(&folder).map_err(|e| format!("Cannot read this folder: {e}"))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let kind = entry.file_type().map_err(|e| e.to_string())?;
        if kind.is_symlink() {
            continue;
        }
        if !kind.is_file() && !kind.is_dir() {
            continue;
        }
        if entries.len() >= 10000 {
            return Err(
                "This viewer supports up to 10,000 entries per folder. Choose a smaller folder."
                    .into(),
            );
        }
        let path = entry.path();
        let metadata = match entry.metadata() {
            Ok(value) => value,
            Err(_) => continue,
        };
        entries.push(Entry {
            id: String::new(),
            name: entry.file_name().to_string_lossy().into_owned(),
            extension: if kind.is_dir() {
                String::new()
            } else {
                path.extension()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_ascii_uppercase()
            },
            kind: if kind.is_dir() {
                "folder"
            } else if supported(&path) {
                "image"
            } else if crate::viewer_psd::matches(&path) {
                "psd"
            } else {
                "file"
            }
            .into(),
            bytes: metadata.len(),
            modified: metadata
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_secs()),
            path,
            modified_ticks: {
                use std::os::windows::fs::MetadataExt;
                metadata.last_write_time()
            },
            created_ticks: {
                use std::os::windows::fs::MetadataExt;
                metadata.creation_time()
            },
        });
    }
    entries.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then(a.name.cmp(&b.name))
    });
    let mut selected_id = None;
    for (index, entry) in entries.iter_mut().enumerate() {
        entry.id = index.to_string();
        if selected.as_ref() == Some(&entry.path) {
            selected_id = Some(entry.id.clone());
        }
    }
    let mut breadcrumbs: Vec<_> = folder
        .ancestors()
        .filter(|path| path.has_root())
        .map(|path| {
            let location = display(path);
            let name = match path.file_name() {
                Some(name) => name.to_string_lossy().into_owned(),
                None => location.trim_end_matches('\\').to_owned(),
            };
            FolderLocation {
                name,
                path: location,
            }
        })
        .collect();
    breadcrumbs.reverse();
    Ok(Listing {
        folder: Some(display(&folder)),
        parent: folder.parent().map(display),
        breadcrumbs,
        entries,
        selected: selected_id,
        generation,
    })
}
fn find(session: &Session, id: &str, generation: u64) -> DbResult<Entry> {
    if generation != session.listing.generation {
        return Err("The folder changed. Refresh and try again.".into());
    }
    session
        .listing
        .entries
        .iter()
        .find(|entry| entry.id == id)
        .cloned()
        .ok_or_else(|| "This item is no longer in the folder.".into())
}
fn validate_image(path: &Path) -> DbResult<(PathBuf, u32, u32, u64)> {
    if !supported(path) {
        return Err(
            "View JPG, JPEG, PNG or WebP images. Other files are shown for reference only.".into(),
        );
    }
    let path =
        dunce::canonicalize(path).map_err(|_| "This image is unavailable. Refresh the folder.")?;
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > 32 * 1024 * 1024 {
        return Err("Use a regular image up to 32 MB.".into());
    }
    let mut reader = image::ImageReader::open(&path)
        .map_err(|e| e.to_string())?
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    if !matches!(
        reader.format(),
        Some(image::ImageFormat::Jpeg | image::ImageFormat::Png | image::ImageFormat::WebP)
    ) {
        return Err("This file does not contain a supported image.".into());
    }
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    reader.limits(limits);
    let (w, h) = reader
        .into_dimensions()
        .map_err(|_| "The image header is invalid.")?;
    if w == 0 || h == 0 || w > 8192 || h > 8192 {
        return Err("View images up to 8192 × 8192 pixels.".into());
    }
    Ok((path, w, h, meta.len()))
}
#[tauri::command]
pub async fn viewer_load(app: tauri::AppHandle, path: Option<String>) -> DbResult<Listing> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<ViewerState>();
        let (path, generation) = {
            let mut session = state.0.lock().map_err(|_| "Viewer state unavailable.")?;
            session.preview_cancelled.store(true, Ordering::Relaxed);
            session.requested += 1;
            (
                path.map(PathBuf::from)
                    .or_else(|| session.launch.clone())
                    .or_else(|| session.listing.folder.as_ref().map(PathBuf::from)),
                session.requested,
            )
        };
        let startup = &app.state::<ViewerStartup>().0;
        let listing = match path {
            Some(path) => scan(&path, generation),
            None => match startup.as_deref().filter(|path| path.is_dir()) {
                Some(path) => scan(path, generation),
                None => Ok(Listing {
                    generation,
                    ..empty()
                }),
            },
        };
        let mut session = state.0.lock().map_err(|_| "Viewer state unavailable.")?;
        if session.requested != generation {
            return Err("A newer folder request is already open.".into());
        }
        // On failure the previous listing can resume with a fresh token.
        session.preview_cancelled = Arc::default();
        let listing = listing?;
        session.listing = listing.clone();
        session.launch = None;
        session.pending_delete = None;
        if let Some(window) = app.get_webview_window("main") {
            window
                .set_title(&format!(
                    "{} — ORGANISATION Image Viewer",
                    listing.folder.as_deref().unwrap_or("Open an image")
                ))
                .map_err(|e| e.to_string())?;
        }
        Ok(listing)
    })
    .await
    .map_err(|_| "Folder loading interrupted.".to_string())?
}
#[tauri::command]
pub async fn viewer_folder(
    app: tauri::AppHandle,
    id: String,
    generation: u64,
) -> DbResult<Listing> {
    let entry = {
        let state = app.state::<ViewerState>();
        let session = state.0.lock().map_err(|_| "Viewer state unavailable.")?;
        find(&session, &id, generation)?
    };
    if entry.kind != "folder" {
        return Err("Choose a folder to browse.".into());
    }
    viewer_load(app, Some(display(&entry.path))).await
}
fn encode_thumbnail(
    source: &Path,
    width: u32,
    height: u32,
    cache: Option<&ViewerCache>,
    cancelled: &AtomicBool,
) -> DbResult<String> {
    let stamp = cache.and_then(|_| crate::image_recycle::stamp(source).ok());
    let key = stamp.as_ref().map(|stamp| {
        let mut hasher = DefaultHasher::new();
        (source, stamp, width, height).hash(&mut hasher);
        hasher.finish()
    });
    let data_url = |bytes: &[u8]| {
        format!(
            "data:image/jpeg;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        )
    };
    if let Some(bytes) = cache.and_then(|cache| key.and_then(|key| cache.get(key))) {
        return Ok(data_url(&bytes));
    }
    if cancelled.load(Ordering::Relaxed) {
        return Err("Preview loading cancelled.".into());
    }
    let image = if crate::viewer_psd::matches(source) {
        let path = dunce::canonicalize(source).map_err(|error| error.to_string())?;
        if path != source {
            return Err("PSD preview links are skipped.".into());
        }
        crate::viewer_psd::thumbnail(&path, (width, height), cancelled)?
            .thumbnail(width, height)
            .to_rgb8()
    } else {
        let (path, image_width, image_height, size) = validate_image(source)?;
        let _memory = crate::compute::image_memory(image_width, image_height, size as usize)?;
        match viewer_decode::thumbnail_jpeg(&path, (image_width, image_height), (width, height)) {
            Some(image) => image,
            None => crate::crops::read(&path, viewer_decode::MAX_SOURCE_BYTES)?,
        }
        .thumbnail(width, height)
        .to_rgb8()
    };
    if cancelled.load(Ordering::Relaxed) {
        return Err("Preview loading cancelled.".into());
    }
    let mut bytes = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut bytes, 85)
        .encode_image(&image)
        .map_err(|e| e.to_string())?;
    if let (Some(cache), Some(key)) = (cache, key) {
        if !cancelled.load(Ordering::Relaxed) && crate::image_recycle::stamp(source).ok() == stamp {
            cache.insert(key, &bytes);
        }
    }
    Ok(data_url(&bytes))
}

fn folder_thumbnails(
    folder: &Path,
    cache: Option<&ViewerCache>,
    cancelled: &AtomicBool,
) -> Vec<String> {
    // Skip folder links so drawing a tile never scans a different directory.
    if !dunce::canonicalize(folder).is_ok_and(|resolved| resolved == folder) {
        return Vec::new();
    }
    let Ok(entries) = std::fs::read_dir(folder) else {
        return Vec::new();
    };
    // Limit both directory work and decoding for the visible grid.
    let mut candidates: Vec<_> = entries
        .take(1024)
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let path = entry.path();
            ((supported(&path) || crate::viewer_psd::matches(&path))
                && entry.file_type().is_ok_and(|kind| kind.is_file()))
            .then_some(path)
        })
        .collect();
    candidates.sort_by_cached_key(|path| {
        path.file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase()
    });
    candidates
        .iter()
        .take(12)
        .take_while(|_| !cancelled.load(Ordering::Relaxed))
        .filter_map(|path| encode_thumbnail(path, 240, 180, cache, cancelled).ok())
        .take(4)
        .collect()
}

#[tauri::command]
pub async fn viewer_thumbnails(
    app: tauri::AppHandle,
    ids: Vec<String>,
    generation: u64,
) -> DbResult<Vec<Preview>> {
    load_thumbnails(app, ids, generation, None).await
}

#[tauri::command]
pub async fn viewer_stream_thumbnails(
    app: tauri::AppHandle,
    ids: Vec<String>,
    generation: u64,
    on_preview: Channel<Option<Preview>>,
) -> DbResult<()> {
    load_thumbnails(app, ids, generation, Some(on_preview.clone())).await?;
    on_preview.send(None).map_err(|error| error.to_string())?;
    Ok(())
}

async fn load_thumbnails(
    app: tauri::AppHandle,
    ids: Vec<String>,
    generation: u64,
    on_preview: Option<Channel<Option<Preview>>>,
) -> DbResult<Vec<Preview>> {
    if ids.len() > 48 {
        return Err("Request at most 48 previews at a time.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        let (entries, cancelled) = {
            let state = app.state::<ViewerState>();
            let session = state.0.lock().map_err(|_| "Viewer state unavailable.")?;
            let entries = ids
                .iter()
                .map(|id| find(&session, id, generation))
                .collect::<DbResult<Vec<_>>>()?;
            (entries, Arc::clone(&session.preview_cancelled))
        };
        let cache = app
            .try_state::<Arc<ViewerCache>>()
            .map(|cache| Arc::clone(&cache));
        let previews = crate::compute::pool()?.map(entries, move |entry| {
            if cancelled.load(Ordering::Relaxed) {
                return None;
            }
            let cache = cache.as_deref();
            let mut preview = Preview {
                id: entry.id,
                data: None,
                error: None,
                folder_images: Vec::new(),
            };
            match entry.kind.as_str() {
                "folder" => {
                    preview.folder_images = folder_thumbnails(&entry.path, cache, &cancelled);
                }
                "image" | "psd" => match encode_thumbnail(&entry.path, 320, 240, cache, &cancelled)
                {
                    Ok(data) => preview.data = Some(data),
                    Err(error) => preview.error = Some(error),
                },
                _ => {}
            }
            if cancelled.load(Ordering::Relaxed) {
                return None;
            }
            if let Some(channel) = &on_preview {
                // A closed window may have already discarded its channel.
                let _ = channel.send(Some(preview));
                None
            } else {
                Some(preview)
            }
        })?;
        Ok(previews.into_iter().flatten().collect())
    })
    .await
    .map_err(|_| "Preview loading interrupted.".to_string())?
}
#[tauri::command]
pub async fn viewer_image(
    app: tauri::AppHandle,
    id: String,
    generation: u64,
    preview_size: Option<PreviewSize>,
) -> DbResult<FullImage> {
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        let (entry, cancelled) = {
            let state = app.state::<ViewerState>();
            let session = state.0.lock().map_err(|_| "Viewer state unavailable.")?;
            (
                find(&session, &id, generation)?,
                Arc::clone(&session.preview_cancelled),
            )
        };
        if entry.kind == "psd" {
            let path = dunce::canonicalize(&entry.path).map_err(|e| e.to_string())?;
            if path != entry.path {
                return Err("PSD preview links are skipped.".into());
            }
            let stamp = crate::image_recycle::stamp(&path)?;
            let bounds = preview_size.map_or((2560, 1600), |size| {
                (size.width.clamp(320, 2560), size.height.clamp(320, 1600))
            });
            let decoded = crate::viewer_psd::screen_preview(&path, bounds, &cancelled)?;
            if cancelled.load(Ordering::Relaxed) {
                return Err("A newer folder request is already open.".into());
            }
            let (width, height) = (decoded.width(), decoded.height());
            let _memory = crate::compute::image_memory(width, height, 0)?;
            let mut jpeg = Vec::new();
            image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 88)
                .encode_image(&decoded)
                .map_err(|e| format!("Could not display this PSD: {e}"))?;
            if cancelled.load(Ordering::Relaxed) {
                return Err("A newer folder request is already open.".into());
            }
            return Ok(FullImage {
                path: display(&path),
                name: entry.name,
                width,
                height,
                bytes: stamp.bytes,
                preview: Some(DisplayPreview {
                    data: format!(
                        "data:image/jpeg;base64,{}",
                        base64::engine::general_purpose::STANDARD.encode(jpeg)
                    ),
                    width,
                    height,
                }),
                preview_only: true,
            });
        }
        let (path, width, height, bytes) = validate_image(&entry.path)?;
        let preview = if let Some(size) = preview_size {
            let _memory = crate::compute::image_memory(width, height, bytes as usize)?;
            let bounds = (size.width.clamp(320, 2560), size.height.clamp(320, 1600));
            let preview = if cancelled.load(Ordering::Relaxed) {
                None
            } else {
                viewer_decode::screen_preview(&path, (width, height), bounds)
            };
            preview.map(|preview| DisplayPreview {
                width: preview.width,
                height: preview.height,
                data: format!(
                    "data:{};base64,{}",
                    preview.mime,
                    base64::engine::general_purpose::STANDARD.encode(preview.bytes)
                ),
            })
        } else {
            None
        };
        if cancelled.load(Ordering::Relaxed) {
            return Err("A newer folder request is already open.".into());
        }
        app.asset_protocol_scope()
            .allow_file(&path)
            .map_err(|e| e.to_string())?;
        Ok(FullImage {
            path: display(&path),
            name: entry.name,
            width,
            height,
            bytes,
            preview,
            preview_only: false,
        })
    })
    .await
    .map_err(|_| "Image loading interrupted.".to_string())?
}
#[tauri::command]
pub async fn viewer_copy_files(
    window: tauri::WebviewWindow,
    ids: Vec<String>,
    generation: u64,
) -> DbResult<()> {
    if ids.is_empty()
        || ids.len() > crate::image_clipboard::MAX_FILES
        || ids.iter().collect::<HashSet<_>>().len() != ids.len()
    {
        return Err(format!(
            "Select between 1 and {} files to copy.",
            crate::image_clipboard::MAX_FILES
        ));
    }
    let owner = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        let state = window.state::<ViewerState>();
        let entries = {
            let session = state.0.lock().map_err(|_| "Viewer state unavailable.")?;
            ids.iter()
                .map(|id| find(&session, id, generation))
                .collect::<DbResult<Vec<_>>>()?
        };
        let mut paths = Vec::with_capacity(entries.len());
        for entry in &entries {
            let path = crate::image_clipboard::regular_file(&entry.path)?;
            if path != entry.path {
                return Err("A selected file changed. Refresh the folder and try again.".into());
            }
            paths.push(display(&path));
        }
        let picture = match entries.as_slice() {
            [entry] if entry.kind == "image" => validate_image(&entry.path).ok(),
            _ => None,
        };
        let memory = picture.as_ref().and_then(|(_, width, height, size)| {
            crate::compute::image_memory(*width, *height, *size as usize).ok()
        });
        let dib = if memory.is_some() {
            picture.and_then(|(path, _, _, _)| {
                crate::crops::read(&path, 32 * 1024 * 1024)
                    .ok()
                    .map(|image| crate::image_clipboard::dib_v5(&image.into_rgba8()))
            })
        } else {
            None
        };
        let session = state.0.lock().map_err(|_| "Viewer state unavailable.")?;
        find(&session, &ids[0], generation)?;
        crate::image_clipboard::copy(owner, &paths, dib.as_deref())
    })
    .await
    .map_err(|_| "Copying the files was interrupted.".to_string())?
}

#[tauri::command]
pub async fn viewer_paste_files(
    app: tauri::AppHandle,
    generation: u64,
) -> DbResult<crate::image_clipboard::PasteReport> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<ViewerState>();
        let folder = {
            let session = state.0.lock().map_err(|_| "Viewer state unavailable.")?;
            if session.listing.generation != generation {
                return Err("The folder changed. Open the destination and try again.".into());
            }
            PathBuf::from(
                session
                    .listing
                    .folder
                    .as_ref()
                    .ok_or("Open a destination folder before pasting.")?,
            )
        };
        let paths = crate::image_clipboard::clipboard_files()?;
        let _files = crate::library_lock::exclusive()?;
        crate::image_clipboard::paste(paths, &folder)
    })
    .await
    .map_err(|_| "Pasting the files was interrupted.".to_string())?
}
fn delete_target(
    session: &Session,
    id: &str,
    generation: u64,
) -> DbResult<(Entry, crate::image_recycle::Stamp)> {
    let entry = find(session, id, generation)?;
    if !matches!(entry.kind.as_str(), "image" | "psd") {
        return Err("Select a JPG, JPEG, PNG, WebP or PSD picture. Folders and other files cannot be deleted here.".into());
    }
    let path = dunce::canonicalize(&entry.path)
        .map_err(|_| "This picture is unavailable. Refresh the folder.")?;
    if path != entry.path || crate::image_recycle::protected(&path) {
        return Err("This picture is in protected V1 files or application storage. Use the catalogue controls for catalogue-managed images.".into());
    }
    let stamp = crate::image_recycle::stamp(&path)?;
    if stamp.bytes != entry.bytes
        || stamp.modified != entry.modified_ticks
        || stamp.created != entry.created_ticks
    {
        return Err("This picture changed since the folder was loaded. Refresh the folder before deleting it.".into());
    }
    Ok((entry, stamp))
}
fn prepare_delete(
    session: &mut Session,
    ids: &[String],
    generation: u64,
) -> DbResult<DeleteReview> {
    session.pending_delete = None;
    if ids.is_empty() || ids.len() > 48 || ids.iter().collect::<HashSet<_>>().len() != ids.len() {
        return Err("Select between 1 and 48 distinct pictures.".into());
    }
    let targets = ids
        .iter()
        .map(|id| delete_target(session, id, generation))
        .collect::<DbResult<Vec<_>>>()?;
    let (entry, _) = &targets[0];
    let token = uuid::Uuid::new_v4().to_string();
    let review = DeleteReview {
        token: token.clone(),
        name: entry.name.clone(),
        path: display(&entry.path),
        bytes: entry.bytes,
    };
    session.pending_delete = Some(PendingDelete {
        token,
        generation,
        targets,
    });
    Ok(review)
}
fn confirm_delete(
    session: &mut Session,
    token: &str,
    mut recycle: impl FnMut(&Path) -> DbResult<()>,
) -> DbResult<Recycled> {
    let pending = session
        .pending_delete
        .take()
        .ok_or("This delete confirmation expired. Select the picture and try again.")?;
    if pending.token != token {
        return Err("This delete confirmation expired. Select the picture and try again.".into());
    }
    let validate = |entry: &Entry, expected: &crate::image_recycle::Stamp| -> DbResult<()> {
        let (current, stamp) = delete_target(session, &entry.id, pending.generation)?;
        if stamp != *expected || current.path != entry.path {
            return Err(
                "This picture changed before deletion. Refresh the folder and try again.".into(),
            );
        }
        Ok(())
    };
    // Check the whole selection before making any changes.
    for (entry, stamp) in &pending.targets {
        validate(entry, stamp).map_err(|error| format!("“{}”: {error}", entry.name))?;
    }
    let first = &pending.targets[0].0;
    let folder = first
        .path
        .parent()
        .ok_or("The picture folder is unavailable.")?;
    let mut moved = HashSet::new();
    let mut delete_warning = None;
    for (entry, stamp) in &pending.targets {
        let result = validate(entry, stamp).and_then(|()| recycle(&entry.path));
        if let Err(error) = result {
            if moved.is_empty() {
                return Err(error);
            }
            delete_warning = Some(format!("Stopped at “{}”: {error}", entry.name));
            break;
        }
        moved.insert(entry.id.as_str());
    }
    session.requested += 1;
    let generation = session.requested;
    let (listing, refresh_warning) = match scan(folder, generation) {
        Ok(listing) => (listing, None),
        Err(error) => {
            let mut listing = session.listing.clone();
            listing
                .entries
                .retain(|item| !moved.contains(item.id.as_str()));
            listing.selected = None;
            listing.generation = generation;
            (listing, Some(format!("Could not refresh the folder after moving pictures to the Recycle Bin: {error}")))
        }
    };
    session.listing = listing.clone();
    Ok(Recycled {
        listing,
        name: first.name.clone(),
        count: moved.len(),
        delete_warning,
        refresh_warning,
    })
}
#[tauri::command]
pub async fn viewer_delete_review(
    app: tauri::AppHandle,
    ids: Vec<String>,
    generation: u64,
) -> DbResult<DeleteReview> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<ViewerState>();
        let mut session = state.0.lock().map_err(|_| "Viewer state unavailable.")?;
        prepare_delete(&mut session, &ids, generation)
    })
    .await
    .map_err(|_| "Delete review was interrupted.".to_string())?
}
#[tauri::command]
pub async fn viewer_recycle(app: tauri::AppHandle, token: String) -> DbResult<Recycled> {
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::exclusive()?;
        let state = app.state::<ViewerState>();
        let mut session = state.0.lock().map_err(|_| "Viewer state unavailable.")?;
        confirm_delete(&mut session, &token, crate::image_recycle::recycle)
    })
    .await
    .map_err(|_| "Recycle Bin operation was interrupted.".to_string())?
}
#[tauri::command]
pub fn open_image_viewer(path: Option<String>) -> DbResult<()> {
    let mut command =
        std::process::Command::new(std::env::current_exe().map_err(|e| e.to_string())?);
    command.arg("--image-viewer");
    command.env_remove("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS");
    command.env_remove("WEBVIEW2_USER_DATA_FOLDER");
    if let Some(path) = path {
        command.arg(path);
    }
    command
        .spawn()
        .map_err(|e| format!("Cannot open image viewer: {e}"))?;
    Ok(())
}
struct ViewerStartup(Option<PathBuf>);

pub fn run(
    mut context: tauri::Context<tauri::Wry>,
    launch: Option<PathBuf>,
    startup: Option<PathBuf>,
) {
    context.config_mut().identifier = "com.local.organisation.v3.viewer".into();
    context.config_mut().product_name = Some("ORGANISATION Image Viewer".into());
    if let Some(tauri::utils::config::AppDirectoriesOverride::Root(path)) =
        context.config().app.app_directories_override.clone()
    {
        context.config_mut().app.app_directories_override = Some(
            tauri::utils::config::AppDirectoriesOverride::Root(path.join("image-viewer")),
        );
    }
    let window = &mut context.config_mut().app.windows[0];
    window.title = "ORGANISATION Image Viewer".into();
    window.width = 1440.;
    window.height = 900.;
    window.min_width = Some(800.);
    window.min_height = Some(500.);
    window.url = tauri::WebviewUrl::App("index.html?viewer=1".into());
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if let Some(cache) = app
                .path()
                .app_cache_dir()
                .ok()
                .and_then(|dir| ViewerCache::open(&dir))
            {
                app.manage(Arc::new(cache));
            }
            Ok(())
        })
        .manage(ViewerStartup(startup))
        .manage(ViewerState(Mutex::new(Session {
            listing: empty(),
            launch,
            requested: 0,
            preview_cancelled: Arc::default(),
            pending_delete: None,
        })))
        .invoke_handler(tauri::generate_handler![
            viewer_load,
            viewer_folder,
            viewer_folder_roots,
            viewer_subfolders,
            viewer_thumbnails,
            viewer_stream_thumbnails,
            viewer_image,
            viewer_copy_files,
            viewer_paste_files,
            viewer_delete_review,
            viewer_recycle
        ])
        .run(context)
        .expect("Unable to open ORGANISATION Image Viewer");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cached_thumbnail_survives_reopen_and_changes_when_the_source_changes() {
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("fixture.png");
        let directory = temp.path().join("cache");
        image::RgbImage::from_pixel(24, 24, image::Rgb([220, 0, 0]))
            .save(&source)
            .unwrap();
        let cache = ViewerCache::open(&directory).unwrap();
        let before =
            encode_thumbnail(&source, 320, 240, Some(&cache), &AtomicBool::default()).unwrap();
        drop(cache);
        let cache = ViewerCache::open(&directory).unwrap();
        assert_eq!(
            encode_thumbnail(&source, 320, 240, Some(&cache), &AtomicBool::default()).unwrap(),
            before
        );
        image::RgbImage::from_pixel(37, 24, image::Rgb([0, 80, 220]))
            .save(&source)
            .unwrap();
        assert_ne!(
            encode_thumbnail(&source, 320, 240, Some(&cache), &AtomicBool::default()).unwrap(),
            before
        );
    }

    #[test]
    fn explorer_arguments_are_paths_not_shell_commands() {
        assert_eq!(
            launch_request(["app.exe", "C:\\My Photos\\photo.JPG"].map(Into::into)),
            Some(Some(PathBuf::from("C:\\My Photos\\photo.JPG")))
        );
        assert_eq!(
            launch_request(["app.exe", "--image-viewer"].map(Into::into)),
            Some(None)
        );
        assert_eq!(
            launch_request(["app.exe", "--build-identity"].map(Into::into)),
            None
        );
    }
    #[test]
    fn directory_listing_preserves_originals_and_rejects_stale_ids() {
        let temp = tempfile::tempdir().unwrap();
        let image = temp.path().join("Photo O'Neil 空间.jpg");
        image::RgbImage::new(32, 40).save(&image).unwrap();
        let before = std::fs::read(&image).unwrap();
        std::fs::write(temp.path().join("reference.eps"), b"not executed").unwrap();
        let listing = scan(&image, 7).unwrap();
        assert_eq!(listing.entries.len(), 2);
        let selected = listing.selected.clone().unwrap();
        let state = Session {
            listing,
            launch: None,
            requested: 7,
            preview_cancelled: Arc::default(),
            pending_delete: None,
        };
        assert!(find(&state, &selected, 6).is_err());
        assert!(validate_image(&image).is_ok());
        assert!(validate_image(&temp.path().join("reference.eps")).is_err());
        assert_eq!(std::fs::read(image).unwrap(), before);
    }
    #[test]
    fn malformed_image_is_not_granted_as_an_asset() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("bad.jpg");
        std::fs::write(&path, b"<html>invalid</html>").unwrap();
        assert!(validate_image(&path).is_err());
    }
    fn delete_fixture() -> (tempfile::TempDir, Session, String) {
        let temp = tempfile::tempdir().unwrap();
        let picture = temp.path().join("Delete O'Neil 空间.jpg");
        image::RgbImage::new(32, 40).save(&picture).unwrap();
        std::fs::write(temp.path().join("keep.eps"), b"keep").unwrap();
        std::fs::create_dir(temp.path().join("Folder")).unwrap();
        let listing = scan(&picture, 7).unwrap();
        let id = listing.selected.clone().unwrap();
        (
            temp,
            Session {
                listing,
                launch: None,
                requested: 7,
                preview_cancelled: Arc::default(),
                pending_delete: None,
            },
            id,
        )
    }
    #[test]
    fn recycle_confirmation_is_scoped_single_use_and_refreshes_without_other_changes() {
        let (temp, mut session, id) = delete_fixture();
        let review = prepare_delete(&mut session, &[id], 7).unwrap();
        let source = PathBuf::from(&review.path);
        let bin = temp.path().join("simulated-bin");
        std::fs::create_dir(&bin).unwrap();
        let result = confirm_delete(&mut session, &review.token, |path| {
            std::fs::rename(path, bin.join("saved.jpg")).map_err(|e| e.to_string())
        })
        .unwrap();
        assert_eq!(result.listing.generation, 8);
        assert!(!source.exists());
        assert!(bin.join("saved.jpg").exists());
        assert_eq!(
            std::fs::read(temp.path().join("keep.eps")).unwrap(),
            b"keep"
        );
        assert!(confirm_delete(&mut session, &review.token, |_| panic!(
            "Token replay must not recycle"
        ))
        .is_err());
    }
    #[test]
    fn batch_recycling_reports_partial_success_and_keeps_remaining_files() {
        let (temp, mut session, _) = delete_fixture();
        let first = temp.path().join("Delete O'Neil 空间.jpg");
        let second = temp.path().join("Second.jpg");
        let saved = temp.path().join("saved");
        std::fs::copy(&first, &second).unwrap();
        session.listing = scan(temp.path(), 7).unwrap();
        let ids: Vec<_> = session
            .listing
            .entries
            .iter()
            .filter(|entry| entry.kind == "image")
            .map(|entry| entry.id.clone())
            .collect();
        let review = prepare_delete(&mut session, &ids, 7).unwrap();
        let result = confirm_delete(&mut session, &review.token, |path| {
            if path == first {
                std::fs::rename(path, &saved).map_err(|error| error.to_string())
            } else {
                Err("Recycle Bin unavailable".into())
            }
        })
        .unwrap();
        assert_eq!(result.count, 1);
        assert_eq!(result.listing.generation, 8);
        assert!(result.delete_warning.unwrap().contains("Second.jpg"));
        assert_eq!(
            session
                .listing
                .entries
                .iter()
                .filter(|entry| entry.kind == "image")
                .count(),
            1
        );
        assert!(!first.exists());
        assert!(second.exists());
        assert!(saved.exists());
    }
    #[test]
    fn changed_or_stale_picture_cannot_be_recycled() {
        let (temp, mut session, id) = delete_fixture();
        let review = prepare_delete(&mut session, &[id], 7).unwrap();
        std::fs::write(&review.path, b"changed picture").unwrap();
        assert!(confirm_delete(&mut session, &review.token, |_| panic!(
            "Changed picture must not recycle"
        ))
        .is_err());
        assert_eq!(std::fs::read(&review.path).unwrap(), b"changed picture");
        let listing = scan(temp.path(), 8).unwrap();
        let id = listing
            .entries
            .iter()
            .find(|e| e.kind == "image")
            .unwrap()
            .id
            .clone();
        session.listing = listing;
        session.requested = 8;
        let review = prepare_delete(&mut session, &[id], 8).unwrap();
        session.listing.generation = 9;
        assert!(confirm_delete(&mut session, &review.token, |_| panic!(
            "Stale picture must not recycle"
        ))
        .is_err());
        assert!(Path::new(&review.path).exists());
    }
    #[test]
    fn folders_other_files_protected_storage_and_failed_recycling_preserve_files() {
        let (_temp, mut session, id) = delete_fixture();
        for entry in session.listing.entries.clone() {
            if entry.kind != "image" {
                assert!(prepare_delete(&mut session, &[entry.id], 7).is_err());
            }
        }
        let review = prepare_delete(&mut session, &[id], 7).unwrap();
        let before = std::fs::read(&review.path).unwrap();
        assert!(confirm_delete(&mut session, &review.token, |_| Err(
            "Recycle Bin unavailable".into()
        ))
        .is_err());
        assert_eq!(std::fs::read(&review.path).unwrap(), before);
        assert!(crate::image_recycle::protected(Path::new(
            "C:\\Codex\\ORGANISATION\\photos\\test.jpg"
        )));
        assert!(crate::image_recycle::protected(Path::new(
            "C:\\Users\\OGA\\AppData\\Local\\com.local.organisation.v2\\thumbnails\\test.jpg"
        )));
        assert!(!crate::image_recycle::protected(Path::new(
            "D:\\Pictures\\test.jpg"
        )));
    }
}
