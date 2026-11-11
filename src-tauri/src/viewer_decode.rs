//! Decode JPEG previews through the built-in Windows codec before allocating full-size pixels.
use crate::repository::DbResult;
use image::{metadata::Orientation, DynamicImage, ImageDecoder, ImageEncoder};
use std::{
    io::{Cursor, Read},
    path::Path,
};
use windows::{
    core::Interface,
    Win32::{
        Graphics::Imaging::{
            CLSID_WICImagingFactory, CLSID_WICJpegDecoder, CLSID_WICJpegEncoder,
            GUID_WICPixelFormat24bppBGR, GUID_WICPixelFormat24bppRGB, GUID_WICPixelFormat8bppGray,
            IWICBitmapDecoder, IWICBitmapEncoder, IWICBitmapSourceTransform, IWICImagingFactory,
            WICBitmapEncoderNoCache, WICBitmapInterpolationModeFant, WICBitmapTransformRotate0,
            WICDecodeMetadataCacheOnDemand,
        },
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize,
            StructuredStorage::CreateStreamOnHGlobal, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
            STATFLAG_NONAME, STATSTG, STREAM_SEEK_SET,
        },
    },
};

pub const MAX_SOURCE_BYTES: u64 = 32 * 1024 * 1024;
const MAX_PREVIEW_BYTES: usize = 2 * 1024 * 1024;

pub fn fit((width, height): (u32, u32), (max_width, max_height): (u32, u32)) -> (u32, u32) {
    let scale = (max_width as f64 / width as f64)
        .min(max_height as f64 / height as f64)
        .min(1.0);
    (
        (width as f64 * scale).round().max(1.0) as u32,
        (height as f64 * scale).round().max(1.0) as u32,
    )
}

fn swaps_axes(orientation: Orientation) -> bool {
    matches!(
        orientation,
        Orientation::Rotate90
            | Orientation::Rotate270
            | Orientation::Rotate90FlipH
            | Orientation::Rotate270FlipH
    )
}

fn read_source(path: &Path) -> DbResult<Vec<u8>> {
    let mut bytes = Vec::new();
    std::fs::File::open(path)
        .and_then(|file| file.take(MAX_SOURCE_BYTES + 1).read_to_end(&mut bytes))
        .map_err(|err| err.to_string())?;
    if bytes.len() as u64 > MAX_SOURCE_BYTES {
        return Err("Use a regular image up to 32 MB.".into());
    }
    Ok(bytes)
}

struct Apartment;
impl Apartment {
    fn initialize() -> Option<Self> {
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }
            .ok()
            .ok()?;
        Some(Self)
    }
}
impl Drop for Apartment {
    fn drop(&mut self) {
        // Paired with the successful CoInitializeEx on this worker.
        unsafe { CoUninitialize() };
    }
}

fn jpeg_pixels(encoded: &[u8], full: (u32, u32), desired: (u32, u32)) -> Option<DynamicImage> {
    let factor = [8, 4, 2].into_iter().find(|factor| {
        full.0.div_ceil(*factor) >= desired.0 && full.1.div_ceil(*factor) >= desired.1
    })?;
    // WIC's stream refers to encoded for the lifetime of this call. Its fixed decoder
    // receives a bounded buffer, and all COM objects are released before the apartment.
    unsafe {
        let _apartment = Apartment::initialize()?;
        let factory: IWICImagingFactory =
            CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER).ok()?;
        let stream = factory.CreateStream().ok()?;
        stream.InitializeFromMemory(encoded).ok()?;
        let decoder: IWICBitmapDecoder =
            CoCreateInstance(&CLSID_WICJpegDecoder, None, CLSCTX_INPROC_SERVER).ok()?;
        decoder
            .Initialize(&stream, WICDecodeMetadataCacheOnDemand)
            .ok()?;
        let frame = decoder.GetFrame(0).ok()?;
        let (mut width, mut height) = (0, 0);
        frame.GetSize(&mut width, &mut height).ok()?;
        if (width, height) != full {
            return None;
        }
        let transform: IWICBitmapSourceTransform = frame.cast().ok()?;
        (width, height) = (width.div_ceil(factor), height.div_ceil(factor));
        transform.GetClosestSize(&mut width, &mut height).ok()?;
        if width < desired.0
            || height < desired.1
            || width > full.0
            || height > full.1
            || (width, height) == full
        {
            return None;
        }
        let mut format = GUID_WICPixelFormat24bppBGR;
        transform.GetClosestPixelFormat(&mut format).ok()?;
        let channels =
            if format == GUID_WICPixelFormat24bppBGR || format == GUID_WICPixelFormat24bppRGB {
                3
            } else if format == GUID_WICPixelFormat8bppGray {
                1
            } else {
                return None;
            };
        let stride = width * channels;
        let mut pixels = vec![0; (stride * height) as usize];
        transform
            .CopyPixels(
                std::ptr::null(),
                width,
                height,
                &format,
                WICBitmapTransformRotate0,
                stride,
                &mut pixels,
            )
            .ok()?;
        if format == GUID_WICPixelFormat24bppBGR {
            for pixel in pixels.chunks_exact_mut(3) {
                pixel.swap(0, 2);
            }
        }
        if channels == 1 {
            image::GrayImage::from_raw(width, height, pixels).map(DynamicImage::ImageLuma8)
        } else {
            image::RgbImage::from_raw(width, height, pixels).map(DynamicImage::ImageRgb8)
        }
    }
}

fn jpeg_preview(
    encoded: &[u8],
    full: (u32, u32),
    bounds: (u32, u32),
    profile: bool,
) -> Option<(DynamicImage, Option<Vec<u8>>)> {
    let mut header = image::codecs::jpeg::JpegDecoder::new(Cursor::new(encoded)).ok()?;
    if header.dimensions() != full {
        return None;
    }
    let orientation = header.orientation().ok()?;
    let raw_bounds = if swaps_axes(orientation) {
        (bounds.1, bounds.0)
    } else {
        bounds
    };
    let mut pixels = jpeg_pixels(encoded, full, fit(full, raw_bounds))?;
    pixels.apply_orientation(orientation);
    let icc = if profile {
        header.icc_profile().ok()?
    } else {
        None
    };
    Some((pixels, icc))
}

pub fn thumbnail_jpeg(path: &Path, full: (u32, u32), bounds: (u32, u32)) -> Option<DynamicImage> {
    // Avoid reading the whole file twice for the formats using the regular decoder.
    let mut signature = [0; 3];
    std::fs::File::open(path)
        .ok()?
        .read_exact(&mut signature)
        .ok()?;
    if signature != [0xff, 0xd8, 0xff] {
        return None;
    }
    jpeg_preview(&read_source(path).ok()?, full, bounds, false).map(|(pixels, _)| pixels)
}

pub struct ScreenPreview {
    pub width: u32,
    pub height: u32,
    pub mime: &'static str,
    pub bytes: Vec<u8>,
}

fn still_preview(
    mut decoder: impl ImageDecoder,
    full: (u32, u32),
    bounds: (u32, u32),
) -> Option<(DynamicImage, Option<Vec<u8>>)> {
    if decoder.dimensions() != full
        || decoder.color_type().bytes_per_pixel() > decoder.color_type().channel_count()
    {
        return None;
    }
    let orientation = decoder.orientation().ok()?;
    let oriented = if swaps_axes(orientation) {
        (full.1, full.0)
    } else {
        full
    };
    if fit(oriented, bounds) == oriented {
        return None;
    }
    let icc = decoder.icc_profile().ok()?;
    let mut pixels = DynamicImage::from_decoder(decoder).ok()?;
    pixels.apply_orientation(orientation);
    Some((pixels, icc))
}

fn encode_screen_jpeg(
    pixels: DynamicImage,
    (width, height): (u32, u32),
    profile: Option<Vec<u8>>,
) -> Option<ScreenPreview> {
    let (source_width, source_height) = (pixels.width(), pixels.height());
    let (mut format, stride, raw) = match pixels {
        DynamicImage::ImageLuma8(gray) => {
            (GUID_WICPixelFormat8bppGray, source_width, gray.into_raw())
        }
        other => (
            GUID_WICPixelFormat24bppRGB,
            source_width * 3,
            other.into_rgb8().into_raw(),
        ),
    };
    // The source pixels stay alive through WriteSource. The stream owns its output
    // memory and releases it when the final COM reference goes away.
    unsafe {
        let _apartment = Apartment::initialize()?;
        let factory: IWICImagingFactory =
            CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER).ok()?;
        let bitmap = factory
            .CreateBitmapFromMemory(source_width, source_height, &format, stride, &raw)
            .ok()?;
        let scaler = factory.CreateBitmapScaler().ok()?;
        scaler
            .Initialize(&bitmap, width, height, WICBitmapInterpolationModeFant)
            .ok()?;

        let stream = CreateStreamOnHGlobal(Default::default(), true).ok()?;
        let encoder: IWICBitmapEncoder =
            CoCreateInstance(&CLSID_WICJpegEncoder, None, CLSCTX_INPROC_SERVER).ok()?;
        encoder.Initialize(&stream, WICBitmapEncoderNoCache).ok()?;
        let mut frame = None;
        encoder
            .CreateNewFrame(&mut frame, std::ptr::null_mut())
            .ok()?;
        let frame = frame?;
        frame.Initialize(None).ok()?;
        frame.SetSize(width, height).ok()?;
        frame.SetPixelFormat(&mut format).ok()?;
        if let Some(icc) = profile {
            let color = factory.CreateColorContext().ok()?;
            color.InitializeFromMemory(&icc).ok()?;
            frame.SetColorContexts(&[Some(color)]).ok()?;
        }
        frame.WriteSource(&scaler, std::ptr::null()).ok()?;
        frame.Commit().ok()?;
        encoder.Commit().ok()?;

        let mut stat = STATSTG::default();
        stream.Stat(&mut stat, STATFLAG_NONAME).ok()?;
        let len = usize::try_from(stat.cbSize).ok()?;
        if len == 0 || len > MAX_PREVIEW_BYTES {
            return None;
        }
        let mut bytes = vec![0; len];
        let mut read = 0;
        stream.Seek(0, STREAM_SEEK_SET, None).ok()?;
        stream
            .Read(bytes.as_mut_ptr().cast(), len as u32, Some(&mut read))
            .ok()
            .ok()?;
        if read as usize != len {
            return None;
        }
        Some(ScreenPreview {
            width,
            height,
            mime: "image/jpeg",
            bytes,
        })
    }
}

pub fn screen_preview(path: &Path, full: (u32, u32), bounds: (u32, u32)) -> Option<ScreenPreview> {
    // A small image already fits either way, including a rotated original.
    if full.0.max(full.1) <= bounds.0.min(bounds.1) {
        return None;
    }
    let encoded = read_source(path).ok()?;
    let format = image::guess_format(&encoded).ok()?;
    let input = Cursor::new(&encoded);
    let (pixels, icc) = match format {
        image::ImageFormat::Jpeg => jpeg_preview(&encoded, full, bounds, true)?,
        image::ImageFormat::Png => {
            let decoder = image::codecs::png::PngDecoder::new(input).ok()?;
            if decoder.is_apng().ok()? {
                return None;
            }
            // The browser handles explicitly nonstandard PNG gamma on the original.
            if decoder
                .gamma_value()
                .ok()?
                .is_some_and(|gamma| (gamma - 0.45455).abs() > 0.0001)
            {
                return None;
            }
            still_preview(decoder, full, bounds)?
        }
        image::ImageFormat::WebP => {
            let decoder = image::codecs::webp::WebPDecoder::new(input).ok()?;
            if decoder.has_animation() {
                return None;
            }
            still_preview(decoder, full, bounds)?
        }
        _ => return None,
    };
    let (width, height) = fit((pixels.width(), pixels.height()), bounds);
    if format == image::ImageFormat::Jpeg {
        return encode_screen_jpeg(pixels, (width, height), icc);
    }
    use image::codecs::png::{CompressionType, FilterType, PngEncoder};
    let rgba = pixels.thumbnail(width, height).into_rgba8();
    let (width, height) = rgba.dimensions();
    let mut bytes = Vec::new();
    let mut encoder =
        PngEncoder::new_with_quality(&mut bytes, CompressionType::Fast, FilterType::Sub);
    if let Some(icc) = icc {
        encoder.set_icc_profile(icc).ok()?;
    }
    encoder
        .write_image(&rgba, width, height, image::ExtendedColorType::Rgba8)
        .ok()?;
    (bytes.len() <= MAX_PREVIEW_BYTES).then_some(ScreenPreview {
        width,
        height,
        mime: "image/png",
        bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jpeg_decodes_at_one_eighth_and_preserves_exif_rotation() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("oriented.jpg");
        let mut encoded = Vec::new();
        let mut encoder = image::codecs::jpeg::JpegEncoder::new(&mut encoded);
        // Little-endian TIFF containing only Orientation = 6 (90 degrees).
        encoder
            .set_exif_metadata(vec![
                0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0,
                0, 0,
            ])
            .unwrap();
        let pixels = image::RgbImage::from_pixel(3200, 2400, image::Rgb([200, 30, 10]));
        encoder.encode_image(&pixels).unwrap();
        std::fs::write(&path, &encoded).unwrap();
        let thumbnail = thumbnail_jpeg(&path, (3200, 2400), (320, 240)).unwrap();
        assert_eq!((thumbnail.width(), thumbnail.height()), (300, 400));
        let preview = screen_preview(&path, (3200, 2400), (1280, 1024)).unwrap();
        assert_eq!(preview.mime, "image/jpeg");
        assert_eq!((preview.width, preview.height), (768, 1024));
        let decoded = image::load_from_memory(&preview.bytes).unwrap().into_rgb8();
        assert!(decoded.get_pixel(10, 10)[0] > 180);
        assert!(decoded.get_pixel(10, 10)[2] < 30);
        assert!(screen_preview(&path, (3200, 2400), (3200, 3200)).is_none());
    }

    #[test]
    fn static_png_preview_preserves_alpha() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("transparent.png");
        image::RgbaImage::from_pixel(800, 600, image::Rgba([10, 20, 30, 64]))
            .save(&path)
            .unwrap();
        let preview = screen_preview(&path, (800, 600), (400, 320)).unwrap();
        assert_eq!(preview.mime, "image/png");
        assert_eq!((preview.width, preview.height), (400, 300));
        let decoded = image::load_from_memory(&preview.bytes)
            .unwrap()
            .into_rgba8();
        assert_eq!(decoded.get_pixel(10, 10)[3], 64);
    }
}
