//! Photo formats the app accepts.
//!
//! JPEG, PNG and WebP are decoded by the `image` crate. HEIC/HEIF, AVIF, JPEG XL and camera RAW
//! are decoded by the codecs Windows provides through WIC (the HEIF Image Extensions with the
//! HEVC or AV1 Video Extensions, the JPEG XL decoder and the Raw Image Extension). Only decoders
//! registered for those extensions are ever created. Imports always store the app's own JPEG or
//! PNG copy, so the WebView never needs these codecs. `src/config/photo-formats.json` repeats
//! these lists for the interface; a test keeps them equal.

use image::DynamicImage;
use std::path::Path;

/// Decoded by the `image` crate.
pub const BUILT_IN: [&str; 4] = ["jpg", "jpeg", "png", "webp"];
const PHOTO: [&str; 5] = ["heic", "heif", "hif", "avif", "jxl"];
const RAW: [&str; 21] = [
    "dng", "cr2", "cr3", "crw", "nef", "nrw", "arw", "srf", "sr2", "raf", "orf", "rw2", "rwl",
    "pef", "srw", "3fr", "iiq", "erf", "kdc", "mrw", "x3f",
];
pub const MAX_BYTES: u64 = 32 * 1024 * 1024;
/// Camera RAW files are routinely 25–80 MB.
pub const MAX_RAW_BYTES: u64 = 128 * 1024 * 1024;
/// Larger photos from Windows codecs are scaled to fit, like the `image` crate's pixel limit.
pub const MAX_SIDE: u32 = 8192;
pub const UNSUPPORTED: &str = "Choose a JPG, PNG, WebP, HEIC, AVIF, JPEG XL or camera RAW photo.";

fn extension(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}
fn windows_extension(ext: &str) -> bool {
    PHOTO.contains(&ext) || RAW.contains(&ext)
}
/// Every extension the import pickers and folder scans accept.
pub fn supported(path: &Path) -> bool {
    let ext = extension(path);
    BUILT_IN.contains(&ext.as_str()) || windows_extension(&ext)
}
/// Whether this file is decoded by Windows rather than the `image` crate.
pub fn uses_windows(path: &Path) -> bool {
    windows_extension(&extension(path))
}
pub fn max_bytes(path: &Path) -> u64 {
    if RAW.contains(&extension(path).as_str()) {
        MAX_RAW_BYTES
    } else {
        MAX_BYTES
    }
}

/// The size `image::DynamicImage::thumbnail` would choose for fitting inside the limit.
fn capped(width: u32, height: u32) -> (u32, u32) {
    if width <= MAX_SIDE && height <= MAX_SIDE {
        return (width, height);
    }
    let ratio =
        (f64::from(MAX_SIDE) / f64::from(width)).min(f64::from(MAX_SIDE) / f64::from(height));
    let side = |v: u32| ((f64::from(v) * ratio).round() as u32).clamp(1, MAX_SIDE);
    (side(width), side(height))
}

/// Decodes a photo through Windows: upright, at most 8192 px a side, RGB unless it has transparency.
pub fn decode(bytes: &[u8]) -> Result<DynamicImage, String> {
    wic::with_decoder(wic::Source::Bytes(bytes), |decoder| decoder.pixels())
}
/// Displayed (upright, capped) size of a photo Windows can decode.
pub fn dimensions(bytes: &[u8]) -> Result<(u32, u32), String> {
    wic::with_decoder(wic::Source::Bytes(bytes), |decoder| decoder.size())
}
/// Like [`dimensions`], reading only what the codec needs from the file.
pub fn file_dimensions(path: &Path) -> Result<(u32, u32), String> {
    wic::with_decoder(wic::Source::File(path), |decoder| decoder.size())
}

mod wic {
    use super::{capped, windows_extension, PHOTO, RAW, UNSUPPORTED};
    use image::{metadata::Orientation, DynamicImage, RgbaImage};
    use std::path::Path;
    use windows::core::{Interface, HSTRING, PCWSTR};
    use windows::Win32::Foundation::GENERIC_READ;
    use windows::Win32::Graphics::Imaging::{
        CLSID_WICImagingFactory, GUID_WICPixelFormat32bppRGBA, IWICBitmapDecoder,
        IWICBitmapDecoderInfo, IWICBitmapFrameDecode, IWICBitmapSource, IWICImagingFactory,
        IWICStream, WICBitmapDecoderCapabilityCanDecodeAllImages,
        WICBitmapDecoderCapabilityCanDecodeSomeImages, WICBitmapInterpolationModeFant,
        WICComponentEnumerateDefault, WICConvertBitmapSource, WICDecodeMetadataCacheOnDemand,
        WICDecoder,
    };
    use windows::Win32::System::Com::StructuredStorage::{PropVariantClear, PROPVARIANT};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_MULTITHREADED, STREAM_SEEK_SET,
    };
    use windows::Win32::System::Variant::VT_UI2;

    pub enum Source<'a> {
        Bytes(&'a [u8]),
        File(&'a Path),
    }

    /// Balances a successful CoInitializeEx; a thread already in another apartment keeps it.
    struct Apartment(bool);
    impl Apartment {
        fn enter() -> Self {
            Self(unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok())
        }
    }
    impl Drop for Apartment {
        fn drop(&mut self) {
            if self.0 {
                unsafe { CoUninitialize() };
            }
        }
    }

    pub struct Decoder {
        factory: IWICImagingFactory,
        frame: IWICBitmapFrameDecode,
        orientation: Orientation,
    }

    fn fail<E>(_: E) -> String {
        UNSUPPORTED.to_string()
    }

    /// Runs `work` with a decoder for `source`; every COM object is released before the apartment.
    pub fn with_decoder<T>(
        source: Source,
        work: impl FnOnce(&Decoder) -> Result<T, String>,
    ) -> Result<T, String> {
        let _apartment = Apartment::enter();
        let decoder = open(source)?;
        work(&decoder)
    }

    /// The extensions a registered decoder claims, lowercase and without dots.
    fn extensions(info: &IWICBitmapDecoderInfo) -> Vec<String> {
        // The sizing call reports the length even though it fails for lack of a buffer.
        let mut length = 0u32;
        let _ = unsafe { info.GetFileExtensions(&mut [], &mut length) };
        let mut text = vec![0u16; length as usize];
        if length == 0 || unsafe { info.GetFileExtensions(&mut text, &mut length) }.is_err() {
            return Vec::new();
        }
        String::from_utf16_lossy(&text)
            .trim_end_matches('\0')
            .split(',')
            .map(|ext| ext.trim().trim_start_matches('.').to_ascii_lowercase())
            .collect()
    }

    fn open(source: Source) -> Result<Decoder, String> {
        unsafe {
            let factory: IWICImagingFactory =
                CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)
                    .map_err(|_| "Windows image decoding is unavailable.".to_string())?;
            let stream: IWICStream = factory.CreateStream().map_err(fail)?;
            match source {
                Source::Bytes(bytes) => stream.InitializeFromMemory(bytes).map_err(fail)?,
                Source::File(path) => stream
                    .InitializeFromFilename(&HSTRING::from(path.as_os_str()), GENERIC_READ.0)
                    .map_err(|_| {
                        "The selected image is unavailable. Choose it again.".to_string()
                    })?,
            }
            let (decoder, raw) = matching_decoder(&factory, &stream)?;
            let frame = decoder.GetFrame(0).map_err(fail)?;
            // The HEIF and JPEG XL decoders already apply the stored rotation (a quarter-turned
            // HEIC decodes upright), so their EXIF orientation must not turn it again. Camera RAW
            // decoders return the sensor's orientation and leave the turn to the reader.
            let orientation = if raw {
                orientation(&frame)
            } else {
                Orientation::NoTransforms
            };
            Ok(Decoder {
                factory,
                frame,
                orientation,
            })
        }
    }

    /// Only decoders for the accepted formats may claim the data. Also says whether it is a RAW one.
    unsafe fn matching_decoder(
        factory: &IWICImagingFactory,
        stream: &IWICStream,
    ) -> Result<(IWICBitmapDecoder, bool), String> {
        unsafe {
            let components = factory
                .CreateComponentEnumerator(
                    WICDecoder.0 as u32,
                    WICComponentEnumerateDefault.0 as u32,
                )
                .map_err(fail)?;
            loop {
                let mut item = [None];
                let mut fetched = 0u32;
                if components.Next(&mut item, Some(&mut fetched)).is_err() || fetched == 0 {
                    return Err(UNSUPPORTED.into());
                }
                let Some(Ok(info)) = item[0].take().map(|c| c.cast::<IWICBitmapDecoderInfo>())
                else {
                    continue;
                };
                let claimed = extensions(&info);
                if !claimed.iter().any(|ext| windows_extension(ext)) {
                    continue;
                }
                let raw = claimed.iter().any(|ext| RAW.contains(&ext.as_str()))
                    && !claimed.iter().any(|ext| PHOTO.contains(&ext.as_str()));
                // Packaged codecs may register no byte patterns; ask the decoder itself then.
                stream.Seek(0, STREAM_SEEK_SET, None).map_err(fail)?;
                let pattern = info.MatchesPattern(stream).is_ok_and(|m| m.as_bool());
                let Ok(decoder) = info.CreateInstance() else {
                    continue;
                };
                if !pattern {
                    stream.Seek(0, STREAM_SEEK_SET, None).map_err(fail)?;
                    let decodes = (WICBitmapDecoderCapabilityCanDecodeAllImages.0
                        | WICBitmapDecoderCapabilityCanDecodeSomeImages.0)
                        as u32;
                    if !decoder
                        .QueryCapability(stream)
                        .is_ok_and(|capability| capability & decodes != 0)
                    {
                        continue;
                    }
                }
                stream.Seek(0, STREAM_SEEK_SET, None).map_err(fail)?;
                if decoder
                    .Initialize(stream, WICDecodeMetadataCacheOnDemand)
                    .is_ok()
                {
                    return Ok((decoder, raw));
                }
            }
        }
    }

    /// The EXIF-style orientation a RAW decoder reports; none means upright.
    fn orientation(frame: &IWICBitmapFrameDecode) -> Orientation {
        unsafe {
            let Ok(reader) = frame.GetMetadataQueryReader() else {
                return Orientation::NoTransforms;
            };
            let mut value = PROPVARIANT::default();
            let name = HSTRING::from("System.Photo.Orientation");
            let found = reader
                .GetMetadataByName(PCWSTR(name.as_ptr()), &mut value)
                .is_ok();
            let raw = (found && value.Anonymous.Anonymous.vt == VT_UI2)
                .then(|| value.Anonymous.Anonymous.Anonymous.uiVal);
            let _ = PropVariantClear(&mut value);
            raw.and_then(|v| u8::try_from(v).ok())
                .and_then(Orientation::from_exif)
                .unwrap_or(Orientation::NoTransforms)
        }
    }

    impl Decoder {
        fn stored_size(&self) -> Result<(u32, u32), String> {
            let (mut width, mut height) = (0u32, 0u32);
            unsafe { self.frame.GetSize(&mut width, &mut height) }.map_err(fail)?;
            if width == 0 || height == 0 {
                return Err(UNSUPPORTED.into());
            }
            Ok(capped(width, height))
        }
        fn turns(&self) -> bool {
            matches!(
                self.orientation,
                Orientation::Rotate90
                    | Orientation::Rotate270
                    | Orientation::Rotate90FlipH
                    | Orientation::Rotate270FlipH
            )
        }
        pub fn size(&self) -> Result<(u32, u32), String> {
            let (width, height) = self.stored_size()?;
            Ok(if self.turns() {
                (height, width)
            } else {
                (width, height)
            })
        }
        pub fn pixels(&self) -> Result<DynamicImage, String> {
            let (mut width, mut height) = (0u32, 0u32);
            unsafe { self.frame.GetSize(&mut width, &mut height) }.map_err(fail)?;
            let (target_width, target_height) = self.stored_size()?;
            let mut source: IWICBitmapSource = self.frame.cast().map_err(fail)?;
            if (target_width, target_height) != (width, height) {
                let scaler = unsafe { self.factory.CreateBitmapScaler() }.map_err(fail)?;
                unsafe {
                    scaler.Initialize(
                        &source,
                        target_width,
                        target_height,
                        WICBitmapInterpolationModeFant,
                    )
                }
                .map_err(fail)?;
                source = scaler.cast().map_err(fail)?;
            }
            let rgba = unsafe { WICConvertBitmapSource(&GUID_WICPixelFormat32bppRGBA, &source) }
                .map_err(fail)?;
            let stride = target_width
                .checked_mul(4)
                .ok_or_else(|| UNSUPPORTED.to_string())?;
            let mut buffer = vec![0u8; stride as usize * target_height as usize];
            unsafe { rgba.CopyPixels(std::ptr::null(), stride, &mut buffer) }
                .map_err(|_| "This photo could not be decoded.".to_string())?;
            let image = RgbaImage::from_raw(target_width, target_height, buffer)
                .ok_or_else(|| UNSUPPORTED.to_string())?;
            let mut image = if image.pixels().all(|p| p.0[3] == u8::MAX) {
                DynamicImage::ImageRgb8(DynamicImage::ImageRgba8(image).to_rgb8())
            } else {
                DynamicImage::ImageRgba8(image)
            };
            image.apply_orientation(self.orientation);
            Ok(image)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn matches_the_list_the_interface_uses() {
        let shared: serde_json::Value =
            serde_json::from_str(include_str!("../../src/config/photo-formats.json")).unwrap();
        let list =
            |key: &str| -> Vec<String> { serde_json::from_value(shared[key].clone()).unwrap() };
        assert_eq!(list("builtIn"), BUILT_IN);
        assert_eq!(list("photo"), PHOTO);
        assert_eq!(list("raw"), RAW);
        assert_eq!(shared["maxBytes"], MAX_BYTES);
        assert_eq!(shared["maxRawBytes"], MAX_RAW_BYTES);
    }

    #[test]
    fn extensions_and_limits() {
        assert!(supported(Path::new("a/B.JPG")));
        assert!(supported(Path::new("a/photo.HEIC")));
        assert!(supported(Path::new("x.avif")) && supported(Path::new("x.jxl")));
        assert!(supported(Path::new("x.cr3")) && supported(Path::new("x.DNG")));
        assert!(!supported(Path::new("x.tif")) && !supported(Path::new("x.gif")));
        assert!(!supported(Path::new("noextension")));
        assert!(uses_windows(Path::new("x.heif")) && !uses_windows(Path::new("x.webp")));
        assert_eq!(max_bytes(Path::new("x.nef")), MAX_RAW_BYTES);
        assert_eq!(max_bytes(Path::new("x.heic")), MAX_BYTES);
        assert_eq!(capped(9504, 6336), (8192, 5461));
        assert_eq!(capped(640, 480), (640, 480));
    }

    #[test]
    fn rejects_formats_outside_the_list() {
        // A valid BMP is decodable by Windows, but it is not an accepted photo format.
        let mut bmp = b"BM".to_vec();
        for value in [58u32, 0, 54, 40, 1, 1] {
            bmp.extend(value.to_le_bytes());
        }
        bmp.extend([1, 0, 24, 0]);
        for value in [0u32, 4, 2835, 2835, 0, 0] {
            bmp.extend(value.to_le_bytes());
        }
        bmp.extend([0, 0, 255, 0]);
        assert!(decode(&bmp).is_err());
        assert!(decode(b"not a photo").is_err());
        assert!(dimensions(&[]).is_err());
    }

    /// A real AVIF written by ffmpeg, when ffmpeg and the AV1 Video Extension are present.
    #[test]
    fn decodes_avif_through_windows_when_available() {
        let Some(ffmpeg) = ["C:/FFMpeg/ffmpeg.exe", "ffmpeg"]
            .iter()
            .map(PathBuf::from)
            .find(|p| {
                std::process::Command::new(p)
                    .arg("-version")
                    .output()
                    .is_ok_and(|o| o.status.success())
            })
        else {
            eprintln!("skipped: ffmpeg is not installed");
            return;
        };
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("wide.avif");
        let made = std::process::Command::new(ffmpeg)
            .args([
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=0x2080c0:s=96x64",
                "-frames:v",
                "1",
            ])
            .arg(&path)
            .status()
            .is_ok_and(|s| s.success());
        if !made {
            eprintln!("skipped: this ffmpeg cannot write AVIF");
            return;
        }
        let bytes = std::fs::read(&path).unwrap();
        match decode(&bytes) {
            Ok(image) => {
                assert_eq!((image.width(), image.height()), (96, 64));
                assert_eq!(dimensions(&bytes).unwrap(), (96, 64));
                assert_eq!(file_dimensions(&path).unwrap(), (96, 64));
                let pixel = image.to_rgb8().get_pixel(48, 32).0;
                assert!(pixel[2] > pixel[0] + 80, "blue stays blue: {pixel:?}");
            }
            Err(e) => eprintln!("skipped: no Windows AVIF decoder ({e})"),
        }
    }

    /// Writes a HEIC through the Windows HEIF encoder, optionally with a stored rotation (`irot`).
    fn heic(width: u32, height: u32, rotate90: bool) -> Option<Vec<u8>> {
        use windows::core::{HSTRING, PWSTR};
        use windows::Win32::Foundation::GENERIC_WRITE;
        use windows::Win32::Graphics::Imaging::*;
        use windows::Win32::System::Com::StructuredStorage::PROPBAG2;
        use windows::Win32::System::Com::*;
        use windows::Win32::System::Variant::{VARIANT, VT_UI1};
        let dir = tempfile::tempdir().ok()?;
        let path = dir.path().join("test.heic");
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let factory: IWICImagingFactory =
                CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER).ok()?;
            let stream = factory.CreateStream().ok()?;
            stream
                .InitializeFromFilename(&HSTRING::from(path.as_os_str()), GENERIC_WRITE.0)
                .ok()?;
            let encoder = factory
                .CreateEncoder(&GUID_ContainerFormatHeif, std::ptr::null())
                .ok()?;
            encoder.Initialize(&stream, WICBitmapEncoderNoCache).ok()?;
            let (mut frame, mut options) = (None, None);
            encoder.CreateNewFrame(&mut frame, &mut options).ok()?;
            let (frame, options) = (frame?, options?);
            if rotate90 {
                let mut name: Vec<u16> = "BitmapTransform\0".encode_utf16().collect();
                let bag = PROPBAG2 {
                    pstrName: PWSTR(name.as_mut_ptr()),
                    ..Default::default()
                };
                let mut value = VARIANT::default();
                (*value.Anonymous.Anonymous).vt = VT_UI1;
                (*value.Anonymous.Anonymous).Anonymous.bVal = WICBitmapTransformRotate90.0 as u8;
                options.Write(1, &bag, &value).ok()?;
            }
            frame.Initialize(&options).ok()?;
            frame.SetSize(width, height).ok()?;
            let mut format = GUID_WICPixelFormat24bppBGR;
            frame.SetPixelFormat(&mut format).ok()?;
            // Left half blue, right half red (BGR order).
            let pixels: Vec<u8> = (0..height)
                .flat_map(|_| {
                    (0..width).flat_map(|x| {
                        if x < width / 2 {
                            [255, 0, 0]
                        } else {
                            [0, 0, 255]
                        }
                    })
                })
                .collect();
            // The encoder may pick its own pixel format; WriteSource converts to it.
            let bitmap = factory
                .CreateBitmapFromMemory(
                    width,
                    height,
                    &GUID_WICPixelFormat24bppBGR,
                    width * 3,
                    &pixels,
                )
                .ok()?;
            frame.WriteSource(&bitmap, std::ptr::null()).ok()?;
            frame.Commit().ok()?;
            encoder.Commit().ok()?;
        }
        std::fs::read(&path).ok()
    }

    #[test]
    fn heic_decodes_upright_when_windows_can_encode_it() {
        let Some(plain) = heic(96, 64, false) else {
            eprintln!("skipped: no Windows HEIF/HEVC encoder");
            return;
        };
        let image = decode(&plain).unwrap();
        assert_eq!((image.width(), image.height()), (96, 64));
        assert!(image.to_rgb8().get_pixel(10, 32).0[2] > 200, "left is blue");
        let turned = heic(96, 64, true).unwrap();
        let image = decode(&turned).unwrap().to_rgb8();
        eprintln!(
            "rotated HEIC decodes as {:?}, reported {:?}",
            image.dimensions(),
            dimensions(&turned)
        );
        // A quarter turn clockwise puts the blue (left) half on top.
        assert_eq!(image.dimensions(), (64, 96));
        assert_eq!(dimensions(&turned).unwrap(), (64, 96));
        assert!(image.get_pixel(32, 10).0[2] > 200, "top is blue");
        assert!(image.get_pixel(32, 86).0[0] > 200, "bottom is red");
    }
}
