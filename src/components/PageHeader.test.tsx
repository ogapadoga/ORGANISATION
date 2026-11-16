import { render, screen, fireEvent, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PageHeader } from "./PageHeader";
import { ArchiveRail } from "./ArchiveRail";
import { Icon, type IconName } from "./Icon";
it("renders the common heading, description, actions and tabs accessibly", () => {
  const action = vi.fn();
  render(
    <PageHeader
      title="Portrait catalogue."
      eyebrow="Archive"
      description="Local collection"
      actions={<button onClick={action}>Add portrait</button>}
      tabs={<nav aria-label="Views">All</nav>}
    />,
  );
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
    "Portrait catalogue.",
  );
  expect(screen.getByText("Local collection")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Add portrait" }));
  expect(action).toHaveBeenCalledOnce();
  expect(screen.getByRole("navigation", { name: "Views" })).toBeVisible();
});
it("keeps collapsed rail destinations named, distinct and actionable", () => {
  const navigate = vi.fn(),
    theme = vi.fn(),
    toggle = vi.fn();
  render(
    <ArchiveRail
      page="portraits"
      count={10}
      collections={2}
      boardsName="Boards"
      sidebar={{
        width: 236,
        collapsed: true,
        onWidth: vi.fn(),
        onToggle: toggle,
        onFlush: vi.fn(),
        onBegin: vi.fn(),
      }}
      onNavigate={navigate}
      onTags={vi.fn()}
      onStudio={vi.fn()}
      onNotes={vi.fn()}
      onDirector={vi.fn()}
      onSettings={vi.fn()}
      onCommands={vi.fn()}
      theme="dark"
      onThemeChange={theme}
    />,
  );
  const nav = screen.getByRole("navigation", { name: "Workspace navigation" });
  const buttons = within(nav).getAllByRole("button");
  expect(buttons).toHaveLength(10);
  expect(
    new Set(buttons.map((b) => b.querySelector("svg")?.innerHTML)).size,
  ).toBe(10);
  for (const b of buttons) expect(b.title).toBe(b.getAttribute("aria-label"));
  fireEvent.click(screen.getByRole("button", { name: "Boards" }));
  expect(navigate).toHaveBeenCalledWith("boards");
  fireEvent.click(screen.getByRole("switch", { name: "Dark mode" }));
  expect(theme).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
  expect(toggle).toHaveBeenCalledOnce();
  expect(screen.queryByText("Local library")).not.toBeInTheDocument();
});
it("provides decorative 24px SVGs for every requested action", () => {
  const names: IconName[] = [
    "catalogue",
    "collections",
    "boards",
    "studio",
    "desk",
    "notes",
    "feedback",
    "backup",
    "appearance",
    "settings",
    "search",
    "plus",
    "undo",
    "redo",
    "filter",
    "select",
    "zoom",
    "navigator",
    "review",
    "fullscreen",
    "more",
    "close",
    "chevron",
    "check",
    "warning",
    "info",
    "trash",
  ];
  const { container } = render(
    <>
      {names.map((name) => (
        <Icon key={name} name={name} />
      ))}
    </>,
  );
  for (const svg of container.querySelectorAll("svg")) {
    expect(svg).toHaveAttribute("viewBox", "0 0 24 24");
    expect(svg).toHaveAttribute("stroke-width", "1.5");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg.children.length).toBeGreaterThan(0);
  }
});
