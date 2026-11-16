import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Notifications } from "./Notifications";
import { notifications, setNotice } from "../state/notifications";
beforeEach(() => {
  vi.useFakeTimers();
  notifications.clear();
});
afterEach(() => {
  notifications.clear();
  vi.useRealTimers();
});
it("keeps the adapter and expires info and success at five seconds", () => {
  render(<Notifications />);
  act(() => {
    setNotice("Info");
    setNotice("Saved", "success");
  });
  act(() => vi.advanceTimersByTime(4999));
  expect(screen.getByText("Info")).toBeVisible();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.queryByText("Info")).toBeNull();
  expect(screen.queryByText("Saved")).toBeNull();
});
it("pauses the remaining time for overlapping hover and focus", () => {
  render(<Notifications />);
  act(() => setNotice("Wait"));
  act(() => vi.advanceTimersByTime(2000));
  const close = screen.getByRole("button", {
    name: "Dismiss info notification",
  });
  const toast = close.parentElement!;
  fireEvent.mouseEnter(toast);
  fireEvent.focus(close);
  act(() => vi.advanceTimersByTime(6000));
  fireEvent.mouseLeave(toast);
  act(() => vi.advanceTimersByTime(6000));
  expect(screen.getByText("Wait")).toBeVisible();
  fireEvent.blur(close);
  act(() => vi.advanceTimersByTime(2999));
  expect(screen.getByText("Wait")).toBeVisible();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.queryByText("Wait")).toBeNull();
});
it("keeps warnings/errors and queues overflow without losing persistent messages", () => {
  render(<Notifications />);
  act(() => {
    setNotice("Error one", "error");
    setNotice("Warning", "warning");
    setNotice("Error two", "error");
    setNotice("Queued", "success");
  });
  expect(screen.getAllByRole("button")).toHaveLength(3);
  expect(screen.getAllByRole("alert")[0]).toHaveAttribute(
    "aria-live",
    "assertive",
  );
  expect(screen.queryByText("Queued")).toBeNull();
  act(() => vi.advanceTimersByTime(20000));
  expect(screen.getByText("Warning")).toBeVisible();
  fireEvent.click(
    screen.getAllByRole("button", { name: "Dismiss error notification" })[0],
  );
  expect(screen.getByText("Queued")).toBeVisible();
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.queryByText("Queued")).toBeNull();
});
