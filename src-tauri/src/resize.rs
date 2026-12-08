//! SIMD photo resizing through fast_image_resize.
//!
//! The output sizes match what the `image` crate produced before (`thumbnail`, `resize` and
//! `resize_to_fill`), so stored photo dimensions and tests stay the same; only speed and
//! sharpness change. Like before, colour and alpha are filtered separately (straight alpha), so
//! a flat semi-transparent colour keeps its exact value.

use fast_image_resize::{FilterType, ResizeAlg, ResizeOptions, Resizer};
use image::DynamicImage;

/// Lanczos3 for photos people look at; bilinear where a model was trained on bilinear input.
#[derive(Clone, Copy, Debug)]
pub enum Filter {
    Sharp,
    Bilinear,
}

fn algorithm(filter: Filter) -> ResizeAlg {
    ResizeAlg::Convolution(match filter {
        Filter::Sharp => FilterType::Lanczos3,
        Filter::Bilinear => FilterType::Bilinear,
    })
}

/// The size `image` computes: fit inside the box, or cover it when `cover` is set.
fn dimensions(width: u32, height: u32, box_width: u32, box_height: u32, cover: bool) -> (u32, u32) {
    let width_ratio = f64::from(box_width) / f64::from(width.max(1));
    let height_ratio = f64::from(box_height) / f64::from(height.max(1));
    let ratio = if cover {
        width_ratio.max(height_ratio)
    } else {
        width_ratio.min(height_ratio)
    };
    let scale = |side: u32| {
        (f64::from(side) * ratio)
            .round()
            .clamp(1.0, f64::from(u32::MAX)) as u32
    };
    (scale(width), scale(height))
}

fn resize(image: &DynamicImage, width: u32, height: u32, options: &ResizeOptions) -> DynamicImage {
    if fast_image_resize::IntoImageView::pixel_type(image).is_some() {
        let mut output = DynamicImage::new(width, height, image.color());
        if Resizer::new().resize(image, &mut output, options).is_ok() {
            return output;
        }
    }
    // Pixel layouts the SIMD resizer does not cover keep the previous behaviour.
    image.resize_exact(width, height, image::imageops::FilterType::Triangle)
}

/// Scales the photo to fit inside `width` × `height`, keeping its proportions.
pub fn fit(image: &DynamicImage, width: u32, height: u32, filter: Filter) -> DynamicImage {
    let (width, height) = dimensions(image.width(), image.height(), width, height, false);
    if (width, height) == (image.width(), image.height()) {
        return image.clone();
    }
    resize(
        image,
        width,
        height,
        &ResizeOptions::new()
            .use_alpha(false)
            .resize_alg(algorithm(filter)),
    )
}

/// Scales and centre-crops the photo so it fills exactly `width` × `height`.
pub fn fill(image: &DynamicImage, width: u32, height: u32, filter: Filter) -> DynamicImage {
    resize(
        image,
        width,
        height,
        &ResizeOptions::new()
            .use_alpha(false)
            .resize_alg(algorithm(filter))
            .fit_into_destination(Some((0.5, 0.5))),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{GenericImageView, Rgba, RgbaImage};

    #[test]
    fn sizes_match_the_image_crate() {
        for (w, h) in [(1, 1), (320, 400), (333, 777), (4000, 3000), (12, 9000)] {
            let image = DynamicImage::new_rgb8(w, h);
            for (bw, bh) in [(320, 400), (1600, 1000), (1600, 1600), (40, 40)] {
                assert_eq!(
                    fit(&image, bw, bh, Filter::Sharp).dimensions(),
                    image.thumbnail(bw, bh).dimensions(),
                    "{w}x{h} into {bw}x{bh}"
                );
                assert_eq!(
                    fill(&image, bw, bh, Filter::Bilinear).dimensions(),
                    (bw, bh)
                );
            }
        }
    }

    #[test]
    fn keeps_transparency_and_colour() {
        let image =
            DynamicImage::ImageRgba8(RgbaImage::from_pixel(90, 120, Rgba([200, 40, 10, 77])));
        let small = fit(&image, 30, 30, Filter::Sharp).to_rgba8();
        assert_eq!(small.dimensions(), (23, 30));
        assert!(small.pixels().all(|p| p.0 == [200, 40, 10, 77]));
    }

    #[test]
    fn fill_crops_the_centre() {
        // Red | green | blue thirds: a square fill keeps the green middle only.
        let image = DynamicImage::ImageRgb8(image::RgbImage::from_fn(300, 100, |x, _| {
            [
                image::Rgb([255, 0, 0]),
                image::Rgb([0, 255, 0]),
                image::Rgb([0, 0, 255]),
            ][(x / 100) as usize]
        }));
        let square = fill(&image, 50, 50, Filter::Sharp).to_rgb8();
        assert_eq!(square.get_pixel(25, 25).0, [0, 255, 0]);
        assert!(square.get_pixel(1, 25).0[1] > 200 && square.get_pixel(48, 25).0[1] > 200);
    }
}
