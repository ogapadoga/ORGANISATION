import { afterEach, expect, it, vi } from "vitest";
import { scrubbedPortraitSize, startScrubbyZoom } from "./scrubbyZoom";
import { startSpacePan } from "./spacePan";

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

it("zooms in to the right and out to the left, reversibly within the existing limits", () => {
  expect(scrubbedPortraitSize(96, 240)).toBeGreaterThan(96);
  expect(scrubbedPortraitSize(500, -240)).toBeLessThan(500);
  expect(scrubbedPortraitSize(96, 0)).toBe(96);
  expect(scrubbedPortraitSize(96, 10000)).toBe(1600);
  expect(scrubbedPortraitSize(96, -10000)).toBe(44);
});

function setup() {
  vi.useFakeTimers();
  const gallery = document.createElement("main");
  gallery.className = "zoom-canvas";
  const card = document.createElement("article");
  gallery.append(card);
  document.body.append(gallery);
  let size = 96;
  const begin = vi.fn();
  const change = vi.fn((next: number) => {
    size = next;
  });
  const end = vi.fn();
  const stop = startScrubbyZoom(gallery, () => size, { begin, change, end });
  const pointer = (
    element: EventTarget,
    type: string,
    x: number,
    pointerId = 7,
  ) =>
    element.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId,
        button: 0,
        clientX: x,
        clientY: 200,
      }),
    );
  return { gallery, card, begin, change, end, stop, pointer, size: () => size };
}

it("coalesces moves per frame, anchors once and returns to the original size on reversal", () => {
  const s = setup();
  s.pointer(s.card, "pointerdown", 400);
  s.pointer(window, "pointermove", 420);
  s.pointer(window, "pointermove", 640);
  expect(s.change).not.toHaveBeenCalled();
  vi.advanceTimersByTime(20);
  expect(s.change).toHaveBeenCalledTimes(1);
  expect(s.size()).toBeGreaterThan(96);
  expect(s.size()).toBe(scrubbedPortraitSize(96, 240));
  expect(s.begin).toHaveBeenCalledTimes(1);
  s.pointer(window, "pointermove", 400);
  s.pointer(window, "pointerup", 400);
  expect(s.size()).toBe(96);
  expect(s.end).toHaveBeenCalledTimes(1);
  expect(s.gallery).not.toHaveClass("is-scrub-dragging");
  s.stop();
});

it("does not activate cards or native reorder while active and restores clicks on cleanup", () => {
  const s = setup();
  const click = vi.fn();
  s.card.addEventListener("click", click);
  s.card.click();
  expect(click).not.toHaveBeenCalled();
  const nativeDrag = new Event("dragstart", {
    bubbles: true,
    cancelable: true,
  });
  s.card.dispatchEvent(nativeDrag);
  expect(nativeDrag.defaultPrevented).toBe(true);
  s.pointer(s.card, "pointerdown", 400);
  s.pointer(window, "pointermove", 100);
  window.dispatchEvent(new Event("blur"));
  expect(s.gallery).not.toHaveClass("is-scrub-dragging");
  const settled = s.size();
  s.pointer(window, "pointermove", 0);
  vi.advanceTimersByTime(40);
  expect(s.size()).toBe(settled);
  s.stop();
  s.card.click();
  expect(click).toHaveBeenCalledTimes(1);
});

it("ignores unrelated pointers, editable controls and open dialogs", () => {
  const s = setup();
  const input = document.createElement("input");
  s.gallery.append(input);
  s.pointer(input, "pointerdown", 400);
  expect(s.begin).not.toHaveBeenCalled();
  const modal = document.createElement("dialog");
  modal.setAttribute("open", "");
  document.body.append(modal);
  s.pointer(s.card, "pointerdown", 400);
  expect(s.begin).not.toHaveBeenCalled();
  modal.remove();
  s.pointer(s.card, "pointerdown", 400);
  s.pointer(window, "pointermove", 100, 9);
  s.pointer(window, "pointerup", 100, 9);
  vi.advanceTimersByTime(20);
  expect(s.size()).toBe(96);
  s.pointer(window, "pointercancel", 400);
  expect(s.end).toHaveBeenCalledTimes(1);
  s.stop();
});

it("lets Space drag pan the entire canvas while the zoom tool remains selected", () => {
  const s = setup();
  const stopPan = startSpacePan(s.gallery);
  s.gallery.scrollLeft = 200;
  s.gallery.scrollTop = 300;
  s.gallery.dispatchEvent(new PointerEvent("pointerenter"));
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: " ", cancelable: true, bubbles: true }),
  );
  s.pointer(s.card, "pointerdown", 400);
  s.pointer(window, "pointermove", 300);
  expect(s.gallery.scrollLeft).toBe(300);
  expect(s.size()).toBe(96);
  expect(s.begin).not.toHaveBeenCalled();
  s.pointer(window, "pointerup", 300);
  document.dispatchEvent(
    new KeyboardEvent("keyup", { key: " ", bubbles: true }),
  );
  s.pointer(s.card, "pointerdown", 400);
  s.pointer(window, "pointermove", 500);
  vi.advanceTimersByTime(20);
  expect(s.size()).toBeGreaterThan(96);
  s.stop();
  stopPan();
});

it("leaves both native scrollbar gutters draggable with zoom or Space selected", () => {
  const s = setup();
  vi.spyOn(s.gallery, "getBoundingClientRect").mockReturnValue(
    new DOMRect(20, 30, 500, 400),
  );
  Object.defineProperties(s.gallery, {
    clientWidth: { value: 486 },
    clientHeight: { value: 386 },
  });
  const stopPan = startSpacePan(s.gallery);
  for (const holdingSpace of [false, true]) {
    if (holdingSpace) {
      s.gallery.dispatchEvent(new PointerEvent("pointerenter"));
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: " ", cancelable: true }),
      );
    }
    for (const point of [
      { clientX: 513, clientY: 200 },
      { clientX: 220, clientY: 423 },
    ]) {
      const down = new PointerEvent("pointerdown", {
        ...point,
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 7,
      });
      s.gallery.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(false);
      expect(s.gallery).not.toHaveClass("is-space-dragging");
      expect(s.gallery).not.toHaveClass("is-scrub-dragging");
      s.pointer(window, "pointermove", 100);
      s.pointer(window, "pointerup", 100);
      vi.advanceTimersByTime(20);
      expect(s.begin).not.toHaveBeenCalled();
      expect(s.size()).toBe(96);
    }
  }
  document.dispatchEvent(new KeyboardEvent("keyup", { key: " " }));
  stopPan();
  s.stop();
});
