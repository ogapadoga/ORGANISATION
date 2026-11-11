import { expect, it } from "vitest";
import { sectionStyle } from "../features/customise/appearance";
it("shows actual saved colours without substituting legacy swatches", () => {
  for (const color of ["#FAE0EE", "#E3EBF1", "#F5EEDB", "#BBDDAA"])
    expect(sectionStyle(color).background).toBe(color);
});
