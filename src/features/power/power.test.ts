import { describe, it, expect } from "vitest";
import { parseCsv, writeCsv } from "./csv";
import { roomPeople, colourDistance } from "./rules";
import { emptyPower, emptyRule } from "./types";
import type { Portrait } from "../../types/domain";
describe("power workflows", () => {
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
  it("ranks colours deterministically and rejects invalid inputs", () => {
    expect(colourDistance("#112233", "#112233")).toBe(0);
    expect(colourDistance("#000000", "#FFFFFF")).toBeGreaterThan(400);
    expect(colourDistance("invalid", "#FFFFFF")).toBe(Infinity);
  });
});
