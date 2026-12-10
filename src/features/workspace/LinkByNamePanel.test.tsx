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
    unreadable: [],
  });
  const run = vi.fn().mockResolvedValue(true);
  const onLinked = vi.fn();
  render(
    <WorkspaceContext.Provider value={{ busy: false, run } as never}>
      <LinkByNamePanel busy={false} onLinked={onLinked} />
    </WorkspaceContext.Provider>,
  );
  await act(async () => {
    fireEvent.click(
      screen.getByRole("button", { name: "Choose parent folder…" }),
    );
  });
  expect(workspaceApi.folderNames).toHaveBeenCalledWith("D:\\People");
  expect(screen.getByRole("status")).toHaveTextContent(
    "2 portraits can be linked (1 already has a different folder) · 3 already linked to their folder · 1 without a matching folder",
  );
  expect(screen.getByLabelText("Link Anna")).toBeChecked();
  expect(screen.getByLabelText("Link Ben")).not.toBeChecked();
  expect(
    screen.getByText("Folders without a matching portrait (1)"),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Link 1 selected folder" }),
  );
  expect(
    screen.getByText(/1 portrait will be linked to the folders/),
  ).toBeInTheDocument();
  expect(onLinked).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  });
  expect(run).toHaveBeenCalledWith({
    kind: "linkByName",
    changes: [expect.objectContaining({ id: "a", previous: null })],
  });
  expect(onLinked).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("keeps the preview and checked statuses when linking fails", async () => {
  vi.mocked(open).mockResolvedValueOnce("D:\\People");
  vi.mocked(workspaceApi.folderNames).mockResolvedValueOnce({
    changes: [
      {
        kind: "portrait",
        id: "a",
        name: "Anna",
        previous: null,
        path: "D:\\People\\Anna",
      },
    ],
    already: 0,
    unmatched: [],
    unused: [],
    ambiguous: [],
    unreadable: ["\uFFFDx"],
  });
  const onLinked = vi.fn();
  renderPanel(vi.fn().mockResolvedValue(false), onLinked);
  await chooseParent();
  expect(screen.getByRole("status")).toHaveTextContent(
    "1 portrait can be linked · 0 already linked to their folder · 0 without a matching folder · 1 folder skipped because of unsupported characters in the name",
  );
  expect(
    screen.getByText(/Rename the folder and choose the parent again \(1\)/),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Link 1 selected folder" }),
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  });
  expect(onLinked).not.toHaveBeenCalled();
  expect(screen.getByRole("status")).toBeInTheDocument();
});

function renderPanel(
  run = vi.fn().mockResolvedValue(true),
  onLinked = vi.fn(),
) {
  render(
    <WorkspaceContext.Provider value={{ busy: false, run } as never}>
      <LinkByNamePanel busy={false} onLinked={onLinked} />
    </WorkspaceContext.Provider>,
  );
  return run;
}

async function chooseParent() {
  await act(async () => {
    fireEvent.click(
      screen.getByRole("button", { name: "Choose parent folder…" }),
    );
  });
}

it("does nothing when the folder picker is cancelled", async () => {
  vi.mocked(open).mockResolvedValueOnce(null);
  vi.mocked(workspaceApi.folderNames).mockClear();
  renderPanel();
  await chooseParent();
  expect(workspaceApi.folderNames).not.toHaveBeenCalled();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("shows a readable error when the folder cannot be read", async () => {
  vi.mocked(open).mockResolvedValueOnce("Z:\\Gone");
  vi.mocked(workspaceApi.folderNames).mockRejectedValueOnce(
    "This folder could not be read.",
  );
  renderPanel();
  await chooseParent();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "This folder could not be read.",
  );
  expect(
    screen.getByRole("button", { name: "Choose parent folder…" }),
  ).toBeEnabled();
});

it("selection buttons switch between all, unlinked only and none", async () => {
  vi.mocked(open).mockResolvedValueOnce("D:\\People");
  vi.mocked(workspaceApi.folderNames).mockResolvedValueOnce({
    changes: [
      {
        kind: "portrait",
        id: "a",
        name: "Anna",
        previous: null,
        path: "D:\\People\\Anna",
      },
      {
        kind: "portrait",
        id: "b",
        name: "Ben",
        previous: "E:\\Ben",
        path: "D:\\People\\Ben",
      },
    ],
    already: 0,
    unmatched: [],
    unused: [],
    ambiguous: ["Twin", "twin"],
    unreadable: [],
  });
  renderPanel();
  await chooseParent();
  expect(screen.getByRole("status")).toHaveTextContent(
    "2 skipped because the name is not unique",
  );
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  expect(screen.getByLabelText("Link Ben")).toBeChecked();
  expect(
    screen.getByRole("button", { name: "Link 2 selected folders" }),
  ).toBeEnabled();
  fireEvent.click(
    screen.getByRole("button", { name: "Only portraits without a folder" }),
  );
  expect(screen.getByLabelText("Link Anna")).toBeChecked();
  expect(screen.getByLabelText("Link Ben")).not.toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Select none" }));
  expect(
    screen.getByRole("button", { name: "Link 0 selected folders" }),
  ).toBeDisabled();
});
