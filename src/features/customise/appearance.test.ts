import { expect, it } from "vitest";
import { appearance, appearanceStyle, sectionStyle } from "./appearance";
it("validates saved preferences and keeps zero and disabled values", () => {
  expect(appearance({})).toEqual({
    heading: "spartan",
    body: "manrope",
    enabled: true,
    colour: "#FAD7CE",
    strength: 22,
    radius: 0,
    shadow: 8,
  });
  expect(
    appearance({
      thumbnail_overlay_strength: 101,
      thumbnail_corner_radius: -1,
      thumbnail_shadow: "20",
      appearance_heading_font: "remote-font",
    }),
  ).toEqual(appearance({}));
  const saved = {
    appearance_font_pairing: "custom",
    thumbnail_overlay_enabled: false,
    thumbnail_overlay_strength: 0,
    thumbnail_corner_radius: 0,
    thumbnail_shadow: 0,
    appearance_heading_font: "tenez",
    appearance_body_font: "segoe",
  };
  expect(appearance(saved)).toMatchObject({
    enabled: false,
    strength: 0,
    radius: 0,
    shadow: 0,
    heading: "tenez",
    body: "segoe",
  });
  expect(appearanceStyle(saved)).toMatchObject({
    "--thumbnail-opacity": 0,
    "--thumbnail-shadow": "none",
    "--org-photo-radius": "0px",
  });
});
it("keeps custom backgrounds exact while choosing contrasting text", () => {
  expect(sectionStyle("#000000")).toMatchObject({
    background: "#000000",
    "--section-ink": "#ffffff",
  });
  expect(sectionStyle("#ffffff")).toMatchObject({
    background: "#ffffff",
    "--section-ink": "#17151a",
  });
});
it("editorial gallery preserves chosen pastel and dark colours without a white blend", () => {
  for (const colour of ["#FAD7CE", "#CBE8D8", "#B8D8F0", "#112233"]) {
    expect(sectionStyle(colour, true)).toMatchObject({
      background: colour,
      "--section-colour": colour,
    });
  }
  expect(sectionStyle("#112233", true)).toMatchObject({
    "--section-ink": "#ffffff",
  });
});
