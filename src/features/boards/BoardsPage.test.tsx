import { act, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";
import { BoardsPage } from "./BoardsPage";
import { boards, type Board } from "../../services/boards";
vi.mock("../../services/boards", () => ({ boards: { load: vi.fn() } }));
vi.mock("./BoardCard", () => ({
  BoardCard: ({ item }: { item: Board }) => <div>{item.displayName}</div>,
}));
vi.mock("../name-editing/EditingModeToggles", () => ({
  EditingModeToggles: () => null,
}));
const props = {
  name: "Boards",
  savedSort: "updated",
  hidden: false,
  onBack: vi.fn(),
  onCustomise: vi.fn(),
  onSettingsSaved: vi.fn(),
  installation: { enabled: false, toggle: vi.fn(), status: "" },
  naming: {
    enabled: false,
    toggle: vi.fn(),
    status: "",
    draft: null,
    begin: vi.fn(),
    change: vi.fn(),
    finish: vi.fn(async () => undefined),
    cancel: vi.fn(),
    leave: vi.fn(),
  },
  linking: { enabled: false, toggle: vi.fn(), status: "" },
} as Omit<ComponentProps<typeof BoardsPage>, "photoRevision">;
const board = {
  id: "board",
  displayName: "New name",
  displayTitle: "Title",
  notes: "",
  updatedAt: "2026-11-06",
  sortOrder: 0,
} as Board;
it("ignores an older Boards load that finishes after a newer refresh", async () => {
  let finish!: (value: Board[]) => void;
  vi.mocked(boards.load)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce([board]);
  const { rerender } = render(<BoardsPage {...props} photoRevision={0} />);
  await waitFor(() => expect(boards.load).toHaveBeenCalledTimes(1));
  rerender(<BoardsPage {...props} photoRevision={1} />);
  await screen.findByText("New name");
  await act(async () => finish([{ ...board, displayName: "Stale name" }]));
  expect(screen.getByText("New name")).toBeInTheDocument();
  expect(screen.queryByText("Stale name")).not.toBeInTheDocument();
});
