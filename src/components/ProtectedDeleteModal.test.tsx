import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ProtectedDeleteModal } from "./ProtectedDeleteModal";
import { DeleteDialog } from "./DeleteDialog";
import { ConfirmAction } from "../features/workspace/common";
import { ConfirmButton } from "../features/power/ProfileExtras";

function unlock() {
  fireEvent.change(screen.getByLabelText("Type Delete"), {
    target: { value: "Delete" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Continue to confirmation" }),
  );
}
it("rejects blanks, wrong case and padded text, including forced form submits", () => {
  const remove = vi.fn();
  render(
    <DeleteDialog name="Portrait A" onDelete={remove} onClose={vi.fn()} />,
  );
  for (const word of ["", "delete", "DELETE", " Delete", "Delete ", "wrong"]) {
    fireEvent.change(screen.getByLabelText("Type Delete"), {
      target: { value: word },
    });
    expect(
      screen.getByRole("button", { name: "Continue to confirmation" }),
    ).toBeDisabled();
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    expect(screen.queryByRole("button", { name: "Delete card" })).toBeNull();
    expect(remove).not.toHaveBeenCalled();
  }
});
it("opens a separate final confirmation and never deletes merely by typing Delete", async () => {
  const remove = vi.fn(async () => true),
    close = vi.fn();
  render(<DeleteDialog name="Portrait A" onDelete={remove} onClose={close} />);
  const first = screen.getByRole("dialog");
  unlock();
  expect(first).not.toBeInTheDocument();
  expect(
    screen.getByRole("dialog", { name: "Delete portrait card?" }),
  ).toBeVisible();
  expect(screen.queryByLabelText("Type Delete")).toBeNull();
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Delete card" }));
  await waitFor(() => expect(remove).toHaveBeenCalledOnce());
  expect(close).toHaveBeenCalledOnce();
});
it("Cancel at either stage and reopening require the word again", () => {
  const remove = vi.fn();
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>Open delete</button>
        {open && (
          <DeleteDialog
            name="A"
            onDelete={remove}
            onClose={() => setOpen(false)}
          />
        )}
      </>
    );
  }
  render(<Harness />);
  fireEvent.click(screen.getByText("Open delete"));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByText("Open delete"));
  unlock();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByText("Open delete"));
  expect(screen.getByLabelText("Type Delete")).toHaveValue("");
  expect(
    screen.getByRole("button", { name: "Continue to confirmation" }),
  ).toBeDisabled();
  expect(remove).not.toHaveBeenCalled();
});
it("Escape closes the typing dialog without advancing or deleting", () => {
  const close = vi.fn();
  render(
    <ProtectedDeleteModal title="Delete selected?" onClose={close}>
      <button>Final delete</button>
    </ProtectedDeleteModal>,
  );
  fireEvent(
    screen.getByRole("dialog"),
    new Event("cancel", { cancelable: true }),
  );
  expect(close).toHaveBeenCalledOnce();
  expect(screen.queryByText("Final delete")).toBeNull();
});
it("protected batch confirmations require both stages while ordinary edits keep their existing confirmation", async () => {
  const run = vi.fn(async () => true);
  const { unmount } = render(
    <ConfirmAction
      title="Delete 3 selected portraits?"
      deleteProtection
      busy={false}
      onClose={vi.fn()}
      onConfirm={run}
    >
      3 portraits
    </ConfirmAction>,
  );
  expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  unlock();
  expect(run).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(run).toHaveBeenCalledOnce());
  unmount();
  render(
    <ConfirmAction
      title="Edit names?"
      busy={false}
      onClose={vi.fn()}
      onConfirm={run}
    >
      3 portraits
    </ConfirmAction>,
  );
  expect(screen.queryByLabelText("Type Delete")).toBeNull();
  expect(screen.getByRole("button", { name: "Confirm" })).toBeVisible();
});
it("Studio delete dialogs do not submit surrounding forms or run before final confirmation", () => {
  const save = vi.fn(),
    remove = vi.fn();
  render(
    <form onSubmit={save}>
      <ConfirmButton deleteProtection onConfirm={remove}>
        Delete project
      </ConfirmButton>
    </form>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Delete project" }));
  expect(save).not.toHaveBeenCalled();
  unlock();
  expect(remove).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  expect(remove).toHaveBeenCalledOnce();
  expect(save).not.toHaveBeenCalled();
});
