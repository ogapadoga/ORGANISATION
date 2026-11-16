import { useRef, type PointerEvent } from "react";
import type { PortraitCanvasController } from "../portrait-size/usePortraitCanvas";
import { sectionStyle } from "../customise/appearance";
import { clippedView, mapPoint } from "./geometry";
import "./navigator.css";

export interface NavigatorOptions {
  visible: boolean;
  width: number;
  sections: {
    id: string;
    name: string;
    color: string;
    left: number;
    width: number;
  }[];
  onClose: () => void;
  onWidth: (width: number) => void;
  onFlush: () => void;
}
export function CanvasNavigator({
  controller,
  origin,
  worldWidth,
  options,
}: {
  controller: PortraitCanvasController;
  origin: { x: number; y: number };
  worldWidth: number;
  options: NavigatorOptions;
}) {
  const pointer = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const { galleryRef, viewport, scale, planeHeight: worldHeight } = controller;
  const gallery = galleryRef.current;
  const view = clippedView(
    worldWidth,
    worldHeight,
    ((gallery?.scrollLeft ?? 0) - origin.x) / scale,
    ((gallery?.scrollTop ?? 0) - origin.y) / scale,
    viewport.width / scale,
    viewport.height / scale,
  );
  const jump = (event: PointerEvent<SVGSVGElement>) => {
    const element = galleryRef.current;
    if (!element) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const point = mapPoint(
      event.clientX - rect.left,
      event.clientY - rect.top,
      rect.width,
      rect.height,
      worldWidth,
      worldHeight,
    );
    element.scrollLeft =
      origin.x +
      (point.x - (pointer.current?.dx ?? element.clientWidth / (2 * scale))) *
        scale;
    element.scrollTop =
      origin.y +
      (point.y - (pointer.current?.dy ?? element.clientHeight / (2 * scale))) *
        scale;
    controller.onScroll();
  };
  return (
    <aside
      className="canvas-navigator"
      aria-label="Canvas Navigator"
      style={{
        width: Math.min(options.width, viewport.width * 0.4),
        maxHeight: viewport.height * 0.5,
        boxSizing: "border-box",
      }}
    >
      <header>
        <strong>Navigator</strong>
        <span>{Math.round(scale * 100)}%</span>
        <button
          type="button"
          aria-label="Hide Navigator"
          onClick={options.onClose}
        >
          ×
        </button>
      </header>
      <svg
        style={{ height: Math.min(140, viewport.height * 0.22) }}
        className="navigator-map"
        role="group"
        aria-label="Navigate portrait canvas"
        tabIndex={0}
        viewBox={`0 0 ${Math.max(1, worldWidth)} ${Math.max(1, worldHeight)}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          controller.stopMotion();
          const rect = event.currentTarget.getBoundingClientRect();
          const point = mapPoint(
            event.clientX - rect.left,
            event.clientY - rect.top,
            rect.width,
            rect.height,
            worldWidth,
            worldHeight,
          );
          const inside =
            point.x >= view.x &&
            point.x <= view.x + view.width &&
            point.y >= view.y &&
            point.y <= view.y + view.height;
          pointer.current = {
            id: event.pointerId,
            dx: inside
              ? point.x -
                ((galleryRef.current?.scrollLeft ?? 0) - origin.x) / scale
              : viewport.width / (2 * scale),
            dy: inside
              ? point.y -
                ((galleryRef.current?.scrollTop ?? 0) - origin.y) / scale
              : viewport.height / (2 * scale),
          };
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          jump(event);
        }}
        onPointerMove={(event) => {
          if (pointer.current?.id === event.pointerId) jump(event);
        }}
        onPointerUp={(event) => {
          pointer.current = null;
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={() => {
          pointer.current = null;
        }}
        onLostPointerCapture={() => {
          pointer.current = null;
        }}
        onKeyDown={(event) => {
          const el = galleryRef.current;
          if (!el) return;
          if (event.key === "Home") {
            event.preventDefault();
            event.stopPropagation();
            controller.resetView();
            return;
          }
          if (
            !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
              event.key,
            )
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          controller.stopMotion();
          el.scrollLeft +=
            event.key === "ArrowRight"
              ? el.clientWidth / 4
              : event.key === "ArrowLeft"
                ? -el.clientWidth / 4
                : 0;
          el.scrollTop +=
            event.key === "ArrowDown"
              ? el.clientHeight / 4
              : event.key === "ArrowUp"
                ? -el.clientHeight / 4
                : 0;
          controller.onScroll();
        }}
      >
        {options.sections.map((section) => (
          <rect
            key={section.id}
            x={section.left}
            y={0}
            width={section.width}
            height={worldHeight}
            fill={String(sectionStyle(section.color, true).background)}
            stroke="currentColor"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <rect
          data-navigator-viewport="true"
          x={view.x}
          y={view.y}
          width={view.width}
          height={view.height}
          className="navigator-viewport"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="navigator-legend">
        {options.sections.map((section) => (
          <span key={section.id} title={section.name}>
            <i style={{ background: section.color }} />
            {section.name}
          </span>
        ))}
      </div>
      <label className="navigator-size">
        Size
        <input
          type="range"
          aria-label="Navigator size"
          min={180}
          max={360}
          step={10}
          value={options.width}
          onChange={(event) => options.onWidth(Number(event.target.value))}
          onPointerUp={options.onFlush}
          onKeyUp={options.onFlush}
          onBlur={options.onFlush}
        />
      </label>
      <small>Click or drag to navigate · arrows to pan · Home to fit</small>
    </aside>
  );
}
