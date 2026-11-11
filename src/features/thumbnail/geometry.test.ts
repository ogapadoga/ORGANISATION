import { describe, it, expect } from "vitest";
import {
  clampTransform,
  composition,
  freshTransform,
  OUTPUT,
  PORTRAIT_RATIO,
  drawPhoto,
  photoFilter,
} from "./geometry";
describe("portrait crop geometry", () => {
  it("uses the grid ratio for exports", () => {
    expect(OUTPUT.width / OUTPUT.height).toBe(PORTRAIT_RATIO);
  });
  for (const size of [
    { width: 1920, height: 1080 },
    { width: 300, height: 1800 },
    { width: 20, height: 20 },
    { width: 8192, height: 4608 },
  ]) {
    it(`covers Fill edges under rotation/pan/zoom for ${size.width}×${size.height}`, () => {
      for (const rotation of [0, 90, 180, 270])
        for (const zoom of [0.1, 1, 2, 8, 20])
          for (const sign of [-1, 1]) {
            const t = clampTransform(size, {
              ...freshTransform(),
              rotation,
              zoom,
              x: 100 * sign,
              y: 100 * sign,
            });
            const c = composition(size, t, 620, 800);
            expect(c.width + 1e-7).toBeGreaterThanOrEqual(620);
            expect(c.height + 1e-7).toBeGreaterThanOrEqual(800);
            expect(Math.abs(t.x * 620)).toBeLessThanOrEqual(
              (c.width - 620) / 2 + 1e-7,
            );
            expect(Math.abs(t.y * 800)).toBeLessThanOrEqual(
              (c.height - 800) / 2 + 1e-7,
            );
          }
    });
  }
  it("Fit contains the entire image and geometry scales equally at every display size", () => {
    const size = { width: 1900, height: 500 };
    const t = { ...freshTransform(), mode: "fit" as const, rotation: 90 };
    const full = composition(size, t, 620, 800),
      small = composition(size, t, 124, 160);
    expect(full.width).toBeLessThanOrEqual(620);
    expect(full.height).toBeLessThanOrEqual(800);
    expect(full.scale / small.scale).toBeCloseTo(5);
  });
  it("renders screen-axis flips and quarter turns in a stable transform order", () => {
    const calls: unknown[][] = [];
    const context = {
      save: () => {},
      restore: () => {},
      translate: (...v: number[]) => calls.push(["translate", ...v]),
      rotate: (v: number) => calls.push(["rotate", v]),
      scale: (...v: number[]) => calls.push(["scale", ...v]),
      drawImage: (...v: unknown[]) => calls.push(["draw", ...v]),
    };
    drawPhoto(
      context as unknown as CanvasRenderingContext2D,
      {} as CanvasImageSource,
      { width: 100, height: 200 },
      { ...freshTransform(), rotation: 90, flipX: true },
      310,
      400,
      10,
      20,
    );
    expect(calls.slice(0, 3)).toEqual([
      ["translate", 165, 220],
      ["scale", -1, 1],
      ["rotate", Math.PI / 2],
    ]);
  });
  it("keeps legacy crops neutral and applies the chosen colour to the shared renderer", () => {
    const old = freshTransform() as Partial<ReturnType<typeof freshTransform>>;
    delete old.hue;
    delete old.saturation;
    delete old.brightness;
    const restored = clampTransform(
      { width: 600, height: 800 },
      old as ReturnType<typeof freshTransform>,
    );
    expect(photoFilter(restored)).toBe(
      "hue-rotate(0deg) saturate(100%) brightness(100%)",
    );
    const context = {
      filter: "none",
      save: () => {},
      restore: () => {},
      translate: () => {},
      scale: () => {},
      rotate: () => {},
      drawImage: () => {},
    };
    drawPhoto(
      context as unknown as CanvasRenderingContext2D,
      {} as CanvasImageSource,
      { width: 600, height: 800 },
      { ...restored, hue: 45, saturation: 125, brightness: 80 },
      300,
      400,
    );
    expect(context.filter).toBe(
      "hue-rotate(45deg) saturate(125%) brightness(80%)",
    );
  });
});
