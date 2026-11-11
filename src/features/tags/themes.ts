import type { CSSProperties } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { Tag, ThemePreset } from "./types";
export const themeFonts: Record<string, { label: string; css: string }> = {
  tenez: { label: "Tenez Test", css: '"Tenez Test", Georgia, serif' },
  playfair: {
    label: "Playfair Display",
    css: '"Playfair Display", Georgia, serif',
  },
  bodoni: { label: "Bodoni Moda", css: '"Bodoni Moda", Georgia, serif' },
  georgia: { label: "Georgia", css: "Georgia, serif" },
  inter: { label: "Inter", css: 'Inter, "Segoe UI", sans-serif' },
  segoe: { label: "Segoe UI", css: '"Segoe UI", sans-serif' },
  woodford: {
    label: "Woodford Bourne PRO",
    css: '"Woodford Bourne PRO", Inter, sans-serif',
  },
  mono: { label: "Consolas", css: "Consolas, monospace" },
};
export const themeDefaults = {
  background: "#FAF9F6",
  backgroundImage: "",
  backgroundX: 50,
  backgroundY: 50,
  backgroundZoom: 100,
  backgroundDim: 35,
  surface: "#F2F1ED",
  card: "#FAF9F6",
  text: "#222222",
  muted: "#66645F",
  accent: "#333333",
  secondaryAccent: "#99958C",
  border: "#D9D7D1",
  icon: "#333333",
  selected: "#333333",
  hover: "#99958C",
  gradient: "#FFFFFF",
  overlay: "#FAD7CE",
  headingFont: "tenez",
  bodyFont: "inter",
  nameFont: "woodford",
  headingSize: 48,
  fontSize: 13,
  nameSize: 12,
  letterSpacing: 0,
  header: "quiet",
  frame: "bare",
  radius: 2,
  borderWidth: 1,
  shadow: 0,
  padding: 0,
  cardSize: 140,
  columns: 0,
  gap: 24,
  margins: 40,
  aspect: "portrait",
  density: "standard",
  gradientEnabled: false,
  texture: "none",
  textureOpacity: 4,
  overlayStrength: 0,
  imageOpacity: 100,
  motif: "none",
  ornament: "off",
  motifOpacity: 12,
  divider: "solid",
  showSource: true,
  showId: false,
  hoverScale: 1.01,
  glow: 0,
  transition: 160,
  easing: "ease",
};
export type ThemeValues = typeof themeDefaults;
export interface ThemeDefinition {
  id: string;
  name: string;
  values: ThemeValues;
}
export const themeDefinitions: Record<string, ThemeDefinition> = {
  gothic: {
    id: "gothic",
    name: "Gothic Manor",
    values: {
      ...themeDefaults,
      background: "#211916",
      surface: "#322623",
      card: "#2D221D",
      text: "#EFE4CF",
      muted: "#C2AD99",
      accent: "#C5A96B",
      secondaryAccent: "#9C8050",
      border: "#6F5840",
      icon: "#D8C293",
      selected: "#DFC48C",
      hover: "#B59A69",
      headingFont: "playfair",
      headingSize: 62,
      header: "centered",
      frame: "gallery",
      cardSize: 158,
      padding: 12,
      gap: 32,
      radius: 1,
      motif: "arches",
      ornament: "high",
      motifOpacity: 18,
      texture: "grain",
      textureOpacity: 3,
      divider: "double",
      shadow: 30,
      hoverScale: 1,
      margins: 48,
    },
  },
  celestial: {
    id: "celestial",
    name: "Celestial Archive",
    values: {
      ...themeDefaults,
      background: "#F9F6ED",
      surface: "#FFFFFF",
      card: "#FFFCF4",
      text: "#4D4635",
      muted: "#746D5B",
      accent: "#8B733D",
      secondaryAccent: "#BBA36C",
      border: "#C9B888",
      icon: "#816D42",
      selected: "#8B733D",
      hover: "#AE9560",
      headingSize: 70,
      header: "centered",
      frame: "light",
      cardSize: 172,
      padding: 9,
      gap: 34,
      margins: 54,
      density: "spacious",
      motif: "halo",
      ornament: "medium",
      motifOpacity: 35,
      shadow: 5,
      glow: 14,
      showSource: false,
      transition: 250,
    },
  },
  romantic: {
    id: "romantic",
    name: "Soft Romantic",
    values: {
      ...themeDefaults,
      background: "#F4E6E6",
      surface: "#FFF7F5",
      card: "#FCEFED",
      text: "#573E45",
      muted: "#85646A",
      accent: "#975E6B",
      secondaryAccent: "#B98085",
      border: "#D8B8BE",
      icon: "#915F6B",
      selected: "#9E6372",
      hover: "#C78D99",
      gradient: "#F9EEE3",
      gradientEnabled: true,
      headingFont: "playfair",
      headingSize: 60,
      header: "centered",
      frame: "soft",
      radius: 16,
      padding: 10,
      cardSize: 160,
      gap: 30,
      margins: 44,
      motif: "floral",
      ornament: "medium",
      motifOpacity: 25,
      overlayStrength: 7,
      shadow: 8,
      easing: "ease-in-out",
      transition: 280,
      showSource: false,
    },
  },
  vault: {
    id: "vault",
    name: "Data Vault",
    values: {
      ...themeDefaults,
      background: "#10171E",
      surface: "#17242E",
      card: "#141F28",
      text: "#DFEBF1",
      muted: "#A3BAC6",
      accent: "#73B9CA",
      secondaryAccent: "#598FA5",
      border: "#365261",
      icon: "#93CCD9",
      selected: "#93D1DE",
      hover: "#6BBDCF",
      headingFont: "mono",
      bodyFont: "inter",
      nameFont: "mono",
      headingSize: 34,
      letterSpacing: 1.5,
      header: "compact",
      frame: "technical",
      cardSize: 124,
      padding: 10,
      gap: 20,
      margins: 28,
      radius: 0,
      density: "compact",
      texture: "grid",
      textureOpacity: 4,
      motif: "geometry",
      ornament: "low",
      motifOpacity: 18,
      showId: true,
      hoverScale: 1,
      transition: 90,
      divider: "dashed",
    },
  },
  earth: {
    id: "earth",
    name: "Earth Archive",
    values: {
      ...themeDefaults,
      background: "#E9E3D6",
      surface: "#F1EBDD",
      card: "#F5EFE3",
      text: "#454A35",
      muted: "#6D705A",
      accent: "#656F46",
      secondaryAccent: "#9A8063",
      border: "#B6AD91",
      icon: "#637047",
      selected: "#647341",
      hover: "#949C6C",
      headingFont: "georgia",
      headingSize: 56,
      header: "quiet",
      frame: "organic",
      cardSize: 158,
      padding: 12,
      gap: 28,
      margins: 48,
      radius: 10,
      texture: "linen",
      textureOpacity: 3,
      motif: "botanical",
      ornament: "medium",
      motifOpacity: 35,
      shadow: 6,
      transition: 220,
    },
  },
  lunar: {
    id: "lunar",
    name: "Lunar Ritual",
    values: {
      ...themeDefaults,
      background: "#101C19",
      surface: "#1C2D26",
      card: "#14231E",
      text: "#E6EDE5",
      muted: "#ADBFAF",
      accent: "#BECEC0",
      secondaryAccent: "#A2B6A7",
      border: "#597160",
      icon: "#DEE8DB",
      selected: "#E0EDD9",
      hover: "#AFCCA9",
      gradient: "#1B3025",
      gradientEnabled: true,
      header: "centered",
      frame: "silver",
      headingFont: "tenez",
      headingSize: 76,
      letterSpacing: 3,
      cardSize: 150,
      padding: 7,
      gap: 28,
      motif: "moon",
      ornament: "medium",
      motifOpacity: 30,
      texture: "grain",
      textureOpacity: 4,
      shadow: 20,
      glow: 18,
      transition: 240,
    },
  },
  crimson: {
    id: "crimson",
    name: "Crimson Cathedral",
    values: {
      ...themeDefaults,
      background: "#120E10",
      surface: "#24171C",
      card: "#1C1116",
      text: "#E9DFD5",
      muted: "#BEABA8",
      accent: "#C45C64",
      secondaryAccent: "#B8A16F",
      border: "#63464A",
      icon: "#D6BF91",
      selected: "#DCA080",
      hover: "#BC5A63",
      gradient: "#30161D",
      gradientEnabled: true,
      header: "architectural",
      frame: "cathedral",
      headingFont: "bodoni",
      headingSize: 84,
      letterSpacing: 2,
      cardSize: 152,
      padding: 10,
      gap: 24,
      radius: 0,
      motif: "arches",
      ornament: "medium",
      motifOpacity: 32,
      divider: "double",
      shadow: 26,
      glow: 16,
      hoverScale: 1,
      transition: 120,
    },
  },
  editorial: {
    id: "editorial",
    name: "Luxury Editorial",
    values: {
      ...themeDefaults,
      background: "#F3EFE7",
      surface: "#EAE5DB",
      card: "#F3EFE7",
      text: "#1C1B18",
      muted: "#655F56",
      accent: "#846D40",
      secondaryAccent: "#B39969",
      border: "#B8B0A2",
      icon: "#26231D",
      selected: "#806632",
      hover: "#806632",
      header: "editorial",
      frame: "editorial",
      headingFont: "bodoni",
      headingSize: 102,
      letterSpacing: -1,
      cardSize: 190,
      gap: 32,
      margins: 52,
      borderWidth: 0,
      radius: 0,
      showSource: false,
      hoverScale: 1.025,
      transition: 200,
    },
  },
  corporate: {
    id: "corporate",
    name: "Corporate Intelligence",
    values: {
      ...themeDefaults,
      background: "#EBEFF3",
      surface: "#FFFFFF",
      card: "#FFFFFF",
      text: "#1C2E43",
      muted: "#536578",
      accent: "#23496D",
      secondaryAccent: "#6D8BA6",
      border: "#C3CFD9",
      icon: "#23496D",
      selected: "#23496D",
      hover: "#6284A0",
      header: "compact",
      frame: "structured",
      headingFont: "inter",
      nameFont: "inter",
      headingSize: 28,
      fontSize: 12,
      nameSize: 12,
      cardSize: 112,
      padding: 10,
      gap: 16,
      margins: 28,
      radius: 3,
      density: "compact",
      showId: true,
      hoverScale: 1,
      transition: 100,
    },
  },
  minimal: {
    id: "minimal",
    name: "Minimal Monochrome",
    values: {
      ...themeDefaults,
      background: "#FAFAFA",
      surface: "#F1F1F1",
      card: "#FAFAFA",
      text: "#242424",
      muted: "#656565",
      accent: "#3C3C3C",
      secondaryAccent: "#AAAAAA",
      border: "#DDDDDD",
      headingSize: 36,
      cardSize: 150,
      gap: 32,
      margins: 52,
      borderWidth: 0,
      showSource: false,
      hoverScale: 1,
    },
  },
};
export interface ThemeField {
  key: keyof ThemeValues;
  label: string;
  group: string;
  type: "color" | "number" | "select" | "toggle";
  min?: number;
  max?: number;
  step?: number;
  options?: readonly string[];
}
const colour = (
  key: keyof ThemeValues,
  label: string,
  group: string,
): ThemeField => ({ key, label, group, type: "color" });
const number = (
  key: keyof ThemeValues,
  label: string,
  group: string,
  min: number,
  max: number,
  step = 1,
): ThemeField => ({ key, label, group, type: "number", min, max, step });
const select = (
  key: keyof ThemeValues,
  label: string,
  group: string,
  options: readonly string[],
): ThemeField => ({ key, label, group, type: "select", options });
const toggle = (
  key: keyof ThemeValues,
  label: string,
  group: string,
): ThemeField => ({ key, label, group, type: "toggle" });
export const themeFields: ThemeField[] = [
  colour("background", "Background", "Page"),
  colour("surface", "Surface", "Page"),
  toggle("gradientEnabled", "Background gradient", "Page"),
  colour("gradient", "Gradient end", "Page"),
  select("texture", "Texture", "Page", ["none", "grain", "grid", "linen"]),
  number("textureOpacity", "Texture opacity", "Page", 0, 100),
  number("backgroundX", "Image position X", "Page", 0, 100),
  number("backgroundY", "Image position Y", "Page", 0, 100),
  number("backgroundZoom", "Image zoom", "Page", 100, 300),
  number("backgroundDim", "Image shade", "Page", 0, 100),
  select("headingFont", "Heading font", "Typography", Object.keys(themeFonts)),
  select("bodyFont", "Body font", "Typography", Object.keys(themeFonts)),
  select("nameFont", "Person-name font", "Typography", Object.keys(themeFonts)),
  number("headingSize", "Heading size", "Typography", 24, 120),
  number("fontSize", "Body size", "Typography", 11, 24),
  number("nameSize", "Name size", "Typography", 11, 24),
  number("letterSpacing", "Letter spacing", "Typography", -2, 12, 0.25),
  colour("text", "Primary text", "Typography"),
  colour("muted", "Secondary text", "Typography"),
  colour("card", "Card background", "Cards"),
  colour("border", "Border colour", "Cards"),
  number("borderWidth", "Border thickness", "Cards", 0, 6),
  number("radius", "Corner radius", "Cards", 0, 32),
  number("shadow", "Shadow", "Cards", 0, 100),
  number("padding", "Card padding", "Cards", 0, 24),
  colour("overlay", "Photo overlay", "Cards"),
  number("overlayStrength", "Overlay strength", "Cards", 0, 100),
  number("imageOpacity", "Photo opacity", "Cards", 0, 100),
  select("aspect", "Photo aspect ratio", "Cards", [
    "portrait",
    "square",
    "tall",
  ]),
  select("frame", "Frame treatment", "Cards", [
    "silver",
    "cathedral",
    "gallery",
    "light",
    "editorial",
    "soft",
    "structured",
    "technical",
    "organic",
    "bare",
  ]),
  colour("accent", "Main accent", "Accents"),
  colour("secondaryAccent", "Secondary accent", "Accents"),
  colour("icon", "Icon colour", "Accents"),
  colour("selected", "Selected state", "Accents"),
  colour("hover", "Hover border", "Accents"),
  select("divider", "Divider treatment", "Accents", [
    "none",
    "solid",
    "double",
    "dashed",
  ]),
  select("ornament", "Ornament level", "Decoration", [
    "off",
    "low",
    "medium",
    "high",
  ]),
  select("motif", "Motif", "Decoration", [
    "none",
    "moon",
    "arches",
    "halo",
    "botanical",
    "floral",
    "geometry",
  ]),
  number("motifOpacity", "Motif opacity", "Decoration", 0, 100),
  select("header", "Header composition", "Layout", [
    "centered",
    "architectural",
    "editorial",
    "compact",
    "quiet",
  ]),
  select("density", "Density", "Layout", ["compact", "standard", "spacious"]),
  number("cardSize", "Card size", "Layout", 72, 240),
  number("columns", "Maximum columns (0 = auto)", "Layout", 0, 16),
  number("gap", "Grid gap", "Layout", 8, 48),
  number("margins", "Page margins", "Layout", 12, 64),
  toggle("showSource", "Show original column", "Layout"),
  toggle("showId", "Show record ID", "Layout"),
  number("hoverScale", "Hover scale", "Interaction", 1, 1.04, 0.005),
  number("glow", "Hover glow", "Interaction", 0, 100),
  number("transition", "Transition milliseconds", "Interaction", 0, 400, 10),
  select("easing", "Easing", "Interaction", ["ease", "ease-in-out", "linear"]),
];
export function applyThemeOverrides(
  base: ThemeValues,
  overrides: Tag["overrides"],
): ThemeValues {
  const safe: Tag["overrides"] = {};
  for (const field of themeFields) {
    const value = overrides[field.key];
    if (value === undefined) continue;
    const valid =
      field.type === "color"
        ? typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
        : field.type === "number"
          ? typeof value === "number" &&
            Number.isFinite(value) &&
            value >= field.min! &&
            value <= field.max! &&
            (field.key !== "columns" || Number.isInteger(value))
          : field.type === "toggle"
            ? typeof value === "boolean"
            : typeof value === "string" && field.options!.includes(value);
    if (valid) safe[field.key] = value;
  }
  const image = overrides.backgroundImage;
  if (
    typeof image === "string" &&
    (image === "" ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/i.test(
        image,
      ))
  ) {
    safe.backgroundImage = image;
  }
  return { ...base, ...safe };
}
export function roomImageUrl(v: ThemeValues, root?: string): string | null {
  if (!root || !v.backgroundImage) return null;
  const name = v.backgroundImage;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/i.test(
      name,
    )
  )
    return null;
  return convertFileSrc(`${root.replace(/[\\/]$/, "")}\\${name}`);
}
export function resolveTheme(
  tag: Pick<Tag, "themeId" | "overrides">,
  presets: ThemePreset[] = [],
): ThemeDefinition {
  const custom = presets.find((p) => p.id === tag.themeId);
  const base =
    themeDefinitions[custom?.baseThemeId ?? tag.themeId] ??
    themeDefinitions.minimal;
  const values = applyThemeOverrides(
    applyThemeOverrides(base.values, custom?.overrides ?? {}),
    tag.overrides,
  );
  return { id: base.id, name: custom?.name ?? base.name, values };
}
export function themeStyle(
  v: ThemeValues,
  backgroundRoot?: string,
): CSSProperties {
  const colourKeys = [
    "background",
    "surface",
    "card",
    "text",
    "muted",
    "accent",
    "secondaryAccent",
    "border",
    "icon",
    "selected",
    "hover",
  ] as const;
  const style: Record<string, string | number> = {};
  for (const k of colourKeys) style[`--tag-${k}`] = v[k];
  for (const k of [
    "headingSize",
    "fontSize",
    "nameSize",
    "letterSpacing",
    "radius",
    "borderWidth",
    "gap",
    "padding",
    "margins",
  ] as const)
    style[`--tag-${k}`] = `${v[k]}px`;
  for (const k of ["headingFont", "bodyFont", "nameFont"] as const)
    style[`--tag-${k}`] = themeFonts[v[k]].css;
  Object.assign(style, {
    "--tag-room-image": roomImageUrl(v, backgroundRoot)
      ? `url("${roomImageUrl(v, backgroundRoot)}")`
      : "none",
    "--tag-room-position": `${v.backgroundX}% ${v.backgroundY}%`,
    "--tag-background-image": v.gradientEnabled
      ? `linear-gradient(140deg, ${v.background}, ${v.gradient})`
      : "none",
    "--tag-texture-opacity": v.textureOpacity / 100,
    "--tag-motif-opacity":
      v.ornament === "off"
        ? 0
        : (v.motifOpacity / 100) *
          ({ low: 0.6, medium: 1, high: 1.5 }[v.ornament] ?? 1),
    "--tag-shadow": `0 4px 18px rgb(0 0 0 / ${v.shadow}%)`,
    "--tag-glow": `0 0 18px color-mix(in srgb, ${v.accent} ${v.glow}%, transparent)`,
    "--tag-image-opacity": v.imageOpacity / 100,
    "--tag-hover-scale": v.hoverScale,
    "--tag-transition": `${v.transition}ms`,
    "--tag-easing": v.easing,
    "--tag-divider": v.divider,
    "--thumbnail-tint": v.overlay,
    "--thumbnail-opacity": v.overlayStrength / 100,
    "--thumbnail-shadow": "none",
    "--section-ring": v.selected,
  });
  return style as CSSProperties;
}
export const themeRatio = (v: ThemeValues) =>
  v.aspect === "square" ? 1 : v.aspect === "tall" ? 2 / 3 : 31 / 40;
