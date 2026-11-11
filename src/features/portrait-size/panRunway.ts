import { CANVAS_GRID_SIZE } from "./canvasFrame";

/** Extra travel beyond the roster frame: at most one screen-space grid square. */
export function panRunway(width: number, height: number) {
  return {
    x: Math.min(CANVAS_GRID_SIZE, Math.max(0, width / 10)),
    y: Math.min(CANVAS_GRID_SIZE, Math.max(0, height / 10)),
  };
}
