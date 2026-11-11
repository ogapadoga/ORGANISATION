import { act, fireEvent, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setZenFullscreen } from "./native";
import { useZenMode } from "./useZenMode";

vi.mock("./native", () => ({ setZenFullscreen: vi.fn() }));
type Options = Parameters<typeof useZenMode>[0];
function options(overrides: Partial<Options> = {}): Options {
  return {
    page: "portraits",
    editingMode: null,
    colourSection: null,
    zoomTool: false,
    exitZoomTool: vi.fn(),
    momentumOpen: false,
    closeMomentum: vi.fn(),
    reviewOpen: false,
    notify: vi.fn(),
    ...overrides,
  };
}
async function key(value: string) {
  await act(async () => {
    fireEvent.keyDown(document, { key: value });
  });
}
beforeEach(() => {
  vi.mocked(setZenFullscreen).mockReset().mockResolvedValue(undefined);
});

describe("Zen native acknowledgement and keyboard ownership", () => {
  it("waits for native acknowledgement, excludes overlapping requests and retains state on failure", async () => {
    let finish!: () => void;
    vi.mocked(setZenFullscreen).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const config = options(),
      { result } = renderHook(() => useZenMode(config));
    let first!: Promise<void>;
    act(() => {
      first = result.current.change(true);
    });
    await act(async () => {
      await result.current.change(true);
    });
    expect(setZenFullscreen).toHaveBeenCalledTimes(1);
    expect(result.current.enabled).toBe(false);
    await act(async () => {
      finish();
      await first;
    });
    expect(result.current.enabled).toBe(true);
    vi.mocked(setZenFullscreen).mockRejectedValueOnce(
      new Error("window unavailable"),
    );
    await act(async () => {
      await result.current.change(false);
    });
    expect(result.current.enabled).toBe(true);
    expect(result.current.enabledRef.current).toBe(true);
    expect(config.notify).toHaveBeenCalledWith(
      "Could not leave Zen Mode: Error: window unavailable",
    );
    await act(async () => {
      await result.current.change(false);
    });
    expect(result.current.enabled).toBe(false);
  });

  it("gives momentum and zoom Escape priority over leaving fullscreen", async () => {
    const config = options({ momentumOpen: true, zoomTool: true });
    const { result, rerender } = renderHook(
      (props: Options) => useZenMode(props),
      { initialProps: config },
    );
    await act(async () => {
      await result.current.change(true);
    });
    await key("Escape");
    expect(config.closeMomentum).toHaveBeenCalledTimes(1);
    expect(config.exitZoomTool).not.toHaveBeenCalled();
    expect(result.current.enabled).toBe(true);
    rerender({ ...config, momentumOpen: false });
    await key("Escape");
    expect(config.exitZoomTool).toHaveBeenCalledTimes(1);
    expect(result.current.enabled).toBe(true);
    rerender({ ...config, momentumOpen: false, zoomTool: false });
    await key("Escape");
    expect(result.current.enabled).toBe(false);
  });

  it("respects open dialogs, menus and active editing before leaving fullscreen", async () => {
    const config = options();
    const { result, rerender } = renderHook(
      (props: Options) => useZenMode(props),
      { initialProps: config },
    );
    await act(async () => {
      await result.current.change(true);
    });
    for (const tag of ["dialog", "div"]) {
      const blocker = document.createElement(tag);
      if (tag === "dialog") blocker.setAttribute("open", "");
      else blocker.className = "menu-backdrop";
      document.body.append(blocker);
      await key("Escape");
      expect(result.current.enabled).toBe(true);
      blocker.remove();
    }
    rerender({ ...config, editingMode: "photo" });
    await key("Escape");
    expect(result.current.enabled).toBe(true);
    rerender({ ...config, colourSection: "blush" });
    await key("Escape");
    expect(result.current.enabled).toBe(true);
    rerender(config);
    await key("Escape");
    expect(result.current.enabled).toBe(false);
  });

  it("limits F11 to the portrait/fullscreen surface, restores navigation and removes its listener", async () => {
    const config = options({ page: "notes" });
    const { result, rerender, unmount } = renderHook(
      (props: Options) => useZenMode(props),
      { initialProps: config },
    );
    await key("F11");
    expect(setZenFullscreen).not.toHaveBeenCalled();
    rerender({ ...config, page: "portraits" });
    await key("F11");
    expect(result.current.enabled).toBe(true);
    rerender({ ...config, reviewOpen: true });
    expect(result.current.enabled).toBe(true);
    await act(async () => {
      rerender(config);
    });
    expect(result.current.enabled).toBe(false);
    unmount();
    vi.mocked(setZenFullscreen).mockClear();
    await key("F11");
    expect(setZenFullscreen).not.toHaveBeenCalled();
  });

  it("preserves review callers' explicit failure handling and state restoration", async () => {
    const config = options(),
      { result } = renderHook(() => useZenMode(config));
    vi.mocked(setZenFullscreen).mockRejectedValueOnce(
      new Error("review failure"),
    );
    await act(async () => {
      await expect(result.current.reviewFullscreen(true)).rejects.toThrow(
        "review failure",
      );
    });
    expect(result.current.enabled).toBe(false);
    expect(config.notify).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.reviewFullscreen(true);
    });
    expect(result.current.enabledRef.current).toBe(true);
    await act(async () => {
      await result.current.reviewFullscreen(false);
    });
    expect(result.current.enabled).toBe(false);
  });
});
