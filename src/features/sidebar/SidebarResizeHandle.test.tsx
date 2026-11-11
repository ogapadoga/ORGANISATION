import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { sidebarWidth, SidebarResizeHandle } from "./SidebarResizeHandle";
it("retains the original responsive defaults and validates stored sidebar widths", () => {
  expect(sidebarWidth(undefined, 1180)).toBe(208);
  expect(sidebarWidth(undefined, 1920)).toBe(236);
  for (const value of [0, 421, 200.5, "300", null])
    expect(sidebarWidth(value, 1920)).toBe(236);
  expect(sidebarWidth(180, 1180)).toBe(180);
  expect(sidebarWidth(420, 1920)).toBe(420);
});
it("offers keyboard resizing with bounded edges and large steps without moving the canvas", () => {
  const width = vi.fn(),
    flush = vi.fn(),
    begin = vi.fn();
  render(
    <SidebarResizeHandle
      width={236}
      onWidth={width}
      onFlush={flush}
      onBegin={begin}
    />,
  );
  const handle = screen.getByRole("separator", { name: "Resize sidebar" });
  fireEvent.keyDown(handle, { key: "ArrowRight" });
  expect(width).toHaveBeenLastCalledWith(244);
  fireEvent.keyDown(handle, { key: "ArrowLeft", shiftKey: true });
  expect(width).toHaveBeenLastCalledWith(212);
  fireEvent.keyDown(handle, { key: "End" });
  expect(width).toHaveBeenLastCalledWith(420);
  fireEvent.keyDown(handle, { key: "Home" });
  expect(width).toHaveBeenLastCalledWith(180);
  expect(flush).toHaveBeenCalledTimes(4);
  expect(begin).toHaveBeenCalledTimes(4);
});
