import {
  createContext,
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Portrait } from "../../types/domain";
import { gridSelection, type SelectionGrid } from "./selectionGeometry";
export interface SelectionController {
  /** True while portraits are selected or Select portraits is switched on. */
  enabled: boolean;
  /** Select portraits was switched on; a press on any card may start a box. */
  explicit: boolean;
  ids: Set<string>;
  setEnabled: (value: boolean) => void;
  setIds: (ids: Set<string>) => void;
  select: (
    id: string,
    modifiers?: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
  ) => void;
  start: (event: ReactPointerEvent<HTMLElement>) => void;
  ignoreClick: () => boolean;
  updateOrder: (ids: string[]) => void;
  registerGrid: (grid: SelectionGrid) => () => void;
  dragIds: (id: string) => string[];
  suppressClick: () => void;
}
export const SelectionContext = createContext<SelectionController | null>(null);
export function rangeSelection(
  order: string[],
  anchor: string | null,
  id: string,
  current: Set<string>,
  append: boolean,
) {
  const a = anchor ? order.indexOf(anchor) : -1,
    b = order.indexOf(id);
  const result = append ? new Set(current) : new Set<string>();
  for (const item of a >= 0 && b >= 0
    ? order.slice(Math.min(a, b), Math.max(a, b) + 1)
    : [id])
    result.add(item);
  return result;
}
export function useSelection(people: Portrait[], order: string[]) {
  // Only the Select portraits tool keeps the mode on by itself. A Ctrl/Shift
  // click or a box from empty canvas is active only while it selects something,
  // so an empty or accidental box never leaves portraits undraggable.
  const [explicit, setExplicit] = useState(false),
    [ids, setIds] = useState(new Set<string>()),
    [rectangle, setRectangle] = useState<{
      left: number;
      top: number;
      width: number;
      height: number;
    } | null>(null);
  const anchor = useRef<string | null>(null),
    orderRef = useRef(order),
    ignore = useRef(0);
  const grids = useRef(new Map<HTMLElement, SelectionGrid>());
  const registerGrid = useCallback((grid: SelectionGrid) => {
    grids.current.set(grid.element, grid);
    return () => {
      grids.current.delete(grid.element);
    };
  }, []);
  orderRef.current = order;
  const drag = useRef<{
    pointer: number;
    x: number;
    y: number;
    gallery: HTMLElement;
    base: Set<string>;
    moved: boolean;
    clientX: number;
    clientY: number;
    original: Set<string>;
  } | null>(null);
  const enabled = explicit || ids.size > 0;
  const setEnabled = useCallback((value: boolean) => {
    setExplicit(value);
    if (!value) setIds((current) => (current.size ? new Set() : current));
  }, []);
  const idsRef = useRef(ids);
  idsRef.current = ids;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const explicitRef = useRef(explicit);
  explicitRef.current = explicit;
  const select = useCallback(
    (
      id: string,
      mods: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean } = {},
    ) => {
      setIds((current) => {
        if (mods.shiftKey)
          return rangeSelection(
            orderRef.current,
            anchor.current,
            id,
            current,
            !!(mods.ctrlKey || mods.metaKey),
          );
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      if (!mods.shiftKey) anchor.current = id;
    },
    [],
  );
  useEffect(() => {
    const valid = new Set(people.map((p) => p.id));
    setIds((current) =>
      [...current].some((id) => !valid.has(id))
        ? new Set([...current].filter((id) => valid.has(id)))
        : current,
    );
  }, [people]);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      const d = drag.current;
      if (!d?.moved) return;
      const clip = d.gallery.getBoundingClientRect(),
        x = clip.left + d.x - d.gallery.scrollLeft,
        y = clip.top + d.y - d.gallery.scrollTop,
        endX = Math.max(
          clip.left,
          Math.min(clip.left + d.gallery.clientWidth, d.clientX),
        ),
        endY = Math.max(
          clip.top,
          Math.min(clip.top + d.gallery.clientHeight, d.clientY),
        ),
        box = {
          left: Math.min(x, endX),
          top: Math.min(y, endY),
          right: Math.max(x, endX),
          bottom: Math.max(y, endY),
        },
        left = Math.max(clip.left, box.left),
        top = Math.max(clip.top, box.top),
        right = Math.min(clip.left + d.gallery.clientWidth, box.right),
        bottom = Math.min(clip.top + d.gallery.clientHeight, box.bottom);
      setRectangle({
        left,
        top,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top),
      });
      const next = new Set(d.base);
      for (const grid of grids.current.values()) {
        if (d.gallery.contains(grid.element))
          for (const id of gridSelection(grid, box)) next.add(id);
      }
      for (const card of d.gallery.querySelectorAll<HTMLElement>(
        "[data-portrait-id]",
      )) {
        if ([...grids.current.keys()].some((grid) => grid.contains(card)))
          continue;
        const r = card.getBoundingClientRect();
        if (
          r.right > box.left &&
          r.left < box.right &&
          r.bottom > box.top &&
          r.top < box.bottom &&
          card.dataset.portraitId
        )
          next.add(card.dataset.portraitId);
      }
      setIds(next);
    };
    const tick = () => {
      const d = drag.current;
      if (!d?.moved) return;
      const r = d.gallery.getBoundingClientRect();
      const speed = (position: number, start: number, length: number) =>
        position < start + 28
          ? -Math.min(18, (start + 28 - position) * 0.6)
          : position > start + length - 28
            ? Math.min(18, (position - start - length + 28) * 0.6)
            : 0;
      d.gallery.scrollLeft += speed(d.clientX, r.left, d.gallery.clientWidth);
      d.gallery.scrollTop += speed(d.clientY, r.top, d.gallery.clientHeight);
      update();
      frame = requestAnimationFrame(tick);
    };
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.pointer) return;
      d.clientX = e.clientX;
      d.clientY = e.clientY;
      const r = d.gallery.getBoundingClientRect();
      if (
        !d.moved &&
        Math.hypot(
          e.clientX - r.left + d.gallery.scrollLeft - d.x,
          e.clientY - r.top + d.gallery.scrollTop - d.y,
        ) < 4
      )
        return;
      e.preventDefault();
      if (!d.moved) {
        d.moved = true;
        frame = requestAnimationFrame(tick);
      }
      update();
    };
    const stop = () => {
      if (drag.current?.moved) {
        ignore.current = Date.now() + 200;
      }
      cancelAnimationFrame(frame);
      drag.current = null;
      setRectangle(null);
    };
    const cancel = () => {
      if (drag.current?.moved) setIds(drag.current.original);
      stop();
    };
    const key = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !document.querySelector("dialog[open],.menu-backdrop")
      ) {
        if (drag.current) cancel();
        else {
          setIds(new Set());
          setExplicit(false);
        }
      }
      if (e.key === " " && drag.current) cancel();
      if (
        enabledRef.current &&
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "a" &&
        e.target instanceof Element &&
        e.target.closest(".catalogue, .tag-world") &&
        !e.target.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        e.preventDefault();
        setIds(new Set(orderRef.current));
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", key, true);
      cancelAnimationFrame(frame);
    };
  }, []);
  const start = (e: ReactPointerEvent<HTMLElement>) => {
    if (
      e.button !== 0 ||
      e.currentTarget.classList.contains("is-space-pan") ||
      e.currentTarget.classList.contains("is-zoom-tool") ||
      !(e.target instanceof Element) ||
      e.target.closest('button,input,select,textarea,[contenteditable="true"]')
    )
      return;
    // A press on a portrait drags it, except with the Select portraits tool
    // on, where an unselected card may start a box over a dense grid.
    const card = e.target.closest<HTMLElement>("[data-portrait-id]");
    if (
      card &&
      (!explicitRef.current ||
        idsRef.current.has(card.dataset.portraitId ?? ""))
    )
      return;
    const r = e.currentTarget.getBoundingClientRect();
    if (
      e.clientX >= r.left + e.currentTarget.clientWidth ||
      e.clientY >= r.top + e.currentTarget.clientHeight
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.dispatchEvent(new Event("organisation:stop-pan"));
    drag.current = {
      pointer: e.pointerId,
      x: e.clientX - r.left + e.currentTarget.scrollLeft,
      y: e.clientY - r.top + e.currentTarget.scrollTop,
      clientX: e.clientX,
      clientY: e.clientY,
      gallery: e.currentTarget,
      base:
        e.shiftKey || e.ctrlKey || e.metaKey
          ? new Set(idsRef.current)
          : new Set(),
      moved: false,
      original: new Set(idsRef.current),
    };
  };
  const controller: SelectionController = {
    enabled,
    explicit,
    ids,
    setEnabled,
    setIds,
    select,
    start,
    ignoreClick: () => Date.now() < ignore.current,
    suppressClick: () => {
      ignore.current = Date.now() + 200;
    },
    registerGrid,
    dragIds: (id) =>
      idsRef.current.has(id)
        ? [
            ...new Set([
              ...orderRef.current.filter((p) => idsRef.current.has(p)),
              ...idsRef.current,
            ]),
          ]
        : [id],
    updateOrder: (ids) => {
      orderRef.current = ids;
    },
  };
  const overlay = rectangle ? (
    <div
      className="roster-selection-box"
      style={rectangle}
      aria-hidden="true"
    />
  ) : null;
  return { controller, overlay };
}
