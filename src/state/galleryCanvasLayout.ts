import { fixedPortraitLayout, PORTRAIT_ZOOM_BASE } from "./gridLayout";
import { RESET_FRAME_PADDING } from "../features/portrait-size/canvasFrame";

const MIN_EXPANDED_COLUMN_WIDTH = 176;

/** Row count changes the space a category needs, never its reference photo size. */
export function galleryCanvasLayout(
  viewportWidth: number,
  categories: { id: string; columns: number | null }[],
  focus: string | null,
  gap: number,
) {
  const visible = categories.filter(
    (category) => !focus || category.id === focus,
  );
  const count = Math.max(1, visible.length);
  const layoutWidth = Math.max(1, viewportWidth - RESET_FRAME_PADDING * 2);
  const normalWidth = Math.max(
    count > 3 ? MIN_EXPANDED_COLUMN_WIDTH : 1,
    (layoutWidth - gap * (count - 1)) / count,
  );
  const baseWidth = Math.max(1, normalWidth - 2);
  let left = 0;
  const tracks = visible.map((category) => {
    const grid = fixedPortraitLayout(
      baseWidth,
      PORTRAIT_ZOOM_BASE,
      0,
      0,
      0,
      0,
      category.columns,
    );
    // Keep equal photo insets even when a manually chosen row is narrower.
    // The reference baseWidth stays independent of the resulting track width.
    const width =
      category.columns === null ? normalWidth : grid.contentWidth + 2;
    const track = { id: category.id, width, left };
    left += width + gap;
    return track;
  });
  return {
    baseWidth,
    tracks,
    width: Math.max(layoutWidth, left - (tracks.length ? gap : 0)),
  };
}
