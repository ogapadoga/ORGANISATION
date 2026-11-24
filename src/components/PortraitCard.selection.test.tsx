import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PortraitCard } from "./PortraitCard";
import { makeFixtures } from "../services/fixtures";
import {
  SelectionContext,
  useSelection,
} from "../features/workspace/useSelection";

const people = makeFixtures(3);

function Harness({ onSelect }: { onSelect: (id: string) => void }) {
  const { controller } = useSelection(
    people,
    people.map((p) => p.id),
  );
  return (
    <SelectionContext.Provider value={controller}>
      <button onClick={() => controller.setEnabled(true)}>Select mode</button>
      <output>{[...controller.ids].join(",")}</output>
      {people.map((p) => (
        <PortraitCard
          key={p.id}
          portrait={p}
          selected={false}
          onSelect={onSelect}
          onOpen={vi.fn()}
          onMenu={vi.fn()}
          reorderEnabled
          showFolder
        />
      ))}
    </SelectionContext.Provider>
  );
}
const [a, b, c] = people;
const card = (name: string) => screen.getByRole("option", { name });
const selectedIds = () => screen.getByRole("status").textContent;
const dataTransfer = () => ({ setData: vi.fn(), effectAllowed: "" });

it("a plain click clears a leftover Ctrl selection instead of adding to it", () => {
  const onSelect = vi.fn();
  render(<Harness onSelect={onSelect} />);
  fireEvent.click(card(a.displayName), { ctrlKey: true });
  expect(selectedIds()).toBe(a.id);
  fireEvent.click(card(b.displayName));
  fireEvent.click(card(c.displayName));
  expect(selectedIds()).toBe("");
  expect(onSelect).toHaveBeenLastCalledWith(c.id);
  fireEvent.click(card(b.displayName), { ctrlKey: true });
  fireEvent.click(card(c.displayName), { ctrlKey: true });
  expect(selectedIds()).toBe(`${b.id},${c.id}`);
});

it("dragging an unselected portrait drops the leftover selection; a selected one keeps the group", () => {
  render(<Harness onSelect={vi.fn()} />);
  fireEvent.click(card(a.displayName), { ctrlKey: true });
  fireEvent.click(card(b.displayName), { ctrlKey: true });
  fireEvent.dragStart(card(a.displayName), { dataTransfer: dataTransfer() });
  expect(selectedIds()).toBe(`${a.id},${b.id}`);
  fireEvent.dragEnd(card(a.displayName));
  fireEvent.dragStart(card(c.displayName), { dataTransfer: dataTransfer() });
  expect(selectedIds()).toBe("");
});

it("the Select portraits tool still adds with a plain click", () => {
  render(<Harness onSelect={vi.fn()} />);
  fireEvent.click(screen.getByText("Select mode"));
  fireEvent.click(card(a.displayName));
  fireEvent.click(card(b.displayName));
  expect(selectedIds()).toBe(`${a.id},${b.id}`);
});
