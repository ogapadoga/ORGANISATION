import type { CSSProperties } from "react";

export const headingFonts = {
  spartan: {
    label: "League Spartan",
    css: '"League Spartan Variable", sans-serif',
  },
  playfair: {
    label: "Playfair Display",
    css: '"Playfair Display", Georgia, serif',
  },
  tenez: { label: "Tenez Test", css: '"Tenez Test", Georgia, serif' },
  bodoni: { label: "Bodoni Moda", css: '"Bodoni Moda", Georgia, serif' },
  georgia: { label: "Georgia", css: "Georgia, serif" },
};
export const bodyFonts = {
  manrope: {
    label: "Manrope",
    css: '"Manrope Variable", "Segoe UI", sans-serif',
  },
  inter: { label: "Inter", css: 'Inter, "Segoe UI", sans-serif' },
  segoe: { label: "Segoe UI", css: '"Segoe UI", sans-serif' },
};
export function validHex(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}
function choice<T extends string>(
  value: unknown,
  choices: Record<T, unknown>,
  fallback: T,
): T {
  return typeof value === "string" && Object.hasOwn(choices, value)
    ? (value as T)
    : fallback;
}
function number(value: unknown, fallback: number, max: number) {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= max
    ? value
    : fallback;
}
export function appearance(settings: Record<string, unknown>) {
  return {
    heading: choice(
      settings.appearance_font_pairing === "custom"
        ? settings.appearance_heading_font
        : "spartan",
      headingFonts,
      "spartan",
    ),
    body: choice(
      settings.appearance_font_pairing === "custom"
        ? settings.appearance_body_font
        : "manrope",
      bodyFonts,
      "manrope",
    ),
    enabled:
      typeof settings.thumbnail_overlay_enabled === "boolean"
        ? settings.thumbnail_overlay_enabled
        : true,
    colour: validHex(settings.thumbnail_overlay_colour)
      ? settings.thumbnail_overlay_colour
      : "#FAD7CE",
    strength: number(settings.thumbnail_overlay_strength, 22, 100),
    radius: number(settings.thumbnail_corner_radius, 0, 32),
    shadow: number(settings.thumbnail_shadow, 8, 30),
  };
}
export function appearanceStyle(
  settings: Record<string, unknown>,
): CSSProperties {
  const a = appearance(settings);
  return {
    "--org-font-display": headingFonts[a.heading].css,
    "--org-font-ui": bodyFonts[a.body].css,
    "--org-heading-weight": a.heading === "spartan" ? 700 : 400,
    "--org-photo-radius": `${a.radius}px`,
    "--thumbnail-tint": a.colour,
    "--thumbnail-opacity": a.enabled ? a.strength / 100 : 0,
    "--thumbnail-shadow": a.shadow
      ? `0 2px 6px rgb(0 0 0 / ${a.shadow}%)`
      : "none",
  } as CSSProperties;
}

function luminance(hex: string) {
  const channels = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
function contrast(first: string, second: string) {
  const a = luminance(first),
    b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// Light mode renders the saved colour exactly, choosing contrasting ink.
// Dark mode uses a presentation tint while keeping the original swatch intact.
export function sectionStyle(
  colour: string,
  editorial = false,
  dark = false,
): CSSProperties {
  const hex = validHex(colour) ? colour : "#F5EEDB";
  if (dark) {
    const surface =
      "#" +
      [1, 3, 5]
        .map((i) =>
          Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.09 + 48 * 0.91)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
    return {
      background: surface,
      "--section-colour": hex,
      "--section-ink": "#e6e6e6",
      "--section-muted": "#b8b8b8",
      "--section-ring": "#afc9e8",
      "--section-chip-background": "#454545",
    } as CSSProperties;
  }
  const light = luminance(hex) > 0.179;
  // The old black/white threshold is insufficient for navy text on mid-tones.
  const ink = editorial
    ? ["#233852", "#ffffff", "#000000"].find((c) => contrast(c, hex) >= 4.5)!
    : light
      ? "#17151a"
      : "#ffffff";
  const muted = editorial
    ? [ink === "#ffffff" ? "#eeeeee" : "#71839d", "#4d5f78", ink].find(
        (c) => contrast(c, hex) >= 4.5,
      )!
    : light
      ? "#4d4850"
      : "#eeeeee";
  return {
    background: hex,
    "--section-colour": hex,
    "--section-ink": ink,
    "--section-muted": muted,
    "--section-ring": editorial
      ? contrast("#415e80", hex) >= 3
        ? "#415e80"
        : ink
      : light
        ? "#68501b"
        : "#ffffff",
    "--section-chip-background": ink === "#ffffff" ? "#00000033" : "#ffffff55",
  } as CSSProperties;
}
