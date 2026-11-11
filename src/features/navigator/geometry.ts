export interface MapRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export function clippedView(
  worldWidth: number,
  worldHeight: number,
  left: number,
  top: number,
  width: number,
  height: number,
): MapRect {
  const x = Math.max(0, Math.min(worldWidth, left));
  const y = Math.max(0, Math.min(worldHeight, top));
  return {
    x,
    y,
    width: Math.max(0, Math.min(worldWidth, left + width) - x),
    height: Math.max(0, Math.min(worldHeight, top + height) - y),
  };
}
export function mapPoint(
  x: number,
  y: number,
  width: number,
  height: number,
  worldWidth: number,
  worldHeight: number,
) {
  const scale = Math.min(
    width / Math.max(1, worldWidth),
    height / Math.max(1, worldHeight),
  );
  const insetX = (width - worldWidth * scale) / 2,
    insetY = (height - worldHeight * scale) / 2;
  return {
    x: Math.max(0, Math.min(worldWidth, (x - insetX) / scale)),
    y: Math.max(0, Math.min(worldHeight, (y - insetY) / scale)),
  };
}
export function navigatorWidth(value: unknown) {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 180 &&
    value <= 360
    ? value
    : 240;
}
