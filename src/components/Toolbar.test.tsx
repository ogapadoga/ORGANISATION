import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Toolbar, type ToolbarProps } from "./Toolbar";
vi.mock("../features/name-editing/EditingModeToggles", () => ({
  EditingModeToggles: () => <button>Names</button>,
}));
function show() {
  const onSettings = vi.fn();
  render(
    <Toolbar
      {...({
        sections: [],
        onSettings,
        portraitCount: 0,
        query: "",
      } as unknown as ToolbarProps)}
    />,
  );
  const trigger = screen.getByText("Edit & tools");
  const disclosure = trigger.parentElement as HTMLDetailsElement;
  disclosure.open = true;
  return { trigger, disclosure, onSettings };
}
it("closes on Escape and focuses the disclosure trigger", () => {
  const { disclosure, trigger } = show();
  screen.getByRole("button", { name: "Catalogue settings" }).focus();
  fireEvent.keyDown(disclosure, { key: "Escape" });
  expect(disclosure.open).toBe(false);
  expect(trigger).toHaveFocus();
});
it("closes only on an outside pointerdown", () => {
  const { disclosure } = show();
  fireEvent.pointerDown(
    screen.getByRole("button", { name: "Catalogue settings" }),
  );
  expect(disclosure.open).toBe(true);
  fireEvent.pointerDown(document.body);
  expect(disclosure.open).toBe(false);
});
it("closes before an activated item opens its destination", () => {
  const { disclosure, onSettings } = show();
  onSettings.mockImplementation(() => expect(disclosure.open).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Catalogue settings" }));
  expect(onSettings).toHaveBeenCalledOnce();
});
