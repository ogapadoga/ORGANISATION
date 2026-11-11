import { expect, it } from "vitest";
import { sheetGeometry, type SheetOptions } from "./contactSheet";
it("keeps printable cell/photo space positive across all supported sheet densities and formats", () => {
  for (const paper of ["a4", "letter"] as const)
    for (const quality of ["standard", "high"] as const)
      for (const columns of [2, 4, 10])
        for (const rows of [2, 5, 12]) {
          const o: SheetOptions = {
              paper,
              quality,
              columns,
              rows,
              names: true,
              tags: true,
              title: "Test",
            },
            g = sheetGeometry(o);
          expect(g.perPage).toBe(columns * rows);
          expect(g.cellWidth).toBeGreaterThan(70);
          expect(g.cellHeight - g.caption).toBeGreaterThan(0);
          expect(g.height).toBeLessThan(7000);
          expect(g.width).toBeLessThan(5000);
        }
});
it("doubles raster dimensions for high-resolution export while preserving paper proportions", () => {
  const o: SheetOptions = {
    paper: "letter",
    quality: "standard",
    columns: 4,
    rows: 5,
    names: true,
    tags: false,
    title: "Test",
  };
  const normal = sheetGeometry(o),
    high = sheetGeometry({ ...o, quality: "high" });
  expect(normal.width).toBe(1275);
  expect(high.width).toBe(normal.width * 2);
  expect(high.height).toBe(normal.height * 2);
});
