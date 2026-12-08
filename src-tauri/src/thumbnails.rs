use image::ImageDecoder;
use std::{
    io::Cursor,
    path::{Path, PathBuf},
};
pub fn import(root: &Path, source: &Path) -> Result<PathBuf, String> {
    import_sized(root, source, 320, 400)
}
pub fn import_cover(root: &Path, source: &Path) -> Result<PathBuf, String> {
    import_sized(root, source, 1600, 1000)
}
pub fn import_background(root: &Path, source: &Path) -> Result<PathBuf, String> {
    import_sized(root, source, 3840, 2160)
}
const INVALID: &str = "Choose a valid JPG, PNG, WebP, HEIC, AVIF, JPEG XL or camera RAW photo (up to 32 MB, RAW 128 MB, and 8192 × 8192 pixels).";
fn import_sized(root: &Path, source: &Path, width: u32, height: u32) -> Result<PathBuf, String> {
    let invalid = || INVALID.to_string();
    if !crate::photo_formats::supported(source) {
        return Err(invalid());
    }
    let meta = std::fs::metadata(source)
        .map_err(|_| "The selected image is unavailable. Choose it again.".to_string())?;
    if !meta.is_file() || meta.len() > crate::photo_formats::max_bytes(source) {
        return Err(invalid());
    }
    if crate::photo_formats::uses_windows(source) {
        let bytes = std::fs::read(source)
            .map_err(|_| "The selected image is unavailable. Choose it again.".to_string())?;
        let image = crate::photo_formats::decode(&bytes)?;
        let alpha = image.color().has_alpha();
        return store_resized(root, image, width, height, alpha);
    }
    let mut reader = image::ImageReader::open(source)
        .map_err(|_| invalid())?
        .with_guessed_format()
        .map_err(|_| invalid())?;
    let format = reader.format();
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| invalid())?;
    let orientation = decoder.orientation().map_err(|_| invalid())?;
    let mut image = image::DynamicImage::from_decoder(decoder).map_err(|_| invalid())?;
    image.apply_orientation(orientation);
    let preserve_alpha = keep_alpha(format, &image);
    store_resized(root, image, width, height, preserve_alpha)
}
pub fn import_image_bytes(root: &Path, bytes: &[u8]) -> Result<PathBuf, String> {
    let invalid = || INVALID.to_string();
    if bytes.is_empty() || bytes.len() as u64 > crate::photo_formats::MAX_BYTES {
        return Err(invalid());
    }
    let mut reader = image::ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| invalid())?;
    let format = reader.format();
    if !matches!(
        format,
        Some(image::ImageFormat::Jpeg | image::ImageFormat::Png | image::ImageFormat::WebP)
    ) {
        // Dropped HEIC, AVIF, JPEG XL and small RAW files decode through Windows.
        let image = crate::photo_formats::decode(bytes).map_err(|_| invalid())?;
        let alpha = image.color().has_alpha();
        return store_resized(root, image, 320, 400, alpha);
    }
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| invalid())?;
    let orientation = decoder.orientation().map_err(|_| invalid())?;
    let mut image = image::DynamicImage::from_decoder(decoder).map_err(|_| invalid())?;
    image.apply_orientation(orientation);
    let preserve_alpha = keep_alpha(format, &image);
    store_resized(root, image, 320, 400, preserve_alpha)
}
fn keep_alpha(format: Option<image::ImageFormat>, image: &image::DynamicImage) -> bool {
    format == Some(image::ImageFormat::Png)
        || (format == Some(image::ImageFormat::WebP) && image.color().has_alpha())
}
fn store_resized(
    root: &Path,
    image: image::DynamicImage,
    width: u32,
    height: u32,
    preserve_alpha: bool,
) -> Result<PathBuf, String> {
    let resized = crate::resize::fit(&image, width, height, crate::resize::Filter::Sharp);
    let directory = root.join("thumbnails");
    std::fs::create_dir_all(&directory).map_err(|_| {
        "Unable to create thumbnail storage. Check available disk space.".to_string()
    })?;
    let path = directory.join(format!(
        "{}.{}",
        uuid::Uuid::new_v4(),
        if preserve_alpha { "png" } else { "jpg" }
    ));
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|_| "Unable to save this thumbnail.".to_string())?;
    let result = if preserve_alpha {
        resized.write_to(&mut file, image::ImageFormat::Png)
    } else {
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut file, 88)
            .encode_image(&resized.to_rgb8())
    };
    if let Err(e) = result {
        drop(file);
        cleanup(root, path.to_str().unwrap_or(""));
        eprintln!("Thumbnail encoding: {e}");
        return Err("Unable to create the portrait preview.".into());
    }
    Ok(path)
}
pub(crate) fn is_owned_media_name(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| ["jpg", "png"].contains(&extension))
        && path
            .file_stem()
            .and_then(|stem| stem.to_str())
            .is_some_and(|stem| uuid::Uuid::parse_str(stem).is_ok())
}
pub fn safe_owned_path(root: &Path, candidate: &str) -> Option<PathBuf> {
    let path = Path::new(candidate);
    if !is_owned_media_name(path) {
        return None;
    }
    let meta = std::fs::symlink_metadata(path).ok()?;
    if !meta.is_file() || meta.file_type().is_symlink() {
        return None;
    }
    let owned = std::fs::canonicalize(root.join("thumbnails")).ok()?;
    let actual = std::fs::canonicalize(path).ok()?;
    if actual.parent() != Some(owned.as_path()) {
        return None;
    }
    Some(actual)
}
pub fn cleanup(root: &Path, candidate: &str) {
    if let Some(path) = safe_owned_path(root, candidate) {
        // Recovery and undo retain app-owned photos; a failed retention lookup is
        // conservative. User originals and linked folders never enter this path.
        let database = root.join("catalogue.sqlite3");
        if database.exists() {
            let retained = (|| -> Result<bool, rusqlite::Error> {
                let conn = rusqlite::Connection::open_with_flags(
                    &database,
                    rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
                )?;
                let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
                if version < 6 {
                    return Ok(false);
                }
                let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
                let base = "SELECT EXISTS(SELECT 1 FROM portrait_trash WHERE instr(payload_json,?1)>0 UNION ALL SELECT 1 FROM history_rows WHERE instr(old_json,?1)>0 OR instr(new_json,?1)>0 UNION ALL SELECT 1 FROM portraits WHERE instr(thumbnail_path,?1)>0 UNION ALL SELECT 1 FROM portrait_crops WHERE instr(source_path,?1)>0 UNION ALL SELECT 1 FROM board_items WHERE instr(thumbnail_path,?1)>0 UNION ALL SELECT 1 FROM tags WHERE instr(overrides_json,?1)>0 UNION ALL SELECT 1 FROM tag_theme_presets WHERE instr(overrides_json,?1)>0 UNION ALL SELECT 1 FROM settings WHERE instr(value_json,?1)>0)";
                let sql = if version >= 7 {
                    base.replace("SELECT EXISTS(","SELECT EXISTS(SELECT 1 FROM portrait_photos WHERE instr(source_path,?1)>0 OR instr(thumbnail_path,?1)>0 UNION ALL ")
                } else {
                    base.to_string()
                };
                conn.query_row(&sql, [name], |r| r.get(0))
            })();
            if !matches!(retained, Ok(false)) {
                return;
            }
        }
        if let Err(e) = std::fs::remove_file(path) {
            eprintln!("Unused thumbnail retained: {e}")
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn copies_resizes_and_preserves_original() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("source.png");
        image::RgbImage::from_pixel(1000, 1200, image::Rgb([180, 120, 90]))
            .save(&source)
            .unwrap();
        let original = std::fs::read(&source).unwrap();
        let root = dir.path().join("app");
        let copy = import(&root, &source).unwrap();
        assert_eq!(std::fs::read(&source).unwrap(), original);
        std::fs::remove_file(&source).unwrap();
        let cached = image::open(&copy).unwrap();
        assert!(cached.width() <= 320 && cached.height() <= 400);
        assert!(safe_owned_path(&root, copy.to_str().unwrap()).is_some());
        cleanup(&root, copy.to_str().unwrap());
        assert!(!copy.exists());
    }
    #[test]
    fn invalid_images_and_cleanup_escape_are_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("app");
        std::fs::create_dir_all(root.join("thumbnails")).unwrap();
        let source = dir.path().join(format!("{}.jpg", uuid::Uuid::new_v4()));
        std::fs::write(&source, b"not an image").unwrap();
        assert!(import(&root, &source).is_err());
        cleanup(&root, source.to_str().unwrap());
        assert!(source.exists());
        let traversal = root
            .join("thumbnails")
            .join("..")
            .join("..")
            .join(source.file_name().unwrap());
        assert!(safe_owned_path(&root, traversal.to_str().unwrap()).is_none());
    }
    #[test]
    fn dropped_jpg_bytes_become_owned_preview_without_touching_source() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("Amélie Ω.jpg");
        image::RgbImage::from_pixel(1000, 1200, image::Rgb([12, 120, 220]))
            .save(&source)
            .unwrap();
        let bytes = std::fs::read(&source).unwrap();
        let root = dir.path().join("app");
        let preview = import_image_bytes(&root, &bytes).unwrap();
        assert_eq!(std::fs::read(&source).unwrap(), bytes);
        assert!(image::open(&preview).unwrap().width() <= 320);
        assert!(safe_owned_path(&root, preview.to_str().unwrap()).is_some());
        assert!(import_image_bytes(&root, b"not an image").is_err());
        cleanup(&root, preview.to_str().unwrap());
        assert!(!preview.exists());
    }
    #[test]
    fn webp_paths_and_bytes_keep_transparency_in_owned_previews() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("Photo.WEBP");
        image::RgbaImage::from_pixel(12, 16, image::Rgba([30, 90, 180, 77]))
            .save_with_format(&source, image::ImageFormat::WebP)
            .unwrap();
        let bytes = std::fs::read(&source).unwrap();
        for path in [
            import(dir.path(), &source).unwrap(),
            import_image_bytes(dir.path(), &bytes).unwrap(),
        ] {
            assert!(safe_owned_path(dir.path(), path.to_str().unwrap()).is_some());
            assert_eq!(image::open(path).unwrap().to_rgba8().get_pixel(0, 0)[3], 77);
        }
        assert_eq!(std::fs::read(source).unwrap(), bytes);
        assert!(import_image_bytes(dir.path(), &bytes[..12]).is_err());
    }
    #[test]
    fn png_bytes_keep_transparency_in_owned_thumbnail() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("app");
        let source = dir.path().join("Transparent Ω.png");
        let mut image = image::RgbaImage::new(120, 160);
        image.put_pixel(60, 80, image::Rgba([220, 40, 70, 0]));
        image.save(&source).unwrap();
        let bytes = std::fs::read(&source).unwrap();
        let preview = import_image_bytes(&root, &bytes).unwrap();
        assert_eq!(preview.extension().and_then(|s| s.to_str()), Some("png"));
        assert_eq!(
            image::open(&preview).unwrap().to_rgba8().get_pixel(60, 80)[3],
            0
        );
        assert_eq!(std::fs::read(&source).unwrap(), bytes);
        assert!(safe_owned_path(&root, preview.to_str().unwrap()).is_some());
        cleanup(&root, preview.to_str().unwrap());
        assert!(!preview.exists());
    }
}
