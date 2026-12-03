import { expect, it } from "vitest";
import { galleryCanvasLayout } from "./galleryCanvasLayout";
import { RESET_FRAME_PADDING } from "../features/portrait-size/canvasFrame";
import {
  fixedPortraitLayout,
  galleryGridMetrics,
  PORTRAIT_ZOOM_BASE,
} from "./gridLayout";

it("fills the focused category width with automatic rows and equal screen insets", () => {
  for (const width of [720, 1180, 1920, 3200]) {
    const categories = ["a", "b", "c"].map((id) => ({ id, columns: null }));
    const overview = galleryCanvasLayout(width, categories, null, 8);
    for (const focus of ["a", "b", "c"]) {
      const layout = galleryCanvasLayout(width, categories, focus, 8);
      expect(layout.tracks).toHaveLength(1);
      expect(layout.tracks[0].width + RESET_FRAME_PADDING * 2).toBeCloseTo(
        width,
      );
      const grid = fixedPortraitLayout(layout.baseWidth, 72, 1000, 0, 800);
      expect(grid.columns).toBeGreaterThan(
        fixedPortraitLayout(overview.baseWidth, 72, 1000, 0, 800).columns,
      );
      expect(
        Math.abs(grid.contentWidth + 2 - layout.tracks[0].width),
      ).toBeLessThan(1.1);
    }
  }
});

it("keeps automatic categories filling the normal composition", () => {
  for (const gap of [6, 8]) {
    const automatic = galleryCanvasLayout(
      1140,
      [
        { id: "a", columns: null },
        { id: "b", columns: null },
        { id: "c", columns: null },
      ],
      null,
      gap,
    );
    expect(automatic.width).toBeCloseTo(1140 - RESET_FRAME_PADDING * 2);
    expect(automatic.tracks[2].left + automatic.tracks[2].width).toBeCloseTo(
      1140 - RESET_FRAME_PADDING * 2,
    );
  }
});

it("fits manual category boundaries to the photo rows with equal insets, without resizing photos", () => {
  for (const viewport of [900, 1140, 1800]) {
    const fewer = galleryCanvasLayout(
      viewport,
      [
        { id: "a", columns: 1 },
        { id: "b", columns: 2 },
        { id: "c", columns: 3 },
      ],
      null,
      8,
    );
    const reference = fixedPortraitLayout(
      fewer.baseWidth,
      PORTRAIT_ZOOM_BASE,
      0,
      0,
      0,
    );
    for (const [index, track] of fewer.tracks.entries()) {
      const photos = index + 1;
      expect(track.width).toBe(
        Math.ceil(
          reference.cardWidth * photos +
            galleryGridMetrics.gap * (photos - 1) +
            galleryGridMetrics.inset * 2,
        ) + 2,
      );
      expect(track.width).toBeLessThan((viewport - 16) / 3);
      if (index > 0)
        expect(track.left).toBe(
          fewer.tracks[index - 1].left + fewer.tracks[index - 1].width + 8,
        );
    }
    expect(fewer.width).toBe(viewport - RESET_FRAME_PADDING * 2);
  }
});

it("gives wider rows their own canvas space and shifts following categories without resizing their photos", () => {
  const normal = galleryCanvasLayout(
    1140,
    [
      { id: "a", columns: null },
      { id: "b", columns: null },
      { id: "c", columns: null },
    ],
    null,
    8,
  );
  const expanded = galleryCanvasLayout(
    1140,
    [
      { id: "a", columns: 24 },
      { id: "b", columns: 7 },
      { id: "c", columns: 1 },
    ],
    null,
    8,
  );
  expect(expanded.baseWidth).toBe(normal.baseWidth);
  expect(expanded.width).toBeGreaterThan(1140);
  expect(expanded.tracks[0].width).toBeGreaterThan(normal.tracks[0].width);
  expect(expanded.tracks[2].width).toBeLessThan(normal.tracks[2].width);
  for (let i = 1; i < 3; i++)
    expect(expanded.tracks[i].left).toBeCloseTo(
      expanded.tracks[i - 1].left + expanded.tracks[i - 1].width + 8,
    );
  expect(expanded.width).toBeCloseTo(
    expanded.tracks[2].left + expanded.tracks[2].width,
  );
});

it("sizes manual Gallery Wall columns from the wall spacing", () => {
  const categories = [
    { id: "a", columns: 4 },
    { id: "b", columns: null },
  ];
  const cards = galleryCanvasLayout(1180, categories, null, 8);
  const wall = galleryCanvasLayout(1180, categories, null, 8, "wall");
  expect(wall.baseWidth).toBe(cards.baseWidth);
  const grid = fixedPortraitLayout(
    wall.baseWidth,
    PORTRAIT_ZOOM_BASE,
    0,
    0,
    0,
    0,
    4,
    "wall",
  );
  expect(wall.tracks[0].width).toBe(grid.contentWidth + 2);
  expect(wall.tracks[1].width).toBe(cards.tracks[1].width);
});

it("spans the focused width with a chosen row only in the Gallery Wall", () => {
  const categories = [
    { id: "a", columns: 5 },
    { id: "b", columns: null },
  ];
  const cards = galleryCanvasLayout(1520, categories, "a", 8);
  const wall = galleryCanvasLayout(1520, categories, "a", 8, "wall");
  expect(wall.tracks[0].width + RESET_FRAME_PADDING * 2).toBeCloseTo(1520);
  expect(cards.tracks[0].width).toBeLessThan(wall.tracks[0].width / 2);
  const overview = galleryCanvasLayout(1520, categories, null, 8, "wall");
  expect(overview.tracks[0].width).toBeLessThan(overview.tracks[1].width);
});
