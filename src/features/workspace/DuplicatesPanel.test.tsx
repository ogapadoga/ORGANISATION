import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DuplicatesPanel } from "./DuplicatesPanel";
import { SelectionContext } from "./useSelection";
import { WorkspaceContext } from "./WorkspaceContext";
import { workspaceApi } from "./service";

vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (p: string) => p }));
vi.mock("./service", () => ({ workspaceApi: { duplicates: vi.fn() } }));

const person = (id: string, displayName: string) =>
  ({ id, displayName, thumbnailPath: null }) as never;

function setup() {
  render(
    <WorkspaceContext.Provider value={{ busy: false } as never}>
      <SelectionContext.Provider
        value={{ ids: new Set(), setIds: vi.fn() } as never}
      >
        <DuplicatesPanel
          people={[person("a", "Ada"), person("b", "Ada Lovelace")]}
          onCompare={vi.fn()}
        />
      </SelectionContext.Provider>
    </WorkspaceContext.Provider>,
  );
}

async function scan() {
  await act(async () => {
    fireEvent.click(
      screen.getByRole("button", { name: "Scan for duplicates" }),
    );
  });
}

it("asks for same-person groups and labels them for careful review", async () => {
  vi.mocked(workspaceApi.duplicates).mockResolvedValueOnce({
    groups: [{ kind: "person", ids: ["a", "b"] }],
    scanned: 2,
    skipped: 0,
    faces: 2,
  });
  setup();
  fireEvent.click(screen.getByLabelText(/Also find possibly the same person/));
  await scan();
  expect(workspaceApi.duplicates).toHaveBeenCalledWith(false, true);
  expect(
    screen.getByText(
      /Possibly the same person — review carefully · 2 portraits/,
    ),
  ).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent(
    "2 faces compared for the same person.",
  );
});

it("explains when no faces are indexed yet", async () => {
  vi.mocked(workspaceApi.duplicates).mockResolvedValueOnce({
    groups: [],
    scanned: 2,
    skipped: 0,
    faces: 0,
  });
  setup();
  fireEvent.click(screen.getByLabelText(/Also find possibly the same person/));
  await scan();
  expect(screen.getByRole("status")).toHaveTextContent(
    "No faces are indexed yet",
  );
});
