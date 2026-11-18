import { render, screen, within, fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ProfileUsedIn } from "./ProfileUsedIn";
import { PowerContext } from "../power/PowerContext";
import { emptyRule, emptyPower, type PowerContextValue } from "../power/types";
import { director } from "../director/service";
import { newBoard, newNode } from "../director/model";
import type { Portrait } from "../../types/domain";

vi.mock("../director/service", () => ({ director: { load: vi.fn() } }));
it("links the member, matching room and first portrait card on each canvas; recovers from a failed canvas read", async () => {
  const portrait = {
    id: "a",
    displayName: "Alice",
    notes: "",
    tagIds: ["blue"],
  } as Portrait;
  const board = newBoard("Mood board");
  const node = { ...newNode("portrait", 0, 0), portraitId: "a" };
  board.nodes.push(node, { ...node, id: "second" });
  vi.mocked(director.load)
    .mockRejectedValueOnce(new Error("Read failed"))
    .mockResolvedValueOnce([
      { document: board, revision: 1, canUndo: false, canRedo: false },
    ]);
  const value: PowerContextValue = {
    data: {
      ...emptyPower,
      projects: [
        { id: "p", name: "Spring", notes: "" },
        { id: "other", name: "Elsewhere", notes: "" },
      ],
      project_people: [
        {
          project_id: "p",
          portrait_id: "a",
          rating: 0,
          decision: "undecided",
          position: 0,
          notes: "",
        },
      ],
      smart_rooms: [
        {
          id: "match",
          name: "Blue room",
          colour: "",
          rule_json: JSON.stringify({ ...emptyRule, tagIds: ["blue"] }),
        },
        {
          id: "excluded",
          name: "Excluded room",
          colour: "",
          rule_json: JSON.stringify({ ...emptyRule, excludedTagIds: ["blue"] }),
        },
      ],
    },
    people: [portrait],
    linkedPortraitIds: new Set(),
    busy: false,
    error: "",
    refresh: vi.fn(),
    run: vi.fn(),
    task: async (action) => action(),
  };
  const onOpen = vi.fn();
  render(
    <PowerContext.Provider value={value}>
      <ProfileUsedIn portrait={portrait} onOpen={onOpen}>
        <button>Blue collection</button>
      </ProfileUsedIn>
    </PowerContext.Provider>,
  );
  const group = within(screen.getByRole("region", { name: "Used in" }));
  expect(group.getByText("Blue collection")).toBeInTheDocument();
  expect(group.queryByText("Excluded room")).toBeNull();
  expect(group.queryByText("Elsewhere")).toBeNull();
  fireEvent.click(group.getByText("Spring"));
  expect(onOpen).toHaveBeenLastCalledWith({
    page: "power",
    tab: "projects",
    id: "p",
    memberId: "a",
  });
  fireEvent.click(group.getByText("Blue room"));
  expect(onOpen).toHaveBeenLastCalledWith({
    page: "power",
    tab: "smart",
    id: "match",
  });
  fireEvent.click(await group.findByText("Retry"));
  fireEvent.click(await group.findByText("Mood board"));
  expect(onOpen).toHaveBeenLastCalledWith({
    page: "director",
    id: board.id,
    nodeId: node.id,
  });
});
