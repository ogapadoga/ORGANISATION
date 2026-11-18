use crate::{
    models::*,
    repository::{DbResult, Repository},
};
use std::{collections::HashMap, path::PathBuf, sync::Mutex};
pub struct AppState {
    pub db: Mutex<DbResult<Repository>>,
    pub root: PathBuf,
    pub crops: Mutex<HashMap<String, std::sync::Arc<crate::crops::Draft>>>,
}
impl AppState {
    pub fn with_db<T>(&self, f: impl FnOnce(&mut Repository) -> DbResult<T>) -> DbResult<T> {
        self.with_db_label("Catalogue edit", f)
    }
    pub fn with_db_label<T>(
        &self,
        label: &str,
        f: impl FnOnce(&mut Repository) -> DbResult<T>,
    ) -> DbResult<T> {
        let mut guard = self
            .db
            .lock()
            .map_err(|_| "The catalogue is busy. Please restart ORGANISATION.".to_string())?;
        match guard.as_mut() {
            Ok(db) => crate::history::scope(db, label, f),
            Err(e) => Err(e.clone()),
        }
    }
}
#[tauri::command]
pub async fn load_catalogue(app: tauri::AppHandle) -> DbResult<CatalogueResponse> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let _files = crate::library_lock::operation()?;
        let state = app.state::<AppState>();
        state.with_db(|db| {
            let mut catalogue = db.snapshot()?;
            catalogue.tags.background_root =
                Some(state.root.join("thumbnails").to_string_lossy().into_owned());
            Ok(CatalogueResponse {
                catalogue,
                double_click_interval: double_click_interval(),
                edition: if cfg!(feature = "laptop") {
                    "laptop"
                } else {
                    "desktop"
                },
            })
        })
    })
    .await
    .map_err(|_| "Catalogue loading was interrupted. Please retry.".to_string())?
}
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogueResponse {
    #[serde(flatten)]
    catalogue: Snapshot,
    double_click_interval: u32,
    edition: &'static str,
}
fn double_click_interval() -> u32 {
    #[cfg(target_os = "windows")]
    // Read-only Win32 API with no pointers or additional capabilities.
    unsafe {
        windows::Win32::UI::Input::KeyboardAndMouse::GetDoubleClickTime()
    }
    #[cfg(not(target_os = "windows"))]
    {
        500
    }
}
#[tauri::command]
pub async fn save_portrait(
    app: tauri::AppHandle,
    input: PortraitInput,
    thumbnail_source: Option<String>,
) -> DbResult<String> {
    use tauri::Manager;
    crate::compute::spawn_foreground(move || {
        let state = app.state::<AppState>();
        let thumbnail = thumbnail_source
            .map(|p| crate::thumbnails::import(&state.root, std::path::Path::new(&p)))
            .transpose()?;
        save_with_imported_thumbnail(&state, input, thumbnail)
    })
    .await
    .map_err(|_| "The thumbnail operation was interrupted. Please retry.".to_string())?
}
#[tauri::command]
pub async fn save_portrait_image_bytes(
    app: tauri::AppHandle,
    input: PortraitInput,
    bytes: Vec<u8>,
) -> DbResult<String> {
    use tauri::Manager;
    crate::compute::spawn_foreground(move || {
        let state = app.state::<AppState>();
        let thumbnail = crate::thumbnails::import_image_bytes(&state.root, &bytes)?;
        save_with_imported_thumbnail(&state, input, Some(thumbnail))
    })
    .await
    .map_err(|_| "The thumbnail operation was interrupted. Please retry.".to_string())?
}
fn save_with_imported_thumbnail(
    state: &AppState,
    input: PortraitInput,
    thumbnail: Option<PathBuf>,
) -> DbResult<String> {
    let result = state.with_db_label("Save portrait", |db| {
        let old = if let Some(id) = &input.id {
            db.conn
                .query_row(
                    "SELECT thumbnail_path FROM portraits WHERE id=?1",
                    [id],
                    |r| r.get::<_, Option<String>>(0),
                )
                .map_err(|_| "Portrait no longer exists.".to_string())?
        } else {
            None
        };
        let old_source = input
            .id
            .as_deref()
            .map(|id| crate::crops::old_source(db, id))
            .transpose()?
            .flatten();
        let id = if let Some(path) = &thumbnail {
            db.save_with_thumbnail(input, Some(path.to_string_lossy().as_ref()))?
        } else {
            db.save(input)?
        };
        Ok((id, old, old_source))
    });
    match result {
        Ok((id, old, old_source)) => {
            if thumbnail.is_some() {
                if let Some(path) = old_source {
                    crate::thumbnails::cleanup(&state.root, &path);
                }
                if let Some(old) = old {
                    crate::thumbnails::cleanup(&state.root, &old)
                }
            }
            Ok(id)
        }
        Err(e) => {
            if let Some(path) = thumbnail {
                crate::thumbnails::cleanup(&state.root, path.to_string_lossy().as_ref())
            }
            Err(e)
        }
    }
}
#[tauri::command]
pub fn delete_portrait(state: tauri::State<AppState>, id: String) -> DbResult<()> {
    let _files = crate::library_lock::operation()?;
    let (thumbnail, source) = state.with_db_label("Delete portrait", |db| {
        let source = crate::crops::old_source(db, &id)?;
        Ok((db.delete(&id)?, source))
    })?;
    for path in [thumbnail, source].into_iter().flatten() {
        crate::thumbnails::cleanup(&state.root, &path);
    }
    Ok(())
}
#[tauri::command]
pub fn save_settings(
    state: tauri::State<AppState>,
    sections: Vec<Section>,
    values: HashMap<String, serde_json::Value>,
    restore_ids: Option<Vec<String>>,
) -> DbResult<()> {
    state.with_db(|db| match restore_ids {
        Some(ids) => db.settings_with_restores(sections, values, &ids),
        None => db.settings(sections, values),
    })
}
