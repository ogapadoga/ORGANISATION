import { expect, it } from "vitest";
import { compareRounds } from "./rounds";
import type { RoundMember } from "./types";
it("compares stable portrait IDs, order and frozen member details", () => {
  const a: RoundMember = {
    id: "a",
    name: "Alex",
    notes: "",
    decision: "undecided",
    rating: 0,
  };
  const b = { ...a, id: "b" },
    c = { ...a, id: "c" };
  expect(compareRounds([a, b], [a, b])).toEqual([]);
  const changes = compareRounds(
    [a, b],
    [
      { ...b, name: "Renamed", decision: "pick", rating: 4, notes: "Recall" },
      c,
    ],
  );
  expect(changes.map((row) => row.id)).toEqual(["b", "c", "a"]);
  expect(changes[0].details).toEqual([
    "Position 2 → 1",
    "Name: Alex → Renamed",
    "Rating: 0 → 4",
    "Decision: undecided → pick",
    "Project note: (empty) → Recall",
  ]);
  expect(changes[1].details).toEqual(["Added at position 2"]);
  expect(changes[2].details).toEqual(["Removed from position 1"]);
});
