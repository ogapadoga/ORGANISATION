import { expect, it } from "vitest";
import { userMessage } from "./errors";
it("normalizes strings, Error and structured messages with useful fallbacks", () => {
  expect(userMessage(new Error("Error: Save failed"))).toBe("Save failed");
  expect(userMessage({ message: "Error: Read failed" })).toBe("Read failed");
  for (const value of [{}, null, undefined, 42, "[object Object]", "Error: "])
    expect(userMessage(value, "Try again")).toBe("Try again");
});
it("maps known native failures without hiding useful unknown messages", () => {
  expect(userMessage("database is locked")).toContain("catalogue is busy");
  expect(userMessage("Access is denied")).toContain("permission");
  expect(userMessage("No space left on device")).toContain("free space");
  expect(userMessage("unknown IPC command")).toContain(
    "unavailable in this build",
  );
  expect(userMessage("The selected archive is invalid")).toBe(
    "The selected archive is invalid",
  );
});
