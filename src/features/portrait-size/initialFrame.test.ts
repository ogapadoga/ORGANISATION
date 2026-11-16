import { expect, it, vi } from "vitest";
import { claimInitialFrame } from "./initialFrame";

function profile() {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      entries.set(key, value);
    },
  };
}
it("fits the inherited default once and preserves a later deliberately saved 96 zoom", () => {
  const storage = profile();
  expect(claimInitialFrame(storage, 96)).toBe(true);
  expect(claimInitialFrame(storage, 96)).toBe(false);
  expect(claimInitialFrame(storage, 240)).toBe(false);
  expect(claimInitialFrame(profile(), 96)).toBe(true);
});
it("respects an existing custom zoom on first visit and after returning to 96", () => {
  const storage = profile();
  expect(claimInitialFrame(storage, 240)).toBe(false);
  expect(claimInitialFrame(storage, 96)).toBe(false);
});
it("preserves the saved view if the optional first-visit flag cannot be stored", () => {
  expect(
    claimInitialFrame(
      {
        getItem: () => null,
        setItem: vi.fn(() => {
          throw Error("Storage unavailable");
        }),
      },
      96,
    ),
  ).toBe(false);
});
