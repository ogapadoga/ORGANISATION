import { act, fireEvent, render, screen } from "@testing-library/react";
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
