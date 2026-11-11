import { expect, it } from "vitest";
import type { Portrait } from "../../types/domain";
import { defaultFilters, emptyWorkspace } from "./types";
import { matchesPortrait, parseFilters, parseView } from "./filters";
const person: Portrait = {
  id: "a",
  tagIds: ["one", "two"],
  sectionId: "blush",
  displayName: "Unnamed 001",
  thumbnailPath: null,
  linkedFolderPath: null,
  notes: "Éditorial",
  sortOrder: 0,
  lastFolderStatus: null,
  lastOpenedAt: null,
  createdAt: "2026-10-18 12:00:00",
  updatedAt: "2026-10-18 12:00:00",
};
it("combines missing-photo, unnamed, folder, tags and Unicode search filters", () => {
  const f = {
    ...defaultFilters,
    photo: "missing" as const,
    unnamed: true,
    folder: "unlinked" as const,
    tags: ["one", "two"],
  };
  expect(matchesPortrait(person, "ÉDITORIAL", f, emptyWorkspace)).toBe(true);
  expect(
    matchesPortrait(
      { ...person, thumbnailPath: "owned.png" },
      "",
      f,
      emptyWorkspace,
    ),
  ).toBe(false);
  expect(
    matchesPortrait(
      person,
      "",
      { ...f, tags: ["one", "absent"] },
      emptyWorkspace,
    ),
  ).toBe(false);
  expect(
    matchesPortrait(
      person,
      "",
      { ...f, tags: ["one", "absent"], tagMode: "any" },
      emptyWorkspace,
    ),
  ).toBe(true);
  expect(
    matchesPortrait(
      person,
      "",
      { ...defaultFilters, untagged: true },
      emptyWorkspace,
    ),
  ).toBe(false);
});
it("distinguishes unlinked, unchecked, missing and disconnected folders without discarding links", () => {
  const linked = { ...person, linkedFolderPath: "D:\\People" };
  expect(
    matchesPortrait(
      linked,
      "",
      { ...defaultFilters, folder: "unknown" },
      emptyWorkspace,
    ),
  ).toBe(true);
  for (const lastFolderStatus of [
    "missing",
    "drive_unavailable",
    "permission_denied",
    "not_directory",
  ] as const) {
    expect(
      matchesPortrait(
        { ...linked, lastFolderStatus },
        "",
        { ...defaultFilters, folder: "unavailable" },
        emptyWorkspace,
      ),
    ).toBe(true);
  }
  expect(
    matchesPortrait(
      person,
      "",
      { ...defaultFilters, folder: "unavailable" },
      emptyWorkspace,
    ),
  ).toBe(false);
});
it("searches custom values and combines field, shortlist and UTC recent-date filters", () => {
  const data = {
      ...emptyWorkspace,
      values: { a: { project: "Autumn Ω" } },
      shortlist: ["a"],
    },
    now = Date.parse("2026-10-20T12:00:00Z");
  const f = {
    ...defaultFilters,
    fieldId: "project",
    fieldValue: "Ω",
    shortlist: true,
    days: 7,
  };
  expect(matchesPortrait(person, "AUTUMN", f, data, now)).toBe(true);
  expect(matchesPortrait(person, "", { ...f, days: 1 }, data, now)).toBe(false);
  expect(
    matchesPortrait({ ...person, createdAt: "invalid" }, "", f, data, now),
  ).toBe(false);
});
it("rejects unsafe saved view geometry and defaults malformed filter values", () => {
  expect(
    parseView({ page: "portraits", size: 40, left: 0, top: 0 })?.size,
  ).toBe(40);
  expect(parseView({ page: "tags", size: 40, left: 0, top: 0 })).toBeNull();
  expect(
    parseFilters({
      photo: "remote",
      folder: [],
      tags: [1, "safe"],
      days: Infinity,
    }),
  ).toEqual({ ...defaultFilters, tags: ["safe"] });
  expect(
    parseView({ page: "portraits", size: Infinity, left: 0, top: 0 }),
  ).toBeNull();
  expect(parseView({ page: "unknown", size: 72, left: 0, top: 0 })).toBeNull();
  const view = parseView({
    page: "portraits",
    size: 96,
    left: 50,
    top: 200,
    filters: { untagged: true },
  })!;
  expect(view.filters.untagged).toBe(true);
  expect(view.left).toBe(50);
  expect(view.focus).toBeNull();
});
