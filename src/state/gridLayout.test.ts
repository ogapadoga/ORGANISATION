import { it, expect } from "vitest";
import {
  gridLayout,
  galleryGridMetrics,
  fixedPortraitLayout,
  galleryDisplay,
  wallFillsWidth,
  wallGridMetrics,
} from "./gridLayout";
import { PORTRAIT_RATIO } from "../features/thumbnail/geometry";
it("bounds the mounted rows for 10,000 cards", () => {
  const g = gridLayout(480, 96, 10000, 0, 600);
  expect((g.end - g.start) * g.columns).toBeLessThan(60);
  expect(g.rows).toBe(Math.ceil(10000 / g.columns));
  const end = gridLayout(480, 96, 10000, g.totalHeight - 600, 600);
  expect(end.end).toBe(end.rows);
});
it("fits six editorial portraits and reserves space for three wrapped tag rows", () => {
  const g = gridLayout(450, 72, 10000, 0, 780, 52, galleryGridMetrics);
  expect(g.columns).toBe(6);
  const width = (450 - 28 - 5 * 8) / 6;
  expect(g.rowHeight - (width * 40) / 31).toBeGreaterThanOrEqual(84);
  expect((g.end - g.start) * g.columns).toBeLessThan(60);
  expect(
    gridLayout(450, 160, 10000, 0, 780, 52, galleryGridMetrics).columns,
  ).toBe(3);
});
it("focus fills the width with more columns at both sizes", () => {
  for (const size of [72, 160]) {
    expect(gridLayout(1440, size, 100, 0, 600).columns).toBeGreaterThan(
      gridLayout(480, size, 100, 0, 600).columns,
    );
  }
});
it("packs a sparse row side by side with the normal gap instead of spreading it", () => {
  for (const count of [1, 4, 12]) {
    const sparse = fixedPortraitLayout(3400, 72, count, 0, 900);
    const full = fixedPortraitLayout(3400, 72, 1000, 0, 900);
    expect(sparse.gap).toBe(galleryGridMetrics.gap);
    expect(sparse.cardWidth).toBe(full.cardWidth);
    expect(sparse.columns).toBe(full.columns);
    expect(sparse.rows).toBe(1);
    // The last card ends right after count cards and count-1 normal gaps.
    const lastRight =
      galleryGridMetrics.inset +
      count * sparse.cardWidth +
      (count - 1) * galleryGridMetrics.gap;
    expect(lastRight).toBeLessThan(3400 / 2);
  }
  expect(fixedPortraitLayout(3400, 72, 30, 0, 900, 0, 4).columns).toBe(4);
});
it("matches the reference density and reserves space for names and status", () => {
  const layout = gridLayout(532, 72, 34, 0, 660);
  expect(layout.columns).toBe(5);
  const photoWidth = (532 - 40 - (layout.columns - 1) * 12) / layout.columns;
  expect(layout.rowHeight - (photoWidth * 40) / 31).toBeGreaterThanOrEqual(42);
  expect(gridLayout(420, 72, 34, 0, 550).columns).toBeLessThan(layout.columns);
});
it("keeps portrait positions fixed through the full zoom range", () => {
  const layouts = [72, 96, 160, 480, 1600].map((size) =>
    fixedPortraitLayout(450, size, 10000, 0, 780),
  );
  for (const layout of layouts) {
    expect(layout.columns).toBe(6);
    expect(layout.rows).toBe(Math.ceil(10000 / 6));
    expect((layout.end - layout.start) * layout.columns).toBeLessThan(70);
  }
  expect(layouts.map((layout) => layout.cardWidth)).toEqual(
    [...layouts.map((layout) => layout.cardWidth)].sort((a, b) => a - b),
  );
  expect(layouts[4].contentWidth).toBeGreaterThan(layouts[0].contentWidth * 10);
});
it("uses wider horizontal gallery spacing without changing the column count", () => {
  expect(galleryGridMetrics.gap).toBe(8);
  expect(galleryGridMetrics.fitGap).toBe(8);
  const layout = fixedPortraitLayout(450, 72, 34, 0, 780);
  expect(layout.columns).toBe(6);
  expect(layout.cardWidth).toBeCloseTo((450 - 28 - 5 * 8) / 6);
});

it("adds 12px between catalogue rows without extending the final row or its selection area", () => {
  const layout = (count: number) =>
    fixedPortraitLayout(450, 72, count, 0, 780, 52, 3);
  const single = layout(3);
  const filled = Math.ceil(single.cardWidth / (31 / 40) + 32 + 52);
  expect(single.cardHeight).toBe(filled - 12);
  expect(single.rowHeight).toBe(filled + 12);
  expect(single.totalHeight).toBe(filled);
  expect(layout(7).totalHeight).toBe(3 * filled + 2 * 12);
  expect(layout(0).totalHeight).toBe(0);
});

it("honours each chosen row count at every zoom and width while keeping virtualized rows bounded", () => {
  for (const columns of [1, 5, 7, 24]) {
    for (const width of [300, 1140]) {
      const original = fixedPortraitLayout(
        width,
        72,
        10000,
        0,
        762,
        0,
        columns,
      );
      for (const size of [72, 240, 1600]) {
        const g = fixedPortraitLayout(width, size, 10000, 0, 762, 0, columns);
        expect(g.columns).toBe(columns);
        expect(g.rows).toBe(Math.ceil(10000 / columns));
        expect(g.cardWidth).toBeCloseTo((original.cardWidth * size) / 72);
        expect((g.end - g.start) * columns).toBeLessThan(700);
        const bottom = fixedPortraitLayout(
          width,
          size,
          10000,
          g.totalHeight - 762,
          762,
          0,
          columns,
        );
        expect(bottom.end).toBe(bottom.rows);
      }
    }
  }
});

it("retains automatic density when a saved override is absent or invalid", () => {
  const automatic = fixedPortraitLayout(450, 72, 10000, 0, 762);
  for (const value of [null, 0, -1, 25, 5.5, NaN, Infinity]) {
    expect(fixedPortraitLayout(450, 72, 10000, 0, 762, 0, value)).toEqual(
      automatic,
    );
  }
});

it("changes only wrapping and content extents when the row count changes, keeping photo width and row height unchanged", () => {
  for (const size of [72, 240, 1600]) {
    const automatic = fixedPortraitLayout(450, size, 10000, 0, 780);
    for (const columns of [1, 3, 5, 7, 24]) {
      const layout = fixedPortraitLayout(450, size, 10000, 0, 780, 0, columns);
      expect(layout.cardWidth).toBe(automatic.cardWidth);
      expect(layout.rowHeight).toBe(automatic.rowHeight);
      expect(layout.columns).toBe(columns);
      expect(layout.rows).toBe(Math.ceil(10000 / columns));
    }
  }
});

it("packs the Gallery Wall edge to edge without label rows", () => {
  const cards = fixedPortraitLayout(450, 72, 34, 0, 780, 52, null);
  const wall = fixedPortraitLayout(450, 72, 34, 0, 780, 0, null, "wall");
  expect(wall.gap).toBe(wallGridMetrics.gap);
  expect(wall.columns).toBe(cards.columns);
  expect(wall.cardWidth).toBeGreaterThan(cards.cardWidth);
  const photoHeight = Math.ceil(wall.cardWidth / PORTRAIT_RATIO);
  // Rows hold only the photo plus the 2px gap; selection covers the photo.
  expect(wall.rowHeight).toBe(photoHeight + wallGridMetrics.rowGap);
  expect(wall.cardHeight).toBe(photoHeight);
  expect(wall.contentWidth).toBeLessThanOrEqual(450 + 1);
  // A chosen photos-per-row count still wins.
  expect(fixedPortraitLayout(450, 72, 34, 0, 780, 0, 5, "wall").columns).toBe(
    5,
  );
});

it("reads unknown display settings as cards", () => {
  expect(galleryDisplay("wall")).toBe("wall");
  for (const value of ["cards", undefined, null, "Wall", 1])
    expect(galleryDisplay(value)).toBe("cards");
});

it("lets a focused Gallery Wall divide the full width between the chosen photos", () => {
  const reference = fixedPortraitLayout(1400, 72, 30, 0, 900, 0, 5, "wall");
  const filled = fixedPortraitLayout(1400, 72, 30, 0, 900, 0, 5, "wall", true);
  expect(filled.columns).toBe(5);
  expect(filled.cardWidth).toBeCloseTo(
    (1400 - wallGridMetrics.inset * 2 - 4 * wallGridMetrics.gap) / 5,
  );
  expect(filled.cardWidth).toBeGreaterThan(reference.cardWidth * 3);
  expect(Math.abs(filled.contentWidth - 1400)).toBeLessThanOrEqual(1);
  expect(wallFillsWidth("wall", "a")).toBe(true);
  expect(wallFillsWidth("wall", null)).toBe(false);
  expect(wallFillsWidth("cards", "a")).toBe(false);
});
