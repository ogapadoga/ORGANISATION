import { expect, it } from "vitest";
import { makeFixtures } from "../../services/fixtures";
import { handoutRows, handoutCsv, handoutCards } from "./projectHandout";
import { parseCsv } from "./csv";
import type { Member } from "./types";
const people = makeFixtures(3);
const directory = new Map(people.map((p) => [p.id, p]));
const roster: Member[] = [2, 0, 1].map((n, position) => ({
  portrait_id: people[n].id,
  project_id: "job",
  position,
  decision: position === 1 ? "reject" : "pick",
  rating: n,
  notes: position === 0 ? '=Private, "quoted"\nsecond line' : "Private",
}));
it("exports selected fields in project order and retains the original positions of picks", () => {
  const rows = handoutRows(roster, directory, true);
  expect(parseCsv(handoutCsv(rows, ["name", "position"]))).toEqual([
    ["Name", "Roster position"],
    [people[2].displayName, "1"],
    [people[1].displayName, "3"],
  ]);
  expect(parseCsv(handoutCsv(rows, ["notes"]))[1]).toEqual([
    "'" + roster[0].notes,
  ]);
  const whole = handoutRows(roster, directory, false);
  expect(whole.map((r) => r.person.id)).toEqual(
    roster.map((m) => m.portrait_id),
  );
  const cards = handoutCards(
    whole,
    ["position", "rating"],
    false,
    (s) => s.length * 10,
  );
  expect(cards.every((c) => !c.card.photo)).toBe(true);
  expect(cards[0].card.lines).toEqual([
    "Roster position: 1",
    "Project rating: 2",
  ]);
  expect(
    handoutCards(rows, [], true, (s) => s.length).map((c) => c.card),
  ).toEqual([
    { photo: true, lines: [] },
    { photo: true, lines: [] },
  ]);
});
it("carries long project notes onto subsequent cells without losing text or repeating photos", () => {
  const rows = handoutRows(roster, directory, true).slice(0, 1);
  rows[0].values.notes = "Long ".repeat(300) + "THE END";
  const cards = handoutCards(rows, ["notes"], true, (s) => s.length * 10);
  expect(cards.length).toBeGreaterThan(2);
  expect(cards.filter((c) => c.card.photo)).toHaveLength(1);
  expect(
    cards
      .flatMap((c) => c.card.lines.filter((s) => s !== "Continued"))
      .join(" "),
  ).toBe("Project note: " + rows[0].values.notes);
});
