export interface Insertion {
  index: number;
  row: number;
  column: number;
}

// Coordinates are in the unscaled grid, not in the translated card bounds.
// This keeps the gap stable when its neighbours slide or the canvas is zoomed.
export function insertionAt(
  x: number,
  y: number,
  count: number,
  columns: number,
  width: number,
  rowHeight: number,
  gap: number,
): Insertion | null {
  if (
    !count ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    columns < 1 ||
    width <= 0 ||
    rowHeight <= 0
  )
    return null;
  const row = Math.max(
    0,
    Math.min(Math.ceil(count / columns) - 1, Math.floor(y / rowHeight)),
  );
  const column = Math.max(
    0,
    Math.min(
      columns,
      count - row * columns,
      Math.round((x + gap / 2) / (width + gap)),
    ),
  );
  return { index: row * columns + column, row, column };
}

export function isUnchangedSlot(sourceIndex: number, insertionIndex: number) {
  return (
    sourceIndex >= 0 &&
    (insertionIndex === sourceIndex || insertionIndex === sourceIndex + 1)
  );
}

// Open the existing gap by moving only its two neighbours. Keep each nudge
// smaller than the outside gap so cards cannot overlap or leave their panel.
export function insertionShift(
  index: number,
  slot: Insertion | null,
  columns: number,
  gap: number,
) {
  if (!slot || Math.floor(index / columns) !== slot.row) return 0;
  const distance = Math.min(12, Math.max(0, gap) * 0.45);
  if (!distance) return 0;
  const column = index % columns;
  if (column === slot.column - 1) return -distance;
  return column === slot.column ? distance : 0;
}
