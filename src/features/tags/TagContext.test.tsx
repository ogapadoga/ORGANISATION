import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TagContext, CardTags } from "./TagContext";
import type { Portrait } from "../../types/domain";
import type { Tag } from "./types";
it("tag chips navigate by stable ID, keep overflow management and do not open the folder", () => {
  const tags: Tag[] = Array.from({ length: 12 }, (_, i) => ({
    id: `t${i}`,
    name: `Tag ${i}`,
    description: "",
    slug: `tag-${i}`,
    themeId: "minimal",
    overrides: {},
    pinned: false,
    sortOrder: i,
    createdAt: "",
    updatedAt: "",
  }));
  const portrait: Portrait = {
    id: "p",
    displayName: "Anna",
    sectionId: "blush",
    notes: "",
    tagIds: tags.map((t) => t.id),
    thumbnailPath: null,
    linkedFolderPath: null,
    lastFolderStatus: null,
    lastOpenedAt: null,
    sortOrder: 0,
    createdAt: "",
    updatedAt: "",
  };
  const onOpen = vi.fn(),
    onManage = vi.fn(),
    folder = vi.fn();
  render(
    <TagContext.Provider
      value={{
        tags: new Map(tags.map((t) => [t.id, t])),
        visibility: "first",
        onOpen,
        onManage,
      }}
    >
      <div onDoubleClick={folder}>
        <CardTags portrait={portrait} />
      </div>
    </TagContext.Provider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Tag 0" }));
  expect(onOpen).toHaveBeenCalledWith("t0");
  fireEvent.doubleClick(screen.getByRole("button", { name: "Tag 0" }));
  expect(folder).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: "Manage all 12 collections for Anna" }),
  );
  expect(onManage).toHaveBeenCalledWith(portrait);
  expect(screen.getByText("+11")).toBeVisible();
});
