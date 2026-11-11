import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useProfileActivation } from "./useProfileActivation";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
function setup() {
  vi.useFakeTimers();
  const card = document.createElement("article");
  document.body.append(card);
  vi.spyOn(card, "getClientRects").mockReturnValue({
    length: 1,
  } as DOMRectList);
  const open = vi.fn();
  const hook = renderHook(
    ({ enabled }) => useProfileActivation(enabled, 700, open),
    { initialProps: { enabled: true } },
  );
  return { card, open, ...hook };
}
it("waits for the system double-click interval and opens only the latest portrait", () => {
  const { card, open, result } = setup();
  act(() => {
    result.current?.request("first", card);
    vi.advanceTimersByTime(500);
  });
  expect(open).not.toHaveBeenCalled();
  act(() => {
    result.current?.request("second", card);
    vi.advanceTimersByTime(730);
  });
  expect(open).toHaveBeenCalledExactlyOnceWith("second");
});
it("double-click cancellation, scrolling and editing-mode changes suppress pending profiles", () => {
  const { card, open, result, rerender } = setup();
  act(() => {
    result.current?.request("first", card);
    result.current?.cancel();
    vi.advanceTimersByTime(900);
  });
  expect(open).not.toHaveBeenCalled();
  act(() => {
    result.current?.request("first", card);
    document.dispatchEvent(new Event("wheel"));
    vi.advanceTimersByTime(900);
  });
  expect(open).not.toHaveBeenCalled();
  act(() => result.current?.request("first", card));
  rerender({ enabled: false });
  act(() => vi.advanceTimersByTime(900));
  expect(result.current).toBeUndefined();
  expect(open).not.toHaveBeenCalled();
});
it("does not open a detached portrait or a profile over another dialog", () => {
  const { card, open, result } = setup();
  act(() => {
    result.current?.request("first", card);
    card.remove();
    vi.advanceTimersByTime(900);
  });
  expect(open).not.toHaveBeenCalled();
  document.body.append(card);
  const dialog = document.createElement("dialog");
  dialog.setAttribute("open", "");
  document.body.append(dialog);
  act(() => {
    result.current?.request("first", card);
    vi.advanceTimersByTime(900);
  });
  expect(open).not.toHaveBeenCalled();
});
it("automatic focus scrolling does not cancel the user's profile click", () => {
  const { card, open, result } = setup();
  act(() => {
    result.current?.request("first", card);
    document.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(730);
  });
  expect(open).toHaveBeenCalledExactlyOnceWith("first");
});
it("keyboard entry opens immediately and unmount clears delayed activation", () => {
  const { card, open, result, unmount } = setup();
  act(() => result.current?.open("keyboard"));
  expect(open).toHaveBeenCalledExactlyOnceWith("keyboard");
  act(() => result.current?.request("first", card));
  unmount();
  act(() => vi.advanceTimersByTime(900));
  expect(open).toHaveBeenCalledTimes(1);
});
