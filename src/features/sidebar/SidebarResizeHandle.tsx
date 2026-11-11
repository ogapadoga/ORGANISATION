import { useRef } from "react";
import "./sidebar.css";
export function sidebarWidth(value: unknown, viewportWidth: number) {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 180 &&
    value <= 420
    ? value
    : viewportWidth <= 1400
      ? 208
      : 236;
}
export function SidebarResizeHandle({
  width,
  onWidth,
  onFlush,
  onBegin,
}: {
  width: number;
  onWidth: (width: number) => void;
  onFlush: () => void;
  onBegin: () => void;
}) {
  const drag = useRef<{ id: number; x: number; width: number } | null>(null);
  const clamp = (value: number) =>
    Math.round(Math.max(180, Math.min(420, value)));
  const cancel = () => {
    if (drag.current) {
      onWidth(drag.current.width);
      drag.current = null;
      onFlush();
    }
  };
  return (
    <div
      className="sidebar-resize-handle"
      role="separator"
      aria-label="Resize sidebar"
      aria-orientation="vertical"
      aria-valuemin={180}
      aria-valuemax={420}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize sidebar · Double-click to reset"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        onBegin();
        drag.current = { id: event.pointerId, x: event.clientX, width };
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (drag.current?.id === event.pointerId)
          onWidth(clamp(drag.current.width + event.clientX - drag.current.x));
      }}
      onPointerUp={(event) => {
        if (drag.current?.id !== event.pointerId) return;
        drag.current = null;
        onFlush();
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onDoubleClick={() => {
        onWidth(window.innerWidth <= 1400 ? 208 : 236);
        onFlush();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancel();
          return;
        }
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
          return;
        event.preventDefault();
        event.stopPropagation();
        onBegin();
        onWidth(
          event.key === "Home"
            ? 180
            : event.key === "End"
              ? 420
              : clamp(
                  width +
                    (event.key === "ArrowRight" ? 1 : -1) *
                      (event.shiftKey ? 24 : 8),
                ),
        );
        onFlush();
      }}
    />
  );
}
