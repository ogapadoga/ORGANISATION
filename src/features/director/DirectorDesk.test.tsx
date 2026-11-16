import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DirectorDesk } from "./DirectorDesk";
import { director } from "./service";
import { newBoard, newNode } from "./model";
vi.mock("./service", () => ({
  director: {
    load: vi.fn(async () => []),
    save: vi.fn(),
    history: vi.fn(),
    remove: vi.fn(),
    image: vi.fn(),
  },
}));
it("retains rejected item edits and blocks board navigation until edits are applied or cancelled", async () => {
  const node = newNode("note", 50, 60),
    board = { ...newBoard("Campaign"), nodes: [node] };
  vi.mocked(director.load).mockResolvedValueOnce([
    { document: board, revision: 1, canUndo: false, canRedo: false },
  ]);
  vi.mocked(director.save).mockRejectedValueOnce("Disk full");
  const close = vi.fn();
  render(
    <DirectorDesk
      people={[]}
      onClose={close}
      onPortrait={vi.fn()}
      onFolder={vi.fn()}
    />,
  );
  fireEvent.click(await screen.findByRole("button", { name: /Campaign/ }));
  fireEvent.keyDown(
    screen.getByRole("button", { name: "Board note New idea" }),
    { key: "Enter" },
  );
  fireEvent.click(screen.getByRole("button", { name: "Edit selected" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Item notes" }), {
    target: { value: "Keep this thought" },
  });
  expect(
    screen.getByRole("button", { name: "Back to portraits" }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
  await screen.findByText("Disk full");
  expect(screen.getByRole("textbox", { name: "Item notes" })).toHaveValue(
    "Keep this thought",
  );
  fireEvent(
    screen.getByRole("dialog", { name: "Director’s Desk" }),
    new Event("cancel", { cancelable: true }),
  );
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel editing" }));
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Back to portraits" }),
    ).toBeEnabled(),
  );
  expect(close).not.toHaveBeenCalled();
});

it("closes through the existing callback on native Escape cancellation", async () => {
  const close = vi.fn();
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  const view = render(
    <DirectorDesk
      people={[]}
      onClose={close}
      onPortrait={vi.fn()}
      onFolder={vi.fn()}
    />,
  );
  await screen.findByRole("button", { name: "Back to portraits" });
  fireEvent(
    screen.getByRole("dialog", { name: "Director’s Desk" }),
    new Event("cancel", { cancelable: true }),
  );
  expect(close).toHaveBeenCalledOnce();
  const dialog = screen.getByRole("dialog") as HTMLDialogElement;
  const restoreFocus = vi.spyOn(opener, "focus").mockImplementation(() => {
    expect(dialog.open).toBe(false);
  });
  view.unmount();
  expect(restoreFocus).toHaveBeenCalledOnce();
  restoreFocus.mockRestore();
  opener.remove();
});
