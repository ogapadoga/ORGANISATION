import { afterEach, expect, it, vi } from "vitest";
import { momentumStep, releaseVelocity } from "./panMomentum";
import { startSpacePan } from "./spacePan";

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("integrates the same distance at 30, 60 and 120 fps and slows progressively", () => {
  const distance = (frames: number) => {
    let velocity = { x: 2, y: -1 },
      x = 0;
    for (let i = 0; i < frames; i++) {
      const step = momentumStep(velocity, 1000 / frames);
      x += step.distance.x;
      velocity = step.velocity;
    }
    return x;
  };
  expect(distance(30)).toBeCloseTo(distance(60), 8);
  expect(distance(120)).toBeCloseTo(distance(60), 8);
  const first = momentumStep({ x: 2, y: -1 }, 16);
  const second = momentumStep(first.velocity, 16);
  expect(second.distance.x).toBeLessThan(first.distance.x);
  expect(first.distance.y).toBeLessThan(0);
});

it("throws in the drag direction, caps fast flicks and discards stale or zero-time motion", () => {
  const samples = [
    { x: 200, y: 200, time: 0 },
    { x: 100, y: 150, time: 40 },
  ];
  expect(releaseVelocity(samples, 45)).toEqual({ x: 2.5, y: 1.25 });
  expect(releaseVelocity(samples, 150)).toEqual({ x: 0, y: 0 });
  expect(
    releaseVelocity(
      [
        { x: 10, y: 10, time: 0 },
        { x: 8, y: 10, time: 8 },
      ],
      8,
    ),
  ).toEqual({ x: 0, y: 0 });
  expect(
    releaseVelocity(
      [
        { x: 1000, y: 1000, time: 0 },
        { x: 0, y: 0, time: 1 },
      ],
      1,
    ),
  ).toEqual({ x: 4, y: 4 });
  expect(
    releaseVelocity(
      [
        { x: 10, y: 10, time: 1 },
        { x: 0, y: 0, time: 1 },
      ],
      1,
    ),
  ).toEqual({ x: 0, y: 0 });
});

function setup(compact = false) {
  vi.useFakeTimers();
  const gallery = document.createElement("main");
  gallery.className = compact ? "catalogue" : "catalogue zoom-canvas";
  const scrollers: HTMLElement[] = [];
  if (compact)
    for (let i = 0; i < 2; i++) {
      const section = document.createElement("section");
      section.className = "section";
      const scroller = document.createElement("div");
      scroller.className = "section-scroll";
      section.append(scroller);
      gallery.append(section);
      scrollers.push(scroller);
    }
  else scrollers.push(gallery);
  document.body.append(gallery);
  Object.defineProperties(gallery, {
    scrollWidth: { configurable: true, value: 9000 },
    scrollHeight: { configurable: true, value: 9000 },
    clientWidth: { configurable: true, value: 1000 },
    clientHeight: { configurable: true, value: 1000 },
  });
  scrollers.forEach((el) => {
    el.scrollLeft = 500;
    el.scrollTop = 500;
  });
  const stop = startSpacePan(gallery);
  gallery.dispatchEvent(new PointerEvent("pointerenter"));
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }),
  );
  const pointer = (type: string, x: number, y = 300) =>
    (type === "pointerdown" ? gallery : window).dispatchEvent(
      new PointerEvent(type, {
        button: 0,
        pointerId: 7,
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
      }),
    );
  const flick = () => {
    pointer("pointerdown", 300);
    vi.advanceTimersByTime(40);
    pointer("pointermove", 200, 240);
    pointer("pointerup", 200, 240);
  };
  return { gallery, scrollers, stop, pointer, flick };
}

it("continues the whole canvas after release, decelerates and stops even after Space is released", () => {
  const s = setup();
  s.flick();
  document.dispatchEvent(
    new KeyboardEvent("keyup", { key: " ", bubbles: true }),
  );
  expect(s.gallery).toHaveClass("is-pan-coasting");
  vi.advanceTimersByTime(32);
  const start = s.gallery.scrollLeft;
  vi.advanceTimersByTime(16);
  const first = s.gallery.scrollLeft;
  vi.advanceTimersByTime(16);
  const second = s.gallery.scrollLeft;
  expect(first).toBeGreaterThan(start);
  expect(second - first).toBeLessThan(first - start);
  vi.advanceTimersByTime(2000);
  expect(s.gallery).not.toHaveClass("is-pan-coasting");
  const end = s.gallery.scrollLeft;
  vi.advanceTimersByTime(500);
  expect(s.gallery.scrollLeft).toBe(end);
  s.stop();
});

it("coasts only the outer canvas at original zoom, leaving inner column offsets unchanged", () => {
  const s = setup(true);
  s.flick();
  vi.advanceTimersByTime(32);
  expect(s.gallery.scrollLeft).toBeGreaterThan(100);
  expect(s.gallery.scrollTop).toBeGreaterThan(60);
  expect(s.scrollers.map((el) => [el.scrollLeft, el.scrollTop])).toEqual([
    [500, 500],
    [500, 500],
  ]);
  s.stop();
});

it("a new grab, wheel zoom, Reset view, blur or cleanup cancels pending momentum", () => {
  for (const action of ["grab", "wheel", "reset", "blur", "cleanup"]) {
    const s = setup();
    s.flick();
    vi.advanceTimersByTime(16);
    if (action === "grab") s.pointer("pointerdown", 300);
    if (action === "wheel")
      document.dispatchEvent(
        new WheelEvent("wheel", { ctrlKey: true, deltaY: -120 }),
      );
    if (action === "reset") {
      s.gallery.dispatchEvent(new Event("organisation:stop-pan"));
      s.gallery.scrollTop = 0;
      s.gallery.scrollLeft = 0;
    }
    if (action === "blur") window.dispatchEvent(new Event("blur"));
    if (action === "cleanup") s.stop();
    const held = s.gallery.scrollLeft;
    vi.advanceTimersByTime(2000);
    expect(s.gallery.scrollLeft).toBe(held);
    expect(s.gallery).not.toHaveClass("is-pan-coasting");
    s.stop();
  }
});

it("a pause before release, pointer cancellation or a scroll boundary does not launch a slide", () => {
  const paused = setup();
  paused.pointer("pointerdown", 300);
  vi.advanceTimersByTime(40);
  paused.pointer("pointermove", 200);
  vi.advanceTimersByTime(100);
  paused.pointer("pointerup", 200);
  expect(paused.gallery).not.toHaveClass("is-pan-coasting");
  paused.stop();
  const cancelled = setup();
  cancelled.pointer("pointerdown", 300);
  vi.advanceTimersByTime(40);
  cancelled.pointer("pointermove", 200);
  cancelled.pointer("pointercancel", 200);
  expect(cancelled.gallery).not.toHaveClass("is-pan-coasting");
  cancelled.stop();
  const bounded = setup();
  Object.defineProperty(bounded.gallery, "scrollWidth", { value: 1600 });
  let left = 500;
  Object.defineProperty(bounded.gallery, "scrollLeft", {
    get: () => left,
    set: (next: number) => {
      left = Math.max(0, Math.min(600, next));
    },
  });
  bounded.pointer("pointerdown", 300);
  vi.advanceTimersByTime(40);
  bounded.pointer("pointermove", 200);
  bounded.pointer("pointerup", 200);
  vi.advanceTimersByTime(100);
  expect(bounded.gallery.scrollLeft).toBe(600);
  expect(bounded.gallery).not.toHaveClass("is-pan-coasting");
  bounded.stop();
});

it.each([1, 2 / 3])(
  "keeps coasting through adjacent frames with %s-pixel scroll quantization",
  (quantum) => {
    const s = setup();
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 0;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    for (const axis of ["scrollLeft", "scrollTop"] as const) {
      let value = s.gallery[axis];
      Object.defineProperty(s.gallery, axis, {
        get: () => value,
        set: (next: number) => {
          value =
            Math.round(Math.max(0, Math.min(8000, next)) / quantum) * quantum;
        },
      });
    }
    const frame = (time: number) => {
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach((callback) => callback(time));
    };
    s.flick();
    const released = s.gallery.scrollLeft;
    frame(40.002);
    expect(s.gallery.scrollLeft).toBe(released);
    expect(s.gallery).toHaveClass("is-pan-coasting");
    frame(56.7);
    expect(s.gallery.scrollLeft).toBeGreaterThan(released + 20);
    const moving = s.gallery.scrollLeft;
    frame(56.702);
    expect(s.gallery).toHaveClass("is-pan-coasting");
    frame(73.4);
    expect(s.gallery.scrollLeft).toBeGreaterThan(moving + 20);
    for (let time = 90.1; time < 2100; time += 16.7) frame(time);
    expect(s.gallery).not.toHaveClass("is-pan-coasting");
    expect(s.gallery.scrollLeft).toBeLessThan(8000);
    s.stop();
  },
);
