/** Native scrollbar gutters must keep their own drag, even with a canvas tool on. */
export function isCanvasScrollbar(
  gallery: HTMLElement,
  point: { clientX: number; clientY: number },
) {
  const rect = gallery.getBoundingClientRect();
  const x = point.clientX - rect.left;
  const y = point.clientY - rect.top;
  return (
    x >= 0 &&
    y >= 0 &&
    x < rect.width &&
    y < rect.height &&
    (x >= gallery.clientLeft + gallery.clientWidth ||
      y >= gallery.clientTop + gallery.clientHeight)
  );
}
