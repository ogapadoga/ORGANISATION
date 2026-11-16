import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Modal } from "./Modal";

it("focuses a React autoFocus field after showModal changes focus", () => {
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(
    function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
      this.querySelector<HTMLButtonElement>("button")?.focus();
    },
  );
  render(
    <Modal title="Edit" onClose={vi.fn()}>
      <input aria-label="Name" autoFocus />
    </Modal>,
  );
  expect(screen.getByLabelText("Name")).toHaveFocus();
  vi.restoreAllMocks();
});
it("prefers the marked safe action over a destructive dialog field", () => {
  render(
    <Modal title="Delete" onClose={vi.fn()}>
      <input aria-label="Confirmation" />
      <button autoFocus data-autofocus>
        Cancel
      </button>
      <button>Delete</button>
    </Modal>,
  );
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
});
it("falls back to the first field and then the close button", () => {
  const view = render(
    <Modal title="Edit" onClose={vi.fn()}>
      <textarea aria-label="Body" />
    </Modal>,
  );
  expect(screen.getByLabelText("Body")).toHaveFocus();
  view.unmount();
  const close = vi.fn();
  render(
    <Modal title="Empty" onClose={close}>
      <p>Nothing to edit</p>
    </Modal>,
  );
  expect(screen.getByRole("button", { name: "Close dialog" })).toHaveFocus();
  fireEvent(
    screen.getByRole("dialog"),
    new Event("cancel", { cancelable: true }),
  );
  expect(close).toHaveBeenCalledOnce();
});
