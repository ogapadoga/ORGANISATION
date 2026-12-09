import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { TagAssignment, TagPicker } from "./TagAssignment";
import { tagsApi } from "./service";
vi.mock("./service", () => ({
  tagsApi: { save: vi.fn(), assign: vi.fn(), suggest: vi.fn() },
}));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(tagsApi.save).mockResolvedValue("new-tag");
  vi.mocked(tagsApi.assign).mockResolvedValue();
  vi.mocked(tagsApi.suggest).mockResolvedValue([]);
});
const tag = (id: string, name: string) =>
  ({ id, name, description: "" }) as never;
it("offers collections shared by look-alike photos and adds them on click", async () => {
  vi.mocked(tagsApi.suggest).mockResolvedValue([
    { id: "red", votes: 3, neighbours: 12 },
    { id: "mine", votes: 2, neighbours: 12 },
    { id: "gone", votes: 2, neighbours: 12 },
  ]);
  render(
    <TagAssignment
      portraitIds={["p"]}
      initial={["mine"]}
      tags={[tag("red", "Red dresses"), tag("mine", "Mine")]}
      onClose={vi.fn()}
      onSaved={vi.fn(async () => undefined)}
    />,
  );
  const offer = await screen.findByRole("button", { name: "+ Red dresses" });
  expect(
    screen.getByRole("group", { name: "Suggested collections" }),
  ).toBeInTheDocument();
  expect(tagsApi.suggest).toHaveBeenCalledWith("p");
  expect(offer).toHaveAttribute(
    "title",
    "3 of the 12 closest look-alikes are in this collection",
  );
  // Already chosen and deleted collections are not offered.
  expect(screen.queryByRole("button", { name: "+ Mine" })).toBeNull();
  fireEvent.click(offer);
  expect(
    screen.queryByRole("group", { name: "Suggested collections" }),
  ).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Red dresses" })).toBeChecked();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  });
  expect(tagsApi.assign).toHaveBeenCalledWith(
    ["p"],
    ["mine", "red"],
    "replace",
  );
});
it("asks for no suggestions when several portraits are edited", () => {
  render(
    <TagAssignment
      portraitIds={["p", "q"]}
      initial={[]}
      tags={[tag("red", "Red dresses")]}
      onClose={vi.fn()}
      onSaved={vi.fn(async () => undefined)}
    />,
  );
  expect(tagsApi.suggest).not.toHaveBeenCalled();
});
it("does not reapply a completed tag assignment when refreshing it fails", async () => {
  const refresh = vi
    .fn(async () => undefined)
    .mockRejectedValueOnce(new Error("Read failed"));
  const close = vi.fn();
  render(
    <TagAssignment
      portraitIds={["p"]}
      initial={["tag"]}
      tags={[]}
      onClose={close}
      onSaved={refresh}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Retry refresh" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(tagsApi.assign).toHaveBeenCalledOnce();
});
it("waits for a new tag before Apply can commit the selection", async () => {
  let finish!: (id: string) => void;
  vi.mocked(tagsApi.save).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  render(
    <TagAssignment
      portraitIds={["p"]}
      initial={[]}
      tags={[]}
      onClose={vi.fn()}
      onSaved={vi.fn(async () => undefined)}
    />,
  );
  fireEvent.change(
    screen.getByRole("textbox", { name: "Search collections" }),
    {
      target: { value: "New" },
    },
  );
  fireEvent.click(screen.getByRole("button", { name: "+ Create “New”" }));
  expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  await act(async () => finish("new-tag"));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  await waitFor(() =>
    expect(tagsApi.assign).toHaveBeenCalledWith(["p"], ["new-tag"], "replace"),
  );
});
it("retries refreshing a created tag without creating it again", async () => {
  const refresh = vi
    .fn(async () => undefined)
    .mockRejectedValueOnce(new Error("Read failed"));
  const select = vi.fn();
  render(
    <TagPicker tags={[]} selected={[]} onChange={select} onCreated={refresh} />,
  );
  fireEvent.change(
    screen.getByRole("textbox", { name: "Search collections" }),
    {
      target: { value: "New" },
    },
  );
  fireEvent.click(screen.getByRole("button", { name: "+ Create “New”" }));
  await screen.findByRole("alert");
  expect(select).toHaveBeenCalledWith(["new-tag"]);
  fireEvent.click(
    screen.getByRole("button", { name: "Retry collection refresh" }),
  );
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  expect(tagsApi.save).toHaveBeenCalledOnce();
});
