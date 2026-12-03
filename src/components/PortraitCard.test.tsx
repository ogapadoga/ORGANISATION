import { render, screen, fireEvent } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { PortraitCard } from "./PortraitCard";
import { DeleteDialog } from "./DeleteDialog";
import { makeFixtures } from "../services/fixtures";
import { PowerContext } from "../features/power/PowerContext";
import { emptyPower, type PowerContextValue } from "../features/power/types";
import { PowerRoster } from "../features/power/PowerRoster";
it("selects on one click, opens on double click, supports keyboard and context actions", () => {
  const onSelect = vi.fn(),
    onOpen = vi.fn(),
    onMenu = vi.fn();
  render(
    <PortraitCard
      portrait={makeFixtures(1)[0]}
      selected={false}
      onSelect={onSelect}
      onOpen={onOpen}
      onMenu={onMenu}
      showFolder
    />,
  );
  const card = screen.getByRole("option");
  fireEvent.click(card);
  expect(onSelect).toHaveBeenCalledOnce();
  expect(onOpen).not.toHaveBeenCalled();
  fireEvent.doubleClick(card);
  expect(onOpen).toHaveBeenCalledOnce();
  fireEvent.contextMenu(card);
  expect(onMenu).toHaveBeenCalledOnce();
  fireEvent.keyDown(card, { key: "Enter" });
  expect(onOpen).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("button", { name: /Link folder/ })).toBeVisible();
});
it("distinguishes missing links and assures folder safety on deletion", () => {
  const p = {
    ...makeFixtures(1)[0],
    linkedFolderPath: "Z:\\absent",
    lastFolderStatus: "missing" as const,
  };
  render(
    <PortraitCard
      portrait={p}
      selected
      onSelect={() => {}}
      onOpen={() => {}}
      onMenu={() => {}}
      showFolder
    />,
  );
  expect(screen.getByText("Folder unavailable")).toBeVisible();
  expect(screen.getByRole("button", { name: /Relink folder/ })).toBeVisible();
  expect(document.querySelector(".folder-link-cue")).toBeNull();
  render(
    <DeleteDialog
      name={p.displayName}
      onClose={() => {}}
      onDelete={async () => true}
    />,
  );
  fireEvent.change(screen.getByLabelText("Type Delete"), {
    target: { value: "Delete" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Continue to confirmation" }),
  );
  expect(
    screen.getByText(/It does not delete the linked folder or its files/),
  ).toBeVisible();
});

it("shows the red cue only while the portrait has no folder link", () => {
  const portrait = { ...makeFixtures(1)[0], linkedFolderPath: null };
  const props = {
    portrait,
    selected: false,
    showFolder: true,
    onSelect: vi.fn(),
    onOpen: vi.fn(),
    onMenu: vi.fn(),
  };
  const { container, rerender } = render(<PortraitCard {...props} />);
  const photo = () => container.querySelector(".portrait-photo");
  expect(photo()).toHaveAttribute("data-folder-unlinked", "true");
  expect(photo()).toHaveStyle({ borderColor: "#df4444", borderWidth: "1px" });
  expect(container.querySelector(".folder-link-cue")).toHaveAttribute(
    "aria-hidden",
    "true",
  );
  rerender(
    <PortraitCard
      {...props}
      portrait={{ ...portrait, linkedFolderPath: "D:\\Models" }}
    />,
  );
  expect(photo()).not.toHaveAttribute("data-folder-unlinked");
  expect(container.querySelector(".folder-link-cue")).toBeNull();
  expect(photo()?.getAttribute("style")).not.toContain("border-color");
  rerender(<PortraitCard {...props} />);
  expect(photo()).toHaveAttribute("data-folder-unlinked", "true");
});

it("counts named profile folder links in gallery and Studio thumbnails", () => {
  const portrait = { ...makeFixtures(1)[0], linkedFolderPath: null };
  const value: PowerContextValue = {
    data: emptyPower,
    people: [portrait],
    linkedPortraitIds: new Set([portrait.id]),
    busy: false,
    error: "",
    refresh: vi.fn(),
    run: vi.fn(async () => true),
    task: async <T,>(action: () => Promise<T>) => action(),
  };
  const contents = (
    <>
      <PortraitCard
        portrait={portrait}
        selected={false}
        showFolder
        onSelect={vi.fn()}
        onOpen={vi.fn()}
        onMenu={vi.fn()}
      />
      <PowerRoster people={[portrait]} onProfile={vi.fn()} />
    </>
  );
  const { container, rerender } = render(
    <PowerContext.Provider value={value}>{contents}</PowerContext.Provider>,
  );
  expect(container.querySelector(".folder-link-cue")).toBeNull();
  rerender(
    <PowerContext.Provider value={{ ...value, linkedPortraitIds: new Set() }}>
      {contents}
    </PowerContext.Provider>,
  );
  expect(container.querySelectorAll(".folder-link-cue")).toHaveLength(2);
});

it("passes viewport coordinates for right click and anchors keyboard menus to the card", () => {
  const person = makeFixtures(1)[0],
    onMenu = vi.fn();
  render(
    <PortraitCard
      portrait={person}
      selected={false}
      onSelect={vi.fn()}
      onOpen={vi.fn()}
      onMenu={onMenu}
      showFolder
    />,
  );
  const card = screen.getByRole("option");
  vi.spyOn(card, "getBoundingClientRect").mockReturnValue(
    new DOMRect(300, 200, 72, 100),
  );
  fireEvent.contextMenu(card, { clientX: 345, clientY: 260 });
  expect(onMenu).toHaveBeenLastCalledWith(person, { x: 345, y: 260 });
  fireEvent.keyDown(card, { key: "F10", shiftKey: true });
  expect(onMenu).toHaveBeenLastCalledWith(person, { x: 324, y: 224 });
});

it("leaves the no-folder frame off Gallery Wall cards but keeps the folder button", () => {
  const portrait = { ...makeFixtures(1)[0], linkedFolderPath: null };
  const { container } = render(
    <PortraitCard
      portrait={portrait}
      selected={false}
      showFolder
      onSelect={vi.fn()}
      onOpen={vi.fn()}
      onMenu={vi.fn()}
      folderCue={false}
    />,
  );
  const photo = container.querySelector(".portrait-photo");
  expect(photo).toHaveAttribute("data-folder-unlinked", "true");
  expect(photo?.getAttribute("style")).not.toContain("border-color");
  expect(container.querySelector(".folder-link-cue")).toBeNull();
  expect(
    screen.getByRole("button", { name: /Link folder for/ }),
  ).toBeInTheDocument();
});
