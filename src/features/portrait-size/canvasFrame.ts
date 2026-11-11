/** The roster's home position sits three squares inside the stationary grid. */
import { clampPortraitSize } from "./wheelSize";
export const CANVAS_GRID_SIZE = 48;
export const CANVAS_ROSTER_MARGIN = CANVAS_GRID_SIZE * 3;
export const RESET_FRAME_PADDING = 32;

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
  width: number,
  height: number,
  rosterWidth: number,
  rosterHeight: number,
  scale: number,
  framed: boolean,
) {
  if (!framed) return { x: CANVAS_ROSTER_MARGIN, y: CANVAS_ROSTER_MARGIN };
  return {
    x: Math.max(RESET_FRAME_PADDING, (width - rosterWidth * scale) / 2),
    y: Math.max(RESET_FRAME_PADDING, (height - rosterHeight * scale) / 2),
  };
}
