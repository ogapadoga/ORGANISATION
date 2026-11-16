import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { PortraitActionsMenu } from "./PortraitActionsMenu";
import { makeFixtures } from "../../services/fixtures";
import { FitScreenContext } from "../portrait-size/FitScreenContext";
function props(): ComponentProps<typeof PortraitActionsMenu> {
  return {
    portrait: makeFixtures(1)[0],
    busy: false,
    onClose: vi.fn(),
    onTag: vi.fn(),
    onDelete: vi.fn(),
    folder: {
      open: vi.fn(async () => {}),
      relink: vi.fn(async () => {}),
      copy: vi.fn(async () => {}),
      refresh: vi.fn(async () => {}),
    },
  };
}
it("shows exactly Link Folder, Delete and Tags even with the inherited Fit on Screen action", () => {
  const config = props();
  const { rerender } = render(
    <FitScreenContext.Provider value={vi.fn()}>
      <PortraitActionsMenu {...config} />
    </FitScreenContext.Provider>,
  );
  expect(
    screen.getAllByRole("menuitem").map((item) => item.textContent),
  ).toEqual(["Link Folder", "Delete", "Collections"]);
  rerender(
    <PortraitActionsMenu
      {...config}
      portrait={{ ...config.portrait, linkedFolderPath: "D:\\Pictures" }}
    />,
  );
  expect(
    screen.getAllByRole("menuitem").map((item) => item.textContent),
  ).toEqual(["Link Folder", "Delete", "Collections"]);
});
it("routes all three actions to the clicked portrait and closes the menu", () => {
  const config = props();
  render(<PortraitActionsMenu {...config} />);
  fireEvent.click(screen.getByRole("menuitem", { name: "Link Folder" }));
  expect(config.folder.relink).toHaveBeenCalledWith(config.portrait);
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
  expect(config.onDelete).toHaveBeenCalledWith(config.portrait);
  fireEvent.click(screen.getByRole("menuitem", { name: "Collections" }));
  expect(config.onTag).toHaveBeenCalledWith(config.portrait);
  expect(config.onClose).toHaveBeenCalledTimes(3);
});
it("disables all three actions while the workspace is busy", () => {
  render(<PortraitActionsMenu {...props()} busy />);
  for (const item of screen.getAllByRole("menuitem"))
    expect(item).toBeDisabled();
});
