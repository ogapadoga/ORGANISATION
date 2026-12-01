import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CataloguePageTabs } from "../../components/CataloguePageTabs";
import { mainCatalogue } from "../../state/cataloguePages";
import type { Portrait, Section } from "../../types/domain";
import type { Tag } from "../tags/types";
import { matchesThemePage, themePagePeople } from "./filter";
import { ThemePageEditor } from "./ThemePageEditor";
import type { ThemePage } from "./types";

const section = (id: string, position: number): Section => ({
  id,
  name: id,
  color: "#ffffff",
  position,
  isVisible: true,
  createdAt: "",
  updatedAt: "",
});
const person = (
  id: string,
  sectionId: string,
  tagIds: string[],
  sortOrder = 0,
): Portrait => ({
  id,
  sectionId,
  tagIds,
  displayName: id,
  thumbnailPath: null,
  linkedFolderPath: null,
  notes: "",
  sortOrder,
  lastFolderStatus: null,
  lastOpenedAt: null,
  createdAt: "",
  updatedAt: "",
});
const page: ThemePage = {
  id: "t",
  name: "Gothic",
  matchMode: "any",
  themeId: null,
  showTagIds: ["a", "b"],
  hideTagIds: ["x"],
};
const tag = (id: string, name: string) =>
  ({ id, name, themeId: "minimal", overrides: {} }) as Tag;

it("shows people with any or all shown tags and leaves out hidden tags", () => {
  expect(matchesThemePage(page, { tagIds: ["a"] })).toBe(true);
  expect(matchesThemePage(page, { tagIds: ["b", "c"] })).toBe(true);
  expect(matchesThemePage(page, { tagIds: ["c"] })).toBe(false);
  expect(matchesThemePage(page, { tagIds: ["a", "x"] })).toBe(false);
  expect(matchesThemePage(page, {})).toBe(false);
  const all = { ...page, matchMode: "all" as const };
  expect(matchesThemePage(all, { tagIds: ["a"] })).toBe(false);
  expect(matchesThemePage(all, { tagIds: ["a", "b"] })).toBe(true);
  expect(matchesThemePage({ ...page, showTagIds: [] }, { tagIds: ["a"] })).toBe(
    false,
  );
});

it("orders matches by home page and column without changing people", () => {
  const sections = [
    section("blush", 0),
    section("powder", 1),
    section("p2--blush", 0),
  ];
  const people = [
    person("late", "p2--blush", ["a"]),
    person("second", "powder", ["b"]),
    person("first-b", "blush", ["a"], 2),
    person("first-a", "blush", ["a"], 1),
    person("hidden", "blush", ["a", "x"]),
    person("untagged", "blush", []),
  ];
  const before = structuredClone(people);
  const result = themePagePeople(page, people, sections, [
    mainCatalogue,
    { id: "p2", name: "Casting" },
  ]);
  expect(result.people.map((p) => p.id)).toEqual([
    "first-a",
    "first-b",
    "second",
    "late",
  ]);
  expect(
    result.columns.map((c) => [c.pageName, c.section.id, c.count]),
  ).toEqual([
    ["Main catalogue", "blush", 2],
    ["Main catalogue", "powder", 1],
    ["Casting", "p2--blush", 1],
  ]);
  expect(people).toEqual(before);
});

it("lists Theme Pages as their own group and never marks a catalogue page active", () => {
  const onOpenTheme = vi.fn();
  const onSwitch = vi.fn(() => Promise.resolve());
  render(
    <CataloguePageTabs
      active="main"
      pages={[mainCatalogue]}
      onSwitch={onSwitch}
      onCreate={vi.fn()}
      onRename={vi.fn()}
      onAddColumn={vi.fn()}
      themePages={[page]}
      activeTheme="t"
      onOpenTheme={onOpenTheme}
      onNewTheme={vi.fn()}
    />,
  );
  const group = screen.getByRole("group", { name: "Theme Pages" });
  expect(within(group).getByRole("button", { name: "Gothic" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(
    screen.getByRole("button", { name: "Main catalogue" }),
  ).not.toHaveAttribute("aria-current");
  expect(screen.queryByRole("button", { name: /Add colour column/ })).toBe(
    null,
  );
  expect(screen.queryByRole("button", { name: /Page settings/ })).toBe(null);
  fireEvent.click(within(group).getByRole("button", { name: "Gothic" }));
  expect(onOpenTheme).toHaveBeenCalledWith("t");
  // The active catalogue page is clickable again to leave the Theme Page.
  fireEvent.click(screen.getByRole("button", { name: "Main catalogue" }));
  expect(onSwitch).toHaveBeenCalledWith("main");
});

it("saves the chosen tags and requires at least one shown tag", async () => {
  const onSave = vi.fn(() => Promise.resolve(true));
  const onClose = vi.fn();
  render(
    <ThemePageEditor
      page={null}
      tags={[tag("a", "Gothic"), tag("b", "Clients"), tag("x", "Archived")]}
      presets={[]}
      onSave={onSave}
      onClose={onClose}
    />,
  );
  fireEvent.change(screen.getByLabelText("Page name"), {
    target: { value: " Dark looks " },
  });
  const create = screen.getByRole("button", { name: "Create Theme Page" });
  expect(create).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Use of tag Clients"), {
    target: { value: "show" },
  });
  fireEvent.change(screen.getByLabelText("Use of tag Archived"), {
    target: { value: "hide" },
  });
  fireEvent.click(screen.getByLabelText("All shown tags"));
  fireEvent.change(screen.getByLabelText("Theme"), {
    target: { value: "gothic" },
  });
  expect(create).toBeEnabled();
  fireEvent.click(create);
  await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(onSave).toHaveBeenCalledWith({
    id: null,
    name: "Dark looks",
    matchMode: "all",
    themeId: "gothic",
    showTagIds: ["b"],
    hideTagIds: ["x"],
  });
});

it("asks before deleting a Theme Page and says people stay unchanged", async () => {
  const onDelete = vi.fn(() => Promise.resolve(true));
  render(
    <ThemePageEditor
      page={page}
      tags={[tag("a", "Gothic"), tag("b", "Clients"), tag("x", "Archived")]}
      presets={[]}
      onSave={vi.fn()}
      onDelete={onDelete}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Delete Theme Page" }));
  expect(onDelete).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "People and tags stay as they are",
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
  await vi.waitFor(() => expect(onDelete).toHaveBeenCalledWith("t"));
});
