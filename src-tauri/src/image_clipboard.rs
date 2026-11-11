use crate::repository::DbResult;
use clipboard_win::{formats::CF_DIBV5, raw, register_format, Clipboard};
use image::RgbaImage;
use serde::Serialize;
use std::{
    fs::File,
    io,
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
};

pub const MAX_FILES: usize = 1000;

pub fn dib_v5(image: &RgbaImage) -> Vec<u8> {
    const HEADER_SIZE: usize = 124;
    let stride = image.width() as usize * 4;
    let mut data = Vec::with_capacity(HEADER_SIZE + image.as_raw().len());
    data.resize(HEADER_SIZE, 0);
    let header = [
        (0, HEADER_SIZE as u32),
        (4, image.width()),
        (8, image.height()),
        (12, (32 << 16) | 1), // Bits per pixel and planes.
        (16, 3),              // BI_BITFIELDS.
        (20, image.as_raw().len() as u32),
        (40, 0x00ff0000), // Red, green, blue, and alpha masks.
        (44, 0x0000ff00),
        (48, 0x000000ff),
        (52, 0xff000000),
        (56, 0x73524742), // LCS_sRGB.
        (108, 4),         // LCS_GM_IMAGES.
    ];
    for (offset, value) in header {
        data[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
    }
    // A positive height means bottom-up rows. Windows expects BGRA pixels.
    for row in image.as_raw().chunks_exact(stride).rev() {
        for pixel in row.chunks_exact(4) {
            data.extend_from_slice(&[pixel[2], pixel[1], pixel[0], pixel[3]]);
        }
    }
    data
}

pub fn copy(owner: isize, paths: &[String], dib: Option<&[u8]>) -> DbResult<()> {
    let drop_effect = register_format("Preferred DropEffect")
        .ok_or("Windows could not prepare the file copy format.")?;
    let _clipboard = Clipboard::new_attempts_for(owner as _, 8)
        .map_err(|_| "The clipboard is busy. Press Ctrl+C to try again.")?;
    raw::empty().map_err(|e| format!("Could not open the clipboard for copying: {e}"))?;
    raw::set_file_list(paths)
        .and_then(|()| raw::set_without_clear(drop_effect.get(), &1_u32.to_le_bytes()))
        .map_err(|error| format!("Could not copy the files: {error}"))?;
    if let Some(dib) = dib {
        // File paste remains available if the optional bitmap cannot be published.
        let _ = raw::set_without_clear(CF_DIBV5, dib);
    }
    Ok(())
}

pub fn clipboard_files() -> DbResult<Vec<PathBuf>> {
    let _clipboard = Clipboard::new_attempts(8)
        .map_err(|_| "The clipboard is busy. Press Ctrl+V to try again.")?;
    let mut paths = Vec::new();
    raw::get_file_list_path(&mut paths)
        .map_err(|_| "Copy files in Image Viewer or File Explorer before pasting.")?;
    if paths.is_empty() || paths.len() > MAX_FILES {
        return Err(format!(
            "Copy between 1 and {MAX_FILES} files before pasting."
        ));
    }
    Ok(paths)
}

pub fn regular_file(path: &Path) -> DbResult<PathBuf> {
    if !path.is_absolute() {
        return Err("Only absolute file paths can be copied.".into());
    }
    let metadata = std::fs::symlink_metadata(path).map_err(|error| error.to_string())?;
    if !metadata.is_file() || metadata.file_attributes() & 0x400 != 0 {
        return Err("Only regular files can be copied here.".into());
    }
    dunce::canonicalize(path).map_err(|error| error.to_string())
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PasteReport {
    pub count: usize,
    pub skipped: usize,
    pub first_path: Option<String>,
    pub first_error: Option<String>,
}

fn validate_destination(folder: &Path) -> DbResult<()> {
    if crate::image_recycle::protected(folder)
        || !dunce::canonicalize(folder)
            .is_ok_and(|resolved| resolved == folder && resolved.is_dir())
    {
        return Err("Choose an available folder outside protected application storage.".into());
    }
    Ok(())
}

fn copy_into(source: &Path, folder: &Path) -> DbResult<PathBuf> {
    validate_destination(folder)?;
    let canonical = regular_file(source)?;
    let mut input = File::open(canonical).map_err(|error| error.to_string())?;
    let name = source.file_name().ok_or("The file has no name.")?;
    let mut temporary = tempfile::Builder::new()
        .prefix(".organisation-paste-")
        .tempfile_in(folder)
        .map_err(|error| error.to_string())?;
    io::copy(&mut input, temporary.as_file_mut()).map_err(|error| error.to_string())?;
    validate_destination(folder)?;
    for index in 0..=MAX_FILES {
        let destination = if index == 0 {
            folder.join(name)
        } else {
            let mut copy = source.file_stem().unwrap_or(name).to_os_string();
            copy.push(" - Copy");
            if index > 1 {
                copy.push(format!(" ({index})"));
            }
            if let Some(extension) = source.extension() {
                copy.push(".");
                copy.push(extension);
            }
            folder.join(copy)
        };
        match temporary.persist_noclobber(&destination) {
            Ok(_) => return Ok(destination),
            Err(error) if error.error.kind() == io::ErrorKind::AlreadyExists => {
                temporary = error.file;
            }
            Err(error) => return Err(error.error.to_string()),
        }
    }
    Err("Could not find an unused name for the copy.".into())
}

pub fn paste(paths: Vec<PathBuf>, folder: &Path) -> DbResult<PasteReport> {
    validate_destination(folder)?;
    let mut report = PasteReport::default();
    for source in paths {
        match copy_into(&source, folder) {
            Ok(path) => {
                report.count += 1;
                report
                    .first_path
                    .get_or_insert_with(|| dunce::simplified(&path).to_string_lossy().into_owned());
            }
            Err(error) => {
                report.skipped += 1;
                report.first_error.get_or_insert_with(|| {
                    format!(
                        "{}: {error}",
                        source.file_name().unwrap_or_default().to_string_lossy()
                    )
                });
            }
        }
    }
    if report.count == 0 {
        return Err(report
            .first_error
            .unwrap_or_else(|| "No files were pasted.".into()));
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paste_keeps_originals_and_uses_unique_names_even_in_the_same_folder() {
        let temp = tempfile::tempdir().unwrap();
        let folder = dunce::canonicalize(temp.path()).unwrap();
        let source = folder.join("Photo 空间.psd");
        std::fs::write(&source, b"original").unwrap();
        std::fs::write(folder.join("Photo 空间 - Copy.psd"), b"older").unwrap();
        let report = paste(vec![source.clone(), folder.join("missing.jpg")], &folder).unwrap();
        assert_eq!((report.count, report.skipped), (1, 1));
        assert_eq!(std::fs::read(&source).unwrap(), b"original");
        assert_eq!(
            std::fs::read(folder.join("Photo 空间 - Copy.psd")).unwrap(),
            b"older"
        );
        assert_eq!(
            std::fs::read(folder.join("Photo 空间 - Copy (2).psd")).unwrap(),
            b"original"
        );
        assert!(report.first_error.unwrap().contains("missing.jpg"));
        assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 3);
    }

    #[test]
    fn paste_rejects_protected_destinations_and_directory_sources() {
        let temp = tempfile::tempdir().unwrap();
        let folder = dunce::canonicalize(temp.path()).unwrap();
        let protected = folder.join("com.local.organisation.v2");
        std::fs::create_dir(&protected).unwrap();
        let source = folder.join("image.jpg");
        std::fs::write(&source, b"picture").unwrap();
        assert!(paste(vec![source], &protected).is_err());
        assert_eq!(std::fs::read_dir(&protected).unwrap().count(), 0);
        assert!(paste(vec![protected], &folder).is_err());
    }

    #[test]
    fn clipboard_bitmap_uses_full_dimensions_bottom_up_bgra_and_alpha() {
        let image = RgbaImage::from_raw(1, 2, vec![11, 22, 33, 44, 55, 66, 77, 88]).unwrap();
        let data = dib_v5(&image);
        assert_eq!(&data[..12], &[124, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0]);
        assert_eq!(&data[52..56], &[0, 0, 0, 255]);
        assert_eq!(&data[124..], &[77, 66, 55, 88, 33, 22, 11, 44]);
    }
}
