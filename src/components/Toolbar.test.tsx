import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Toolbar, type ToolbarProps } from "./Toolbar";
vi.mock("../features/name-editing/EditingModeToggles", () => ({
  EditingModeToggles: () => <button>Names</button>,
}));
function show(overrides: Partial<ToolbarProps> = {}) {
  const onSettings = vi.fn();
  render(
    <Toolbar
      {...({
        installation: { enabled: false, toggle: vi.fn() },
        naming: { enabled: false, toggle: vi.fn() },
        linking: { enabled: false, toggle: vi.fn() },
        sections: [],
        onSettings,
        portraitCount: 0,
        query: "",
        ...overrides,
      } as unknown as ToolbarProps)}
    />,
  );
  const trigger = screen.getByText("Tools");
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
it("keeps history visible and disables unavailable Undo and Redo", () => {
  const onUndo = vi.fn(),
    onRedo = vi.fn();
  const { disclosure } = show({
    workspace: {
      history: [{ applied: true }],
      busy: false,
      onUndo,
      onRedo,
    } as unknown as NonNullable<ToolbarProps["workspace"]>,
  });
  disclosure.open = false;
  expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Redo" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(onUndo).toHaveBeenCalledOnce();
  expect(onRedo).not.toHaveBeenCalled();
});
it("shows the Gallery Wall toggle with its pressed state", () => {
  const onDisplay = vi.fn();
  const { disclosure } = show({ display: "wall", onDisplay });
  disclosure.open = false;
  const button = screen.getByRole("button", { name: "Gallery Wall" });
  expect(button).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(button);
  expect(onDisplay).toHaveBeenCalledOnce();
});
