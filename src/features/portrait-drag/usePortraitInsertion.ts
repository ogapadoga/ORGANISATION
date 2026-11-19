import { useContext, useRef, useState, type DragEvent } from "react";
import type { Portrait } from "../../types/domain";
import { SelectionContext } from "../workspace/useSelection";
import { PortraitDragContext, PORTRAIT_DRAG_TYPE } from "./PortraitDragContext";
import {
  insertionAt,
  insertionShift,
  isUnchangedSlot,
  type Insertion,
} from "./insertion";

export function usePortraitInsertion({
  people,
  enabled,
  columns,
  width,
  rowHeight,
  cardHeight = rowHeight - 12,
  gap,
  sectionId,
  allowAppend = true,
  onMove,
  onMoveMany,
}: {
  people: Portrait[];
  enabled: boolean;
  columns: number;
  width: number;
  rowHeight: number;
  cardHeight?: number;
  gap: number;
  sectionId?: string;
  allowAppend?: boolean;
  onMove?: (id: string, sectionId: string, before: string | null) => void;
  onMoveMany?: (
    ids: string[],
    sectionId: string,
    before: string | null,
  ) => void;
}) {
  const drag = useContext(PortraitDragContext);
  const selection = useContext(SelectionContext);
  const ref = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<{
    session: number;
    slot: Insertion;
  } | null>(null);
  const active = enabled && (!selection?.enabled || !!drag?.source);
  const preview =
    active && drag?.source && pending?.session === drag.source.session
      ? pending.slot
      : null;
  const accepts = (event: DragEvent<HTMLDivElement>) =>
    active &&
    !!drag?.source &&
    event.dataTransfer.types.includes(PORTRAIT_DRAG_TYPE);
  const target = (event: DragEvent<HTMLDivElement>) => {
    const element = ref.current;
    if (!element || !drag?.source) return null;
    const rect = element.getBoundingClientRect();
    const scale = rect.width / element.offsetWidth;
    if (!Number.isFinite(scale) || scale <= 0) return null;
    const slot = insertionAt(
      (event.clientX - rect.left) / scale,
      (event.clientY - rect.top) / scale,
      people.length,
      columns,
      width,
      rowHeight,
      gap,
    );
    if (
      !slot ||
      (!allowAppend && slot.index === people.length) ||
      (drag.source.ids.length === 1 &&
        isUnchangedSlot(
          people.findIndex((p) => p.id === drag.source?.id),
          slot.index,
        ))
    )
      return null;
    return slot;
  };
  const clear = () => setPending(null);
  return {
    ref,
    preview,
    animated: active,
    shift: (index: number) => insertionShift(index, preview, columns, gap),
    markerStyle: preview
      ? {
          left: Math.max(0, preview.column * (width + gap) - gap / 2),
          top: preview.row * rowHeight + 2,
          height: Math.max(12, cardHeight),
        }
      : undefined,
    onDragOverCapture: (event: DragEvent<HTMLDivElement>) => {
      const source = drag?.source;
      if (!source || !accepts(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
      const slot = target(event);
      if (!slot) clear();
      else
        setPending((previous) =>
          previous?.session === source.session &&
          previous.slot.index === slot.index &&
          previous.slot.row === slot.row
            ? previous
            : { session: source.session, slot },
        );
    },
    onDragLeaveCapture: (event: DragEvent<HTMLDivElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      if (
        event.clientX <= rect.left ||
        event.clientX >= rect.right ||
        event.clientY <= rect.top ||
        event.clientY >= rect.bottom
      )
        clear();
    },
    onDropCapture: (event: DragEvent<HTMLDivElement>) => {
      const source = drag?.source;
      if (!source || !accepts(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const slot = target(event),
        id = event.dataTransfer.getData(PORTRAIT_DRAG_TYPE);
      clear();
      drag?.end();
      if (slot && id === source.id) {
        const before = people[slot.index];
        if (source.ids.length > 1)
          onMoveMany?.(
            source.ids,
            sectionId ?? before?.sectionId ?? source.sectionId,
            before?.id ?? null,
          );
        else
          onMove?.(
            id,
            sectionId ?? before?.sectionId ?? source.sectionId,
            before?.id ?? null,
          );
      }
    },
  };
}
