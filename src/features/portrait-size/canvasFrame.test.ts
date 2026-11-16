import { expect, it } from "vitest";
import {
  resetFrameSize,
  resetFrameInsets,
  RESET_FRAME_PADDING,
} from "./canvasFrame";
it("fits normal rosters with compact top-left margins and preserves the minimum for tall rosters", () => {
  for (const [w, h, rw, rh] of [
    [1200, 800, 1100, 700],
    [900, 600, 850, 500],
    [900, 600, 1600, 9000],
  ]) {
    const size = resetFrameSize(w, h, rw, rh),
      scale = size / 72;
    const inset = resetFrameInsets(w, h, rw, rh, scale, true);
    expect(inset).toEqual({ x: RESET_FRAME_PADDING, y: RESET_FRAME_PADDING });
    expect(size).toBeGreaterThanOrEqual(44);
    if (size > 44) {
      expect(rw * scale + inset.x * 2).toBeLessThanOrEqual(w);
      expect(rh * scale + inset.y * 2).toBeLessThanOrEqual(h);
    }
  }
});
it("keeps a compact origin after Fit on screen and at extreme zoom without removing pan runway", () => {
  expect(resetFrameInsets(1200, 800, 400, 200, 1, false)).toEqual({
    x: 16,
    y: 16,
  });
  expect(resetFrameInsets(1200, 800, 400, 200, 5, true)).toEqual({
    x: 16,
    y: 16,
  });
  expect(resetFrameSize(10, 10, 1e6, 1e6)).toBe(44);
});
