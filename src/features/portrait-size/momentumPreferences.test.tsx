import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MomentumPanel } from "./MomentumPanel";
import {
  DEFAULT_MOMENTUM,
  MOMENTUM_PRESETS,
  momentumPreferences,
  momentumSettings,
  momentumPreset,
} from "./momentumPreferences";
import { momentumStep, releaseVelocity } from "./panMomentum";
afterEach(cleanup);

it("loads defaults without writing and rejects malformed saved values", () => {
  expect(momentumPreferences({})).toEqual(DEFAULT_MOMENTUM);
  expect(
    momentumPreferences({
      momentum_enabled: "false",
      momentum_speed: 301,
      momentum_max_speed: NaN,
      momentum_deceleration: 2,
    }),
  ).toEqual(DEFAULT_MOMENTUM);
  for (const preset of Object.values(MOMENTUM_PRESETS))
    expect(momentumPreferences(momentumSettings(preset))).toEqual(preset);
  expect(momentumPreset({ ...DEFAULT_MOMENTUM, speed: 105 })).toBe("Custom");
});

it("changes launch speed, independently caps it, and disables only the throw", () => {
  const samples = [
    { x: 200, y: 200, time: 0 },
    { x: 100, y: 150, time: 50 },
  ];
  expect(
    releaseVelocity(samples, 50, { ...DEFAULT_MOMENTUM, speed: 200 }),
  ).toEqual({ x: 4, y: 2 });
  expect(
    releaseVelocity(samples, 50, {
      ...DEFAULT_MOMENTUM,
      speed: 300,
      maxSpeed: 25,
    }),
  ).toEqual({ x: 1, y: 1 });
  expect(
    releaseVelocity(samples, 50, { ...DEFAULT_MOMENTUM, enabled: false }),
  ).toEqual({ x: 0, y: 0 });
});

it("stronger deceleration decreases travel and gentle decay is frame-rate independent", () => {
  const strong = momentumStep({ x: 2, y: 1 }, 400, {
    ...DEFAULT_MOMENTUM,
    deceleration: 100,
  });
  const gentle = momentumStep({ x: 2, y: 1 }, 400, {
    ...DEFAULT_MOMENTUM,
    deceleration: 10,
  });
  expect(strong.velocity.x).toBeLessThan(gentle.velocity.x);
  expect(strong.distance.x).toBeLessThan(gentle.distance.x);
  const distance = (frames: number) => {
    let velocity = { x: 2, y: 1 },
      result = 0;
    for (let i = 0; i < frames; i++) {
      const step = momentumStep(
        velocity,
        1000 / frames,
        MOMENTUM_PRESETS["Long Glide"],
      );
      result += step.distance.x;
      velocity = step.velocity;
    }
    return result;
  };
  expect(distance(30)).toBeCloseTo(distance(120), 8);
});

it("offers accessible live controls, presets, defaults and close without blocking the canvas", () => {
  const change = vi.fn(),
    close = vi.fn();
  const view = render(
    <MomentumPanel
      value={DEFAULT_MOMENTUM}
      onChange={change}
      onClose={close}
    />,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.change(screen.getByRole("slider", { name: "Throw speed" }), {
    target: { value: "175" },
  });
  expect(change).toHaveBeenLastCalledWith({ ...DEFAULT_MOMENTUM, speed: 175 });
  fireEvent.change(screen.getByRole("slider", { name: "Deceleration" }), {
    target: { value: "80" },
  });
  expect(change).toHaveBeenLastCalledWith({
    ...DEFAULT_MOMENTUM,
    deceleration: 80,
  });
  fireEvent.change(screen.getByRole("slider", { name: "Maximum speed" }), {
    target: { value: "50" },
  });
  expect(change).toHaveBeenLastCalledWith({
    ...DEFAULT_MOMENTUM,
    maxSpeed: 50,
  });
  fireEvent.click(screen.getByRole("switch"));
  expect(change).toHaveBeenLastCalledWith({
    ...DEFAULT_MOMENTUM,
    enabled: false,
  });
  fireEvent.click(screen.getByRole("button", { name: "Long Glide" }));
  expect(change).toHaveBeenLastCalledWith(MOMENTUM_PRESETS["Long Glide"]);
  view.rerender(
    <MomentumPanel
      value={{ ...DEFAULT_MOMENTUM, speed: 175 }}
      onChange={change}
      onClose={close}
    />,
  );
  expect(screen.getByText("Custom")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Reset defaults" }));
  expect(change).toHaveBeenLastCalledWith(DEFAULT_MOMENTUM);
  fireEvent.click(screen.getByRole("button", { name: "Close Momentum Pan" }));
  expect(close).toHaveBeenCalledOnce();
});
