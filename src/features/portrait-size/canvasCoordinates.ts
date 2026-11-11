export interface CanvasOrigin {
  x: number;
  y: number;
}

export interface ZoomAnchor {
  clientX: number;
  clientY: number;
  contentX: number;
  contentY: number;
}

/** Convert screen-pixel scroll positions into unscaled canvas coordinates. */
export function canvasOffset(
  scroll: { scrollLeft: number; scrollTop: number },
  origin: CanvasOrigin,
  scale: number,
) {
  return {
    left: (scroll.scrollLeft - origin.x) / scale,
    top: (scroll.scrollTop - origin.y) / scale,
  };
}

/** Keep the same canvas point beneath the pointer after applying a new scale. */
export function anchoredScroll(
  anchor: ZoomAnchor,
  viewport: { left: number; top: number },
  origin: CanvasOrigin,
  scale: number,
) {
  return {
    left: origin.x + anchor.contentX * scale - (anchor.clientX - viewport.left),
    top: origin.y + anchor.contentY * scale - (anchor.clientY - viewport.top),
  };
}
