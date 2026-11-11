import {
  momentumStep,
  PAN_STOP_SPEED,
  releaseVelocity,
  type PanSample,
} from "./panMomentum";
import {
  DEFAULT_MOMENTUM,
  type MomentumPreferences,
} from "./momentumPreferences";
import { isCanvasScrollbar } from "./canvasScrollbar";
type PanTarget = {
  element: Pick<
    HTMLElement,
    | "scrollLeft"
    | "scrollTop"
    | "scrollWidth"
    | "scrollHeight"
    | "clientWidth"
    | "clientHeight"
  >;
  left: number;
  top: number;
};

/** Space temporarily turns the portrait field into a hand-drag surface. */
export function startSpacePan(
  gallery: HTMLElement,
  preferences: () => MomentumPreferences = () => DEFAULT_MOMENTUM,
) {
  let pointerInside = false;
  let holding = false;
  let drag: {
    pointer: number;
    x: number;
    y: number;
    targets: PanTarget[];
    samples: PanSample[];
  } | null = null;
  let suppressClick = false;
  let clickTimer: ReturnType<typeof setTimeout> | null = null;
  let momentumFrame: number | null = null;
  const stopMomentum = () => {
    if (momentumFrame !== null) cancelAnimationFrame(momentumFrame);
    momentumFrame = null;
    gallery.classList.remove("is-pan-coasting");
  };
  const throwCanvas = (finished: NonNullable<typeof drag>) => {
    const options = preferences();
    let velocity = releaseVelocity(
      finished.samples,
      performance.now(),
      options,
    );
    if (Math.hypot(velocity.x, velocity.y) < 0.08) return;
    // Native scroll offsets can round to device pixels. Retain fractional
    // movement across frames instead of mistaking a rounded no-op for an edge.
    const targets = finished.targets.map(({ element }) => ({
      element,
      left: element.scrollLeft,
      top: element.scrollTop,
    }));
    let lastTime = performance.now();
    const scale = gallery.dataset.zoomScale;
    gallery.classList.add("is-pan-coasting");
    const frame = (time: number) => {
      momentumFrame = null;
      if (
        gallery.dataset.zoomScale !== scale ||
        document.querySelector("dialog[open], .menu-backdrop")
      ) {
        stopMomentum();
        return;
      }
      const elapsed = Math.min(64, Math.max(0, time - lastTime));
      if (elapsed === 0) {
        momentumFrame = requestAnimationFrame(frame);
        return;
      }
      lastTime = time;
      const step = momentumStep(velocity, elapsed, options);
      let canMoveX = false,
        canMoveY = false;
      for (const target of targets) {
        const maxLeft = Math.max(
            0,
            target.element.scrollWidth - target.element.clientWidth,
          ),
          maxTop = Math.max(
            0,
            target.element.scrollHeight - target.element.clientHeight,
          );
        target.left = Math.max(
          0,
          Math.min(maxLeft, target.left + step.distance.x),
        );
        target.top = Math.max(
          0,
          Math.min(maxTop, target.top + step.distance.y),
        );
        target.element.scrollLeft = target.left;
        target.element.scrollTop = target.top;
        canMoveX ||=
          velocity.x > 0
            ? target.left < maxLeft
            : velocity.x < 0 && target.left > 0;
        canMoveY ||=
          velocity.y > 0
            ? target.top < maxTop
            : velocity.y < 0 && target.top > 0;
      }
      velocity = {
        x: canMoveX ? step.velocity.x : 0,
        y: canMoveY ? step.velocity.y : 0,
      };
      if (Math.hypot(velocity.x, velocity.y) <= PAN_STOP_SPEED) stopMomentum();
      else momentumFrame = requestAnimationFrame(frame);
    };
    momentumFrame = requestAnimationFrame(frame);
  };

  const stopDrag = (momentum = false) => {
    if (!drag) return;
    const finished = drag;
    drag = null;
    if (gallery.hasPointerCapture?.(finished.pointer))
      gallery.releasePointerCapture(finished.pointer);
    gallery.classList.remove("is-space-dragging");
    suppressClick = true;
    if (clickTimer !== null) clearTimeout(clickTimer);
    clickTimer = window.setTimeout(() => {
      suppressClick = false;
      clickTimer = null;
    }, 0);
    if (momentum) throwCanvas(finished);
  };
  const release = (momentum = false) => {
    stopDrag(momentum);
    holding = false;
    gallery.classList.remove("is-space-pan");
  };
  const cancelMotion = () => {
    stopMomentum();
    stopDrag();
  };
  const blur = () => {
    stopMomentum();
    release();
  };
  const interrupt = (event: Event) => {
    stopMomentum();
    if (!(event.target instanceof Node) || !gallery.contains(event.target))
      stopDrag();
  };
  const onEnter = () => {
    pointerInside = true;
  };
  const onLeave = () => {
    pointerInside = false;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.repeat) stopMomentum();
    if (event.key === "Escape") {
      release();
      return;
    }
    if (
      event.key !== " " ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      !(pointerInside || gallery.matches(":hover"))
    )
      return;
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest(
        'input, textarea, select, [contenteditable="true"], [role="dialog"]',
      )
    )
      return;
    if (document.querySelector("dialog[open], .menu-backdrop")) return;
    event.preventDefault();
    event.stopPropagation();
    holding = true;
    gallery.classList.add("is-space-pan");
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key === " " && holding) {
      event.preventDefault();
      event.stopPropagation();
      release(true);
    }
  };
  const onPointerDown = (event: PointerEvent) => {
    if (!holding || event.button !== 0 || isCanvasScrollbar(gallery, event))
      return;
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest(
        'input, textarea, select, [contenteditable="true"], .photos-per-row-control',
      )
    )
      return;
    const elements = [gallery];
    event.preventDefault();
    event.stopPropagation();
    stopDrag();
    drag = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      samples: [
        { x: event.clientX, y: event.clientY, time: performance.now() },
      ],
      targets: elements.map((element) => ({
        element,
        left: element.scrollLeft,
        top: element.scrollTop,
      })),
    };
    gallery.classList.add("is-space-dragging");
    gallery.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    event.preventDefault();
    const now = performance.now();
    drag.samples.push({ x: event.clientX, y: event.clientY, time: now });
    while (drag.samples.length > 2 && drag.samples[1].time < now - 80)
      drag.samples.shift();
    for (const target of drag.targets) {
      target.element.scrollLeft = target.left + drag.x - event.clientX;
      target.element.scrollTop = target.top + drag.y - event.clientY;
    }
  };
  const onPointerUp = (event: PointerEvent) => {
    if (drag?.pointer === event.pointerId) stopDrag(true);
  };
  const onPointerCancel = (event: PointerEvent) => {
    if (drag?.pointer === event.pointerId) stopDrag();
  };
  const onClick = (event: MouseEvent) => {
    if (
      event.target instanceof Element &&
      event.target.closest(".photos-per-row-control")
    )
      return;
    if (!holding && !suppressClick) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClick = false;
  };
  const onDragStart = (event: DragEvent) => {
    if (holding) event.preventDefault();
  };

  gallery.addEventListener("pointerenter", onEnter);
  gallery.addEventListener("pointerleave", onLeave);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", onKeyUp, true);
  gallery.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("pointerdown", interrupt, true);
  document.addEventListener("wheel", cancelMotion, true);
  gallery.addEventListener("organisation:stop-pan", cancelMotion);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerCancel);
  gallery.addEventListener("lostpointercapture", onPointerCancel);
  window.addEventListener("blur", blur);
  gallery.addEventListener("click", onClick, true);
  gallery.addEventListener("dragstart", onDragStart, true);
  return () => {
    stopMomentum();
    release();
    if (clickTimer !== null) clearTimeout(clickTimer);
    gallery.removeEventListener("pointerenter", onEnter);
    gallery.removeEventListener("pointerleave", onLeave);
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("keyup", onKeyUp, true);
    gallery.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("pointerdown", interrupt, true);
    document.removeEventListener("wheel", cancelMotion, true);
    gallery.removeEventListener("organisation:stop-pan", cancelMotion);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerCancel);
    gallery.removeEventListener("lostpointercapture", onPointerCancel);
    window.removeEventListener("blur", blur);
    gallery.removeEventListener("click", onClick, true);
    gallery.removeEventListener("dragstart", onDragStart, true);
  };
}
