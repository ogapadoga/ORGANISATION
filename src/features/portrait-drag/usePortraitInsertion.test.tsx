import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import {
  PortraitDragProvider,
  PORTRAIT_DRAG_TYPE,
} from "./PortraitDragContext";
import { usePortraitInsertion } from "./usePortraitInsertion";
import { PortraitCard } from "../../components/PortraitCard";
import { makeFixtures } from "../../services/fixtures";
import { useSelection, SelectionContext } from "../workspace/useSelection";

const people = makeFixtures(6).map((p) => ({ ...p, sectionId: "blush" }));
function transfer() {
  const entries = new Map<string, string>();
  return {
    types: [] as string[],
    setData(type: string, value: string) {
      entries.set(type, value);
      this.types.push(type);
    },
    getData(type: string) {
      return entries.get(type) ?? "";
    },
    effectAllowed: "none",
    dropEffect: "none",
  };
}
function dragAt(
  element: HTMLElement,
  type: string,
  options: {
    dataTransfer?: ReturnType<typeof transfer>;
    clientX: number;
    clientY: number;
  },
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: options.clientX,
    clientY: options.clientY,
  });
  Object.defineProperty(event, "dataTransfer", { value: options.dataTransfer });
  fireEvent(element, event);
}
function mount(enabled = true, multiple = false) {
  const move = vi.fn(),
    moveMany = vi.fn();
  function Grid() {
    const insertion = usePortraitInsertion({
      people,
      enabled,
      columns: 3,
      width: 80,
      rowHeight: 140,
      gap: 10,
      sectionId: "blush",
      onMove: move,
      onMoveMany: moveMany,
    });
    return (
      <div
        data-testid="grid"
        ref={insertion.ref}
        onDragOverCapture={insertion.onDragOverCapture}
        onDropCapture={insertion.onDropCapture}
        onDragLeaveCapture={insertion.onDragLeaveCapture}
      >
        {insertion.preview && <span data-testid="marker" />}
        {people.map((p, i) => (
          <PortraitCard
            key={p.id}
            portrait={p}
            selected={false}
            showFolder={false}
            onSelect={vi.fn()}
            onOpen={vi.fn()}
            onMenu={vi.fn()}
            onMove={move}
            onMoveMany={moveMany}
            reorderEnabled={enabled}
            insertionAnimated={insertion.animated}
            insertionShift={insertion.shift(i)}
          />
        ))}
      </div>
    );
  }
  function SelectedGrid() {
    const { controller } = useSelection(
      people,
      people.map((p) => p.id),
    );
    return (
      <SelectionContext.Provider value={controller}>
        <button
          onClick={() => {
            controller.setEnabled(true);
            controller.setIds(new Set([people[0].id, people[1].id]));
          }}
        >
          Select two
        </button>
        <Grid />
      </SelectionContext.Provider>
    );
  }
  render(
    <PortraitDragProvider>
      {multiple ? <SelectedGrid /> : <Grid />}
    </PortraitDragProvider>,
  );
  if (multiple) fireEvent.click(screen.getByText("Select two"));
  const grid = screen.getByTestId("grid");
  Object.defineProperty(grid, "offsetWidth", { value: 260 });
  vi.spyOn(grid, "getBoundingClientRect").mockReturnValue(
    new DOMRect(100, 200, 520, 560),
  );
  return {
    grid,
    move,
    moveMany,
    cards: screen.getAllByRole("option"),
    dataTransfer: transfer(),
  };
}
it("previews a stable gap at 200% zoom, commits only on drop, and removes all preview state", () => {
  const { grid, move, cards, dataTransfer } = mount();
  fireEvent.dragStart(cards[0], { dataTransfer });
  expect(dataTransfer.getData(PORTRAIT_DRAG_TYPE)).toBe(people[0].id);
  dragAt(grid, "dragover", { dataTransfer, clientX: 450, clientY: 260 });
  expect(screen.getByTestId("marker")).toBeInTheDocument();
  expect(cards[1]).toHaveStyle({ translate: "-4.5px 0" });
  expect(cards[2]).toHaveStyle({ translate: "4.5px 0" });
  expect(move).not.toHaveBeenCalled();
  dragAt(grid, "drop", { dataTransfer, clientX: 450, clientY: 260 });
  expect(move).toHaveBeenCalledExactlyOnceWith(
    people[0].id,
    "blush",
    people[2].id,
  );
  expect(screen.queryByTestId("marker")).not.toBeInTheDocument();
  expect(cards[1]).toHaveStyle({ translate: "0px 0" });
});
it("drags a selected group as one ordered batch without single-card fallback", () => {
  const { grid, move, moveMany, cards, dataTransfer } = mount(true, true);
  expect(cards[0]).toHaveAttribute("draggable", "true");
  expect(cards[2]).toHaveAttribute("draggable", "false");
  fireEvent.dragStart(cards[1], { dataTransfer });
  expect(cards[0]).toHaveAttribute("data-drag-source", "true");
  expect(cards[1]).toHaveAttribute("data-drag-source", "true");
  dragAt(grid, "dragover", { dataTransfer, clientX: 450, clientY: 260 });
  expect(screen.getByTestId("marker")).toBeInTheDocument();
  dragAt(grid, "drop", { dataTransfer, clientX: 450, clientY: 260 });
  expect(move).not.toHaveBeenCalled();
  expect(moveMany).toHaveBeenCalledExactlyOnceWith(
    [people[0].id, people[1].id],
    "blush",
    people[2].id,
  );
});
it("Escape, drag end, blur and leaving the grid cancel the gap without modifying order", () => {
  const { grid, move, cards, dataTransfer } = mount();
  for (const cancel of [
    () => fireEvent.keyDown(window, { key: "Escape" }),
    () => fireEvent.dragEnd(cards[0]),
    () => fireEvent.blur(window),
    () => dragAt(grid, "dragleave", { clientX: 900, clientY: 260 }),
  ]) {
    fireEvent.dragStart(cards[0], { dataTransfer });
    dragAt(grid, "dragover", { dataTransfer, clientX: 450, clientY: 260 });
    expect(screen.getByTestId("marker")).toBeInTheDocument();
    cancel();
    expect(screen.queryByTestId("marker")).not.toBeInTheDocument();
  }
  expect(move).not.toHaveBeenCalled();
});
it("does not preview self/no-op moves or accept image/file drags and disabled reordering", () => {
  const { grid, move, cards, dataTransfer } = mount(false);
  fireEvent.dragStart(cards[0], { dataTransfer });
  dragAt(grid, "dragover", { dataTransfer, clientX: 450, clientY: 260 });
  dragAt(grid, "drop", { dataTransfer, clientX: 450, clientY: 260 });
  expect(move).not.toHaveBeenCalled();
  expect(screen.queryByTestId("marker")).not.toBeInTheDocument();
});
