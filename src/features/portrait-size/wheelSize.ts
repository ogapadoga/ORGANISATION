export const MIN_PORTRAIT_SIZE = 44;
export const MAX_PORTRAIT_SIZE = 1600;
export const clampPortraitSize = (size: number) =>
  Math.max(
    MIN_PORTRAIT_SIZE,
    Math.min(MAX_PORTRAIT_SIZE, Number.isFinite(size) ? size : 96),
  );
const WHEEL_UNIT = 100;

/** Small changes at catalogue density, progressively larger changes when zoomed in. */
export interface SizeLimits {
  min: number;
  max: number;
}
const PORTRAIT_LIMITS: SizeLimits = {
  min: MIN_PORTRAIT_SIZE,
  max: MAX_PORTRAIT_SIZE,
};

/** Small changes at catalogue density, progressively larger changes when zoomed in. */
export function nextPortraitSize(
  size: number,
  wheelUnits: number,
  limits: SizeLimits = PORTRAIT_LIMITS,
): number {
  const clamp = (value: number) =>
    Math.max(limits.min, Math.min(limits.max, value));
  let next = clamp(clampPortraitSize(size));
  for (let i = 0; i < Math.abs(wheelUnits); i += 1) {
    const base = wheelUnits < 0 ? next : next / 1.1;
    const step =
      base < 72
        ? Math.max(1, Math.round(base * 0.1))
        : Math.max(4, Math.round((base * 0.1) / 4) * 4);
    next = clamp(next - Math.sign(wheelUnits) * step);
  }
  return next;
}

export function startPortraitWheelSize(
  element: HTMLElement,
  currentSize: () => number,
  changeSize: (next: number, event: WheelEvent) => void,
  limits: SizeLimits = PORTRAIT_LIMITS,
) {
  let carry = 0;
  const onWheel = (event: WheelEvent) => {
    if (!event.ctrlKey || event.altKey || event.metaKey) return;
    if (
      event.target instanceof Element &&
      event.target.closest('input, textarea, select, [contenteditable="true"]')
    )
      return;
    event.preventDefault();
    if (!event.deltaY) return;
    const delta =
      event.deltaY *
      (event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? element.clientHeight
          : 1);
    if (carry && Math.sign(carry) !== Math.sign(delta)) carry = 0;
    carry += delta;
    const units = Math.trunc(carry / WHEEL_UNIT);
    if (!units) return;
    carry -= units * WHEEL_UNIT;
    const next = nextPortraitSize(currentSize(), units, limits);
    if (next !== currentSize()) changeSize(next, event);
    else carry = 0;
  };
  element.addEventListener("wheel", onWheel, { passive: false });
  return () => element.removeEventListener("wheel", onWheel);
}
