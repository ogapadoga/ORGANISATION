import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ActionsMenu } from "./ActionsMenu";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("opens beside the pointer, flips at edges, and stays inside a resized viewport", () => {
  vi.stubGlobal("innerWidth", 1024);
  vi.stubGlobal("innerHeight", 768);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 240, 400),
  );
  const actions = [{ label: "Edit portrait", run: vi.fn() }];
  const view = render(
    <ActionsMenu
      name="Person"
      position={{ x: 430, y: 45 }}
      actions={actions}
      onClose={vi.fn()}
    />,
  );
  const menu = screen.getByRole("menu");
  expect(menu).toHaveStyle({ position: "fixed", left: "436px", top: "51px" });
  view.rerender(
    <ActionsMenu
      name="Person"
      position={{ x: 1020, y: 760 }}
      actions={actions}
      onClose={vi.fn()}
    />,
  );
  expect(menu).toHaveStyle({ left: "774px", top: "354px" });
  vi.stubGlobal("innerWidth", 600);
  vi.stubGlobal("innerHeight", 500);
  fireEvent(window, new Event("resize"));
  expect(menu).toHaveStyle({ left: "352px", top: "92px" });
});

it("preserves keyboard navigation, disabled actions, activation and focus restoration", () => {
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  const run = vi.fn(),
    close = vi.fn();
  const view = render(
    <ActionsMenu
      name="Person"
      position={{ x: 50, y: 50 }}
      onClose={close}
      actions={[
        { label: "Unavailable", disabled: true, run: vi.fn() },
        { label: "Edit portrait", run },
        { label: "Manage collections", run: vi.fn() },
      ]}
    />,
  );
  expect(screen.getByRole("menuitem", { name: "Edit portrait" })).toHaveFocus();
  fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
  expect(
    screen.getByRole("menuitem", { name: "Manage collections" }),
  ).toHaveFocus();
  fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowUp" });
  fireEvent.click(screen.getByRole("menuitem", { name: "Edit portrait" }));
  expect(close).toHaveBeenCalledOnce();
  expect(run).toHaveBeenCalledOnce();
  view.unmount();
  expect(opener).toHaveFocus();
  opener.remove();
});

it("dismisses on an outside pointer without blocking another portrait, and cleans up its listener", () => {
  const close = vi.fn();
  const view = render(
    <ActionsMenu
      name="Person"
      position={{ x: 50, y: 50 }}
      onClose={close}
      actions={[]}
    />,
  );
  fireEvent.pointerDown(screen.getByRole("menu"));
  expect(close).not.toHaveBeenCalled();
  const outside = new PointerEvent("pointerdown", {
    bubbles: true,
    cancelable: true,
    button: 2,
  });
  document.body.dispatchEvent(outside);
  expect(close).toHaveBeenCalledOnce();
  expect(outside.defaultPrevented).toBe(false);
  view.unmount();
  fireEvent.pointerDown(document.body);
  expect(close).toHaveBeenCalledOnce();
});
