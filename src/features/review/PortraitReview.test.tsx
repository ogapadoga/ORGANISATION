import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PortraitReview } from "./PortraitReview";
import { reviewSource } from "./service";
import { reviewSelection } from "./selection";
import { makeFixtures } from "../../services/fixtures";
vi.mock("./service", () => ({ reviewSource: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => `asset://${path}`,
}));
const people = makeFixtures(3).map((p, i) => ({
  ...p,
  thumbnailPath: i < 2 ? `thumb${i}.png` : null,
}));
const fullscreen = vi.fn<(enabled: boolean) => Promise<void>>(),
  close = vi.fn<() => Promise<void>>();
beforeEach(() => {
  vi.mocked(reviewSource)
    .mockReset()
    .mockImplementation(async (id) =>
      id === people[0].id
        ? "original.png"
        : (people.find((p) => p.id === id)?.thumbnailPath ?? null),
    );
  fullscreen.mockReset().mockResolvedValue();
  close.mockReset().mockResolvedValue();
});
function show() {
  render(
    <PortraitReview
      people={people}
      initialId={people[0].id}
      tags={[]}
      fullscreen={false}
      onFullscreen={fullscreen}
      onClose={close}
    />,
  );
  return screen.getByRole("dialog", { name: "Portrait review" });
}
it("loads original photos, browses using keyboard, hides details and labels legacy thumbnails", async () => {
  const dialog = show();
  expect(
    await screen.findByAltText(`Portrait of ${people[0].displayName}`),
  ).toHaveAttribute("src", "asset://original.png");
  expect(screen.getByText(/Original photo/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Show details" }));
  expect(
    screen.queryByRole("region", { name: "Portrait details" }),
  ).not.toBeInTheDocument();
  fireEvent.keyDown(dialog, { key: "ArrowRight" });
  await screen.findByAltText(`Portrait of ${people[1].displayName}`);
  expect(screen.getByText(/Thumbnail preview/)).toBeInTheDocument();
  fireEvent.keyDown(dialog, { key: "End" });
  await screen.findByRole("img", {
    name: `No photo for ${people[2].displayName}`,
  });
  expect(screen.getByRole("button", { name: "Next portrait" })).toBeDisabled();
  fireEvent.keyDown(dialog, { key: "Home" });
  await screen.findByAltText(`Portrait of ${people[0].displayName}`);
  expect(
    screen.getByRole("button", { name: "Previous portrait" }),
  ).toBeDisabled();
});
it("falls back from a broken original to the thumbnail and then a clean placeholder", async () => {
  show();
  const image = await screen.findByAltText(
    `Portrait of ${people[0].displayName}`,
  );
  fireEvent.error(image);
  expect(
    screen.getByAltText(`Portrait of ${people[0].displayName}`),
  ).toHaveAttribute("src", "asset://thumb0.png");
  expect(screen.getByText(/Thumbnail preview/)).toBeInTheDocument();
  fireEvent.error(screen.getByAltText(`Portrait of ${people[0].displayName}`));
  expect(
    screen.getByRole("img", { name: `No photo for ${people[0].displayName}` }),
  ).toBeInTheDocument();
});
it("ignores a late photo response after advancing to a different portrait", async () => {
  let finish: (path: string) => void = () => {};
  vi.mocked(reviewSource).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const dialog = show();
  fireEvent.keyDown(dialog, { key: "ArrowRight" });
  await screen.findByAltText(`Portrait of ${people[1].displayName}`);
  await act(async () => finish("late.png"));
  expect(
    screen.getByAltText(`Portrait of ${people[1].displayName}`),
  ).toHaveAttribute("src", "asset://thumb1.png");
  expect(
    screen.queryByAltText(`Portrait of ${people[0].displayName}`),
  ).not.toBeInTheDocument();
});
it("reports fullscreen failures, permits retry and routes Escape through close restoration", async () => {
  fullscreen.mockRejectedValueOnce(new Error("Window unavailable"));
  const dialog = show();
  fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
  await screen.findByRole("alert");
  expect(fullscreen).toHaveBeenCalledWith(true);
  fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
  await waitFor(() => expect(fullscreen).toHaveBeenCalledTimes(2));
  fireEvent(dialog, new Event("cancel", { bubbles: true, cancelable: true }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
});
it("keeps captured filter order, skips removed records and shares the existing record objects", () => {
  const selected = reviewSelection(people, [
    people[2].id,
    "gone",
    people[0].id,
  ]);
  expect(selected).toEqual([people[2], people[0]]);
  expect(selected[1]).toBe(people[0]);
});
it("double-clicks into black fullscreen and restores review before closing", async () => {
  const dialog = show();
  fireEvent.doubleClick(
    await screen.findByAltText(`Portrait of ${people[0].displayName}`),
  );
  await waitFor(() => expect(dialog).toHaveClass("review-cinema"));
  expect(fullscreen).toHaveBeenLastCalledWith(true);
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(dialog).not.toHaveClass("review-cinema"));
  expect(fullscreen).toHaveBeenLastCalledWith(false);
  expect(close).not.toHaveBeenCalled();
});
