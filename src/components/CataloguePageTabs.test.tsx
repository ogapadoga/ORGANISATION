import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CataloguePageTabs } from "./CataloguePageTabs";
import { defaultSections, makeFixtures } from "../services/fixtures";
import { mainCatalogue, pageCatalogue } from "../state/cataloguePages";

it("keeps switch controls disabled until the selected page finishes saving", async () => {
  let acknowledge!: () => void;
  const onSwitch = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        acknowledge = resolve;
      }),
  );
  render(
    <CataloguePageTabs
      active="main"
      pages={[mainCatalogue, { id: "another", name: "Casting" }]}
      onSwitch={onSwitch}
      onCreate={vi.fn()}
      onAddColumn={vi.fn()}
    />,
  );
  const target = screen.getByRole("button", { name: "Casting" });
  fireEvent.click(target);
  expect(onSwitch).toHaveBeenCalledWith("another");
  expect(target).toBeDisabled();
  expect(screen.getByRole("button", { name: "Main catalogue" })).toBeDisabled();
  await act(async () => acknowledge());
  expect(target).toBeEnabled();
});

it("shows the original catalogue for legacy libraries and after undoing the active page", () => {
  const portraits = makeFixtures(4);
  const original = { settings: {}, sections: defaultSections, portraits };
  expect(pageCatalogue(original).portraits).toEqual(portraits);
  const section = { ...defaultSections[0], id: "another--blush" };
  const portrait = { ...portraits[0], id: "new", sectionId: section.id };
  const library = {
    ...original,
    settings: { active_catalogue_page: "another" },
    pages: [mainCatalogue, { id: "another", name: "Casting" }],
    sections: [...defaultSections, section],
    portraits: [...portraits, portrait],
  };
  expect(pageCatalogue(library).portraits).toEqual([portrait]);
  expect(pageCatalogue(library).sections).toEqual([section]);
  expect(
    pageCatalogue({ ...library, pages: [mainCatalogue] }).portraits,
  ).toEqual(portraits);
});

function renderSettings(
  active: string,
  activePortraitCount: number,
  onRename = vi.fn(async () => true),
  onDelete = vi.fn(async () => true),
) {
  render(
    <CataloguePageTabs
      active={active}
      activePortraitCount={activePortraitCount}
      pages={[mainCatalogue, { id: "another", name: "Casting" }]}
      onSwitch={vi.fn()}
      onCreate={vi.fn()}
      onRename={onRename}
      onDelete={onDelete}
      onAddColumn={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Page settings/ }));
  return { onRename, onDelete };
}

it("renames the active page from Page settings", async () => {
  const { onRename } = renderSettings("another", 0);
  const save = screen.getByRole("button", { name: "Save name" });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Page name"), {
    target: { value: "  Spring casting " },
  });
  await act(async () => fireEvent.click(save));
  expect(onRename).toHaveBeenCalledWith("another", "Spring casting");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("deletes an empty page only after confirmation", async () => {
  const { onDelete } = renderSettings("another", 0);
  fireEvent.click(screen.getByRole("button", { name: "Delete page" }));
  expect(onDelete).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("Ctrl+Z undoes this");
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Confirm delete" })),
  );
  expect(onDelete).toHaveBeenCalledWith("another");
});

it("blocks deleting a page with portraits and never offers to delete Main", () => {
  renderSettings("another", 3);
  expect(screen.getByRole("button", { name: "Delete page" })).toBeDisabled();
  expect(screen.getByText(/move or delete its 3 portraits/)).toBeTruthy();
  cleanup();
  renderSettings("main", 0);
  expect(screen.queryByRole("button", { name: "Delete page" })).toBeNull();
  expect(screen.getByLabelText("Page name")).toHaveValue("Main catalogue");
});
