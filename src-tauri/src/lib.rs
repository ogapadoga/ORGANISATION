mod backups;
mod boards;
mod bulk_delete;
mod catalogue_pages;
mod collection_folders;
mod commands;
mod compute;
mod contact_sheet;
mod crops;
#[cfg(all(
    not(feature = "laptop"),
    not(feature = "stress-test"),
    any(not(debug_assertions), test)
))]
mod demo;
#[cfg(any(debug_assertions, feature = "stress-test"))]
mod devtools;
mod diagnostics;
mod drag_out;
mod duplicates;
mod faces;
mod fingerprints;
mod folders;
mod history;
mod image_batch;
mod keep_notes;
mod library_lock;
mod link_health;
mod models;
mod names;
mod ordering;
mod photo_formats;
mod power;
mod repository;
mod resize;
mod restore_recovery;
mod sections;
mod semantic;
#[cfg(any(feature = "stress-test", test))]
mod stress;
mod tags;
mod theme_pages;
mod thumbnails;
mod tools;
mod v3_storage;
use tauri::Manager;
pub fn run() {
    if std::env::args_os().any(|arg| arg == "--build-identity") {
        println!(
            "{}",
            serde_json::to_string(&diagnostics::build_identity())
                .expect("Build identity serialization")
        );
        return;
    }
    let mut context = tauri::generate_context!();
    if let Err(error) = v3_storage::prepare_context(context.config_mut()) {
        eprintln!("{error}");
        std::process::exit(2);
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            if cfg!(feature = "laptop")
                && app.config().identifier != "com.local.organisation.v3.laptop"
            {
                return Err(
                    "The laptop edition requires its separate application identifier.".into(),
                );
            }
            #[cfg(feature = "stress-test")]
            let root = stress::isolated_root(
                &app.config().identifier,
                std::env::var_os("ORGANISATION_V3_DATA_DIR").as_deref(),
            )?;
            #[cfg(not(feature = "stress-test"))]
            let root = app.path().app_local_data_dir()?;
            v3_storage::validate_catalogue(&root, &app.path().app_local_data_dir()?)
                .map_err(std::io::Error::other)?;
            let root = restore_recovery::resolve_root(&root).map_err(std::io::Error::other)?;
            let owner = library_lock::LibraryLock::acquire(&root).map_err(std::io::Error::other)?;
            let db = restore_recovery::startup(&root, &owner);
            app.manage(owner);
            // Failed recovery remains an error in AppState, never an empty DB.
            // Keep the existing loading/error interface; do not initialize demo data.
            if db.is_ok() {
                std::fs::create_dir_all(root.join("thumbnails"))?;
                app.asset_protocol_scope()
                    .allow_directory(root.join("thumbnails"), false)?;
            }
            #[cfg(all(
                not(debug_assertions),
                not(feature = "laptop"),
                not(feature = "stress-test")
            ))]
            let db = db.and_then(|mut db| {
                demo::initialize(&mut db, &root)?;
                Ok(db)
            });
            #[cfg(feature = "laptop")]
            let db = db.and_then(|mut db| {
                let mut values = std::collections::HashMap::new();
                let snapshot = db.snapshot()?;
                for section in &snapshot.sections {
                    let key = format!("portrait_columns_{}", section.id);
                    if !snapshot.settings.contains_key(&key) {
                        values.insert(key, serde_json::json!(6));
                    }
                }
                values.insert("last_view_mode".into(), serde_json::json!("all"));
                db.settings(Vec::new(), values)?;
                Ok(db)
            });
            #[cfg(any(debug_assertions, feature = "stress-test"))]
            let db = db.and_then(|mut db| {
                if let Ok(count) = std::env::var("ORGANISATION_V3_SEED") {
                    devtools::seed(
                        &mut db,
                        count
                            .parse()
                            .map_err(|_| "Invalid seed count".to_string())?,
                    )?;
                }
                Ok(db)
            });
            let events = diagnostics::DiagnosticEvents::default();
            events.record(if db.is_ok() {
                "startup.ready"
            } else {
                "startup.recovery-required"
            });
            app.manage(events);
            app.manage(backups::portrait::Previews::default());
            app.manage(commands::AppState {
                db: std::sync::Mutex::new(db),
                root,
                crops: Default::default(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            diagnostics::build_identity,
            diagnostics::save_diagnostics,
            power::power_load,
            power::project_round_members,
            power::power_open_link,
            power::power_reference_colour,
            power::power_edit,
            power::power_scan,
            power::power_intake,
            power::power_storage,
            power::image_repair::repair_missing_image,
            power::power_colours,
            power::power_sheet_io,
            commands::load_catalogue,
            tools::catalogue_tools,
            link_health::preview_folder_repair,
            link_health::preview_folder_names,
            duplicates::find_duplicates,
            drag_out::drag_out_portraits,
            semantic::semantic_status,
            semantic::semantic_index,
            semantic::semantic_search,
            semantic::semantic_similar,
            semantic::suggest_collections,
            faces::face_status,
            faces::face_index,
            faces::face_similar,
            contact_sheet::contact_sheet_sources,
            contact_sheet::export_contact_sheet,
            keep_notes::load_project_notes,
            keep_notes::save_project_note,
            keep_notes::delete_project_note,
            image_batch::import_portrait_batch,
            image_batch::control_image_import,
            commands::save_portrait,
            commands::save_portrait_image_bytes,
            commands::delete_portrait,
            bulk_delete::delete_all_portraits,
            commands::save_settings,
            sections::delete_section,
            catalogue_pages::create_catalogue_page,
            catalogue_pages::create_catalogue_column,
            catalogue_pages::rename_catalogue_page,
            catalogue_pages::delete_catalogue_page,
            theme_pages::save_theme_page,
            theme_pages::delete_theme_page,
            tags::load_tags,
            tags::save_tag,
            collection_folders::save_collection_folder,
            collection_folders::remove_collection_folder,
            collection_folders::move_collection_to_folder,
            tags::assign_tags,
            tags::delete_tag,
            tags::merge_tags,
            tags::order_tags,
            tags::move_tag_person,
            tags::save_tag_preset,
            tags::import_room_background,
            names::rename_card,
            crops::crop_import,
            crops::crop_release,
            crops::crop_commit,
            crops::install_board_photo,
            boards::load_boards,
            boards::save_board,
            boards::delete_board,
            boards::move_board,
            folders::open_folder,
            folders::refresh_folder,
            folders::link_folder,
            ordering::move_portrait,
            backups::list_backups,
            backups::create_backup,
            backups::mirror::configure_backup_copy,
            backups::mirror::sync_backup_copies,
            backups::export_backup,
            backups::inspect_backup,
            backups::verify_managed_backup,
            backups::portrait::open_portrait_backup,
            backups::portrait::inspect_backup_portrait,
            backups::portrait::restore_backup_portrait,
            backups::portrait::close_portrait_backup,
            backups::restore_backup,
            backups::delete_backup,
            backups::ensure_automatic_backup
        ])
        .run(context)
        .expect("Unable to launch ORGANISATION");
}
