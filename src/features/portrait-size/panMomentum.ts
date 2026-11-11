export interface PanSample {
  x: number;
  y: number;
  time: number;
}
export interface PanVelocity {
  x: number;
  y: number;
}
import {
  DEFAULT_MOMENTUM,
  type MomentumPreferences,
} from "./momentumPreferences";
export const PAN_STOP_SPEED = 0.025;

/** Velocity is in screen pixels/ms, independent of the canvas zoom level. */
export function releaseVelocity(
  samples: PanSample[],
  now: number,
  preferences: MomentumPreferences = DEFAULT_MOMENTUM,
): PanVelocity {
  const first = samples[0],
    last = samples.at(-1);
  if (
    !preferences.enabled ||
    !first ||
    !last ||
    last.time <= first.time ||
    now - last.time > 80 ||
    Math.hypot(first.x - last.x, first.y - last.y) < 4
  )
    return { x: 0, y: 0 };
  const elapsed = Math.max(8, last.time - first.time);
  const maximum = (4 * preferences.maxSpeed) / 100;
  const limit = (speed: number) =>
    Math.max(-maximum, Math.min(maximum, (speed * preferences.speed) / 100));
  return {
    x: limit((first.x - last.x) / elapsed),
    y: limit((first.y - last.y) / elapsed),
  };
}

/** Exact exponential integration gives the same travel at different frame rates. */
export function momentumStep(
  velocity: PanVelocity,
  elapsed: number,
  preferences: MomentumPreferences = DEFAULT_MOMENTUM,
) {
  const decayMs = (220 * 50) / preferences.deceleration;
  const decay = Math.exp(-elapsed / decayMs);
  return {
    distance: {
      x: velocity.x * decayMs * (1 - decay),
      y: velocity.y * decayMs * (1 - decay),
    },
    velocity: { x: velocity.x * decay, y: velocity.y * decay },
  };
}
