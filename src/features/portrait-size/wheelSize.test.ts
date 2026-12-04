import { expect, it } from "vitest";
import { nextPortraitSize, startPortraitWheelSize } from "./wheelSize";

it("uses Ctrl+wheel to change portrait size in slider steps and retains normal scrolling", () => {
  const gallery = document.createElement("main");
  const photo = document.createElement("div");
  gallery.append(photo);
  document.body.append(gallery);
  let size = 96;
  const stop = startPortraitWheelSize(
    gallery,
    () => size,
    (next) => (size = next),
  );
  const wheel = (deltaY: number, ctrlKey: boolean) => {
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      ctrlKey,
      deltaY,
    });
    photo.dispatchEvent(event);
    return event;
  };
  expect(wheel(120, false).defaultPrevented).toBe(false);
  expect(size).toBe(96);
  expect(wheel(-120, true).defaultPrevented).toBe(true);
  expect(size).toBe(104);
  wheel(120, true);
  expect(size).toBe(96);
  stop();
  wheel(-120, true);
  expect(size).toBe(96);
  gallery.remove();
});

it("accumulates small touchpad deltas, reverses direction and clamps both limits", () => {
  const gallery = document.createElement("main");
  document.body.append(gallery);
  let size = 1596;
  const stop = startPortraitWheelSize(
    gallery,
    () => size,
    (next) => (size = next),
  );
  const wheel = (deltaY: number) =>
    gallery.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        deltaY,
      }),
    );
  wheel(-40);
  expect(size).toBe(1596);
  wheel(40);
  expect(size).toBe(1596);
  wheel(-60);
  wheel(-40);
  expect(size).toBe(1600);
  wheel(-300);
  expect(size).toBe(1600);
  size = 44;
  wheel(200);
  expect(size).toBe(44);
  stop();
  gallery.remove();
});

it("can reach screen-scale portraits quickly and zooms out to a fitted overview", () => {
  let size = 96;
  for (let i = 0; i < 40; i += 1) size = nextPortraitSize(size, -1);
  expect(size).toBe(1600);
  for (let i = 0; i < 100; i += 1) size = nextPortraitSize(size, 1);
  expect(size).toBe(44);
  expect(nextPortraitSize(40, -1)).toBe(48);
});

it("keeps Ctrl+wheel sizes inside a page's own limits", () => {
  expect(nextPortraitSize(236, -1, { min: 72, max: 240 })).toBe(240);
  expect(nextPortraitSize(76, 3, { min: 72, max: 240 })).toBe(72);
  expect(nextPortraitSize(300, 1, { min: 72, max: 240 })).toBe(220);
});
