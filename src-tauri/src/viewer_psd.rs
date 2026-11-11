use crate::repository::DbResult;
use flate2::read::ZlibDecoder;
use image::{DynamicImage, ImageFormat, ImageReader, Limits, Rgb, RgbImage};
use std::{
    fs::File,
    io::{BufReader, Cursor, Read, Seek, SeekFrom},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

const MAX_COMPOSITE: usize = 128 * 1024 * 1024;
const INVALID: &str = "This PSD does not contain a readable preview. Save it with a thumbnail or Maximize Compatibility in Photoshop.";

pub fn matches(path: &Path) -> bool {
    path.extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("psd"))
}

fn bytes<const N: usize>(reader: &mut impl Read) -> Option<[u8; N]> {
    let mut data = [0; N];
    reader.read_exact(&mut data).ok()?;
    Some(data)
}

fn section_end(reader: &mut (impl Read + Seek), file_len: u64) -> Option<u64> {
    let size = u32::from_be_bytes(bytes(reader)?) as u64;
    let end = reader.stream_position().ok()?.checked_add(size)?;
    (end <= file_len).then_some(end)
}

fn embedded_thumbnail(
    reader: &mut (impl Read + Seek),
    end: u64,
    cancelled: &AtomicBool,
) -> Option<DynamicImage> {
    // Photoshop image resource 1036 contains a 28-byte header and a JPEG.
    for _ in 0..4096 {
        if cancelled.load(Ordering::Relaxed) || reader.stream_position().ok()? + 12 > end {
            return None;
        }
        let signature = bytes::<4>(reader)?;
        let id = u16::from_be_bytes(bytes(reader)?);
        let name_len = bytes::<1>(reader)?[0] as i64;
        reader
            .seek(SeekFrom::Current((name_len + 2) / 2 * 2 - 1))
            .ok()?;
        if reader.stream_position().ok()? + 4 > end {
            return None;
        }
        let length = u32::from_be_bytes(bytes(reader)?) as u64;
        let next = reader
            .stream_position()
            .ok()?
            .checked_add(length + length % 2)?;
        if next > end {
            return None;
        }
        if signature == *b"8BIM" && id == 1036 && (29..=2 * 1024 * 1024).contains(&length) {
            let header = bytes::<28>(reader)?;
            let format = u32::from_be_bytes(header[..4].try_into().ok()?);
            let size = u32::from_be_bytes(header[20..24].try_into().ok()?) as u64;
            if format == 1 && size > 0 && size <= length - 28 {
                let _memory = crate::compute::memory(20 * 1024 * 1024).ok()?;
                let mut jpeg = vec![0; size as usize];
                reader.read_exact(&mut jpeg).ok()?;
                let mut image = ImageReader::with_format(Cursor::new(jpeg), ImageFormat::Jpeg);
                let mut limits = Limits::default();
                limits.max_image_width = Some(2048);
                limits.max_image_height = Some(2048);
                limits.max_alloc = Some(16 * 1024 * 1024);
                image.limits(limits);
                if let Ok(decoded) = image.decode() {
                    return Some(decoded);
                }
            }
        }
        reader.seek(SeekFrom::Start(next)).ok()?;
    }
    None
}

fn unpack_row(mut input: &[u8], mut row: &mut [u8]) -> Option<()> {
    while let Some((&control, remaining)) = input.split_first() {
        input = remaining;
        match control {
            0..=127 => {
                let count = control as usize + 1;
                let (source, rest) = input.split_at_checked(count)?;
                let (destination, tail) = row.split_at_mut_checked(count)?;
                destination.copy_from_slice(source);
                input = rest;
                row = tail;
            }
            129..=255 => {
                let (&value, rest) = input.split_first()?;
                let count = 257 - control as usize;
                let (destination, tail) = row.split_at_mut_checked(count)?;
                destination.fill(value);
                input = rest;
                row = tail;
            }
            _ => {}
        }
    }
    row.is_empty().then_some(())
}

fn read_rows(
    reader: &mut impl Read,
    output: &mut [u8],
    row_size: usize,
    cancelled: &AtomicBool,
) -> Option<()> {
    for row in output.chunks_exact_mut(row_size) {
        if cancelled.load(Ordering::Relaxed) {
            return None;
        }
        reader.read_exact(row).ok()?;
    }
    Some(())
}

fn composite(
    reader: &mut impl Read,
    header: &[u8; 26],
    target: (u32, u32),
    cancelled: &AtomicBool,
) -> Option<DynamicImage> {
    let channels = u16::from_be_bytes(header[12..14].try_into().ok()?) as usize;
    let height = u32::from_be_bytes(header[14..18].try_into().ok()?);
    let width = u32::from_be_bytes(header[18..22].try_into().ok()?);
    let depth = u16::from_be_bytes(header[22..24].try_into().ok()?);
    let mode = u16::from_be_bytes(header[24..26].try_into().ok()?);
    let colors = match mode {
        1 => 1,
        3 => 3,
        _ => return None,
    };
    if !(1..=30_000).contains(&width)
        || !(1..=30_000).contains(&height)
        || !(colors..=56).contains(&channels)
        || !matches!(depth, 8 | 16)
    {
        return None;
    }
    let sample_bytes = depth as usize / 8;
    let row_size = width as usize * sample_bytes;
    let plane_size = row_size.checked_mul(height as usize)?;
    let len = plane_size.checked_mul(colors)?;
    if len > MAX_COMPOSITE || cancelled.load(Ordering::Relaxed) {
        return None;
    }
    let compression = u16::from_be_bytes(bytes(reader)?);
    if compression > 3 || (compression == 3 && depth != 8) {
        return None;
    }
    let scale = (target.0 as f64 / width as f64)
        .min(target.1 as f64 / height as f64)
        .min(1.0);
    let out_width = ((width as f64 * scale).round() as u32).max(1);
    let out_height = ((height as f64 * scale).round() as u32).max(1);
    let output_size = out_width as usize * out_height as usize * 3;
    let _memory = crate::compute::memory(len + output_size + 4 * 1024 * 1024).ok()?;
    let mut planes = vec![0; len];
    match compression {
        0 => read_rows(reader, &mut planes, row_size, cancelled)?,
        1 => {
            let mut lengths = vec![0; channels * height as usize * 2];
            reader.read_exact(&mut lengths).ok()?;
            let mut packed = Vec::new();
            for (row, count) in planes
                .chunks_exact_mut(row_size)
                .zip(lengths.chunks_exact(2))
            {
                if cancelled.load(Ordering::Relaxed) {
                    return None;
                }
                packed.resize(u16::from_be_bytes(count.try_into().ok()?) as usize, 0);
                reader.read_exact(&mut packed).ok()?;
                unpack_row(&packed, row)?;
            }
        }
        _ => {
            let mut zip = ZlibDecoder::new(reader.take(MAX_COMPOSITE as u64));
            read_rows(&mut zip, &mut planes, row_size, cancelled)?;
            if compression == 3 {
                for row in planes.chunks_exact_mut(row_size) {
                    for index in 1..row.len() {
                        row[index] = row[index].wrapping_add(row[index - 1]);
                    }
                }
            }
        }
    }
    if cancelled.load(Ordering::Relaxed) {
        return None;
    }
    Some(DynamicImage::ImageRgb8(RgbImage::from_fn(
        out_width,
        out_height,
        |x, y| {
            let offset = (y * height / out_height) as usize * row_size
                + (x * width / out_width) as usize * sample_bytes;
            let red = planes[offset];
            if colors == 1 {
                Rgb([red; 3])
            } else {
                Rgb([
                    red,
                    planes[plane_size + offset],
                    planes[2 * plane_size + offset],
                ])
            }
        },
    )))
}

pub fn thumbnail(
    path: &Path,
    target: (u32, u32),
    cancelled: &AtomicBool,
) -> DbResult<DynamicImage> {
    decode(path, target, cancelled, false)
}

pub fn screen_preview(
    path: &Path,
    target: (u32, u32),
    cancelled: &AtomicBool,
) -> DbResult<DynamicImage> {
    decode(path, target, cancelled, true)
}

fn decode(
    path: &Path,
    target: (u32, u32),
    cancelled: &AtomicBool,
    prefer_composite: bool,
) -> DbResult<DynamicImage> {
    let file = File::open(path).map_err(|error| format!("Could not open this PSD: {error}"))?;
    let metadata = file.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_file() {
        return Err(INVALID.into());
    }
    let mut reader = BufReader::new(file);
    let mut decode = || -> Option<DynamicImage> {
        let header = bytes::<26>(&mut reader)?;
        if &header[..6] != b"8BPS\0\x01" {
            return None;
        }
        let color_end = section_end(&mut reader, metadata.len())?;
        reader.seek(SeekFrom::Start(color_end)).ok()?;
        let resources_end = section_end(&mut reader, metadata.len())?;
        let resources_start = reader.stream_position().ok()?;
        if !prefer_composite {
            if let Some(preview) = embedded_thumbnail(&mut reader, resources_end, cancelled) {
                return Some(preview);
            }
        }
        let merged = (|| {
            reader.seek(SeekFrom::Start(resources_end)).ok()?;
            let layers_end = section_end(&mut reader, metadata.len())?;
            reader.seek(SeekFrom::Start(layers_end)).ok()?;
            composite(&mut reader, &header, target, cancelled)
        })();
        if merged.is_some() || !prefer_composite {
            return merged;
        }
        reader.seek(SeekFrom::Start(resources_start)).ok()?;
        embedded_thumbnail(&mut reader, resources_end, cancelled)
    };
    decode().ok_or_else(|| INVALID.into())
}
