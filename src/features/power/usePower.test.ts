import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { usePower } from "./usePower";
import { powerApi } from "./service";
import { emptyPower } from "./types";
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("./service", () => ({ powerApi: { load: vi.fn(), edit: vi.fn() } }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(powerApi.load).mockResolvedValue(emptyPower);
  vi.mocked(powerApi.edit).mockResolvedValue("created-id");
});
it("refreshes rejected sheet targets before unlocking Preview again without retrying the write", async () => {
  vi.mocked(powerApi.edit).mockRejectedValueOnce(new Error("Preview again"));
  let refreshed!: () => void;
  const reload = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        refreshed = resolve;
      }),
  );
  const { result } = renderHook(() => usePower(null, reload));
  let pending!: Promise<boolean>;
  act(() => {
    pending = result.current.run({ kind: "sheet", rows: [] });
  });
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(result.current.busy).toBe(true);
  await act(async () => {
    refreshed();
    expect(await pending).toBe(false);
  });
  expect(result.current.busy).toBe(false);
  expect(result.current.error).toContain("Preview again");
  expect(powerApi.edit).toHaveBeenCalledOnce();
});
it("clears a recovered read error without hiding an unrelated failed mutation", async () => {
  vi.mocked(powerApi.load).mockRejectedValueOnce(new Error("Read offline"));
  const { result } = renderHook(() => usePower(null, vi.fn()));
  await waitFor(() => expect(result.current.error).toContain("Read offline"));
  await act(async () => result.current.refresh());
  expect(result.current.error).toBe("");
  vi.mocked(powerApi.edit).mockRejectedValueOnce(new Error("Write rejected"));
  await act(async () =>
    result.current.run({ kind: "project", id: null, name: "One", notes: "" }),
  );
  await act(async () => result.current.refresh());
  expect(result.current.error).toContain("Write rejected");
});
it("does not show an obsolete initial-load error after a newer Studio refresh succeeds", async () => {
  let fail!: (e: Error) => void;
  vi.mocked(powerApi.load).mockReturnValueOnce(
    new Promise((_, reject) => {
      fail = reject;
    }),
  );
  const { result } = renderHook(() => usePower(null, vi.fn()));
  const fresh = {
    ...emptyPower,
    projects: [{ id: "new", name: "Latest", notes: "" }],
  };
  vi.mocked(powerApi.load).mockResolvedValueOnce(fresh);
  await act(async () => result.current.refresh());
  await act(async () => fail(new Error("Obsolete read failed")));
  expect(result.current.data).toEqual(fresh);
  expect(result.current.error).toBe("");
});
it("acknowledges a committed project even if refresh fails and still refreshes the catalogue", async () => {
  const reload = vi.fn(async () => undefined);
  const { result } = renderHook(() => usePower(null, reload));
  await waitFor(() => expect(powerApi.load).toHaveBeenCalledOnce());
  vi.mocked(powerApi.load).mockRejectedValueOnce(new Error("read offline"));
  let ok!: boolean;
  await act(async () => {
    ok = await result.current.run({
      kind: "project",
      id: null,
      name: "One",
      notes: "",
    });
  });
  expect(ok).toBe(true);
  expect(reload).toHaveBeenCalledOnce();
  expect(result.current.error).toMatch(/completed.*refresh/i);
  expect(powerApi.edit).toHaveBeenCalledOnce();
});
it("reports a repeated action instead of silently ignoring it and permits retry after failure", async () => {
  let fail!: (error: Error) => void;
  vi.mocked(powerApi.edit).mockReturnValueOnce(
    new Promise((_, reject) => {
      fail = reject;
    }),
  );
  const { result } = renderHook(() => usePower(null, vi.fn()));
  let first!: Promise<boolean>;
  act(() => {
    first = result.current.run({
      kind: "project",
      id: null,
      name: "One",
      notes: "",
    });
  });
  await act(async () => {
    expect(
      await result.current.run({
        kind: "project",
        id: null,
        name: "Two",
        notes: "",
      }),
    ).toBe(false);
  });
  expect(result.current.error).toMatch(/wait|finish/i);
  await act(async () => {
    fail(new Error("write failed"));
    expect(await first).toBe(false);
  });
  await act(async () => {
    expect(
      await result.current.run({
        kind: "project",
        id: null,
        name: "Retry",
        notes: "",
      }),
    ).toBe(true);
  });
  expect(powerApi.edit).toHaveBeenCalledTimes(2);
});
