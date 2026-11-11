import { describe, expect, it } from "vitest";
import {
  resolveTheme,
  applyThemeOverrides,
  themeDefaults,
  themeStyle,
  themeFields,
  themeDefinitions,
} from "./themes";
describe("tag theme engine", () => {
  it("all ten presets use validated fields and distinct portrait frames", () => {
    const worlds = Object.values(themeDefinitions);
    expect(worlds).toHaveLength(10);
    expect(new Set(worlds.map((t) => t.values.frame)).size).toBe(10);
    for (const theme of worlds)
      expect(applyThemeOverrides(themeDefaults, theme.values)).toEqual(
        theme.values,
      );
  });
  it("resolves saved presets and per-tag overrides without mutating the base or siblings", () => {
    const presets = [
      {
        id: "custom",
        name: "Moonlight",
        baseThemeId: "minimal",
        overrides: { accent: "#112233", radius: 8 },
      },
    ];
    const a = resolveTheme(
      { themeId: "custom", overrides: { radius: 12 } },
      presets,
    );
    const b = resolveTheme({ themeId: "custom", overrides: {} }, presets);
    expect(a.values.radius).toBe(12);
    expect(b.values.radius).toBe(8);
    expect(themeDefaults.radius).toBe(2);
    expect(a.values.accent).toBe("#112233");
  });
  it("rejects unsafe or out-of-range loaded overrides and falls back for a missing theme", () => {
    const theme = resolveTheme({
      themeId: "missing",
      overrides: {
        background: "url(https://invalid)",
        cardSize: 900,
        headingFont: "remote",
        columns: 2.5,
        unknown: "bad",
      },
    });
    expect(theme.values).toEqual(
      resolveTheme({ themeId: "minimal", overrides: {} }).values,
    );
    expect(theme.id).toBe("minimal");
  });
  it("all editor fields have safe defaults, including zero and false values", () => {
    expect(themeFields.every((f) => themeDefaults[f.key] !== undefined)).toBe(
      true,
    );
    const v = applyThemeOverrides(themeDefaults, {
      shadow: 0,
      showSource: false,
      overlayStrength: 0,
    });
    expect(v.showSource).toBe(false);
    expect(
      themeStyle(v)[
        "--thumbnail-opacity" as keyof ReturnType<typeof themeStyle>
      ],
    ).toBe(0);
  });
  it("the first five worlds have different header and card compositions", () => {
    const themes = [
      "lunar",
      "crimson",
      "editorial",
      "corporate",
      "minimal",
    ].map((themeId) => resolveTheme({ themeId, overrides: {} }).values);
    expect(new Set(themes.map((t) => t.header)).size).toBe(5);
    expect(new Set(themes.map((t) => t.frame)).size).toBe(5);
    expect(new Set(themes.map((t) => t.cardSize)).size).toBeGreaterThan(3);
  });
  it("keeps each Room's image crop independent and rejects unsafe image names", () => {
    const file = "123e4567-e89b-42d3-a456-426614174000.jpg";
    const first = resolveTheme({
      themeId: "romantic",
      overrides: {
        backgroundImage: file,
        backgroundX: 18,
        backgroundY: 82,
        backgroundZoom: 175,
        backgroundDim: 45,
      },
    });
    const second = resolveTheme({ themeId: "romantic", overrides: {} });
    expect(first.values.backgroundImage).toBe(file);
    expect(first.values.backgroundX).toBe(18);
    expect(first.values.backgroundZoom).toBe(175);
    expect(second.values.backgroundImage).toBe("");
    expect(
      resolveTheme({
        themeId: "romantic",
        overrides: { backgroundImage: "../private.jpg", backgroundZoom: 900 },
      }).values,
    ).toEqual(second.values);
  });
});
