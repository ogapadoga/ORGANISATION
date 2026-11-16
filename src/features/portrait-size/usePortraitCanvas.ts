import { userMessage } from "../../services/errors";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { PORTRAIT_ZOOM_BASE } from "../../state/gridLayout";
import {
  anchoredScroll,
  canvasOffset,
  type ZoomAnchor,
} from "./canvasCoordinates";
import type { MomentumPreferences } from "./momentumPreferences";
import { panRunway } from "./panRunway";
import { resetFrameSize } from "./canvasFrame";
import { startScrubbyZoom } from "./scrubbyZoom";
import { startSpacePan } from "./spacePan";
import { clampPortraitSize, startPortraitWheelSize } from "./wheelSize";

interface Options {
  active: boolean;
  size: number;
  momentum: MomentumPreferences;
  zoomTool: boolean;
  onSizeChange: (size: number) => void;
  onExitZoomTool: () => void;
  flushSettings: () => Promise<void>;
  onSaveError: (message: string) => void;
}

/** Owns canvas geometry and input lifecycles; persistence stays with the caller. */
export function usePortraitCanvas({
  active,
  size: savedSize,
  momentum,
  zoomTool,
  onSizeChange,
  onExitZoomTool,
  flushSettings,
  onSaveError,
}: Options) {
  const size = clampPortraitSize(savedSize);
  const galleryRef = useRef<HTMLElement>(null);
  const planeRef = useRef<HTMLDivElement>(null);
  const zoomAnchor = useRef<ZoomAnchor | null>(null);
  const sizeRef = useRef(size);
  const momentumRef = useRef(momentum);
  momentumRef.current = momentum;
  const [resetViewToken, setResetViewToken] = useState(0);
  const [framed, setFramed] = useState(false);
  const pendingHome = useRef<{ fit: boolean; size?: number } | null>(null);
  const [planeHeight, setPlaneHeight] = useState(800);
  const [viewport, setViewport] = useState({
    top: 0,
    left: 0,
    width: 1280,
    height: 800,
    gap: 0,
  });
  const scale = size / PORTRAIT_ZOOM_BASE;
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const previousDimensions = useRef({
    width: viewport.width,
    height: viewport.height,
  });
  const runway = panRunway(viewport.width, viewport.height);
  const runwayRef = useRef({ x: 0, y: 0 });
  const runwayGalleryRef = useRef<HTMLElement | null>(null);

  // Changing viewport dimensions must move the runway, not the visible content.
  useLayoutEffect(() => {
    const gallery = galleryRef.current;
    if (!gallery) return;
    if (runwayGalleryRef.current !== gallery) {
      gallery.scrollLeft = runway.x;
      gallery.scrollTop = runway.y;
      setViewport((value) => ({ ...value, top: 0, left: 0 }));
      runwayGalleryRef.current = gallery;
    } else if (
      previousDimensions.current.width !== viewport.width ||
      previousDimensions.current.height !== viewport.height
    ) {
      // Full-screen expansion may clamp the old, smaller spacer to scroll=0
      // before ResizeObserver paints the new plane. Restore the known camera.
      gallery.scrollLeft = runway.x + viewport.left * scale;
      gallery.scrollTop = runway.y + viewport.top * scale;
    } else {
      gallery.scrollLeft += runway.x - runwayRef.current.x;
      gallery.scrollTop += runway.y - runwayRef.current.y;
    }
    runwayRef.current = runway;
    previousDimensions.current = {
      width: viewport.width,
      height: viewport.height,
    };
  }, [runway.x, runway.y, active, viewport.width, viewport.height]);

  const stopMotion = useCallback(() => {
    galleryRef.current?.dispatchEvent(new Event("organisation:stop-pan"));
  }, []);
  const updateMomentum = useCallback(
    (value: MomentumPreferences) => {
      stopMotion();
      momentumRef.current = value;
    },
    [stopMotion],
  );
  const resetView = useCallback(() => {
    zoomAnchor.current = null;
    stopMotion();
    pendingHome.current = { fit: true };
    setFramed(true);
    onExitZoomTool();
    setResetViewToken((value) => value + 1);
  }, [stopMotion, onExitZoomTool]);
  const fitOnScreen = useCallback(() => {
    zoomAnchor.current = null;
    stopMotion();
    pendingHome.current = { fit: false, size: PORTRAIT_ZOOM_BASE };
    setFramed(false);
    setResetViewToken((value) => value + 1);
    sizeRef.current = PORTRAIT_ZOOM_BASE;
    onExitZoomTool();
    // A hidden gallery cannot scroll to its origin until it is visible again.
    if (!active) runwayGalleryRef.current = null;
    onSizeChange(PORTRAIT_ZOOM_BASE);
  }, [stopMotion, active, onSizeChange, onExitZoomTool]);

  useLayoutEffect(() => {
    const request = pendingHome.current,
      gallery = galleryRef.current,
      plane = planeRef.current;
    if (!request || !active || !gallery || !plane) return;
    if (request.fit && request.size === undefined) {
      const renderedScale = Number(gallery.dataset.zoomScale) || 1;
      const rect = plane.getBoundingClientRect();
      request.size = resetFrameSize(
        gallery.clientWidth || viewport.width,
        gallery.clientHeight || viewport.height,
        rect.width / renderedScale ||
          Number.parseFloat(plane.style.width) ||
          viewport.width,
        rect.height / renderedScale || planeHeight,
      );
      sizeRef.current = request.size;
      onSizeChange(request.size);
    }
    if (Math.abs(scale * PORTRAIT_ZOOM_BASE - request.size!) > 0.001) return;
    gallery.scrollLeft = runwayRef.current.x;
    gallery.scrollTop = runwayRef.current.y;
    setViewport((value) => ({
      ...value,
      ...canvasOffset(gallery, runwayRef.current, scale),
    }));
    pendingHome.current = null;
  }, [
    active,
    resetViewToken,
    scale,
    onSizeChange,
    viewport.width,
    viewport.height,
    planeHeight,
  ]);

  useEffect(() => {
    sizeRef.current = size;
  }, [size]);
  useEffect(() => {
    const gallery = galleryRef.current;
    if (!active || !gallery) return;
    const observer = new ResizeObserver(() => {
      setViewport((value) => ({
        ...value,
        width: gallery.clientWidth,
        height: gallery.clientHeight,
        gap:
          Number.parseFloat(
            getComputedStyle(gallery).getPropertyValue("--org-panel-gap"),
          ) || 0,
      }));
    });
    observer.observe(gallery);
    return () => observer.disconnect();
  }, [active]);
  useEffect(() => {
    const plane = planeRef.current;
    if (!active || !plane) return;
    const observer = new ResizeObserver(() =>
      setPlaneHeight(
        plane.getBoundingClientRect().height /
          (Number(galleryRef.current?.dataset.zoomScale) || 1) ||
          plane.offsetHeight,
      ),
    );
    observer.observe(plane);
    return () => observer.disconnect();
  }, [active]);
  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    const gallery = galleryRef.current;
    if (!anchor || !gallery) return;
    zoomAnchor.current = null;
    const scroll = anchoredScroll(
      anchor,
      gallery.getBoundingClientRect(),
      {
        x: Number.parseFloat(planeRef.current?.style.left || "0"),
        y: Number.parseFloat(planeRef.current?.style.top || "0"),
      },
      scale,
    );
    gallery.scrollLeft = scroll.left;
    gallery.scrollTop = scroll.top;
    // Read back browser-clamped scroll values for virtualized rows.
    setViewport((value) => ({
      ...value,
      ...canvasOffset(gallery, runwayRef.current, scale),
    }));
  }, [scale]);

  const captureZoomAnchor = useCallback(
    (event: {
      clientX: number;
      clientY: number;
      target: EventTarget | null;
    }): ZoomAnchor | null => {
      const plane = planeRef.current;
      if (!plane) return null;
      const rect = plane.getBoundingClientRect();
      const gallery = galleryRef.current;
      // Input can arrive before React paints the queued size: use the visible scale.
      const renderedScale =
        Number(gallery?.getAttribute("data-zoom-scale")) ||
        sizeRef.current / PORTRAIT_ZOOM_BASE;
      return {
        clientX: event.clientX,
        clientY: event.clientY,
        contentX: (event.clientX - rect.left) / renderedScale,
        contentY: (event.clientY - rect.top) / renderedScale,
      };
    },
    [],
  );
  const changeZoomSize = useCallback(
    (next: number, anchor: ZoomAnchor | null) => {
      next = clampPortraitSize(next);
      stopMotion();
      zoomAnchor.current = anchor;
      sizeRef.current = next;
      onSizeChange(next);
    },
    [stopMotion, onSizeChange],
  );
  useEffect(() => {
    if (!active || !galleryRef.current) return;
    return startPortraitWheelSize(
      galleryRef.current,
      () => sizeRef.current,
      (next, event) => {
        if (galleryRef.current?.classList.contains("is-scrub-dragging")) return;
        changeZoomSize(next, captureZoomAnchor(event));
      },
    );
  }, [active, captureZoomAnchor, changeZoomSize]);
  useEffect(() => {
    if (!active || !galleryRef.current) return;
    return startSpacePan(galleryRef.current, () => momentumRef.current);
  }, [active]);
  useEffect(() => {
    if (!zoomTool || !active || !galleryRef.current) return;
    let anchor: ZoomAnchor | null = null;
    return startScrubbyZoom(galleryRef.current, () => sizeRef.current, {
      begin: (event) => {
        anchor = captureZoomAnchor(event);
      },
      change: (next) => changeZoomSize(next, anchor),
      end: () => {
        void flushSettings().catch((error: unknown) =>
          onSaveError(userMessage(error)),
        );
      },
    });
  }, [
    zoomTool,
    active,
    captureZoomAnchor,
    changeZoomSize,
    flushSettings,
    onSaveError,
  ]);

  const onScroll = useCallback(() => {
    const gallery = galleryRef.current;
    if (!gallery) return;
    if (
      gallery.clientWidth !== viewportRef.current.width ||
      gallery.clientHeight !== viewportRef.current.height
    )
      return;
    const { top, left } = canvasOffset(gallery, runwayRef.current, scale);
    setViewport((value) =>
      value.top === top && value.left === left
        ? value
        : { ...value, top, left },
    );
  }, [scale]);

  return {
    galleryRef,
    planeRef,
    viewport,
    planeHeight,
    scale,
    framed,
    setFramed,
    runway,
    resetViewToken,
    resetView,
    stopMotion,
    fitOnScreen,
    updateMomentum,
    onScroll,
  };
}

export type PortraitCanvasController = ReturnType<typeof usePortraitCanvas>;
