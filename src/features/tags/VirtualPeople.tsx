import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePortraitInsertion } from "../portrait-drag/usePortraitInsertion";
import { SelectionContext } from "../workspace/useSelection";
import { useSelectionGrid } from "../workspace/useSelectionGrid";
import { PortraitCard, type CardProps } from "../../components/PortraitCard";
import type { Portrait } from "../../types/domain";
export function VirtualPeople({
  people,
  size = 140,
  gap = 20,
  ratio = 31 / 40,
  padding = 0,
  extraHeight = 100,
  columns = 0,
  selectedId,
  cardProps,
  caption,
}: {
  people: Portrait[];
  size?: number;
  gap?: number;
  ratio?: number;
  padding?: number;
  extraHeight?: number;
  columns?: number;
  selectedId: string | null;
  cardProps: Omit<CardProps, "portrait" | "selected">;
  caption?: (p: Portrait) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const selection = useContext(SelectionContext);
  useEffect(() => {
    selection?.updateOrder(people.map((p) => p.id));
  });
  const [view, setView] = useState({ width: 800, height: 600, top: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () =>
      setView((v) => ({
        ...v,
        width: el.clientWidth,
        height: el.clientHeight,
      }));
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);
  const count = Math.max(
    1,
    Math.min(columns || 999, Math.floor((view.width + gap) / (size + gap))),
  );
  const width = Math.max(1, (view.width - (count - 1) * gap) / count);
  const rowHeight = Math.ceil(
    (width - padding * 2) / ratio + padding * 2 + extraHeight + gap,
  );
  const insertion = usePortraitInsertion({
    people,
    enabled: !!cardProps.reorderEnabled,
    columns: count,
    width,
    rowHeight,
    gap,
    allowAppend: false,
    onMove: cardProps.onMove,
    onMoveMany: cardProps.onMoveMany,
  });
  useSelectionGrid(insertion.ref, people, {
    columns: count,
    width,
    rowHeight,
    gap,
    cardHeight: rowHeight - gap,
  });
  const rows = Math.ceil(people.length / count);
  const start = Math.max(
    0,
    Math.min(rows - 1, Math.floor(view.top / rowHeight) - 2),
  );
  const end = Math.min(
    rows,
    Math.ceil((view.top + view.height) / rowHeight) + 2,
  );
  return (
    <div
      className="tag-people-scroll"
      ref={ref}
      onPointerDownCapture={selection?.start}
      tabIndex={0}
      aria-label="Scroll collection people"
      onScroll={(e) => {
        const top = e.currentTarget.scrollTop;
        setView((v) => ({ ...v, top }));
      }}
    >
      <div
        className="tag-people-grid"
        ref={insertion.ref}
        onDragOverCapture={insertion.onDragOverCapture}
        onDragLeaveCapture={insertion.onDragLeaveCapture}
        onDropCapture={insertion.onDropCapture}
        role="listbox"
        aria-multiselectable="true"
        aria-label="People in this collection"
        style={{ height: rows * rowHeight }}
      >
        {insertion.preview && (
          <div
            className="portrait-insertion-marker"
            style={insertion.markerStyle}
            aria-hidden="true"
          />
        )}
        {Array.from(
          { length: Math.max(0, end - start) },
          (_, i) => start + i,
        ).map((row) => (
          <div
            className="tag-people-row"
            key={row}
            style={{
              top: row * rowHeight,
              gridTemplateColumns: `repeat(${count}, minmax(0,1fr))`,
              gap,
            }}
          >
            {people.slice(row * count, (row + 1) * count).map((p, index) => (
              <PortraitCard
                key={p.id}
                portrait={p}
                selected={p.id === selectedId}
                {...cardProps}
                photoRatio={ratio}
                insertionAnimated={insertion.animated}
                insertionShift={insertion.shift(row * count + index)}
                caption={caption?.(p)}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
