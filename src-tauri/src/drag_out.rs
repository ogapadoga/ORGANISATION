//! Drag portrait photos out to Explorer, chat apps or editors.
//!
//! Each photo is copied to a fresh temporary folder under a name made from the person's name,
//! and Windows performs a copy-only shell drag of those copies. The app's own media is never
//! offered to the drop target, so a drop can neither move nor rename it.

use crate::{commands::AppState, repository::DbResult};
use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use tauri::Manager;

const FOLDER: &str = "ORGANISATION V3 drag";
/// Drop targets may read a file some time after the drop (uploads, chat previews).
const KEEP: Duration = Duration::from_secs(60 * 60);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DragItem {
    id: String,
    /// A specific app-managed photo (an album photo in the profile); otherwise the cover.
    path: Option<String>,
}

/// A Windows file name from a person's name.
fn file_stem(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                ' '
            } else {
                c
            }
        })
        .collect();
    let mut stem = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    stem = stem.chars().take(120).collect();
    let stem = stem.trim_end_matches(['.', ' ']).to_string();
    let reserved = matches!(
        stem.split('.')
            .next()
            .unwrap_or("")
            .to_ascii_uppercase()
            .as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    );
    if stem.is_empty() {
        "Portrait".into()
    } else if reserved {
        format!("{stem} portrait")
    } else {
        stem
    }
}

/// Removes earlier drag folders once their drop targets have had time to read them.
fn tidy(parent: &Path) {
    let Ok(entries) = std::fs::read_dir(parent) else {
        return;
    };
    for entry in entries.flatten() {
        let old = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|modified| SystemTime::now().duration_since(modified).ok())
            .is_some_and(|age| age > KEEP);
        let ours = uuid::Uuid::parse_str(&entry.file_name().to_string_lossy()).is_ok();
        if old && ours && entry.file_type().is_ok_and(|t| t.is_dir()) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

/// Copies the photos into `parent/<uuid>/Name.ext`, numbering repeated names.
fn stage(parent: &Path, photos: &[(String, PathBuf)]) -> DbResult<Vec<PathBuf>> {
    tidy(parent);
    let folder = parent.join(uuid::Uuid::new_v4().to_string());
    std::fs::create_dir_all(&folder)
        .map_err(|e| format!("Unable to prepare the photos for dragging: {e}"))?;
    let mut staged = Vec::new();
    for (name, source) in photos {
        let ext = source
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("jpg")
            .to_ascii_lowercase();
        let stem = file_stem(name);
        let mut target = folder.join(format!("{stem}.{ext}"));
        let mut number = 2;
        while staged.contains(&target) {
            target = folder.join(format!("{stem} ({number}).{ext}"));
            number += 1;
        }
        std::fs::copy(source, &target)
            .map_err(|e| format!("Unable to prepare {name} for dragging: {e}"))?;
        staged.push(target);
    }
    Ok(staged)
}

/// Copy-only shell drag of `files`; true when something accepted the drop.
#[cfg(windows)]
fn shell_drag(window: isize, files: &[PathBuf]) -> DbResult<bool> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::IDataObject;
    use windows::Win32::System::Ole::{OleInitialize, DROPEFFECT_COPY, DROPEFFECT_NONE};
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    use windows::Win32::UI::Shell::{
        BHID_DataObject, Common::ITEMIDLIST, ILCreateFromPathW, ILFree, IShellItemArray,
        SHCreateShellItemArrayFromIDLists, SHDoDragDrop,
    };
    unsafe {
        // A drag that starts after the button was released would drop at once onto whatever is
        // under the pointer, so only continue while the button that began it is still down.
        if GetAsyncKeyState(VK_LBUTTON.0.into()) >= 0 {
            return Ok(false);
        }
        // The UI thread already uses OLE for the WebView; this only confirms it.
        let _ = OleInitialize(None);
        let items: Vec<*mut ITEMIDLIST> = files
            .iter()
            .map(|file| ILCreateFromPathW(&HSTRING::from(file.as_os_str())))
            .collect();
        let free = |items: &[*mut ITEMIDLIST]| {
            for item in items.iter().filter(|item| !item.is_null()) {
                ILFree(Some(*item as *const ITEMIDLIST));
            }
        };
        if items.iter().any(|item| item.is_null()) {
            free(&items);
            return Err("Windows could not prepare these photos for dragging.".into());
        }
        let list: Vec<*const ITEMIDLIST> = items.iter().map(|item| *item as *const _).collect();
        let array: windows::core::Result<IShellItemArray> =
            SHCreateShellItemArrayFromIDLists(&list);
        free(&items);
        let data: IDataObject = array
            .and_then(|array| array.BindToHandler(None, &BHID_DataObject))
            .map_err(|e| format!("Windows could not prepare these photos for dragging: {e}"))?;
        let effect = SHDoDragDrop(
            Some(HWND(window as *mut core::ffi::c_void)),
            &data,
            None,
            DROPEFFECT_COPY,
        )
        .map_err(|e| format!("Dragging stopped: {e}"))?;
        Ok(effect != DROPEFFECT_NONE)
    }
}

#[cfg(not(windows))]
fn shell_drag(_window: isize, _files: &[PathBuf]) -> DbResult<bool> {
    Err("Dragging photos out is available on Windows.".into())
}

/// Starts dragging copies of the portraits' photos. Resolves when the drag ends.
#[tauri::command]
pub async fn drag_out_portraits(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    items: Vec<DragItem>,
) -> DbResult<bool> {
    if items.is_empty() || items.len() > 500 {
        return Err("Choose between 1 and 500 portraits to drag.".into());
    }
    let state = app.state::<AppState>();
    let mut photos = Vec::new();
    for item in &items {
        let (name, cover): (String, Option<String>) = state.with_db(|db| {
            db.conn
                .query_row(
                    "SELECT display_name,thumbnail_path FROM portraits WHERE id=?1",
                    [&item.id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .map_err(|_| "This portrait no longer exists.".to_string())
        })?;
        let Some(chosen) = item.path.clone().or(cover) else {
            continue;
        };
        // Only the app's own media can be offered, never an arbitrary path from the page.
        if let Some(path) = crate::thumbnails::safe_owned_path(&state.root, &chosen) {
            photos.push((name, path));
        }
    }
    if photos.is_empty() {
        return Err("These portraits have no photo to drag yet.".into());
    }
    let parent = std::env::temp_dir().join(FOLDER);
    let files = tauri::async_runtime::spawn_blocking(move || stage(&parent, &photos))
        .await
        .map_err(|_| "Preparing the photos was interrupted.".to_string())??;
    let handle = window
        .hwnd()
        .map_err(|e| format!("The window is unavailable: {e}"))?
        .0 as isize;
    let (done, result) = tokio::sync::oneshot::channel();
    // OLE drags run a modal loop on the window's own thread while the mouse button is held.
    app.run_on_main_thread(move || {
        let _ = done.send(shell_drag(handle, &files));
    })
    .map_err(|e| format!("Unable to start dragging: {e}"))?;
    result
        .await
        .map_err(|_| "Dragging stopped unexpectedly.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_safe_windows_file_names() {
        assert_eq!(file_stem("Anna Novak"), "Anna Novak");
        assert_eq!(file_stem("  A/B: \"C\"?*  "), "A B C");
        assert_eq!(file_stem("Dot ends..."), "Dot ends");
        assert_eq!(file_stem("con"), "con portrait");
        assert_eq!(file_stem("\u{7}\t"), "Portrait");
        assert_eq!(file_stem(&"x".repeat(400)).len(), 120);
        assert_eq!(file_stem("Zoë Ångström"), "Zoë Ångström");
    }

    #[test]
    fn stages_numbered_copies_and_leaves_sources_alone() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("3f1c.jpg");
        std::fs::write(&source, b"jpeg bytes").unwrap();
        let png = dir.path().join("9a2b.png");
        std::fs::write(&png, b"png bytes").unwrap();
        let parent = dir.path().join("drag");
        let staged = stage(
            &parent,
            &[
                ("Anna".into(), source.clone()),
                ("Anna".into(), source.clone()),
                ("Bo".into(), png.clone()),
            ],
        )
        .unwrap();
        let names: Vec<_> = staged
            .iter()
            .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, ["Anna.jpg", "Anna (2).jpg", "Bo.png"]);
        assert!(staged.iter().all(|p| p.starts_with(&parent)));
        assert_eq!(std::fs::read(&staged[1]).unwrap(), b"jpeg bytes");
        assert!(source.exists() && png.exists());
        // A second drag gets its own folder; the recent one stays for its drop target.
        let again = stage(&parent, &[("Cy".into(), png)]).unwrap();
        assert_ne!(again[0].parent(), staged[0].parent());
        assert!(staged[0].exists());
    }
}
