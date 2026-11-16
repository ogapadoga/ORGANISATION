import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useAppActions } from "./useAppActions";
import { useAppDialogs } from "./useAppDialogs";
import { useWindowWidth } from "./useWindowWidth";
import type { Portrait, Section } from "../types/domain";
const section: Section = {
  id: "a",
  name: "A",
  color: "#ffffff",
  position: 0,
  isVisible: true,
  createdAt: "",
  updatedAt: "",
};
const portrait: Portrait = {
  id: "one",
  sectionId: "a",
  displayName: "One",
  thumbnailPath: null,
  linkedFolderPath: null,
  notes: "",
  sortOrder: 0,
  lastFolderStatus: null,
  lastOpenedAt: null,
  createdAt: "",
  updatedAt: "",
  tagIds: ["tag"],
};
function setup() {
  const options: Parameters<typeof useAppActions>[0] = {
    data: {
      sections: [section],
      portraits: [
        portrait,
        { ...portrait, id: "two", sectionId: "b", tagIds: [] },
      ],
      settings: {},
    },
    theme: "light",
    persist: vi.fn(),
    flushSettings: vi.fn(async () => undefined),
    setSettings: vi.fn(),
    setStudio: vi.fn(),
    navigate: vi.fn(),
    canvas: { stopMotion: vi.fn() },
    profileActivation: { request: vi.fn(), open: vi.fn(), cancel: vi.fn() },
    setProfileId: vi.fn(),
    setEditingMode: vi.fn(),
    setZoomTool: vi.fn(),
    setColourSection: vi.fn(),
    setMomentumOpen: vi.fn(),
    setDeleteReview: vi.fn(),
    focus: "a",
    windowWidth: 1520,
    flushSettingsInBackground: vi.fn(),
  };
  return { options, ...renderHook(() => useAppActions(options)) };
}
it("opens settings only after its write barrier completes", async () => {
  const { options, result } = setup();
  let finish!: () => void;
  vi.mocked(options.flushSettings).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  act(() => result.current.openSettings());
  expect(options.setSettings).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(options.setSettings).toHaveBeenCalledWith(true);
});
it("keeps settings closed after a failed flush and allows retry", async () => {
  const { options, result } = setup();
  vi.mocked(options.flushSettings).mockRejectedValueOnce(new Error("disk"));
  await act(async () => result.current.openSettings());
  expect(options.setSettings).not.toHaveBeenCalled();
  await act(async () => result.current.openSettings());
  expect(options.setSettings).toHaveBeenCalledWith(true);
});
it("sets the Studio destination before requesting navigation", () => {
  const { options, result } = setup();
  result.current.openStudio("smart", "room");
  expect(options.setStudio).toHaveBeenCalledWith({
    tab: "smart",
    roomId: "room",
  });
  expect(options.navigate).toHaveBeenCalledWith("power");
  expect(vi.mocked(options.setStudio).mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(options.navigate).mock.invocationCallOrder[0],
  );
  result.current.openStudio();
  expect(options.setStudio).toHaveBeenLastCalledWith({
    tab: "projects",
    roomId: undefined,
  });
});
it("toggles only interface preferences in either theme", () => {
  const { options, result, rerender } = setup();
  result.current.toggleTheme();
  expect(options.persist).toHaveBeenLastCalledWith({
    ui_theme: "dark",
    ui_palette: "minimal",
  });
  options.theme = "dark";
  rerender();
  result.current.toggleTheme();
  expect(options.persist).toHaveBeenLastCalledWith({
    ui_theme: "light",
    ui_palette: "minimal",
  });
});
it("keeps sidebar motion cancellation ahead of persistence and defers width flushes", () => {
  const { options, result } = setup();
  result.current.sidebar.onToggle();
  expect(options.canvas.stopMotion).toHaveBeenCalledOnce();
  expect(options.persist).toHaveBeenCalledWith({ sidebar_collapsed: true });
  expect(
    vi.mocked(options.canvas.stopMotion).mock.invocationCallOrder[0],
  ).toBeLessThan(vi.mocked(options.persist).mock.invocationCallOrder[0]);
  result.current.sidebar.onWidth(240);
  expect(options.persist).toHaveBeenLastCalledWith(
    { sidebar_width: 240 },
    [],
    true,
  );
  result.current.sidebar.onBegin();
  expect(options.profileActivation?.cancel).toHaveBeenCalledOnce();
  result.current.sidebar.onFlush();
  expect(options.flushSettingsInBackground).toHaveBeenCalledOnce();
});
it("prepares delete review for the exact focused category or collection", () => {
  const { options, result } = setup();
  result.current.deleteAllInFocus();
  expect(options.setDeleteReview).toHaveBeenLastCalledWith({
    scope: { kind: "category", id: "a" },
    name: "A",
    expectedIds: ["one"],
  });
  expect(options.setProfileId).toHaveBeenCalledWith(null);
  expect(options.setEditingMode).toHaveBeenCalledWith(null);
  expect(options.setZoomTool).toHaveBeenCalledWith(false);
  expect(options.setColourSection).toHaveBeenCalledWith(null);
  expect(options.setMomentumOpen).toHaveBeenCalledWith(false);
  result.current.reviewDeleteAll({ kind: "collection", id: "tag" }, "Tag");
  expect(options.setDeleteReview).toHaveBeenLastCalledWith({
    scope: { kind: "collection", id: "tag" },
    name: "Tag",
    expectedIds: ["one"],
  });
});
it("does not open deletion for an empty scope or missing focus", () => {
  const { options, result, rerender } = setup();
  result.current.reviewDeleteAll({ kind: "category", id: "empty" }, "Empty");
  options.focus = null;
  rerender();
  result.current.deleteAllInFocus();
  expect(options.setDeleteReview).not.toHaveBeenCalled();
  expect(options.profileActivation?.cancel).not.toHaveBeenCalled();
});
it("keeps independent dialogs and stable callbacks when reducer state changes", () => {
  const { result } = renderHook(() => useAppDialogs());
  const close = result.current.setProfileId;
  act(() => {
    result.current.setProfileId("one");
    result.current.setEditing(null);
    result.current.setSettings(true);
  });
  expect(result.current.profileId).toBe("one");
  expect(result.current.editing).toBeNull();
  expect(result.current.settings).toBe(true);
  expect(result.current.setProfileId).toBe(close);
  act(() => result.current.setEditing(undefined));
  expect(result.current.editing).toBeUndefined();
  expect(result.current.profileId).toBe("one");
});
it("subscribes to viewport width changes and cleans up its listener", () => {
  const initial = window.innerWidth;
  const remove = vi.spyOn(window, "removeEventListener");
  const { result, unmount } = renderHook(() => useWindowWidth());
  act(() => {
    window.innerWidth = 1180;
    window.dispatchEvent(new Event("resize"));
  });
  expect(result.current).toBe(1180);
  unmount();
  expect(remove).toHaveBeenCalledWith("resize", expect.any(Function));
  window.innerWidth = initial;
  remove.mockRestore();
});
