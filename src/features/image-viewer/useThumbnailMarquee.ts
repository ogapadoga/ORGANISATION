import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { SelectionRect } from "../workspace/selectionGeometry";

interface Gesture {
  element: HTMLElement;
  pointer: number;
  originX: number;
  originY: number;
  clientX: number;
  clientY: number;
  base: Set<string>;
  started: boolean;
}

const imageTile = "[data-viewer-image-id]";

function measure(
  gesture: Gesture,
  intersectImages: (rect: SelectionRect) => string[],
) {
  const { element } = gesture;
  const bounds = element.getBoundingClientRect();
  const right = bounds.left + element.clientWidth;
  const bottom = bounds.top + element.clientHeight;
  const startX = bounds.left + gesture.originX - element.scrollLeft;
  const startY = bounds.top + gesture.originY - element.scrollTop;
  const endX = Math.max(bounds.left, Math.min(right, gesture.clientX));
  const endY = Math.max(bounds.top, Math.min(bottom, gesture.clientY));
  const box: SelectionRect = {
    left: Math.min(startX, endX),
    top: Math.min(startY, endY),
    right: Math.max(startX, endX),
    bottom: Math.max(startY, endY),
  };
  const ids = new Set(gesture.base);
  for (const id of intersectImages({
    left: box.left - bounds.left + element.scrollLeft,
    right: box.right - bounds.left + element.scrollLeft,
    top: box.top - bounds.top + element.scrollTop,
    bottom: box.bottom - bounds.top + element.scrollTop,
  }))
    ids.add(id);
  const left = Math.max(box.left, bounds.left);
  const top = Math.max(box.top, bounds.top);
  return {
    ids,
    rectangle: {
      left,
      top,
      width: Math.max(0, Math.min(box.right, right) - left),
      height: Math.max(0, Math.min(box.bottom, bottom) - top),
    },
  };
}

export function useThumbnailMarquee(
  enabled: boolean,
  intersectImages: (rect: SelectionRect) => string[],
  selection: Set<string>,
  commit: (ids: Set<string>) => void,
) {
  const gesture = useRef<Gesture | null>(null);
  const [preview, setPreview] = useState<ReturnType<typeof measure> | null>(
    null,
  );

  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const stop = () => {
      if (gesture.current?.started) setPreview(null);
      gesture.current = null;
      cancelAnimationFrame(frame);
    };
    const update = () => {
      if (gesture.current?.started)
        setPreview(measure(gesture.current, intersectImages));
    };
    const autoScroll = () => {
      const current = gesture.current;
      if (!current?.started) return;
      const { element, clientY } = current;
      const top = element.getBoundingClientRect().top;
      const edge = 28;
      const bottom = top + element.clientHeight;
      if (clientY < top + edge) {
        element.scrollTop -= Math.min(18, (top + edge - clientY) * 0.6);
      } else if (clientY > bottom - edge) {
        element.scrollTop += Math.min(18, (clientY - bottom + edge) * 0.6);
      }
      frame = requestAnimationFrame(autoScroll);
    };
    const move = (event: PointerEvent) => {
      const current = gesture.current;
      if (!current || current.pointer !== event.pointerId) return;
      if (
        !current.started &&
        Math.hypot(
          event.clientX - current.clientX,
          event.clientY - current.clientY,
        ) < 4
      )
        return;
      current.clientX = event.clientX;
      current.clientY = event.clientY;
      if (!current.started) {
        current.element.setPointerCapture(event.pointerId);
        current.started = true;
        frame = requestAnimationFrame(autoScroll);
      }
      update();
    };
    const finish = (event: PointerEvent) => {
      const current = gesture.current;
      if (!current || current.pointer !== event.pointerId) return;
      if (current.started) {
        current.clientX = event.clientX;
        current.clientY = event.clientY;
        commit(measure(current, intersectImages).ids);
      }
      stop();
    };
    const cancelPointer = (event: PointerEvent) => {
      if (gesture.current?.pointer === event.pointerId) stop();
    };
    const cancelKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !gesture.current) return;
      event.preventDefault();
      event.stopPropagation();
      stop();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancelPointer);
    window.addEventListener("lostpointercapture", cancelPointer);
    window.addEventListener("scroll", update, true);
    window.addEventListener("blur", stop);
    window.addEventListener("keydown", cancelKey, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancelPointer);
      window.removeEventListener("lostpointercapture", cancelPointer);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("blur", stop);
      window.removeEventListener("keydown", cancelKey, true);
      stop();
    };
  }, [enabled, intersectImages, commit]);

  const start = (event: ReactPointerEvent<HTMLElement>) => {
    if (
      !enabled ||
      event.button !== 0 ||
      event.pointerType === "touch" ||
      gesture.current
    )
      return;
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest("button");
    if (button && !button.matches(imageTile)) return;
    const element = event.currentTarget;
    const bounds = element.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    if (x >= element.clientWidth || y >= element.clientHeight) return;
    gesture.current = {
      element,
      pointer: event.pointerId,
      originX: x + element.scrollLeft,
      originY: y + element.scrollTop,
      clientX: event.clientX,
      clientY: event.clientY,
      base: event.ctrlKey ? selection : new Set(),
      started: false,
    };
  };
  return { start, preview };
}
