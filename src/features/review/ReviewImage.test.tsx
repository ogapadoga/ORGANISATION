import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ReviewImage, reviewImageSize } from "./ReviewImage";

it.each([
  [100, 150, 1200, 900, 200, 300],
  [4000, 2000, 800, 600, 800, 400],
  [200, 800, 1000, 600, 150, 600],
  [0, 100, 800, 600, 0, 0],
  [100, 100, 0, 0, 0, 0],
])(
  "fits %s×%s in %s×%s without exceeding twice natural size",
  (w, h, aw, ah, width, height) => {
    expect(reviewImageSize(w, h, aw, ah)).toEqual({ width, height });
  },
);

it("uses decoded natural dimensions and responds to stage resizing", () => {
  let resize = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const width = vi
    .spyOn(HTMLElement.prototype, "clientWidth", "get")
    .mockReturnValue(1000);
  const height = vi
    .spyOn(HTMLElement.prototype, "clientHeight", "get")
    .mockReturnValue(600);
  try {
    const { unmount } = render(
      <div>
        <ReviewImage src="small.png" alt="Small photo" onError={vi.fn()} />
      </div>,
    );
    const img = screen.getByRole("img");
    Object.defineProperties(img, {
      naturalWidth: { value: 120 },
      naturalHeight: { value: 80 },
    });
    fireEvent.load(img);
    expect(img).toHaveStyle({ width: "240px", height: "160px" });
    width.mockReturnValue(90);
    // The observer fires during normal layout updates, independent of loading.
    act(() => resize());
    expect(img).toHaveStyle({ width: "90px", height: "60px" });
    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  } finally {
    width.mockRestore();
    height.mockRestore();
    vi.unstubAllGlobals();
  }
});
