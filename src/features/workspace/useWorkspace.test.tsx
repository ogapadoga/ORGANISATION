import { act, fireEvent, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useWorkspace } from "./useWorkspace";
import { workspaceApi } from "./service";
vi.mock("./service", () => ({
  workspaceApi: { run: vi.fn(async () => "Saved") },
}));
it("routes Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z through the persistence barrier, leaving text editing alone", async () => {
  const flush = vi.fn(async () => {}),
    reload = vi.fn(async () => {});
  renderHook(() =>
    useWorkspace({
      reviews: [],
      catalogue: null,
      canvas: { stopMotion: vi.fn(), viewport: { width: 1200 } } as never,
      page: "portraits",
      tagId: null,
      query: "",
      onQuery: vi.fn(),
      onTagId: vi.fn(),
      navigate: vi.fn(),
      reload,
      flush,
      notice: vi.fn(),
      persist: vi.fn(),
    }),
  );
  for (const [key, shiftKey, kind] of [
    ["z", false, "undo"],
    ["y", false, "redo"],
    ["z", true, "redo"],
  ] as const) {
    await act(async () => {
      fireEvent.keyDown(document, { key, ctrlKey: true, shiftKey });
    });
    expect(workspaceApi.run).toHaveBeenLastCalledWith({ kind });
  }
  expect(flush).toHaveBeenCalledTimes(3);
  expect(reload).toHaveBeenCalledTimes(3);
  const input = document.createElement("input");
  document.body.append(input);
  fireEvent.keyDown(input, { key: "z", ctrlKey: true });
  expect(workspaceApi.run).toHaveBeenCalledTimes(3);
  input.remove();
  fireEvent.keyDown(document, { key: "z", ctrlKey: true, repeat: true });
  expect(workspaceApi.run).toHaveBeenCalledTimes(3);
});
