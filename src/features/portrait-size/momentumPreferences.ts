export interface MomentumPreferences {
  enabled: boolean;
  speed: number;
  deceleration: number;
  maxSpeed: number;
}
export const DEFAULT_MOMENTUM: MomentumPreferences = {
  enabled: true,
  speed: 100,
  deceleration: 50,
  maxSpeed: 100,
};
export const MOMENTUM_PRESETS = {
  Precise: { enabled: true, speed: 65, deceleration: 85, maxSpeed: 60 },
  Balanced: DEFAULT_MOMENTUM,
  "Long Glide": { enabled: true, speed: 125, deceleration: 20, maxSpeed: 150 },
} satisfies Record<string, MomentumPreferences>;
export function momentumPreferences(
  settings: Record<string, unknown>,
): MomentumPreferences {
  const bounded = (key: string, min: number, max: number, fallback: number) => {
    const value = settings[key];
    return typeof value === "number" &&
      Number.isInteger(value) &&
      value >= min &&
      value <= max
      ? value
      : fallback;
  };
  return {
    enabled:
      typeof settings.momentum_enabled === "boolean"
        ? settings.momentum_enabled
        : true,
    speed: bounded("momentum_speed", 25, 300, 100),
    deceleration: bounded("momentum_deceleration", 10, 100, 50),
    maxSpeed: bounded("momentum_max_speed", 25, 300, 100),
  };
}
export function momentumSettings(
  value: MomentumPreferences,
): Record<string, unknown> {
  return {
    momentum_enabled: value.enabled,
    momentum_speed: value.speed,
    momentum_deceleration: value.deceleration,
    momentum_max_speed: value.maxSpeed,
  };
}
export function momentumPreset(value: MomentumPreferences): string {
  return (
    Object.entries(MOMENTUM_PRESETS).find(([, preset]) =>
      Object.keys(preset).every(
        (key) =>
          preset[key as keyof MomentumPreferences] ===
          value[key as keyof MomentumPreferences],
      ),
    )?.[0] ?? "Custom"
  );
}
