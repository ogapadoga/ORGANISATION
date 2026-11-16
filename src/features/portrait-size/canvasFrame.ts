/** Home starts close to the viewport edge; panning retains the full runway. */
import { clampPortraitSize } from "./wheelSize";
export const CANVAS_GRID_SIZE = 48;
export const CANVAS_ROSTER_MARGIN = 16;
export const RESET_FRAME_PADDING = 16;

/** Fit the complete committed roster without changing its grid layout. */
export function resetFrameSize(
  width: number,
  height: number,
  rosterWidth: number,
  rosterHeight: number,
) {
  const fit = Math.min(
    Math.max(1, width - RESET_FRAME_PADDING * 2) / Math.max(1, rosterWidth),
    Math.max(1, height - RESET_FRAME_PADDING * 2) / Math.max(1, rosterHeight),
  );
  return clampPortraitSize(Math.floor(72 * fit));
}

export function resetFrameInsets(
  _width: number,
  _height: number,
  _rosterWidth: number,
  _rosterHeight: number,
  _scale: number,
  framed: boolean,
) {
  if (!framed) return { x: CANVAS_ROSTER_MARGIN, y: CANVAS_ROSTER_MARGIN };
  return {
    x: RESET_FRAME_PADDING,
    y: RESET_FRAME_PADDING,
  };
}
