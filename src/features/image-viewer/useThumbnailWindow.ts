import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
  type RefObject,
} from "react";
import type { SelectionRect } from "../workspace/selectionGeometry";
import type { ViewerEntry } from "./service";

const header = 31;
const groupGap = 14;
const gutter = 5;
const overscan = 2;

export function useThumbnailWindow(
  grid: RefObject<HTMLElement | null>,
  groups: [string, ViewerEntry[]][],
  collapsed: Set<string>,
  size: number,
  active: boolean,
) {
  const [view, setView] = useState({ top: 0, width: 1200, height: 900 });
  const measure = useCallback(() => {
    const element = grid.current;
    if (!element) return;
    const top = element.scrollTop;
    const width = element.clientWidth ? element.clientWidth - 2 * gutter : 1200;
    const height = element.clientHeight || 900;
    setView((old) =>
      old.top === top && old.width === width && old.height === height
        ? old
        : { top, width, height },
    );
  }, [grid]);
  useLayoutEffect(() => {
    const element = grid.current;
    if (!active || !element) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, [active, grid, measure]);

  const columns = Math.max(1, Math.floor((view.width + 1) / (size + 1)));
  const rowHeight = size + 36;
  const layout = useMemo(() => {
    let height = 0;
    const sections = groups.map(([name, entries]) => {
      const top = height;
      const rows = collapsed.has(name)
        ? 0
        : Math.ceil(entries.length / columns);
      height += header + rows * rowHeight + groupGap;
      return { name, entries, top, rows, bottom: height };
    });
    return { sections, height };
  }, [groups, collapsed, columns, rowHeight]);

  const sections = useMemo(() => {
    const start = view.top - overscan * rowHeight;
    const end = view.top + view.height + overscan * rowHeight;
    return layout.sections
      .filter((section) => section.bottom > start && section.top < end)
      .map((section) => {
        const body = section.top + header;
        const first = Math.min(
          section.rows,
          Math.max(0, Math.floor((start - body) / rowHeight)),
        );
        const last = Math.min(
          section.rows,
          Math.max(0, Math.ceil((end - body) / rowHeight)),
        );
        const entries = section.entries.slice(first * columns, last * columns);
        const visibleStart =
          Math.max(0, Math.floor((view.top - body) / rowHeight) - first) *
          columns;
        const visibleEnd =
          Math.max(
            0,
            Math.ceil((view.top + view.height - body) / rowHeight) - first,
          ) * columns;
        return {
          ...section,
          rendered: entries,
          padding: first * rowHeight,
          visibleStart,
          visibleEnd,
        };
      });
  }, [layout, view.top, view.height, rowHeight, columns]);

  const reveal = useCallback(
    (id: string) => {
      for (const section of layout.sections) {
        if (!section.rows) continue;
        const index = section.entries.findIndex((entry) => entry.id === id);
        if (index < 0 || !grid.current) continue;
        const top =
          section.top + header + Math.floor(index / columns) * rowHeight;
        const element = grid.current;
        if (top < element.scrollTop) element.scrollTop = top;
        else if (top + rowHeight > element.scrollTop + view.height)
          element.scrollTop = Math.max(0, top + rowHeight - view.height);
        measure();
        return true;
      }
      return false;
    },
    [layout, columns, rowHeight, grid, view.height, measure],
  );

  const intersectImages = useCallback(
    (rect: SelectionRect) => {
      const ids: string[] = [];
      for (const section of layout.sections) {
        const body = section.top + header;
        const first = Math.max(0, Math.floor((rect.top - body) / rowHeight));
        const last = Math.min(
          section.rows,
          Math.ceil((rect.bottom - body) / rowHeight),
        );
        for (let row = first; row < last; row++) {
          const top = body + row * rowHeight;
          if (top + rowHeight - 1 <= rect.top) continue;
          for (let column = 0; column < columns; column++) {
            const left = gutter + column * (size + 1);
            const entry = section.entries[row * columns + column];
            if (
              entry?.kind === "image" &&
              left < rect.right &&
              left + size > rect.left
            )
              ids.push(entry.id);
          }
        }
      }
      return ids;
    },
    [layout, columns, rowHeight, size],
  );

  return { sections, height: layout.height, columns, reveal, intersectImages };
}
