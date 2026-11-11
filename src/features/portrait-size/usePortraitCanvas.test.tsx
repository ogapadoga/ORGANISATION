import { StrictMode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_MOMENTUM } from "./momentumPreferences";
import { PortraitCanvas } from "./PortraitCanvas";
import { usePortraitCanvas } from "./usePortraitCanvas";
import { CANVAS_GRID_SIZE, CANVAS_ROSTER_MARGIN } from "./canvasFrame";

const sizeChanged = vi.fn<(size: number) => void>();
const exitZoom = vi.fn();
const flush = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
const dropImages = vi.fn();
const saveError = vi.fn();

function Harness({
  active = true,
  size = 96,
  zoomTool = false,
  sectionWidths,
}: {
  active?: boolean;
  size?: number;
  zoomTool?: boolean;
  sectionWidths?: number[];
}) {
  const canvas = usePortraitCanvas({
    active,
    size,
    zoomTool,
    momentum: DEFAULT_MOMENTUM,
    onSizeChange: sizeChanged,
    onExitZoomTool: exitZoom,
    flushSettings: flush,
    onSaveError: saveError,
  });
  return (
    <>
      <button onClick={canvas.resetView}>Reset view</button>
      <button onClick={canvas.fitOnScreen}>Fit on Screen</button>
      <output aria-label="View reset count">{canvas.resetViewToken}</output>
      <output aria-label="Canvas offset">
        {JSON.stringify({
          left: canvas.viewport.left,
          top: canvas.viewport.top,
        })}
      </output>
      <PortraitCanvas
        controller={canvas}
        focused={false}
        zoomTool={zoomTool}
        sectionCount={3}
        onDropImages={dropImages}
        sectionWidths={sectionWidths}
      >
        <section className="section">
          <div className="section-scroll">
            <article data-testid="portrait">Portrait</article>
          </div>
        </section>
      </PortraitCanvas>
    </>
  );
}

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("clamps a previously saved zoom below the reference minimum", () => {
  render(<Harness size={1} />);
  expect(Number(screen.getByRole("main").dataset.zoomScale)).toBeCloseTo(
    44 / 72,
  );
});

function canvasElements() {
  const gallery = screen.getByRole("main");
  const plane = gallery.querySelector<HTMLElement>(".catalogue-plane")!;
  const origin = {
    x: Number(gallery.dataset.panOriginX),
    y: Number(gallery.dataset.panOriginY),
  };
  return { gallery, plane, origin };
}

function wheel(target: Element, clientX = 220, clientY = 240) {
  target.dispatchEvent(
    new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      deltaY: -100,
      clientX,
      clientY,
    }),
  );
}

it("fits the plane to the usable viewport without counting scrollbar gutters", () => {
  const resized = new Map<Element, () => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class implements ResizeObserver {
      constructor(private callback: ResizeObserverCallback) {}
      observe(target: Element) {
        resized.set(target, () => this.callback([], this));
      }
      unobserve() {}
      disconnect() {}
    },
  );
  render(<Harness size={72} />);
  const { gallery, plane } = canvasElements();
  vi.spyOn(gallery, "getBoundingClientRect").mockReturnValue(
    new DOMRect(20, 40, 1148, 700),
  );
  Object.defineProperties(gallery, {
    clientWidth: { value: 1134 },
    clientHeight: { value: 686 },
  });
  act(() => resized.get(gallery)!());
  expect(plane.style.width).toBe("1134px");
  expect(plane.style.height).toBe("");
  expect(plane.style.minHeight).toBe("686px");
  expect(gallery.scrollLeft).toBe(48);
  expect(gallery.scrollTop).toBe(48);
  expect(plane.style.transform).toBe("scale(1)");
});

it("keeps the home scroll origin reachable when manual category rows are narrower than the viewport", () => {
  render(<Harness size={72} sectionWidths={[100]} />);
  const { gallery, plane, origin } = canvasElements();
  const spacer = gallery.querySelector<HTMLElement>(".catalogue-sizer")!;
  expect(plane.style.width).toBe("100px");
  expect(spacer.style.width).toBe("1328px");
  expect(Number.parseFloat(spacer.style.width) - 1280).toBe(origin.x);
});
it("restores the camera when full-screen expansion clamps the old spacer before resize is committed", () => {
  const resized = new Map<Element, () => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class implements ResizeObserver {
      constructor(private callback: ResizeObserverCallback) {}
      observe(target: Element) {
        resized.set(target, () => this.callback([], this));
      }
      unobserve() {}
      disconnect() {}
    },
  );
  render(<Harness size={72} />);
  const { gallery, origin } = canvasElements();
  Object.defineProperties(gallery, {
    clientWidth: { value: 1100, configurable: true },
    clientHeight: { value: 700, configurable: true },
  });
  act(() => resized.get(gallery)!());
  gallery.scrollLeft = origin.x;
  gallery.scrollTop = origin.y + 240;
  fireEvent.scroll(gallery);
  Object.defineProperties(gallery, {
    clientWidth: { value: 2300, configurable: true },
    clientHeight: { value: 1200, configurable: true },
  });
  gallery.scrollLeft = 0;
  fireEvent.scroll(gallery);
  act(() => resized.get(gallery)!());
  expect(gallery.scrollLeft).toBe(origin.x);
  expect(gallery.scrollTop).toBe(origin.y + 240);
});

it("accumulates rapid wheel input but anchors it to the still-visible canvas scale", () => {
  const view = render(<Harness />);
  const { gallery, plane, origin } = canvasElements();
  vi.spyOn(gallery, "getBoundingClientRect").mockReturnValue(
    new DOMRect(20, 40, 1280, 800),
  );
  vi.spyOn(plane, "getBoundingClientRect").mockReturnValue(
    new DOMRect(-100, -200, 1280, 800),
  );
  act(() => {
    wheel(plane);
    wheel(plane);
  });
  expect(sizeChanged.mock.calls).toEqual([[104], [116]]);
  view.rerender(<Harness size={116} />);
  const scale = Number(gallery.dataset.zoomScale);
  // The canvas point (240,330) must still be at the pointer's viewport point (200,200).
  expect(
    (gallery.scrollLeft - origin.x - CANVAS_ROSTER_MARGIN + 200) / scale,
  ).toBeCloseTo(240);
  expect(
    (gallery.scrollTop - origin.y - CANVAS_ROSTER_MARGIN + 200) / scale,
  ).toBeCloseTo(330);
  const offset = JSON.parse(
    screen.getByLabelText("Canvas offset").textContent!,
  );
  expect(offset.left).toBeCloseTo(240 + (CANVAS_ROSTER_MARGIN - 200) / scale);
  expect(offset.top).toBeCloseTo(330 + (CANVAS_ROSTER_MARGIN - 200) / scale);
});

it("anchors from original zoom using the whole plane, ignoring stale inner column offsets", () => {
  const view = render(<Harness size={72} />);
  const { gallery, plane, origin } = canvasElements();
  vi.spyOn(plane, "getBoundingClientRect").mockReturnValue(
    new DOMRect(100, 50, 1280, 800),
  );
  const portrait = screen.getByTestId("portrait");
  const scroller = portrait.parentElement!;
  scroller.scrollLeft = 20;
  scroller.scrollTop = 360;
  act(() => wheel(portrait, 220, 170));
  expect(sizeChanged).toHaveBeenCalledWith(80);
  view.rerender(<Harness size={80} />);
  const scale = Number(gallery.dataset.zoomScale);
  expect(
    (gallery.scrollLeft - origin.x - CANVAS_ROSTER_MARGIN + 220) / scale,
  ).toBeCloseTo(120);
  expect(
    (gallery.scrollTop - origin.y - CANVAS_ROSTER_MARGIN + 170) / scale,
  ).toBeCloseTo(120);
});

it("Reset fits and centres the roster while original-zoom Fit retains its legacy frame", () => {
  const view = render(<Harness size={144} />);
  const { gallery, origin } = canvasElements();
  expect(CANVAS_ROSTER_MARGIN).toBe(CANVAS_GRID_SIZE * 3);
  expect(gallery.style.getPropertyValue("--roster-inset")).toBe("144px");
  expect(gallery.style.getPropertyValue("--canvas-grid-size")).toBe("48px");
  gallery.scrollLeft = origin.x + 100;
  gallery.scrollTop = origin.y + 200;
  fireEvent.scroll(gallery);
  fireEvent.click(screen.getByText("Reset view"));
  expect(sizeChanged).toHaveBeenLastCalledWith(66);
  view.rerender(<Harness size={66} />);
  expect([gallery.scrollLeft, gallery.scrollTop]).toEqual([origin.x, origin.y]);
  expect(gallery.dataset.framed).toBe("true");
  expect(Number(gallery.dataset.frameInsetX)).toBeCloseTo(53.333333);
  expect(Number(gallery.dataset.frameInsetY)).toBeCloseTo(33.333333);
  fireEvent.click(screen.getByText("Fit on Screen"));
  expect(sizeChanged).toHaveBeenLastCalledWith(72);
  expect(gallery.dataset.rosterMargin).toBe("144");
});

it("cleans up observers and input on navigation and unmount, including StrictMode replay", () => {
  const observe = vi.spyOn(ResizeObserver.prototype, "observe");
  const disconnect = vi.spyOn(ResizeObserver.prototype, "disconnect");
  const view = render(
    <StrictMode>
      <Harness zoomTool />
    </StrictMode>,
  );
  const { gallery, plane } = canvasElements();
  fireEvent.pointerEnter(gallery);
  fireEvent.keyDown(document, { key: " " });
  expect(gallery).toHaveClass("is-space-pan");
  view.rerender(
    <StrictMode>
      <Harness active={false} zoomTool />
    </StrictMode>,
  );
  expect(gallery).not.toHaveClass("is-space-pan");
  expect(disconnect.mock.calls.length).toBe(observe.mock.calls.length);
  act(() => wheel(plane));
  expect(sizeChanged).not.toHaveBeenCalled();
  view.rerender(
    <StrictMode>
      <Harness zoomTool />
    </StrictMode>,
  );
  act(() => wheel(plane));
  expect(sizeChanged.mock.calls).toEqual([[104]]);
  fireEvent.pointerDown(plane, {
    button: 0,
    pointerId: 1,
    clientX: 200,
    clientY: 100,
  });
  expect(gallery).toHaveClass("is-scrub-dragging");
  view.unmount();
  expect(gallery).not.toHaveClass("is-scrub-dragging");
  expect(flush).toHaveBeenCalledTimes(1);
  expect(disconnect.mock.calls.length).toBe(observe.mock.calls.length);
  act(() => wheel(plane));
  fireEvent.pointerDown(plane, { button: 0, pointerId: 2 });
  fireEvent.keyDown(document, { key: " " });
  expect(sizeChanged).toHaveBeenCalledTimes(1);
  expect(gallery).not.toHaveClass("is-space-pan", "is-scrub-dragging");
});

it("Reset stops motion and chooses a fit zoom, and original Fit cancels a pending anchor while hidden", () => {
  const view = render(<Harness size={240} zoomTool />);
  const { gallery, plane, origin } = canvasElements();
  const stopped = vi.fn();
  gallery.addEventListener("organisation:stop-pan", stopped);
  gallery.scrollLeft = origin.x + 500;
  gallery.scrollTop = origin.y + 600;
  fireEvent.scroll(gallery);
  fireEvent.click(screen.getByText("Reset view"));
  expect(sizeChanged).toHaveBeenLastCalledWith(66);
  view.rerender(<Harness size={66} />);
  expect([gallery.scrollLeft, gallery.scrollTop]).toEqual([origin.x, origin.y]);
  expect(screen.getByLabelText("Canvas offset")).toHaveTextContent(
    '{"left":0,"top":0}',
  );
  expect(exitZoom).toHaveBeenCalledTimes(1);
  act(() => wheel(plane));
  view.rerender(<Harness active={false} size={240} zoomTool />);
  fireEvent.click(screen.getByText("Fit on Screen"));
  expect(sizeChanged).toHaveBeenLastCalledWith(72);
  expect(exitZoom).toHaveBeenCalledTimes(2);
  expect(stopped).toHaveBeenCalledTimes(3);
  expect(screen.getByLabelText("View reset count")).toHaveTextContent("2");
  view.rerender(<Harness active={false} size={72} />);
  // Simulate the hidden browser element having no scrollable layout.
  gallery.scrollLeft = 0;
  gallery.scrollTop = 0;
  view.rerender(<Harness size={72} />);
  expect([gallery.scrollLeft, gallery.scrollTop]).toEqual([origin.x, origin.y]);
  expect(gallery).toHaveClass("zoom-canvas");
});

it("updates virtualized canvas offsets at original zoom when the outer viewport scrolls", () => {
  render(<Harness size={72} />);
  const { gallery, origin } = canvasElements();
  Object.defineProperties(gallery, {
    clientWidth: { value: 1280 },
    clientHeight: { value: 800 },
  });
  gallery.scrollLeft = origin.x + 140;
  gallery.scrollTop = origin.y + 1200;
  fireEvent.scroll(gallery);
  expect(screen.getByLabelText("Canvas offset")).toHaveTextContent(
    '{"left":140,"top":1200}',
  );
});

it("forwards external images with their actual drop target and leaves internal drags alone", () => {
  render(<Harness />);
  const portrait = screen.getByTestId("portrait");
  const files = [
    new File(["image fixture"], "portrait.png", { type: "image/png" }),
  ];
  fireEvent.drop(portrait, { dataTransfer: { files, types: ["Files"] } });
  expect(dropImages).toHaveBeenCalledWith(files, portrait);
  dropImages.mockClear();
  fireEvent.drop(portrait, {
    dataTransfer: { files: [], types: ["text/plain"] },
  });
  expect(dropImages).not.toHaveBeenCalled();
});

it("finishes scrub gestures after a reported save failure and allows a later flush retry", async () => {
  flush.mockRejectedValueOnce(new Error("fixture settings unavailable"));
  render(<Harness zoomTool />);
  const { gallery, plane } = canvasElements();
  await act(async () => {
    fireEvent.pointerDown(plane, {
      button: 0,
      pointerId: 1,
      clientX: 200,
      clientY: 100,
    });
    fireEvent.pointerUp(window, { pointerId: 1 });
  });
  expect(flush).toHaveBeenCalledTimes(1);
  expect(gallery).not.toHaveClass("is-scrub-dragging");
  await act(async () => {
    fireEvent.pointerDown(plane, {
      button: 0,
      pointerId: 2,
      clientX: 200,
      clientY: 100,
    });
    fireEvent.pointerUp(window, { pointerId: 2 });
  });
  expect(flush).toHaveBeenCalledTimes(2);
  expect(gallery).not.toHaveClass("is-scrub-dragging");
});
