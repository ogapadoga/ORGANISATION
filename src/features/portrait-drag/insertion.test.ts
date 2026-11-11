import { expect, it } from "vitest";
import { insertionAt, insertionShift, isUnchangedSlot } from "./insertion";

it("finds the insertion gap on either half of a card and in the whitespace between cards", () => {
  expect(insertionAt(20, 30, 10, 3, 80, 140, 10)).toEqual({
    index: 0,
    row: 0,
    column: 0,
  });
  expect(insertionAt(60, 30, 10, 3, 80, 140, 10)).toEqual({
    index: 1,
    row: 0,
    column: 1,
  });
  expect(insertionAt(85, 30, 10, 3, 80, 140, 10)).toEqual({
    index: 1,
    row: 0,
    column: 1,
  });
  expect(insertionAt(175, 160, 10, 3, 80, 140, 10)).toEqual({
    index: 5,
    row: 1,
    column: 2,
  });
});
it("clamps partial final rows, single-column rows and edges without inventing records", () => {
  expect(insertionAt(999, 999, 10, 3, 80, 140, 10)).toEqual({
    index: 10,
    row: 3,
    column: 1,
  });
  expect(insertionAt(-10, -10, 10, 3, 80, 140, 10)?.index).toBe(0);
  expect(insertionAt(60, 150, 3, 1, 80, 140, 10)).toEqual({
    index: 2,
    row: 1,
    column: 1,
  });
  expect(insertionAt(0, 0, 0, 3, 80, 140, 10)).toBeNull();
  expect(insertionAt(NaN, 0, 3, 3, 80, 140, 10)).toBeNull();
});
it("moves only the two gap neighbours without collisions or changing other rows", () => {
  const slot = { index: 2, row: 0, column: 2 };
  expect([0, 1, 2, 3, 4].map((i) => insertionShift(i, slot, 3, 8))).toEqual([
    0, -3.6, 3.6, 0, 0,
  ]);
  expect(insertionShift(1, slot, 3, 8)).toBeGreaterThan(-8);
  expect(insertionShift(1, null, 3, 8)).toBe(0);
  expect(insertionShift(1, slot, 3, 0)).toBe(0);
});
it("suppresses self/adjacent no-op slots while allowing forward, backward and cross-category moves", () => {
  expect(isUnchangedSlot(2, 2)).toBe(true);
  expect(isUnchangedSlot(2, 3)).toBe(true);
  expect(isUnchangedSlot(2, 4)).toBe(false);
  expect(isUnchangedSlot(2, 1)).toBe(false);
  expect(isUnchangedSlot(-1, 0)).toBe(false);
});
