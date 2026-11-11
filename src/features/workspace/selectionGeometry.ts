export interface SelectionGrid {
  element: HTMLElement;
  ids: string[];
  columns: number;
  width: number;
  rowHeight: number;
  gap: number;
  cardHeight: number;
}
export interface SelectionRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Hit-test virtual rows using their layout, including currently unmounted cards. */
export function gridSelection(grid: SelectionGrid, box: SelectionRect) {
  const r = grid.element.getBoundingClientRect();
  const scale = r.width / grid.element.offsetWidth;
  if (!Number.isFinite(scale) || scale <= 0 || !r.height) return [];
  const left = (box.left - r.left) / scale;
  const right = (box.right - r.left) / scale;
  const top = (box.top - r.top) / scale;
  const bottom = (box.bottom - r.top) / scale;
  const stride = grid.width + grid.gap;
  const firstRow = Math.max(0, Math.floor(top / grid.rowHeight));
  const lastRow = Math.min(
    Math.ceil(grid.ids.length / grid.columns) - 1,
    Math.floor(bottom / grid.rowHeight),
  );
  const firstColumn = Math.max(0, Math.floor(left / stride));
  const lastColumn = Math.min(grid.columns - 1, Math.floor(right / stride));
  const ids: string[] = [];
  for (let row = firstRow; row <= lastRow; row++) {
    for (let column = firstColumn; column <= lastColumn; column++) {
      const id = grid.ids[row * grid.columns + column];
      if (
        id &&
        column * stride < right &&
        column * stride + grid.width > left &&
        row * grid.rowHeight < bottom &&
        row * grid.rowHeight + grid.cardHeight > top
      )
        ids.push(id);
    }
  }
  return ids;
}
