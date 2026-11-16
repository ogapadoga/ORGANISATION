import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CommandPalette } from "./CommandPalette";
import type { Portrait } from "../../types/domain";
function show(names: string[]) {
  render(
    <CommandPalette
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
it("matches names, ranks prefix then word-start then substring, and excludes type labels", () => {
  show(["Newport", "A Port town", "Portland", "Alice"]);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "port" } });
  const rows = screen
    .getAllByRole("button")
    .filter((b) => b.textContent?.startsWith("Portrait"));
  expect(rows.map((b) => b.textContent)).toEqual([
    "Portrait · Portland",
    "Portrait · A Port town",
    "Portrait · Newport",
  ]);
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "action" },
  });
  expect(screen.queryByText("Action · Reset view")).not.toBeInTheDocument();
});
it("ranks before applying the 40-result cap", () => {
  show([...Array.from({ length: 45 }, (_, i) => "Newport " + i), "Portland"]);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "port" } });
  const rows = document.querySelectorAll(".power-command-results button");
  expect(rows).toHaveLength(40);
  expect(rows[0]).toHaveTextContent("Portrait · Portland");
});
