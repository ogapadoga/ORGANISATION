import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TagSettings } from "./TagSettings";
import { tagsApi } from "./service";
import type { Tag } from "./types";
vi.mock("./service", () => ({
  tagsApi: { moveToFolder: vi.fn(async () => {}), save: vi.fn() },
}));
it("moves an existing collection without rewriting its metadata and retries a failed refresh without repeating the move", async () => {
  const tag: Tag = {
    id: "t",
    name: "Spring",
    description: "Keep this",
    themeId: "minimal",
    overrides: {},
    slug: "spring",
    pinned: false,
    sortOrder: 4,
    createdAt: "",
    updatedAt: "",
  };
  const refresh = vi
    .fn()
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValue(undefined);
  const close = vi.fn();
  render(
    <TagSettings
      tag={tag}
      folders={[{ id: "f", name: "Editorial" }]}
      presets={[]}
      onSaved={refresh}
      onClose={close}
    />,
  );
  fireEvent.change(
    screen.getByRole("combobox", { name: "Collection folder" }),
    { target: { value: "f" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "Save collection" }));
  const retry = await screen.findByRole("button", { name: "Retry refresh" });
  expect(tagsApi.moveToFolder).toHaveBeenCalledWith("t", "f", null);
  fireEvent.click(retry);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(tagsApi.moveToFolder).toHaveBeenCalledTimes(1);
  expect(tagsApi.save).not.toHaveBeenCalled();
});
