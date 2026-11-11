import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { Section } from "../types/domain";
import { DeleteCategoryDialog } from "./DeleteCategoryDialog";
afterEach(cleanup);
const sections: Section[] = ["blush", "powder", "cream"].map(
  (id, position) => ({
    id,
    name: id,
    color: "#ffffff",
    position,
    isVisible: true,
    createdAt: "",
    updatedAt: "",
  }),
);
function unlockDeletion() {
  fireEvent.change(screen.getByLabelText("Type Delete"), {
    target: { value: "Delete" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Continue to confirmation" }),
  );
}
it("requires an explicit destination, keeps files, and cancels without deletion", () => {
  const remove = vi.fn(),
    close = vi.fn();
  render(
    <DeleteCategoryDialog
      section={sections[0]}
      sections={sections}
      count={34}
      onDelete={remove}
      onClose={close}
    />,
  );
  unlockDeletion();
  expect(
    screen.getByRole("button", { name: "Delete category" }),
  ).toBeDisabled();
  expect(screen.getByText(/No files will be deleted/)).toBeTruthy();
  expect(
    screen.getByRole("combobox").querySelector('option[value="blush"]'),
  ).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(close).toHaveBeenCalledOnce();
  expect(remove).not.toHaveBeenCalled();
});
it("preserves selected destination and allows retry after a failed transaction", async () => {
  const remove = vi
      .fn()
      .mockRejectedValueOnce(new Error("The category changed"))
      .mockResolvedValueOnce(undefined),
    close = vi.fn();
  render(
    <DeleteCategoryDialog
      section={sections[0]}
      sections={sections}
      count={34}
      onDelete={remove}
      onClose={close}
    />,
  );
  unlockDeletion();
  fireEvent.change(screen.getByRole("combobox"), {
    target: { value: "powder" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Delete category" }));
  await screen.findByRole("alert");
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole("combobox")).toHaveValue("powder");
  fireEvent.click(screen.getByRole("button", { name: "Delete category" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(remove).toHaveBeenLastCalledWith("powder");
});
it("deletes an empty category without needing a destination", async () => {
  const remove = vi.fn().mockResolvedValue(undefined),
    close = vi.fn();
  render(
    <DeleteCategoryDialog
      section={sections[0]}
      sections={sections}
      count={0}
      onDelete={remove}
      onClose={close}
    />,
  );
  unlockDeletion();
  expect(screen.queryByRole("combobox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Delete category" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(remove).toHaveBeenCalledWith(null);
});
