import type { Board } from "../../services/boards";
export type BoardSort = "manual" | "updated" | "title";
export function titleLines(title: string) {
  const words = title.trim().split(/\s+/);
  if (words.length < 3) return title;
  let split = 1;
  if (words.length === 3) {
    if (words[0].length + words[1].length <= 8) split = 2;
  } else {
    let difference = Infinity;
    for (let i = 1; i < words.length; i++) {
      const delta = Math.abs(
        words.slice(0, i).join(" ").length - words.slice(i).join(" ").length,
      );
      if (delta < difference) {
        split = i;
        difference = delta;
      }
    }
  }
  return `${words.slice(0, split).join(" ")}\n${words.slice(split).join(" ")}`;
}
export function visibleBoards(items: Board[], query: string, sort: BoardSort) {
  const q = query.trim().toLocaleLowerCase();
  return items
    .filter((p) =>
      `${p.displayName}\n${p.displayTitle}\n${p.notes}`
        .toLocaleLowerCase()
        .includes(q),
    )
    .sort(
      (a, b) =>
        (sort === "updated"
          ? b.updatedAt.localeCompare(a.updatedAt)
          : sort === "title"
            ? a.displayTitle.localeCompare(b.displayTitle)
            : a.sortOrder - b.sortOrder) || a.id.localeCompare(b.id),
    );
}
export function boardLayout(
  width: number,
  count: number,
  scroll: number,
  height: number,
) {
  const columns = width >= 1100 ? 3 : width >= 650 ? 2 : 1;
  const cardWidth = (width - (columns - 1) * 16) / columns;
  const cardHeight = Math.max(150, cardWidth / 2.9);
  const rowHeight = cardHeight + 16;
  const rows = Math.ceil(count / columns);
  return {
    columns,
    cardHeight,
    rowHeight,
    totalHeight: Math.max(0, rows * rowHeight - 16),
    start: Math.max(0, Math.floor(scroll / rowHeight) - 1),
    end: Math.min(rows, Math.ceil((scroll + height) / rowHeight) + 2),
  };
}
