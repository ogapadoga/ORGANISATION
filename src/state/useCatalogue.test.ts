import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useCatalogue } from "./useCatalogue";
import { catalogue, type Snapshot } from "../services/catalogue";
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false }));
vi.mock("../services/catalogue", () => ({
  catalogue: { load: vi.fn(), settings: vi.fn(async () => {}) },
}));
const snapshot: Snapshot = {
  portraits: [],
  sections: [],
  settings: { tags_hub_sort: "manual", portrait_size: 100 },
};
it("does not show an obsolete initial catalogue error after a successful retry", async () => {
  let fail!: (e: Error) => void;
  vi.mocked(catalogue.load).mockReturnValueOnce(
    new Promise((_, reject) => {
      fail = reject;
    }),
  );
  const { result } = renderHook(() => useCatalogue());
  await waitFor(() => expect(fail).toBeDefined());
  await act(async () => result.current.reload());
  await act(async () => fail(new Error("Obsolete read failed")));
  expect(result.current.data).toEqual(snapshot);
  expect(result.current.error).toBe("");
});
it("acknowledges a completed mutation when its following reload fails", async () => {
  vi.mocked(catalogue.load).mockResolvedValue(snapshot);
  const { result } = renderHook(() => useCatalogue());
  await waitFor(() => expect(result.current.data).not.toBeNull());
  vi.mocked(catalogue.load).mockRejectedValueOnce(
    new Error("refresh unavailable"),
  );
  const mutation = vi.fn(async () => undefined);
  await act(async () => expect(await result.current.act(mutation)).toBe(true));
  expect(result.current.notice).toMatch(/completed.*refresh/i);
  expect(mutation).toHaveBeenCalledOnce();
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(catalogue.load).mockResolvedValue(snapshot);
});
it("a delayed catalogue refresh cannot overwrite preferences changed while it was loading", async () => {
  const { result } = renderHook(() => useCatalogue());
  await waitFor(() => expect(result.current.data).not.toBeNull());
  let resolve!: (s: Snapshot) => void;
  vi.mocked(catalogue.load).mockImplementationOnce(
    () =>
      new Promise<Snapshot>((done) => {
        resolve = done;
      }),
  );
  let load!: Promise<Snapshot | undefined>;
  act(() => {
    load = result.current.reload();
  });
  await waitFor(() => expect(resolve).toBeDefined());
  act(() => result.current.persist({ tags_hub_sort: "name" }));
  await act(async () => {
    resolve({
      ...snapshot,
      settings: { ...snapshot.settings, portrait_size: 120 },
    });
    await load;
  });
  expect(result.current.data?.settings).toEqual({
    tags_hub_sort: "name",
    portrait_size: 120,
  });
});
it("an older refresh cannot replace a newer completed catalogue load", async () => {
  const { result } = renderHook(() => useCatalogue());
  await waitFor(() => expect(result.current.data).not.toBeNull());
  let resolve!: (s: Snapshot) => void;
  vi.mocked(catalogue.load).mockImplementationOnce(
    () =>
      new Promise<Snapshot>((done) => {
        resolve = done;
      }),
  );
  let old!: Promise<Snapshot | undefined>;
  act(() => {
    old = result.current.reload();
  });
  await waitFor(() => expect(resolve).toBeDefined());
  vi.mocked(catalogue.load).mockResolvedValueOnce({
    ...snapshot,
    settings: { tags_hub_sort: "updated" },
  });
  await act(async () => {
    await result.current.reload();
    resolve(snapshot);
    await old;
  });
  expect(result.current.data?.settings.tags_hub_sort).toBe("updated");
});
