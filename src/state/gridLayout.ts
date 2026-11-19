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
};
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
  spreadSparseRow = false,
) {
  const metrics = galleryGridMetrics;
  const available = Math.max(1, baseWidth - metrics.inset * 2);
  const automaticColumns = Math.max(
    1,
    Math.floor(
      (available + metrics.fitGap) /
        (PORTRAIT_ZOOM_BASE * metrics.scale + metrics.fitGap),
    ),
  );
  const manualColumns = photoColumnCount(preferredColumns);
  const columns =
    manualColumns ??
    (spreadSparseRow && count > 0
      ? Math.min(automaticColumns, count)
      : automaticColumns);
  const baseCardWidth = Math.max(
    1,
    (available - (automaticColumns - 1) * metrics.gap) / automaticColumns,
  );
  const cardWidth = baseCardWidth * (size / PORTRAIT_ZOOM_BASE);
  const gap =
    spreadSparseRow && manualColumns === null && columns > 1
      ? Math.max(metrics.gap, (available - cardWidth * columns) / (columns - 1))
      : metrics.gap;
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
    cardHeight: filledRowHeight - 12,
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
