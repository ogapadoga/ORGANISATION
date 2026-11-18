import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { PortraitRestore } from "./PortraitRestore";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
it("keeps the reviewed comparison when the current portrait is selected again", async () => {
  const value = {
    name: "Portrait",
    cover: null,
    coverImage: null,
    coverAvailable: true,
    album: [],
    albumAvailable: true,
  };
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "open_portrait_backup")
      return { token: "session", portraits: [["a", "Portrait"]] };
    if (command === "inspect_backup_portrait")
      return {
        revision: "reviewed",
        current: { ...value, notes: "Current note" },
        backup: { ...value, notes: "Saved note" },
      };
  });
  render(
    <PortraitRestore
      path="fixture"
      onClose={vi.fn()}
      onDone={async () => {}}
    />,
  );
  await screen.findByRole("cell", { name: "Saved note" });
  fireEvent.click(screen.getByRole("checkbox", { name: "Portrait notes" }));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "a" } });
  expect(screen.getByRole("cell", { name: "Current note" })).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Restore selected parts" }),
  ).toBeEnabled();
});
