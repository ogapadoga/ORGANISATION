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
vi.mock("./service", () => ({ tagsApi: { save: vi.fn(), assign: vi.fn() } }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(tagsApi.save).mockResolvedValue("new-tag");
  vi.mocked(tagsApi.assign).mockResolvedValue();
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
