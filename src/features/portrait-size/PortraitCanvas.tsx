import { useContext, type CSSProperties, type ReactNode } from "react";
import { SelectionContext } from "../workspace/useSelection";
import {
  galleryMetrics,
  PORTRAIT_ZOOM_BASE,
  type GalleryDisplay,
} from "../../state/gridLayout";
import type { PortraitCanvasController } from "./usePortraitCanvas";
import {
  CANVAS_GRID_SIZE,
  CANVAS_ROSTER_MARGIN,
  resetFrameInsets,
  RESET_FRAME_PADDING,
} from "./canvasFrame";
import { draggingOut } from "../portrait-drag/dragOut";
interface Props {
  controller: PortraitCanvasController;
  focused: boolean;
  zoomTool: boolean;
  sectionCount: number;
  onDropImages: (files: FileList, target: EventTarget) => void;
  children: ReactNode;
  sectionWidths?: number[];
  display?: GalleryDisplay;
}

/** The viewport and scaled plane; section data and actions belong to the caller. */
export function PortraitCanvas({
  controller,
  focused,
  zoomTool,
  sectionCount,
  onDropImages,
  children,
  sectionWidths,
  display = "cards",
}: Props) {
  const selection = useContext(SelectionContext);
  const metrics = galleryMetrics(display);
  const {
    galleryRef,
    planeRef,
    viewport,
    planeHeight,
    scale,
    runway,
    onScroll,
    framed,
  } = controller;
  const planeWidth = sectionWidths?.length
    ? sectionWidths.reduce((sum, width) => sum + width, 0) +
      viewport.gap * (sectionWidths.length - 1)
    : viewport.width;
  const inset =
    focused && !framed
      ? { x: RESET_FRAME_PADDING, y: RESET_FRAME_PADDING }
      : resetFrameInsets(
          viewport.width,
          viewport.height,
          planeWidth,
          planeHeight,
          scale,
          framed,
        );
  return (
    <main
      ref={galleryRef}
      aria-label="Portrait canvas"
      tabIndex={0}
      className={`catalogue zoom-canvas ${focused ? "focus" : ""} ${zoomTool ? "is-zoom-tool" : ""} ${selection?.enabled ? "is-selecting" : ""} display-${display}`}
      onPointerDownCapture={(event) => {
        // WebView retains :focus-visible when clicking an already focused canvas.
        if (document.activeElement === event.currentTarget)
          event.currentTarget.dataset.pointerFocus = "";
        selection?.start(event);
      }}
      onKeyDownCapture={(event) => {
        delete event.currentTarget.dataset.pointerFocus;
      }}
      onBlur={(event) => {
        if (event.target === event.currentTarget)
          delete event.currentTarget.dataset.pointerFocus;
      }}
      data-display={display}
      data-zoom-scale={scale}
      data-pan-origin-x={runway.x}
      data-pan-origin-y={runway.y}
      data-roster-margin={CANVAS_ROSTER_MARGIN}
      data-framed={framed}
      data-frame-inset-x={inset.x}
      data-frame-inset-y={inset.y}
      onScroll={onScroll}
      onDragOver={(event) => {
        // Copies dragged out of this window are not new imports.
        if (event.dataTransfer.types.includes("Files") && !draggingOut()) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length || draggingOut()) return;
        event.preventDefault();
        event.stopPropagation();
        onDropImages(event.dataTransfer.files, event.target);
      }}
      style={
        {
          "--canvas-scale": scale,
          "--card-size": `${PORTRAIT_ZOOM_BASE}px`,
          "--category-count": sectionCount,
          "--gallery-grid-inset": `${metrics.inset}px`,
          "--gallery-card-gap": `${metrics.gap}px`,
          "--zoom-corner-radius": `${2 / scale}px`,
          "--pan-origin-x": `${runway.x}px`,
          "--pan-origin-y": `${runway.y}px`,
          "--canvas-grid-size": `${CANVAS_GRID_SIZE}px`,
          "--roster-inset": `${CANVAS_ROSTER_MARGIN}px`,
        } as CSSProperties
      }
    >
      <div
        className="catalogue-sizer"
        style={{
          // Narrow manual rows must still be able to scroll to the home origin.
          width: Math.max(
            viewport.width + runway.x,
            planeWidth * scale + (runway.x + inset.x) * 2,
          ),
          height: Math.max(
            viewport.height + runway.y,
            planeHeight * scale + (runway.y + inset.y) * 2,
          ),
        }}
      >
        <div
          className={`catalogue-plane ${focused ? "focus" : ""}`}
          ref={planeRef}
          style={{
            width: planeWidth,
            gridTemplateColumns: sectionWidths
              ?.map((width) => `${width}px`)
              .join(" "),
            gap: viewport.gap,
            minHeight: viewport.height,
            left: runway.x + inset.x,
            top: runway.y + inset.y,
            transform: `scale(${scale})`,
          }}
        >
          {children}
        </div>
      </div>
    </main>
  );
}
