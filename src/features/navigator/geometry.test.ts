import { expect, it } from "vitest";
import { clippedView, mapPoint, navigatorWidth } from "./geometry";
it("clips camera bounds to the roster at overview, zoomed and outside positions", () => {
  expect(clippedView(900, 1200, -100, -100, 1200, 1500)).toEqual({
    x: 0,
    y: 0,
    width: 900,
    height: 1200,
  });
  expect(clippedView(900, 1200, 200, 300, 300, 400)).toEqual({
    x: 200,
    y: 300,
    width: 300,
    height: 400,
  });
  expect(clippedView(900, 1200, 1000, 1400, 100, 100)).toEqual({
    x: 900,
    y: 1200,
    width: 0,
    height: 0,
  });
});
it("maps landscape and portrait letterboxing without changing zoom", () => {
  expect(mapPoint(120, 70, 240, 140, 900, 1200)).toEqual({ x: 450, y: 600 });
  expect(mapPoint(0, 0, 240, 140, 900, 1200)).toEqual({ x: 0, y: 0 });
  expect(mapPoint(240, 140, 240, 140, 900, 1200)).toEqual({ x: 900, y: 1200 });
});
it("keeps saved navigator sizes within the supported range", () => {
  for (const value of [null, undefined, 0, 500, "240", 240.5])
    expect(navigatorWidth(value)).toBe(240);
  expect(navigatorWidth(180)).toBe(180);
  expect(navigatorWidth(360)).toBe(360);
});
