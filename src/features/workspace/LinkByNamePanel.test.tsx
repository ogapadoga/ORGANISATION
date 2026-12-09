import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { open } from "@tauri-apps/plugin-dialog";
import { LinkByNamePanel } from "./LinkByNamePanel";
import { WorkspaceContext } from "./WorkspaceContext";
import { workspaceApi } from "./service";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("./service", () => ({ workspaceApi: { folderNames: vi.fn() } }));

it("previews name matches and links only the chosen portraits", async () => {
  vi.mocked(open).mockResolvedValueOnce("D:\\People");
  vi.mocked(workspaceApi.folderNames).mockResolvedValueOnce({
    changes: [
      {
        kind: "portrait",
        id: "a",
        name: "Anna",
        previous: null,
        path: "D:\\People\\anna",
      },
      {
        kind: "portrait",
        id: "b",
        name: "Ben",
        previous: "E:\\Old\\Ben",
        path: "D:\\People\\Ben",
      },
    ],
    already: 3,
    unmatched: ["Cara"],
    unused: ["Leftover"],
    ambiguous: [],
  });
  const run = vi.fn().mockResolvedValue(true);
  render(
    <WorkspaceContext.Provider value={{ busy: false, run } as never}>
      <LinkByNamePanel busy={false} />
    </WorkspaceContext.Provider>,
  );
  await act(async () => {
    fireEvent.click(
      screen.getByRole("button", { name: "Choose parent folder…" }),
    );
  });
  expect(workspaceApi.folderNames).toHaveBeenCalledWith("D:\\People");
  expect(screen.getByRole("status")).toHaveTextContent(
    "2 portraits can be linked (1 already have a different folder) · 3 already linked to their folder · 1 without a matching folder",
  );
  expect(screen.getByLabelText("Link Anna")).toBeChecked();
  expect(screen.getByLabelText("Link Ben")).not.toBeChecked();
  expect(
    screen.getByText("Folders without a matching portrait (1)"),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Link 1 selected folders" }),
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  });
  expect(run).toHaveBeenCalledWith({
    kind: "linkByName",
    changes: [expect.objectContaining({ id: "a", previous: null })],
  });
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
