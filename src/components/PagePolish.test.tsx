import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { EditingModeControl } from "./EditingModeControl";
import { EmptyState } from "./EmptyState";
import { CustomisePage } from "../features/customise/CustomisePage";
import type { Section } from "../types/domain";
it("shares named editing actions and their pressed state", () => {
  const photo = vi.fn(),
    names = vi.fn(),
    folders = vi.fn();
  render(
    <EditingModeControl
      installation={{ enabled: true, toggle: photo }}
      naming={{ enabled: false, toggle: names }}
      linking={{ enabled: false, toggle: folders }}
    />,
  );
  expect(
    screen.getByRole("button", { name: "Photo Installation Mode" }),
  ).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "Name Editing Mode" }));
  expect(names).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Folder Linking Mode" }));
  expect(folders).toHaveBeenCalledOnce();
});
it("renders a shared empty state with one working action", () => {
  const action = vi.fn();
  render(
    <EmptyState
      icon="studio"
      title="Start a project"
      description="Gather portraits for a job."
      action={<button onClick={action}>Create</button>}
    />,
  );
  expect(screen.getAllByRole("button")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button"));
  expect(action).toHaveBeenCalledOnce();
});
it("groups Appearance and opens its integrated pastel control without duplicate text rows", () => {
  const change = vi.fn();
  render(
    <CustomisePage
      sections={[{ id: "blush", name: "Blush", color: "#FAE0EE" } as Section]}
      settings={{}}
      boardsName="Boards"
      onNavigate={vi.fn()}
      onSettings={vi.fn()}
      onChange={change}
      onFlush={vi.fn()}
    />,
  );
  for (const name of [
    "Appearance",
    "Theme",
    "Column colours",
    "Fonts",
    "Photo display",
    "Advanced",
  ])
    expect(screen.getByRole("heading", { name })).toBeInTheDocument();
  expect(screen.queryByText("Choose from 36 pastels")).not.toBeInTheDocument();
  const trigger = screen.getByRole("button", {
    name: "Blush: Choose from 36 pastels",
  });
  fireEvent.click(trigger);
  const palette = screen.getByRole("group", { name: "Blush pastel colours" });
  expect(palette.querySelectorAll("button")).toHaveLength(36);
  fireEvent.click(palette.querySelector("button")!);
  expect(change).toHaveBeenCalledOnce();
  expect(trigger).toHaveAttribute("aria-expanded", "false");
});
