import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { Portrait } from "../../types/domain";
import { PowerContext } from "./PowerContext";
import { emptyPower, emptyRule, type PowerContextValue } from "./types";
import { ProjectsPanel } from "./ProjectsPanel";
import { SmartRoomDoors } from "./RoomsPanel";
import { CommandPalette } from "./CommandPalette";
import { SpreadsheetPanel } from "./SpreadsheetPanel";
import { emptyWorkspace } from "../workspace/types";
import { powerApi } from "./service";
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (s: string) => s,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("./service", () => ({ powerApi: { csv: vi.fn() } }));
const alice = {
  id: "a",
  displayName: "Alice",
  notes: "",
  thumbnailPath: "saved.png",
  linkedFolderPath: null,
  tagIds: [],
  sectionId: "blush",
  sortOrder: 0,
  lastFolderStatus: null,
  lastOpenedAt: null,
  createdAt: "now",
  updatedAt: "now",
} as Portrait;
function context(): PowerContextValue {
  return {
    linkedPortraitIds: new Set(),
    data: {
      ...emptyPower,
      projects: [{ id: "job", name: "Campaign", notes: "" }],
      project_people: [
        {
          project_id: "job",
          portrait_id: "a",
          position: 0,
          rating: 2,
          decision: "undecided",
          notes: "Project note",
        },
      ],
    },
    people: [alice],
    busy: false,
    error: "",
    refresh: vi.fn(),
    run: vi.fn(async () => true),
    task: async <T,>(action: () => Promise<T>) => action(),
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
describe("Studio interactions", () => {
  it("keeps the reviewed spreadsheet stable until its Apply completes", async () => {
    const value = context();
    let finish!: (ok: boolean) => void;
    value.run = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    );
    render(
      <PowerContext.Provider value={value}>
        <SpreadsheetPanel
          sections={[
            {
              id: "blush",
              name: "Blush",
            } as import("../../types/domain").Section,
          ]}
          tags={[]}
          workspace={emptyWorkspace}
        />
      </PowerContext.Provider>,
    );
    fireEvent.click(screen.getByText("Paste CSV text"));
    fireEvent.change(screen.getByLabelText("CSV text"), {
      target: { value: "name\nFirst" },
    });
    fireEvent.click(screen.getByText("Load pasted CSV"));
    fireEvent.click(screen.getByText("Preview 1 rows"));
    fireEvent.click(screen.getByLabelText(/Apply this reviewed batch/));
    fireEvent.click(screen.getByText("Apply spreadsheet"));
    expect(screen.getByText("Preview 1 rows")).toBeDisabled();
    expect(screen.getByLabelText("Map Name")).toBeDisabled();
    expect(screen.getByLabelText("New portrait destination")).toBeDisabled();
    fireEvent.click(screen.getByText("Apply spreadsheet"));
    expect(value.run).toHaveBeenCalledOnce();
    await act(async () => finish(false));
    expect(screen.getByText("Preview 1 rows")).toBeEnabled();
    expect(screen.getByText("Apply spreadsheet")).toBeEnabled();
    fireEvent.click(screen.getByText("Apply spreadsheet"));
    expect(vi.mocked(value.run).mock.calls[1][0]).toEqual(
      vi.mocked(value.run).mock.calls[0][0],
    );
    await act(async () => finish(true));
    expect(screen.queryByText("Apply spreadsheet")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Saved 1 spreadsheet rows.",
    );
  });
  it("edits all three project fields for a filtered member beyond the first hundred", async () => {
    const value = context();
    value.people = Array.from({ length: 101 }, (_, i) => ({
      ...alice,
      id: String(i),
      displayName: `Member ${i}`,
    }));
    value.data.project_people = value.people.map((p, i) => ({
      ...value.data.project_people[0],
      portrait_id: p.id,
      position: i,
    }));
    render(
      <PowerContext.Provider value={value}>
        <ProjectsPanel initialId="job" onProfile={vi.fn()} onBoard={vi.fn()} />
      </PowerContext.Provider>,
    );
    fireEvent.click(screen.getByText("Next page"));
    fireEvent.click(screen.getByText("Next page"));
    expect(
      screen.getByRole("button", {
        name: "Edit project details for Member 100",
      }),
    ).toBeVisible();
    fireEvent.change(screen.getByLabelText("Search project portraits"), {
      target: { value: "Member 100" },
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Edit project details for Member 100",
      }),
    );
    expect(screen.getByLabelText("Project note")).toHaveValue("Project note");
    fireEvent.change(screen.getByLabelText("Portrait rating"), {
      target: { value: "5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Pick" }));
    fireEvent.change(screen.getByLabelText("Project note"), {
      target: { value: "Final choice" },
    });
    fireEvent.click(screen.getByText("Save changes"));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(value.run).toHaveBeenCalledExactlyOnceWith({
      kind: "review",
      projectId: "job",
      portraitId: "100",
      rating: 5,
      decision: "pick",
      notes: "Final choice",
    });
  });
  it("Smart Room doorway counts change as matching ratings change", () => {
    const value = context();
    value.data = {
      ...value.data,
      smart_rooms: [
        {
          id: "room",
          name: "Picks",
          colour: "#EEEEEE",
          rule_json: JSON.stringify({ ...emptyRule, minRating: 4 }),
        },
      ],
    };
    const { rerender } = render(
      <PowerContext.Provider value={value}>
        <SmartRoomDoors onOpen={vi.fn()} />
      </PowerContext.Provider>,
    );
    expect(screen.getByText(/0 portraits/)).toBeInTheDocument();
    rerender(
      <PowerContext.Provider
        value={{
          ...value,
          data: {
            ...value.data,
            portrait_reviews: [
              { portrait_id: "a", rating: 5, decision: "pick" },
            ],
          },
        }}
      >
        <SmartRoomDoors onOpen={vi.fn()} />
      </PowerContext.Provider>,
    );
    expect(screen.getByText(/1 portraits/)).toBeInTheDocument();
  });
  it("command results include projects and keyboard Enter opens the chosen result", () => {
    const value = context(),
      onStudio = vi.fn();
    render(
      <PowerContext.Provider value={value}>
        <CommandPalette
          people={[alice]}
          tags={[]}
          onClose={vi.fn()}
          onPortrait={vi.fn()}
          onTag={vi.fn()}
          onStudio={onStudio}
          onRoom={vi.fn()}
          onReset={vi.fn()}
          onTools={vi.fn()}
        />
      </PowerContext.Provider>,
    );
    fireEvent.change(screen.getByLabelText("Search commands and portraits"), {
      target: { value: "Campaign" },
    });
    fireEvent.keyDown(screen.getByLabelText("Search commands and portraits"), {
      key: "Enter",
    });
    expect(onStudio).toHaveBeenCalledWith("projects", "job");
  });
  it("round-trips an export when two catalogue pages share a column name", async () => {
    const value = context();
    value.people = [{ ...alice, sectionId: "second--blush", notes: "=1+2" }];
    const sections = ["blush", "second--blush"].map(
      (id) =>
        ({
          id,
          name: "Blush",
        }) as import("../../types/domain").Section,
    );
    vi.mocked(save).mockResolvedValue("fixture.csv");
    render(
      <PowerContext.Provider value={value}>
        <SpreadsheetPanel
          sections={sections}
          tags={[]}
          workspace={emptyWorkspace}
        />
      </PowerContext.Provider>,
    );
    fireEvent.click(screen.getByText("Export catalogue CSV…"));
    await screen.findByText("Exported 1 portraits.");
    const csv = vi.mocked(powerApi.csv).mock.calls.at(-1)![1]!;
    expect(csv).toContain("second--blush");
    expect(csv).toContain("'=1+2");
    fireEvent.change(screen.getByLabelText("CSV text"), {
      target: { value: csv },
    });
    fireEvent.click(screen.getByText("Load pasted CSV"));
    fireEvent.click(screen.getByText("Preview 1 rows"));
    fireEvent.click(screen.getByLabelText(/Apply this reviewed batch/));
    fireEvent.click(screen.getByText("Apply spreadsheet"));
    await waitFor(() =>
      expect(value.run).toHaveBeenCalledWith({
        kind: "sheet",
        rows: [
          expect.objectContaining({
            sectionId: "second--blush",
            notes: "=1+2",
          }),
        ],
      }),
    );
  });

  it("accepts an older CSV name for its current page and rejects ambiguous new rows", async () => {
    const value = context();
    value.people = [{ ...alice, sectionId: "second--blush" }];
    const sections = ["blush", "second--blush"].map(
      (id) =>
        ({
          id,
          name: "Blush",
        }) as import("../../types/domain").Section,
    );
    render(
      <PowerContext.Provider value={value}>
        <SpreadsheetPanel
          sections={sections}
          tags={[]}
          workspace={emptyWorkspace}
        />
      </PowerContext.Provider>,
    );
    const load = (data: string) => {
      fireEvent.change(screen.getByLabelText("CSV text"), {
        target: { value: data },
      });
      fireEvent.click(screen.getByText("Load pasted CSV"));
      fireEvent.click(screen.getByText("Preview 1 rows"));
    };
    load("id,name,category\n,A new portrait,Blush");
    expect(
      screen.getByText(/more than one column is named/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Apply spreadsheet")).toBeNull();
    load("id,name,category\na,Alice,Blush");
    fireEvent.click(screen.getByLabelText(/Apply this reviewed batch/));
    fireEvent.click(screen.getByText("Apply spreadsheet"));
    await waitFor(() =>
      expect(value.run).toHaveBeenCalledWith({
        kind: "sheet",
        rows: [expect.objectContaining({ sectionId: "second--blush" })],
      }),
    );
  });

  it("clears an approved preview when its replacement CSV fails to parse", () => {
    const value = context();
    render(
      <PowerContext.Provider value={value}>
        <SpreadsheetPanel
          sections={[
            {
              id: "blush",
              name: "Blush",
            } as import("../../types/domain").Section,
          ]}
          tags={[]}
          workspace={emptyWorkspace}
        />
      </PowerContext.Provider>,
    );
    const input = screen.getByLabelText("CSV text");
    fireEvent.change(input, { target: { value: "id,name\na,Updated" } });
    fireEvent.click(screen.getByText("Load pasted CSV"));
    fireEvent.click(screen.getByText("Preview 1 rows"));
    fireEvent.click(screen.getByLabelText(/Apply this reviewed batch/));
    fireEvent.change(input, { target: { value: 'name\n"unfinished' } });
    fireEvent.click(screen.getByText("Load pasted CSV"));
    expect(screen.getByText(/quoted field is unfinished/)).toBeInTheDocument();
    expect(screen.queryByText("Apply spreadsheet")).toBeNull();
  });

  it("spreadsheet preview preserves unmapped properties and requires explicit apply", async () => {
    const value = context();
    vi.mocked(open).mockResolvedValue("C:/changes.csv");
    vi.mocked(powerApi.csv).mockResolvedValue("id,name\na,Alice Updated\n");
    render(
      <PowerContext.Provider value={value}>
        <SpreadsheetPanel
          sections={[
            {
              id: "blush",
              name: "Blush",
            } as import("../../types/domain").Section,
          ]}
          tags={[]}
          workspace={emptyWorkspace}
        />
      </PowerContext.Provider>,
    );
    fireEvent.click(screen.getByText("Open CSV…"));
    await screen.findByText("Preview 1 rows");
    fireEvent.click(screen.getByText("Preview 1 rows"));
    expect(screen.getByText("Apply spreadsheet")).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Apply this reviewed batch/));
    fireEvent.click(screen.getByText("Apply spreadsheet"));
    await waitFor(() =>
      expect(value.run).toHaveBeenCalledWith({
        kind: "sheet",
        rows: [
          {
            id: "a",
            previousName: "Alice",
            previous: {
              sectionId: "blush",
              folder: null,
              notes: "",
              tags: [],
              fields: {},
            },
            name: "Alice Updated",
            sectionId: "blush",
            folder: null,
            notes: "",
            tags: [],
            fields: {},
          },
        ],
      }),
    );
  });
});
