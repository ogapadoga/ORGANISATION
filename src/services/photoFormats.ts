import formats from "../config/photo-formats.json";

/**
 * Photo files the app imports. JPEG, PNG and WebP are decoded directly; HEIC, AVIF, JPEG XL
 * and camera RAW use the codecs Windows provides. The Rust side checks the same list.
 */
export const PHOTO_EXTENSIONS: readonly string[] = [
  ...formats.builtIn,
  ...formats.photo,
  ...formats.raw,
];
export const PHOTO_FORMATS =
  "JPG, PNG, WebP, HEIC, AVIF, JPEG XL or camera RAW";
/** Dropped files travel as bytes, so they keep the ordinary photo limit. */
export const MAX_PHOTO_BYTES = formats.maxBytes;
export const PHOTO_FILTER = {
  name: "Photos (JPG, PNG, WebP, HEIC, AVIF, JPEG XL, RAW)",
  extensions: [...PHOTO_EXTENSIONS],
};

const extension = new RegExp(`\\.(?:${PHOTO_EXTENSIONS.join("|")})$`, "i");

/** The file name without its photo extension, or null when the format is not accepted. */
export function photoStem(file: string): string | null {
  return extension.test(file) ? file.replace(extension, "") : null;
}
