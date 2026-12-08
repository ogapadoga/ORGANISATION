import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PortraitCard } from "../../components/PortraitCard";
import { makeFixtures } from "../../services/fixtures";
import { SelectionContext, useSelection } from "../workspace/useSelection";
import { PortraitDragContext } from "./PortraitDragContext";
import { dragOut, draggingOut } from "./dragOut";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({
  invoke,
  convertFileSrc: (path: string) => `asset://${path}`,
}));

const people = makeFixtures(3).map((p, index) => ({
  ...p,
  thumbnailPath: index === 2 ? null : `C:/library/thumbnails/${p.id}.jpg`,
}));
const [a, b, c] = people;
const drag = { source: null, start: vi.fn(), end: vi.fn() };

function Harness({ reorderEnabled = false }: { reorderEnabled?: boolean }) {
  const { controller } = useSelection(
    people,
    people.map((p) => p.id),
  );
  return (
    <SelectionContext.Provider value={controller}>
      <PortraitDragContext.Provider value={drag as never}>
        {people.map((p) => (
          <PortraitCard
            key={p.id}
            portrait={p}
            selected={false}
            onSelect={vi.fn()}
            onOpen={vi.fn()}
            onMenu={vi.fn()}
            reorderEnabled={reorderEnabled}
            showFolder
          />
        ))}
      </PortraitDragContext.Provider>
    </SelectionContext.Provider>
  );
}
const card = (name: string) => screen.getByRole("option", { name });
const dataTransfer = () => ({ setData: vi.fn(), effectAllowed: "" });

beforeEach(() => {
  invoke.mockReset();
  drag.start.mockReset();
  fireEvent.keyUp(window, { key: "Alt", altKey: false });
});

it("cards become draggable to other apps only while Alt is held", () => {
  render(<Harness />);
  expect(card(a.displayName)).toHaveAttribute("draggable", "false");
  fireEvent.keyDown(window, { key: "Alt", altKey: true });
  expect(card(a.displayName)).toHaveAttribute("draggable", "true");
  // Without a photo there is nothing to drag out.
  expect(card(c.displayName)).toHaveAttribute("draggable", "false");
  fireEvent.keyUp(window, { key: "Alt", altKey: false });
  expect(card(a.displayName)).toHaveAttribute("draggable", "false");
});

it("Alt+drag copies the selected portraits out instead of rearranging them", async () => {
  invoke.mockResolvedValue(true);
  render(<Harness reorderEnabled />);
  fireEvent.click(card(a.displayName), { ctrlKey: true });
  fireEvent.click(card(b.displayName), { ctrlKey: true });
  fireEvent.keyDown(window, { key: "Alt", altKey: true });
  // jsdom has no DragEvent, so the modifier is set on the generic event.
  const event = createEvent.dragStart(card(b.displayName), {
    dataTransfer: dataTransfer(),
  });
  Object.defineProperty(event, "altKey", { value: true });
  fireEvent(card(b.displayName), event);
  expect(event.defaultPrevented).toBe(true);
  expect(drag.start).not.toHaveBeenCalled();
  expect(invoke).toHaveBeenCalledWith("drag_out_portraits", {
    items: [{ id: a.id }, { id: b.id }],
  });
  await act(async () => {});
  // A plain drag still rearranges.
  fireEvent.keyUp(window, { key: "Alt", altKey: false });
  fireEvent.dragStart(card(a.displayName), { dataTransfer: dataTransfer() });
  expect(drag.start).toHaveBeenCalled();
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("ignores drops onto the app while and just after dragging out", async () => {
  // Start well after the earlier tests' drags have gone quiet.
  vi.useFakeTimers({ now: Date.now() + 60_000, toFake: ["Date"] });
  try {
    let finish: (accepted: boolean) => void = () => {};
    invoke.mockReturnValue(new Promise<boolean>((done) => (finish = done)));
    expect(draggingOut()).toBe(false);
    const pending = dragOut([{ id: a.id }]);
    expect(draggingOut()).toBe(true);
    // A second drag cannot start while one runs.
    await dragOut([{ id: b.id }]);
    expect(invoke).toHaveBeenCalledTimes(1);
    finish(true);
    await pending;
    expect(draggingOut()).toBe(true);
    vi.setSystemTime(Date.now() + 2000);
    expect(draggingOut()).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
