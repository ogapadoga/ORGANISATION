import { useContext, type CSSProperties, type ReactNode } from "react";
import { SelectionContext } from "../workspace/useSelection";
import { galleryGridMetrics, PORTRAIT_ZOOM_BASE } from "../../state/gridLayout";
import type { PortraitCanvasController } from "./usePortraitCanvas";
import {
  CANVAS_GRID_SIZE,
  CANVAS_ROSTER_MARGIN,
  resetFrameInsets,
  RESET_FRAME_PADDING,
} from "./canvasFrame";

import {
  CanvasNavigator,
  type NavigatorOptions,
} from "../navigator/CanvasNavigator";
interface Props {
  navigator?: NavigatorOptions;
  controller: PortraitCanvasController;
  focused: boolean;
  zoomTool: boolean;
  sectionCount: number;
  onDropImages: (files: FileList, target: EventTarget) => void;
  children: ReactNode;
  sectionWidths?: number[];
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
  navigator,
}: Props) {
  const selection = useContext(SelectionContext);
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
    <>
      <main
        ref={galleryRef}
        aria-label="Portrait canvas"
        tabIndex={0}
        className={`catalogue zoom-canvas ${focused ? "focus" : ""} ${zoomTool ? "is-zoom-tool" : ""} ${selection?.enabled ? "is-selecting" : ""}`}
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
        data-zoom-scale={scale}
        data-pan-origin-x={runway.x}
        data-pan-origin-y={runway.y}
        data-roster-margin={CANVAS_ROSTER_MARGIN}
        data-framed={framed}
        data-frame-inset-x={inset.x}
        data-frame-inset-y={inset.y}
        onScroll={onScroll}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          event.stopPropagation();
          onDropImages(event.dataTransfer.files, event.target);
        }}
        style={
          {
            "--canvas-scale": scale,
            "--card-size": `${PORTRAIT_ZOOM_BASE}px`,
            "--category-count": sectionCount,
            "--gallery-grid-inset": `${galleryGridMetrics.inset}px`,
            "--gallery-card-gap": `${galleryGridMetrics.gap}px`,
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
      {navigator?.visible && (
        <CanvasNavigator
          controller={controller}
          origin={{ x: runway.x + inset.x, y: runway.y + inset.y }}
          worldWidth={planeWidth}
          options={navigator}
        />
      )}
    </>
  );
}
