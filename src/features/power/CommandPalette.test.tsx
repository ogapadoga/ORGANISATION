import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { CommandPalette } from "./CommandPalette";
import type { Portrait } from "../../types/domain";
import type { Tag } from "../tags/types";
import { PowerContext } from "./PowerContext";
import { emptyPower, type PowerContextValue } from "./types";

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => `asset://${path}`,
  invoke: vi.fn(),
}));
function show(names: string[], onRecord = vi.fn()) {
  render(
    <CommandPalette
      onRecord={onRecord}
      people={
        names.map((displayName, i) => ({
          id: String(i),
          displayName,
        })) as Portrait[]
      }
      tags={[]}
      onClose={vi.fn()}
      onPortrait={vi.fn()}
      onTag={vi.fn()}
      onStudio={vi.fn()}
      onRoom={vi.fn()}
      onReset={vi.fn()}
      onTools={vi.fn()}
    />,
  );
}
it("searches saved text on demand, keeps available sources, and opens an archived checklist result by ID", async () => {
  const open = vi.fn();
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "load_boards") throw Error("unavailable");
    if (cmd === "load_project_notes")
      return ["archived", "trash"].map((state) => ({
        id: state,
        state,
        title: "Call sheet",
        body: "",
        labels: [],
        items: [{ text: "Check the velvet jacket" }],
      }));
    return [];
  });
  show(["Velvet"], open);
  const input = screen.getByRole("combobox");
  fireEvent.change(input, { target: { value: "velvet" } });
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Search everywhere" }));
  const note = await screen.findByRole("option", {
    name: /Call sheet.*velvet jacket/,
  });
  expect(screen.getByText("Could not search Boards.")).toBeVisible();
  expect(input).toHaveFocus();
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(input).toHaveAttribute("aria-activedescendant", note.id);
  fireEvent.keyDown(input, { key: "Enter" });
  expect(open).toHaveBeenCalledWith({ page: "notes", id: "archived" });
});
it("matches names, ranks prefix then word-start then substring, and excludes type labels", () => {
  show(["Newport", "A Port town", "Portland", "Alice"]);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "port" } });
  const rows = within(
    screen.getByRole("group", { name: "Portraits" }),
  ).getAllByRole("option");
  expect(
    rows.map((b) => b.querySelector("span:last-child")?.textContent),
  ).toEqual(["Portland", "A Port town", "Newport"]);
  fireEvent.change(screen.getByRole("combobox"), {
    target: { value: "action" },
  });
  expect(
    screen.queryByRole("option", { name: "Reset view" }),
  ).not.toBeInTheDocument();
});

it("groups categories, shows portrait thumbnails and keeps keyboard focus in the input", () => {
  const onClose = vi.fn(),
    onPortrait = vi.fn();
  const value = {
    data: {
      ...emptyPower,
      projects: [{ id: "same", name: "Campaign" }],
      smart_rooms: [{ id: "same", name: "Favourites" }],
    },
  } as PowerContextValue;
  render(
    <PowerContext.Provider value={value}>
      <CommandPalette
        people={
          [
            { id: "same", displayName: "Alice", thumbnailPath: "alice.png" },
            { id: "b", displayName: "Bob" },
          ] as Portrait[]
        }
        tags={[{ id: "same", name: "Editorial" }] as Tag[]}
        onClose={onClose}
        onPortrait={onPortrait}
        onTag={vi.fn()}
        onStudio={vi.fn()}
        onRoom={vi.fn()}
        onReset={vi.fn()}
        onTools={vi.fn()}
      />
    </PowerContext.Provider>,
  );
  for (const name of [
    "Actions",
    "Collections",
    "Projects",
    "Smart Rooms",
    "Portraits",
  ])
    expect(screen.getByRole("group", { name })).toBeInTheDocument();
  const alice = screen.getByRole("option", { name: "Alice" });
  expect(alice.querySelector("img")).toHaveAttribute(
    "src",
    "asset://alice.png",
  );
  const input = screen.getByRole("combobox");
  expect(input).toHaveFocus();
  const first = input.getAttribute("aria-activedescendant");
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(input.getAttribute("aria-activedescendant")).not.toBe(first);
  expect(input).toHaveFocus();
  fireEvent.keyDown(input, { key: "ArrowUp" });
  expect(input).toHaveAttribute("aria-activedescendant", first);
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.change(input, { target: { value: "Alice" } });
  expect(screen.getByRole("option", { name: "Alice" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(input).toHaveAttribute(
    "aria-activedescendant",
    screen.getByRole("option").id,
  );
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onClose).toHaveBeenCalledOnce();
  expect(onPortrait).toHaveBeenCalledWith("same");
  expect(onClose.mock.invocationCallOrder[0]).toBeLessThan(
    onPortrait.mock.invocationCallOrder[0],
  );
  fireEvent.change(input, { target: { value: "not present" } });
  expect(input).not.toHaveAttribute("aria-activedescendant");
  expect(screen.getByRole("status")).toHaveTextContent("No matches");
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onClose).toHaveBeenCalledOnce();
});

it("activates a clicked result without moving focus away from the input", () => {
  show(["Alice"]);
  const input = screen.getByRole("combobox");
  const option = screen.getByRole("option", { name: "Alice" });
  expect(fireEvent.pointerDown(option)).toBe(false);
  expect(input).toHaveFocus();
});
it("ranks before applying the 40-result cap", () => {
  show([...Array.from({ length: 45 }, (_, i) => "Newport " + i), "Portland"]);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "port" } });
  const rows = screen.getAllByRole("option");
  expect(rows).toHaveLength(40);
  expect(rows[0]).toHaveTextContent("Portland");
});
