import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { VisualSearchPanel } from "./VisualSearchPanel";
import { SelectionContext } from "./useSelection";
import { workspaceApi } from "./service";

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => {}),
}));
vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (p: string) => p }));
vi.mock("./service", () => ({
  workspaceApi: {
    semanticStatus: vi.fn(async () => ({
      modelAvailable: true,
      modelDir: "C:\\lib\\models\\mobileclip2-s2",
      modelName: "MobileCLIP2-S2",
      indexed: 2,
      total: 3,
    })),
    semanticIndex: vi.fn(),
    semanticSearch: vi.fn(async () => [
      { id: "b", score: 0.4 },
      { id: "gone", score: 0.3 },
      { id: "a", score: 0.2 },
    ]),
    semanticSimilar: vi.fn(async () => [{ id: "b", score: 0.9 }]),
  },
}));

const person = (id: string, displayName: string) =>
  ({ id, displayName, thumbnailPath: null }) as never;

function setup(ids = new Set<string>()) {
  const setIds = vi.fn();
  render(
    <SelectionContext.Provider value={{ ids, setIds } as never}>
      <VisualSearchPanel
        people={[person("a", "Ada"), person("b", "Bea")]}
        onCompare={vi.fn()}
      />
    </SelectionContext.Provider>,
  );
  return setIds;
}

it("searches by description, hides removed portraits and selects the results", async () => {
  const setIds = setup();
  expect(
    await screen.findByText(
      /2 of 3 portrait photos indexed with MobileCLIP2-S2/,
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Find similar to selected" }),
  ).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Describe what to find"), {
    target: { value: "  red dress " },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
  });
  expect(workspaceApi.semanticSearch).toHaveBeenCalledWith("red dress", 40);
  expect(screen.getByText(/Best matches for “red dress” · 2 portraits/));
  const names = screen
    .getAllByText(/^(Ada|Bea)$/)
    .map((element) => element.textContent);
  expect(names).toEqual(["Bea", "Ada"]);
  fireEvent.click(
    screen.getByRole("button", { name: "Select these portraits" }),
  );
  expect(setIds).toHaveBeenCalledWith(new Set(["b", "a"]));
  await act(async () => {
    fireEvent.click(
      screen.getByRole("button", { name: "Find portraits similar to Ada" }),
    );
  });
  expect(workspaceApi.semanticSimilar).toHaveBeenCalledWith("a", 40);
  expect(screen.getByText(/Most similar to Ada · 1 portraits/));
});

it("explains where to install the model when it is missing", async () => {
  vi.mocked(workspaceApi.semanticStatus).mockResolvedValueOnce({
    modelAvailable: false,
    modelDir: "C:\\lib\\models\\mobileclip2-s2",
    modelName: "MobileCLIP2-S2",
    indexed: 0,
    total: 3,
  });
  setup(new Set(["a"]));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Put the MobileCLIP2-S2 files");
  expect(alert).toHaveTextContent("C:\\lib\\models\\mobileclip2-s2");
  expect(screen.getByRole("button", { name: "Index photos" })).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "Find similar to selected" }),
  ).toBeDisabled();
});
