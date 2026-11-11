import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { DeleteAllDialog } from "./DeleteAllDialog";
import { catalogue } from "../../services/catalogue";
import type { DeleteAllResult, DeleteReview } from "./types";

vi.mock("../../services/catalogue", () => ({
  catalogue: { deleteAll: vi.fn() },
}));
const review: DeleteReview = {
  scope: { kind: "category", id: "powder" },
  name: "Powder",
  expectedIds: ["a", "b"],
};
const result: DeleteAllResult = {
  deletedCount: 2,
  safetyBackup: {
    id: "safety-1",
    path: "backup.organisation-backup",
    fileName: "backup.organisation-backup",
    createdAt: 1,
    size: 100,
    kind: "safety",
    portraitCount: 3,
    boardCount: 0,
    tagCount: 1,
    feedbackCount: 0,
    linkedFolderCount: 0,
    imageCount: 1,
    missingManagedFiles: 0,
    formatVersion: 1,
    integrity: "verified",
  },
};
const beforeDelete = vi.fn<() => Promise<void>>(),
  deleted = vi.fn<() => Promise<void>>(),
  close = vi.fn();
const dialog = () => screen.getByRole("dialog");
const submit = () => screen.getByRole("button", { name: "Delete all" });
function ready() {
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByLabelText("Deletion password"), {
    target: { value: "jjk66nkn" },
  });
}
function renderDialog(scopeReview = review) {
  const view = render(
    <DeleteAllDialog
      review={scopeReview}
      beforeDelete={beforeDelete}
      onDeleted={deleted}
      onClose={close}
    />,
  );
  fireEvent.change(screen.getByLabelText("Type Delete"), {
    target: { value: "Delete" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Continue to confirmation" }),
  );
  return view;
}
beforeEach(() => {
  vi.clearAllMocks();
  beforeDelete.mockResolvedValue(undefined);
  deleted.mockResolvedValue(undefined);
  vi.mocked(catalogue.deleteAll).mockResolvedValue(result);
});

it("requires password and acknowledgement, describes the exact scope, and cancels without deleting", () => {
  renderDialog();
  expect(dialog()).toHaveTextContent("2 portraits");
  expect(dialog()).toHaveTextContent("Powder");
  expect(dialog()).toHaveTextContent("including other collections");
  expect(screen.getByLabelText("Deletion password")).toHaveAttribute(
    "type",
    "password",
  );
  expect(submit()).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Deletion password"), {
    target: { value: "jjk66nkn" },
  });
  expect(submit()).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(submit()).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(close).toHaveBeenCalledOnce();
  expect(catalogue.deleteAll).not.toHaveBeenCalled();
});

it("sends the frozen IDs and password to native validation, blocks duplicate submits and refreshes on success", async () => {
  let finish!: (value: DeleteAllResult) => void;
  vi.mocked(catalogue.deleteAll).mockImplementationOnce(
    () =>
      new Promise<DeleteAllResult>((resolve) => {
        finish = resolve;
      }),
  );
  renderDialog();
  ready();
  fireEvent.click(submit());
  await waitFor(() =>
    expect(catalogue.deleteAll).toHaveBeenCalledExactlyOnceWith(
      review.scope,
      "jjk66nkn",
      ["a", "b"],
    ),
  );
  expect(screen.getByLabelText("Deletion password")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Working…" })).toBeDisabled();
  fireEvent.submit(dialog().querySelector("form")!);
  fireEvent(dialog(), new Event("cancel", { cancelable: true }));
  expect(close).not.toHaveBeenCalled();
  expect(catalogue.deleteAll).toHaveBeenCalledTimes(1);
  await act(async () => finish(result));
  expect(deleted).toHaveBeenCalledExactlyOnceWith(result);
  expect(close).toHaveBeenCalledOnce();
});

it("reports wrong passwords and backup failures without closing, and requires password entry again to retry", async () => {
  vi.mocked(catalogue.deleteAll)
    .mockRejectedValueOnce("Incorrect password. Nothing was deleted.")
    .mockRejectedValueOnce(
      "The recovery backup could not be created. Nothing was deleted.",
    );
  renderDialog();
  ready();
  fireEvent.click(submit());
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Incorrect password",
  );
  expect(submit()).toBeDisabled();
  expect(deleted).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Deletion password"), {
    target: { value: "jjk66nkn" },
  });
  fireEvent.click(submit());
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent(
      "backup could not be created",
    ),
  );
  expect(close).not.toHaveBeenCalled();
  expect(deleted).not.toHaveBeenCalled();
});

it("does not retry an already committed deletion if refreshing fails", async () => {
  deleted.mockRejectedValueOnce(new Error("Refresh unavailable"));
  renderDialog({
    ...review,
    scope: { kind: "collection", id: "tag-a" },
    name: "Collection A",
  });
  ready();
  fireEvent.click(submit());
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The portraits were deleted and a recovery backup was saved.",
  );
  expect(submit()).toBeDisabled();
  fireEvent.submit(dialog().querySelector("form")!);
  expect(catalogue.deleteAll).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(close).toHaveBeenCalledOnce();
});
