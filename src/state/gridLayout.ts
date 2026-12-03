import { PORTRAIT_RATIO } from "../features/thumbnail/geometry";
import { photoColumnCount } from "./columnPreferences";
const standardMetrics = {
  inset: 20,
  gap: 12,
  fitGap: 12,
  scale: 1.1,
  labelHeight: 42,
};
export const galleryGridMetrics = {
  inset: 14,
  gap: 8,
  fitGap: 8,
  rowGap: 12,
  scale: 0.78,
  labelHeight: 32,
  unavailableHeight: 16,
  // Space below the name that the selection and insertion areas leave out.
  cardTrim: 12,
};
/** Gallery Wall: edge-to-edge photos with names shown over the photo on hover. */
export const wallGridMetrics: typeof galleryGridMetrics = {
  inset: 2,
  gap: 2,
  fitGap: 2,
  rowGap: 2,
  scale: 0.78,
  labelHeight: 0,
  unavailableHeight: 0,
  cardTrim: 0,
};
export type GalleryDisplay = "cards" | "wall";
export function galleryDisplay(value: unknown): GalleryDisplay {
  return value === "wall" ? "wall" : "cards";
}
export function galleryMetrics(display: GalleryDisplay = "cards") {
  return display === "wall" ? wallGridMetrics : galleryGridMetrics;
}
/** A focused wall sizes its photos so a chosen row fills the category width. */
export function wallFillsWidth(display: GalleryDisplay, focus: string | null) {
  return display === "wall" && focus !== null;
}
export const PORTRAIT_ZOOM_BASE = 72;

/** Keep every portrait in the same row and column while its size changes. */
export function fixedPortraitLayout(
  baseWidth: number,
  size: number,
  count: number,
  scroll: number,
  height: number,
  extraHeight = 0,
  preferredColumns: number | null = null,
  display: GalleryDisplay = "cards",
  fill = false,
) {
  const metrics = galleryMetrics(display);
  const available = Math.max(1, baseWidth - metrics.inset * 2);
  // Both displays share the card view's automatic row count, so switching to
  // the wall enlarges each photo instead of adding a column.
  const automaticColumns = Math.max(
    1,
    Math.floor(
      (baseWidth - galleryGridMetrics.inset * 2 + galleryGridMetrics.fitGap) /
        (PORTRAIT_ZOOM_BASE * galleryGridMetrics.scale +
          galleryGridMetrics.fitGap),
    ),
  );
  const manualColumns = photoColumnCount(preferredColumns);
  // A short row packs from the left with the normal gap in every view.
  const columns = manualColumns ?? automaticColumns;
  // Normally a chosen row keeps the reference photo size; a filling wall
  // instead divides the full width between the chosen photos.
  const sizingColumns = fill ? columns : automaticColumns;
  const baseCardWidth = Math.max(
    1,
    (available - (sizingColumns - 1) * metrics.gap) / sizingColumns,
  );
  const cardWidth = baseCardWidth * (size / PORTRAIT_ZOOM_BASE);
  const gap = metrics.gap;
  const filledRowHeight = Math.ceil(
    cardWidth / PORTRAIT_RATIO + metrics.labelHeight + extraHeight,
  );
  const rowHeight = filledRowHeight + metrics.rowGap;
  const rows = Math.ceil(count / columns);
  const start = Math.max(
    0,
    Math.min(rows - 1, Math.floor(scroll / rowHeight) - 2),
  );
  const end = Math.min(rows, Math.ceil((scroll + height) / rowHeight) + 3);
  return {
    columns,
    cardWidth,
    gap,
    contentWidth: Math.ceil(
      cardWidth * columns + gap * (columns - 1) + metrics.inset * 2,
    ),
    rowHeight,
    cardHeight: filledRowHeight - metrics.cardTrim,
    rows,
    start,
    end,
    totalHeight:
      rows * filledRowHeight + Math.max(0, rows - 1) * metrics.rowGap,
  };
}
export function gridLayout(
  width: number,
  size: number,
  count: number,
  scroll: number,
  height: number,
  extraHeight = 0,
  metrics = standardMetrics,
) {
  const available = Math.max(1, width - metrics.inset * 2);
  const columns = Math.max(
    1,
    Math.floor(
      (available + metrics.fitGap) / (size * metrics.scale + metrics.fitGap),
    ),
  );
  const cardWidth = Math.max(
    1,
    (available - (columns - 1) * metrics.gap) / columns,
  );
  // Match the supplied portrait crop (31:40), with room for labels and status.
  const rowHeight = Math.ceil(
    cardWidth / PORTRAIT_RATIO + metrics.labelHeight + extraHeight,
  );
  const rows = Math.ceil(count / columns);
  const start = Math.max(
    0,
    Math.min(rows - 1, Math.floor(scroll / rowHeight) - 2),
  );
  const end = Math.min(rows, Math.ceil((scroll + height) / rowHeight) + 3);
  return {
    columns,
    rowHeight,
    rows,
    start,
    end,
    totalHeight: rows * rowHeight,
  };
}
