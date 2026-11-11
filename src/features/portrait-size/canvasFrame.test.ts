import { expect, it } from "vitest";
import { resetFrameSize, resetFrameInsets } from "./canvasFrame";

it("fits wide, tall and mixed rosters inside a centred frame without changing their aspect ratio", () => {
  for (const [width, height, rosterWidth, rosterHeight] of [
    [1200, 800, 1200, 800],
    [1200, 800, 5000, 900],
    [900, 600, 1600, 9000],
  ]) {
    const size = resetFrameSize(width, height, rosterWidth, rosterHeight),
      scale = size / 72;
    const inset = resetFrameInsets(
      width,
      height,
      rosterWidth,
      rosterHeight,
      scale,
      true,
    );
    expect(inset.x).toBeGreaterThanOrEqual(32);
    expect(inset.y).toBeGreaterThanOrEqual(32);
    expect(size).toBeGreaterThanOrEqual(44);
    if (size > 44) {
      expect(inset.x * 2 + rosterWidth * scale).toBeCloseTo(width);
      expect(inset.y * 2 + rosterHeight * scale).toBeCloseTo(height);
    }
  }
});

it("centres a small group and keeps a safe edge while zoomed beyond the window", () => {
  expect(resetFrameInsets(1200, 800, 400, 200, 1, true)).toEqual({
    x: 400,
    y: 300,
  });
  expect(resetFrameInsets(1200, 800, 400, 200, 5, true)).toEqual({
    x: 32,
    y: 32,
  });
  expect(resetFrameInsets(1200, 800, 400, 200, 1, false)).toEqual({
    x: 144,
    y: 144,
  });
  expect(resetFrameSize(10, 10, 1e6, 1e6)).toBe(44);
});
