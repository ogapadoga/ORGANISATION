import { expect, it } from "vitest";
import { panRunway } from "./panRunway";

it("caps empty travel at one grid square even on very large screens", () => {
  expect(panRunway(1200, 900)).toEqual({ x: 48, y: 48 });
  expect(panRunway(7680, 4320)).toEqual({ x: 48, y: 48 });
});

it("uses less surrounding travel in small viewports without negative bounds", () => {
  expect(panRunway(300, 200)).toEqual({ x: 30, y: 20 });
  expect(panRunway(0, -10)).toEqual({ x: 0, y: 0 });
});
