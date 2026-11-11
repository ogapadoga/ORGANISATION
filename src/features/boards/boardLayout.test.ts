import { it, expect } from "vitest";
import { boardLayout, visibleBoards } from "./boardLayout";
import type { Board } from "../../services/boards";
const make = (
  id: string,
  title: string,
  updated: string,
  order: number,
): Board => ({
  id,
  displayName: `Full name ${id}`,
  displayTitle: title,
  notes: "notes",
  sectionId: "boards",
  thumbnailPath: null,
  linkedFolderPath: null,
  sortOrder: order,
  lastFolderStatus: null,
  lastOpenedAt: null,
  createdAt: updated,
  updatedAt: updated,
});
it("filters names, display titles and notes without mutating saved order", () => {
  const items = [
    make("a", "Brand Vision Board", "2026-09-29 12:00:00", 0),
    make("b", "Creative Project Notes", "2026-09-29 13:00:00", 1),
  ];
  expect(visibleBoards(items, "VISION", "updated").map((p) => p.id)).toEqual([
    "a",
  ]);
  expect(
    visibleBoards(items, "Full name b", "manual").map((p) => p.id),
  ).toEqual(["b"]);
  expect(visibleBoards(items, "notes", "updated").map((p) => p.id)).toEqual([
    "b",
    "a",
  ]);
  expect(items.map((p) => p.id)).toEqual(["a", "b"]);
});
it("uses real update timestamps and preserves manual order as a separate sort", () => {
  const items = [
    make("a", "Zulu Three Words", "2026-09-29 12:00:01.001", 0),
    make("b", "Alpha Three Words", "2026-09-29 12:00:01.002", 1),
  ];
  expect(visibleBoards(items, "", "updated")[0].id).toBe("b");
  expect(visibleBoards(items, "", "manual")[0].id).toBe("a");
  expect(visibleBoards(items, "", "title")[0].id).toBe("b");
});
it("uses three landscape cards at desktop width, reduces columns and virtualizes", () => {
  expect(boardLayout(1600, 10000, 0, 800).columns).toBe(3);
  expect(boardLayout(1000, 10000, 0, 800).columns).toBe(2);
  expect(boardLayout(600, 10000, 0, 800).columns).toBe(1);
  const large = boardLayout(1600, 10000, 0, 800);
  expect((large.end - large.start) * large.columns).toBeLessThan(30);
  expect(large.cardHeight).toBeCloseTo((1600 - 32) / 3 / 2.9);
});
