import { MIN_PORTRAIT_SIZE, MAX_PORTRAIT_SIZE } from "./wheelSize";
import { isCanvasScrollbar } from "./canvasScrollbar";

/** Absolute displacement makes reversing a drag return to the starting zoom. */
export function scrubbedPortraitSize(size: number, deltaX: number) {
  return Math.max(
    MIN_PORTRAIT_SIZE,
    Math.min(MAX_PORTRAIT_SIZE, Math.round(size * Math.exp(deltaX / 240))),
  );
}

interface Callbacks {
  begin: (event: PointerEvent) => void;
  change: (size: number) => void;
  end: () => void;
}

/** Left-button drag zoom; Space temporarily takes precedence for hand panning. */
export function startScrubbyZoom(
  gallery: HTMLElement,
  currentSize: () => number,
  callbacks: Callbacks,
) {
  let drag: {
    pointer: number;
    x: number;
    size: number;
    delta: number;
    moved: boolean;
  } | null = null;
  let frame: number | null = null;
  const apply = () => {
    frame = null;
    if (!drag || !drag.moved) return;
    const next = scrubbedPortraitSize(drag.size, drag.delta);
    if (next !== currentSize()) callbacks.change(next);
  };
  const finish = () => {
    if (!drag) return;
    if (frame !== null) {
      cancelAnimationFrame(frame);
      apply();
    }
    const pointer = drag.pointer;
    drag = null;
    gallery.classList.remove("is-scrub-dragging");
    if (gallery.hasPointerCapture?.(pointer))
      gallery.releasePointerCapture(pointer);
    callbacks.end();
  };
  const blocked = (target: EventTarget | null) =>
    !!document.querySelector("dialog[open], .menu-backdrop") ||
    (target instanceof Element &&
      !!target.closest(
        'input, textarea, select, [contenteditable="true"], [role="dialog"], .photos-per-row-control',
      ));
  const down = (event: PointerEvent) => {
    if (
      drag ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      isCanvasScrollbar(gallery, event) ||
      gallery.classList.contains("is-space-pan") ||
      blocked(event.target)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    drag = {
      pointer: event.pointerId,
      x: event.clientX,
      size: currentSize(),
      delta: 0,
      moved: false,
    };
    callbacks.begin(event);
    gallery.classList.add("is-scrub-dragging");
    gallery.setPointerCapture?.(event.pointerId);
  };
  const move = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointer) return;
    if (gallery.classList.contains("is-space-pan") || blocked(event.target)) {
      finish();
      return;
    }
    event.preventDefault();
    drag.delta = event.clientX - drag.x;
    drag.moved ||= Math.abs(drag.delta) >= 3;
    if (frame === null) frame = requestAnimationFrame(apply);
  };
  const up = (event: PointerEvent) => {
    if (drag?.pointer === event.pointerId) finish();
  };
  const key = (event: KeyboardEvent) => {
    if (event.key === " " || event.key === "Escape") finish();
  };
  const click = (event: MouseEvent) => {
    if (
      gallery.classList.contains("is-space-pan") ||
      isCanvasScrollbar(gallery, event) ||
      blocked(event.target)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
  };
  const nativeDrag = (event: DragEvent) => {
    if (!blocked(event.target)) event.preventDefault();
  };
  gallery.addEventListener("pointerdown", down, true);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  gallery.addEventListener("lostpointercapture", up);
  window.addEventListener("blur", finish);
  document.addEventListener("keydown", key, true);
  gallery.addEventListener("click", click, true);
  gallery.addEventListener("dblclick", click, true);
  gallery.addEventListener("dragstart", nativeDrag, true);
  return () => {
    finish();
    gallery.removeEventListener("pointerdown", down, true);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    gallery.removeEventListener("lostpointercapture", up);
    window.removeEventListener("blur", finish);
    document.removeEventListener("keydown", key, true);
    gallery.removeEventListener("click", click, true);
    gallery.removeEventListener("dblclick", click, true);
    gallery.removeEventListener("dragstart", nativeDrag, true);
  };
}
