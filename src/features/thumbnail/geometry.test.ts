import { describe, it, expect } from "vitest";
import {
  clampTransform,
  composition,
  faceTransform,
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
describe("face-aware starting crop", () => {
  const size = { width: 3000, height: 2000 };
  // Where a point of the photo lands in the crop frame, as fractions of its width and height.
  function placed(t: ReturnType<typeof freshTransform>, x: number, y: number) {
    const c = composition(size, t, PORTRAIT_RATIO, 1);
    return {
      x:
        (PORTRAIT_RATIO / 2 + t.x * PORTRAIT_RATIO + (x - 0.5) * c.width) /
        PORTRAIT_RATIO,
      y: 0.5 + t.y + (y - 0.5) * c.height,
    };
  }
  it("centres a face across and a little above the middle", () => {
    const face = { x: 0.3, y: 0.3, width: 0.12, height: 0.2 };
    const t = faceTransform(size, face);
    const at = placed(t, face.x + face.width / 2, face.y + face.height / 2);
    expect(at.x).toBeCloseTo(0.5);
    expect(at.y).toBeCloseTo(0.4);
    expect(t).toEqual(clampTransform(size, t));
  });
  it("zooms in only when the face would look small, up to 2.5×", () => {
    expect(
      faceTransform(size, { x: 0.4, y: 0.2, width: 0.25, height: 0.5 }).zoom,
    ).toBe(1);
    const small = faceTransform(size, {
      x: 0.45,
      y: 0.3,
      width: 0.04,
      height: 0.06,
    });
    expect(small.zoom).toBeGreaterThan(1);
    expect(
      faceTransform(size, { x: 0.5, y: 0.5, width: 0.001, height: 0.001 }).zoom,
    ).toBe(2.5);
  });
  it("keeps the photo filling the frame when the face is at an edge", () => {
    const t = faceTransform(size, { x: 0, y: 0, width: 0.05, height: 0.08 });
    expect(t).toEqual(clampTransform(size, t));
    expect(placed(t, 0, 0).x).toBeLessThanOrEqual(0.0001);
    expect(placed(t, 0, 0).y).toBeLessThanOrEqual(0.0001);
  });
});
