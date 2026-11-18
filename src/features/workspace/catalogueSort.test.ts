import { expect, it } from "vitest";
import type { Portrait } from "../../types/domain";
import { sortCatalogue } from "./catalogueSort";

it("sorts the view, keeps ties in hand-placed order and restores the exact arrangement", () => {
  const people = [
    {
      id: "a",
      displayName: "Photo 11",
      createdAt: "2026-01-01",
      updatedAt: "2026-03-01",
    },
    {
      id: "b",
      displayName: "Ada",
      createdAt: "2026-02-01",
      updatedAt: "2026-02-01",
    },
    {
      id: "c",
      displayName: "Photo 2",
      createdAt: "2026-03-01",
      updatedAt: "2026-02-01",
    },
  ] as Portrait[];
  const reviews = [{ portrait_id: "c", rating: 5, decision: "pick" as const }];
  const ids = (order: Parameters<typeof sortCatalogue>[1]) =>
    sortCatalogue(people, order, reviews).map((p) => p.id);
  expect(ids("name")).toEqual(["b", "c", "a"]);
  expect(ids("created")).toEqual(["c", "b", "a"]);
  expect(ids("edited")).toEqual(["a", "b", "c"]);
  expect(ids("rating")).toEqual(["c", "a", "b"]);
  expect(ids("manual")).toEqual(["a", "b", "c"]);
});
