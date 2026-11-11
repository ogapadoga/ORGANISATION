import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PhotosPerRowControl } from "./PhotosPerRowControl";
import { startScrubbyZoom } from "./scrubbyZoom";
import { startSpacePan } from "./spacePan";

it("applies valid row counts immediately and Auto restores automatic density", () => {
  const change = vi.fn();
  const view = render(
    <PhotosPerRowControl
      name="Blush"
      value={null}
      resolved={5}
      onChange={change}
    />,
  );
  const input = screen.getByRole("spinbutton", {
    name: "Photos per row for Blush",
  });
  expect(input).toHaveValue(null);
  expect(input).toHaveAttribute("placeholder", "5");
  fireEvent.change(input, { target: { value: "7" } });
  expect(change).toHaveBeenLastCalledWith(7);
  view.rerender(
    <PhotosPerRowControl
      name="Blush"
      value={7}
      resolved={7}
      onChange={change}
    />,
  );
  fireEvent.blur(input);
  expect(input).toHaveValue(7);
  fireEvent.click(
    screen.getByRole("button", {
      name: "Use automatic photos per row for Blush",
    }),
  );
  expect(change).toHaveBeenLastCalledWith(null);
});

it("allows temporary empty input without saving invalid values and restores the current count on blur", () => {
  const change = vi.fn();
  render(
    <PhotosPerRowControl
      name="Powder"
      value={7}
      resolved={7}
      onChange={change}
    />,
  );
  const input = screen.getByRole("spinbutton");
  for (const value of ["", "0", "25", "2.5", "-1"])
    fireEvent.change(input, { target: { value } });
  expect(change).not.toHaveBeenCalled();
  expect(input).toHaveAttribute("aria-invalid", "true");
  fireEvent.blur(input);
  expect(input).toHaveValue(7);
  expect(input).not.toHaveAttribute("aria-invalid");
  input.focus();
  fireEvent.wheel(input, { deltaY: 100 });
  expect(input).not.toHaveFocus();
  expect(change).not.toHaveBeenCalled();
});

it("keeps Auto usable with zoom and hand tools active instead of starting a canvas gesture", () => {
  const change = vi.fn();
  const view = render(
    <main data-testid="canvas">
      <PhotosPerRowControl
        name="Blush"
        value={5}
        resolved={5}
        onChange={change}
      />
    </main>,
  );
  const gallery = screen.getByTestId("canvas");
  const zoomBegin = vi.fn();
  const stopZoom = startScrubbyZoom(gallery, () => 72, {
    begin: zoomBegin,
    change: vi.fn(),
    end: vi.fn(),
  });
  const stopHand = startSpacePan(gallery);
  gallery.dispatchEvent(new PointerEvent("pointerenter"));
  const auto = screen.getByRole("button", {
    name: "Use automatic photos per row for Blush",
  });
  for (const hand of [false, true]) {
    if (hand) fireEvent.keyDown(document, { key: " " });
    const down = new PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId: 1,
    });
    auto.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    expect(gallery).not.toHaveClass("is-space-dragging", "is-scrub-dragging");
    fireEvent.click(auto);
  }
  expect(change.mock.calls).toEqual([[null], [null]]);
  expect(zoomBegin).not.toHaveBeenCalled();
  fireEvent.keyUp(document, { key: " " });
  stopHand();
  stopZoom();
  view.unmount();
});
