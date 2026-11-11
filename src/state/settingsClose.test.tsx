import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useCatalogue } from "./useCatalogue";
import { catalogue } from "../services/catalogue";
const native = vi.hoisted(() => ({
  close: null as
    null | ((event: { preventDefault: () => void }) => Promise<void>),
  destroy: vi.fn(async () => {}),
}));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: vi.fn(),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onCloseRequested: async (handler: typeof native.close) => {
      native.close = handler;
      return () => {};
    },
    destroy: native.destroy,
  }),
}));
vi.mock("../services/catalogue", () => ({
  catalogue: {
    load: vi.fn(async () => ({ sections: [], portraits: [], settings: {} })),
    settings: vi.fn(),
  },
}));
beforeEach(() => {
  vi.clearAllMocks();
  native.close = null;
});
it("blocks native destruction on settings failure and saves the retained edits on close retry", async () => {
  vi.mocked(catalogue.settings)
    .mockRejectedValueOnce(new Error("fixture write failure"))
    .mockResolvedValue(undefined);
  const { result } = renderHook(useCatalogue);
  await waitFor(() => expect(result.current.data).not.toBeNull());
  act(() => {
    result.current.persist({ thumbnail_shadow: 7 }, [], true);
  });
  await act(async () => {
    await native.close!({ preventDefault: vi.fn() });
  });
  expect(native.destroy).not.toHaveBeenCalled();
  expect(result.current.notice).toContain("fixture write failure");
  await act(async () => {
    await native.close!({ preventDefault: vi.fn() });
  });
  expect(catalogue.settings).toHaveBeenCalledTimes(2);
  expect(catalogue.settings).toHaveBeenLastCalledWith(
    { thumbnail_shadow: 7 },
    [],
  );
  expect(native.destroy).toHaveBeenCalledTimes(1);
});

it("pagehide reports a failed background flush and retains the edits for retry", async () => {
  vi.mocked(catalogue.settings)
    .mockRejectedValueOnce(new Error("background write refused"))
    .mockResolvedValue(undefined);
  const { result } = renderHook(useCatalogue);
  await waitFor(() => expect(result.current.data).not.toBeNull());
  act(() => result.current.persist({ thumbnail_shadow: 8 }, [], true));
  await act(async () => {
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(result.current.notice).toContain("background write refused");
  expect(native.destroy).not.toHaveBeenCalled();
  await act(async () => {
    await result.current.flushSettings();
  });
  expect(catalogue.settings).toHaveBeenLastCalledWith(
    { thumbnail_shadow: 8 },
    [],
  );
  expect(catalogue.settings).toHaveBeenCalledTimes(2);
});

it("unmount attempts a best-effort flush without an unhandled rejection", async () => {
  vi.mocked(catalogue.settings).mockRejectedValueOnce(
    new Error("teardown refused"),
  );
  const { result, unmount } = renderHook(useCatalogue);
  await waitFor(() => expect(result.current.data).not.toBeNull());
  act(() => result.current.persist({ thumbnail_shadow: 6 }, [], true));
  await act(async () => {
    unmount();
  });
  expect(catalogue.settings).toHaveBeenCalledWith({ thumbnail_shadow: 6 }, []);
  expect(native.destroy).not.toHaveBeenCalled();
});
