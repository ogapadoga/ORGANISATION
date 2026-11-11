import { useContext, useLayoutEffect, type RefObject } from "react";
import { SelectionContext } from "./useSelection";
import type { SelectionGrid } from "./selectionGeometry";
import type { Portrait } from "../../types/domain";

export function useSelectionGrid(
  ref: RefObject<HTMLDivElement | null>,
  people: Portrait[],
  metrics: Omit<SelectionGrid, "element" | "ids">,
  hidden = false,
) {
  const register = useContext(SelectionContext)?.registerGrid;
  const { columns, width, rowHeight, gap, cardHeight } = metrics;
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || hidden || !register) return;
    return register({
      element,
      ids: people.map((p) => p.id),
      columns,
      width,
      rowHeight,
      gap,
      cardHeight,
    });
  }, [
    ref,
    people,
    hidden,
    register,
    columns,
    width,
    rowHeight,
    gap,
    cardHeight,
  ]);
}
