import { expect, it } from "vitest";
import { gridSelection, type SelectionGrid } from "./selectionGeometry";
function grid(scale = 1): SelectionGrid {
  const element = document.createElement("div");
  Object.defineProperty(element, "offsetWidth", { value: 210 });
  element.getBoundingClientRect = () =>
    new DOMRect(100, 200, 210 * scale, 6000 * scale);
  return {
    element,
    ids: Array.from({ length: 100 }, (_, i) => `${i}`),
    columns: 2,
    width: 100,
    gap: 10,
    rowHeight: 120,
    cardHeight: 100,
  };
}
it("selects unmounted virtual rows at 200% zoom using the stable grid geometry", () => {
  const g = grid(2);
  expect(
    gridSelection(g, {
      left: 105,
      top: 200 + 120 * 20 * 2,
      right: 510,
      bottom: 200 + (120 * 21 + 90) * 2,
    }),
  ).toEqual(["40", "41", "42", "43"]);
});
it("excludes card gaps, outside bounds and the missing cells of the last row", () => {
  const g = grid();
  expect(
    gridSelection(g, { left: 202, top: 202, right: 208, bottom: 250 }),
  ).toEqual([]);
  expect(
    gridSelection(g, { left: 100, top: 305, right: 300, bottom: 315 }),
  ).toEqual([]);
  expect(
    gridSelection(g, { left: -30, top: 0, right: 90, bottom: 190 }),
  ).toEqual([]);
  expect(
    gridSelection(
      { ...g, ids: ["a", "b", "c"] },
      { left: 100, top: 320, right: 310, bottom: 420 },
    ),
  ).toEqual(["c"]);
});
