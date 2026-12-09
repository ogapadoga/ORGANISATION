import frame from "../../config/portrait-frame.json";
export const PORTRAIT_RATIO = frame.width / frame.height;
export const RATIO_LABEL = `${frame.width}:${frame.height}`;
export const OUTPUT = {
  width: frame.width * frame.outputScale,
  height: frame.height * frame.outputScale,
};
export const PADDING = "#eee9e3";
export interface Transform {
  zoom: number;
  x: number;
  y: number;
  rotation: number;
  flipX: boolean;
  flipY: boolean;
  mode: "fit" | "fill";
  frame: number;
  hue: number;
  saturation: number;
  brightness: number;
}
export const freshTransform = (): Transform => ({
  zoom: 1,
  x: 0,
  y: 0,
  rotation: 0,
  flipX: false,
  flipY: false,
  mode: "fill",
  frame: 0.84,
  hue: 0,
  saturation: 100,
  brightness: 100,
});
export interface Dimensions {
  width: number;
  height: number;
}
export function composition(
  size: Dimensions,
  t: Transform,
  w: number,
  h: number,
) {
  const sideways = t.rotation % 180 !== 0;
  const iw = sideways ? size.height : size.width,
    ih = sideways ? size.width : size.height;
  const base =
    t.mode === "fill" ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
  const scale = base * t.zoom;
  return { scale, width: iw * scale, height: ih * scale };
}
/** Where the main face is, as fractions of the photo's width and height. */
export interface FaceBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
/**
 * A new crop that starts around the face: centred across, a little above the middle as in a
 * portrait, and zoomed in only when the face would otherwise look small.
 */
export function faceTransform(size: Dimensions, face: FaceBox): Transform {
  const start = freshTransform();
  const whole = composition(size, start, PORTRAIT_RATIO, 1);
  const shown = face.height * whole.height;
  const zoom = Math.max(1, Math.min(2.5, 0.3 / Math.max(shown, 0.001)));
  const c = composition(size, { ...start, zoom }, PORTRAIT_RATIO, 1);
  const centreX = face.x + face.width / 2,
    centreY = face.y + face.height / 2;
  return clampTransform(size, {
    ...start,
    zoom,
    x: (-(centreX - 0.5) * c.width) / PORTRAIT_RATIO,
    y: -0.1 - (centreY - 0.5) * c.height,
  });
}
export function clampTransform(size: Dimensions, t: Transform): Transform {
  const next = {
    ...t,
    zoom: Math.max(1, Math.min(8, t.zoom)),
    frame: Math.max(0.35, Math.min(1, t.frame)),
    rotation: ((t.rotation % 360) + 360) % 360,
    hue: Math.max(-180, Math.min(180, t.hue ?? 0)),
    saturation: Math.max(0, Math.min(200, t.saturation ?? 100)),
    brightness: Math.max(0, Math.min(200, t.brightness ?? 100)),
  };
  const c = composition(size, next, PORTRAIT_RATIO, 1);
  const maxX =
    next.mode === "fill"
      ? Math.max(0, (c.width / PORTRAIT_RATIO - 1) / 2)
      : (c.width / PORTRAIT_RATIO + 1) / 2 - 0.05;
  const maxY =
    next.mode === "fill"
      ? Math.max(0, (c.height - 1) / 2)
      : (c.height + 1) / 2 - 0.05;
  return {
    ...next,
    x: Math.max(-maxX, Math.min(maxX, next.x)),
    y: Math.max(-maxY, Math.min(maxY, next.y)),
  };
}
// This renderer is shared by the workspace, live thumbnail and full-source export.
// Offsets are fractions of the crop frame, independent of screen size / Windows DPI.
export function drawPhoto(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  size: Dimensions,
  t: Transform,
  w: number,
  h: number,
  originX = 0,
  originY = 0,
) {
  const c = composition(size, t, w, h);
  ctx.save();
  ctx.filter = photoFilter(t);
  ctx.translate(originX + w / 2 + t.x * w, originY + h / 2 + t.y * h);
  ctx.scale(t.flipX ? -1 : 1, t.flipY ? -1 : 1);
  ctx.rotate((t.rotation * Math.PI) / 180);
  ctx.scale(c.scale, c.scale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    image,
    -size.width / 2,
    -size.height / 2,
    size.width,
    size.height,
  );
  ctx.restore();
}
export function photoFilter(t: Transform) {
  return `hue-rotate(${t.hue}deg) saturate(${t.saturation}%) brightness(${t.brightness}%)`;
}
export function drawThumbnail(
  canvas: HTMLCanvasElement,
  image: CanvasImageSource,
  size: Dimensions,
  t: Transform,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image preview is unavailable.");
  ctx.fillStyle = PADDING;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawPhoto(ctx, image, size, t, canvas.width, canvas.height);
}
