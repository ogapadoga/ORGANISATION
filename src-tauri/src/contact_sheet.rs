use crate::{commands::AppState, repository::DbResult};
use serde::{Deserialize, Serialize};
use std::{io::Write, path::Path};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportSheet {
    pub path: String,
    pub format: String,
    pub paper: String,
    pub pages: Vec<Vec<u8>>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoSource {
    pub id: String,
    pub path: Option<String>,
}
#[tauri::command]
pub fn contact_sheet_sources(
    state: tauri::State<AppState>,
    ids: Vec<String>,
    originals: bool,
) -> DbResult<Vec<PhotoSource>> {
    state.with_db(|db|{
        crate::tools::validate_ids(&db.conn,&ids)?;
        let mut result=Vec::new();
        for id in ids {
            let (thumbnail,source):(Option<String>,Option<String>)=db.conn.query_row("SELECT p.thumbnail_path,c.source_path FROM portraits p LEFT JOIN portrait_crops c ON c.portrait_id=p.id WHERE p.id=?1",[&id],|r|Ok((r.get(0)?,r.get(1)?))).map_err(crate::repository::db_error)?;
            let owned=|path:&String|crate::thumbnails::safe_owned_path(&state.root,path).is_some();
            let path=if originals {source.filter(owned).or_else(||thumbnail.filter(owned))}else{thumbnail.filter(owned)};
            result.push(PhotoSource{id,path});
        }
        Ok(result)
    })
}

pub fn pdf(pages: &[Vec<u8>], paper: &str) -> DbResult<Vec<u8>> {
    let (w, h) = if paper == "letter" {
        (612, 792)
    } else {
        (595, 842)
    };
    let mut data = b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n".to_vec();
    let mut offsets = vec![0usize];
    fn object(data: &mut Vec<u8>, offsets: &mut Vec<usize>, text: &str) {
        offsets.push(data.len());
        data.extend_from_slice(format!("{} 0 obj\n{text}\nendobj\n", offsets.len() - 1).as_bytes());
    }
    object(&mut data, &mut offsets, "<< /Type /Catalog /Pages 2 0 R >>");
    let kids = (0..pages.len())
        .map(|i| format!("{} 0 R", 3 + i * 3))
        .collect::<Vec<_>>()
        .join(" ");
    object(
        &mut data,
        &mut offsets,
        &format!("<< /Type /Pages /Count {} /Kids [{kids}] >>", pages.len()),
    );
    for (i, jpg) in pages.iter().enumerate() {
        let reader = image::ImageReader::new(std::io::Cursor::new(jpg))
            .with_guessed_format()
            .map_err(|_| "Invalid page image.")?;
        if reader.format() != Some(image::ImageFormat::Jpeg) {
            return Err("PDF pages must be JPEG images.".into());
        }
        let (iw, ih) = reader
            .into_dimensions()
            .map_err(|_| "Invalid page dimensions.")?;
        if iw == 0 || ih == 0 || iw > 5000 || ih > 7000 {
            return Err("Contact-sheet dimensions exceed export limits.".into());
        }
        let image_id = 4 + i * 3;
        let content_id = 5 + i * 3;
        object(&mut data,&mut offsets,&format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {w} {h}] /Resources << /XObject << /Photo {image_id} 0 R >> >> /Contents {content_id} 0 R >>"));
        offsets.push(data.len());
        data.extend_from_slice(format!("{image_id} 0 obj\n<< /Type /XObject /Subtype /Image /Width {iw} /Height {ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream\n",jpg.len()).as_bytes());
        data.extend_from_slice(jpg);
        data.extend_from_slice(b"\nendstream\nendobj\n");
        let commands = format!("q {w} 0 0 {h} 0 0 cm /Photo Do Q\n");
        object(
            &mut data,
            &mut offsets,
            &format!(
                "<< /Length {} >>\nstream\n{commands}endstream",
                commands.len()
            ),
        );
    }
    let xref = data.len();
    data.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", offsets.len()).as_bytes());
    for offset in offsets.iter().skip(1) {
        data.extend_from_slice(format!("{offset:010} 00000 n \n").as_bytes());
    }
    data.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n",
            offsets.len()
        )
        .as_bytes(),
    );
    Ok(data)
}
pub fn export(input: ExportSheet) -> DbResult<()> {
    let destination = Path::new(&input.path);
    let size = input.pages.iter().map(Vec::len).sum::<usize>();
    if !destination.is_absolute()
        || input.pages.is_empty()
        || input.pages.len() > 100
        || size > 150 * 1024 * 1024
        || !["a4", "letter"].contains(&input.paper.as_str())
    {
        return Err("Choose a valid export destination and at most 100 pages / 150 MB.".into());
    }
    let extension = destination
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let data = match input.format.as_str() {
        "pdf" if extension == "pdf" => pdf(&input.pages, &input.paper)?,
        "png" if extension == "png" && input.pages.len() == 1 => {
            let reader = image::ImageReader::new(std::io::Cursor::new(&input.pages[0]))
                .with_guessed_format()
                .map_err(|_| "Invalid PNG page.")?;
            if reader.format() != Some(image::ImageFormat::Png) {
                return Err("PNG export requires a PNG page.".into());
            }
            let (w, h) = reader
                .into_dimensions()
                .map_err(|_| "Invalid PNG dimensions.")?;
            if w > 5000 || h > 7000 || w == 0 || h == 0 {
                return Err("PNG page exceeds export dimensions.".into());
            }
            input.pages[0].clone()
        }
        _ => {
            return Err(
                "Use a .pdf filename for PDF or a .png filename for a single PNG page.".into(),
            )
        }
    };
    write_new_export(destination, &data)
}
pub(crate) fn write_new_export(destination: &Path, data: &[u8]) -> DbResult<()> {
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(destination)
        .map_err(|_| {
            "Choose a new export filename. Existing files are never overwritten.".to_string()
        })?;
    if let Err(error) = file.write_all(data).and_then(|()| file.sync_all()) {
        drop(file);
        if let Err(cleanup) = std::fs::remove_file(destination) {
            return Err(format!(
                "Export failed: {error}. The incomplete new file could not be removed: {cleanup}"
            ));
        }
        return Err(format!(
            "Export failed; no existing files were changed. {error}"
        ));
    }
    Ok(())
}
#[tauri::command]
pub async fn export_contact_sheet(input: ExportSheet) -> DbResult<()> {
    tauri::async_runtime::spawn_blocking(move || export(input))
        .await
        .map_err(|_| "Contact-sheet export was interrupted.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn multipage_pdf_has_valid_offsets_and_never_overwrites_an_existing_file() {
        let mut jpg = std::io::Cursor::new(Vec::new());
        image::RgbImage::from_pixel(100, 140, image::Rgb([200, 150, 120]))
            .write_to(&mut jpg, image::ImageFormat::Jpeg)
            .unwrap();
        let data = pdf(&[jpg.get_ref().clone(), jpg.get_ref().clone()], "a4").unwrap();
        let text = String::from_utf8_lossy(&data);
        assert!(text.contains("/Count 2"));
        assert!(text.contains("/MediaBox [0 0 595 842]"));
        let start = text
            .rsplit("startxref\n")
            .next()
            .unwrap()
            .lines()
            .next()
            .unwrap()
            .parse::<usize>()
            .unwrap();
        assert_eq!(&data[start..start + 4], b"xref");
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sheet.pdf");
        std::fs::write(&path, b"keep").unwrap();
        assert!(export(ExportSheet {
            path: path.to_string_lossy().into(),
            format: "pdf".into(),
            paper: "a4".into(),
            pages: vec![jpg.into_inner()]
        })
        .is_err());
        assert_eq!(std::fs::read(path).unwrap(), b"keep");
    }
}
