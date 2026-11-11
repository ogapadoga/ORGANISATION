import { expect } from "@playwright/test";

// Native geometry measurements require a stationary shared camera.
// A direct scroll assignment does not cancel a real momentum animation.
export async function resetCanvasForMeasurement(gallery) {
  const before = await gallery.evaluate((el) => ({
    top: el.scrollTop,
    left: el.scrollLeft,
    coasting: el.classList.contains("is-pan-coasting"),
  }));
  await expect(gallery).not.toHaveClass(/is-space-dragging|is-pan-coasting/);
  await gallery.evaluate((el) => {
    el.scrollLeft = 0;
    el.scrollTop = 0;
  });
  await expect
    .poll(() => gallery.evaluate((el) => [el.scrollLeft, el.scrollTop]))
    .toEqual([0, 0]);
  await expect(
    gallery.locator('.virtual-row[data-row="0"] .portrait-photo').first(),
  ).toBeAttached();
  return { before, settledAtOrigin: true };
}
