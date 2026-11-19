import { describe, it, expect } from "vitest";
import { parseCsv, readCatalogueCsv, writeCatalogueCsv, writeCsv } from "./csv";
import { readRule, roomPeople, colourDistance } from "./rules";
import { emptyPower, emptyRule } from "./types";
import type { Portrait } from "../../types/domain";
describe("power workflows", () => {
  it("preserves literal apostrophes and formula-like notes in catalogue CSV and reads unmarked files verbatim", () => {
    const rows = [
      ["'=original", "  +12"],
      ["''", "\ttext"],
      ["=1+2", "'plain"],
    ];
    const headers = ["name", "notes"];
    expect(readCatalogueCsv(writeCatalogueCsv(headers, rows))).toEqual([
      headers,
      ...rows,
    ]);
    expect(readCatalogueCsv(writeCsv([headers, ...rows]))).toEqual([
      headers,
      ...rows,
    ]);
  });
  it("round-trips Unicode, quotes, multiline notes and rejects malformed CSV", () => {
    const rows = [
      ["id", "name", "notes"],
      ["a", "Élodie, Ω", 'a "quote"\nline'],
    ];
    expect(parseCsv(writeCsv(rows))).toEqual(rows);
    expect(() => parseCsv('a,b\n"unfinished,b')).toThrow();
    expect(() => parseCsv("a,b\n1")).toThrow();
    expect(() => parseCsv('a,b\n"x"suffix,y')).toThrow();
  });
  it("combines live room rules using project-specific decisions", () => {
    const person = {
      id: "a",
      displayName: "Alice",
      notes: "editorial",
      tagIds: ["luxury"],
      linkedFolderPath: null,
    } as Portrait;
    const data = {
      ...emptyPower,
      portrait_reviews: [
        { portrait_id: "a", rating: 5, decision: "pick" as const },
      ],
      project_people: [
        {
          project_id: "job",
          portrait_id: "a",
          rating: 1,
          decision: "reject" as const,
          notes: "",
          position: 0,
        },
      ],
    };
    expect(
      roomPeople([person], data, {
        ...emptyRule,
        minRating: 4,
        tagIds: ["luxury"],
      }),
    ).toEqual([person]);
    expect(
      roomPeople([person], data, {
        ...emptyRule,
        minRating: 4,
        projectId: "job",
      }),
    ).toEqual([]);
    expect(
      roomPeople([person], data, { ...emptyRule, folder: "available" }),
    ).toEqual([]);
  });
  it("keeps legacy room membership and applies inclusive, open-ended ranges and exclusions", () => {
    const p = {
      id: "a",
      displayName: "Anna",
      notes: "",
      tagIds: ["blue"],
    } as Portrait;
    const legacy = JSON.parse(JSON.stringify(emptyRule));
    delete legacy.fieldRanges;
    delete legacy.excludedTagIds;
    const rule = readRule(JSON.stringify(legacy));
    expect(roomPeople([p], emptyPower, rule)).toEqual([p]);
    rule.fieldRanges = [
      { fieldId: "score", min: "-2", max: "0" },
      { fieldId: "day", min: "2024-02-29", max: "" },
    ];
    const fields = [
      { id: "score", name: "Score", kind: "number" as const },
      { id: "day", name: "Day", kind: "date" as const },
    ];
    const matches = (score: string, day: string) =>
      roomPeople([p], emptyPower, rule, {
        fields,
        values: { a: { score, day } },
      });
    expect(matches("0", "2024-02-29")).toEqual([p]);
    expect(matches("-2", "2026-11-18")).toEqual([p]);
    for (const [score, day] of [
      ["", "2024-03-01"],
      ["1", "2024-03-01"],
      ["-1", "2024-02-28"],
      ["-1", "2025-02-29"],
    ])
      expect(matches(score, day)).toEqual([]);
    expect(roomPeople([p], emptyPower, rule)).toEqual([]);
    rule.excludedTagIds = ["blue"];
    expect(matches("-1", "2026-11-18")).toEqual([]);
    expect(
      roomPeople(
        [p],
        emptyPower,
        readRule(JSON.stringify({ ...legacy, fieldRanges: null })),
      ),
    ).toEqual([]);
  });
  it("ranks colours deterministically and rejects invalid inputs", () => {
    expect(colourDistance("#112233", "#112233")).toBe(0);
    expect(colourDistance("#000000", "#FFFFFF")).toBeGreaterThan(400);
    expect(colourDistance("invalid", "#FFFFFF")).toBe(Infinity);
  });
});
