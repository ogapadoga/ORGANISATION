import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ImageImportDialog, imageName } from "./ImageImportDialog";
import { imageBatch, type BatchItem, type BatchResult } from "./batch";
import { defaultSections, makeFixtures } from "../../services/fixtures";
import { flushWorkspaceTasks } from "../workspace/pending";
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => false,
  invoke: vi.fn(),
}));
import { importPhoto, commitCrop, releasePhoto } from "../thumbnail/service";
vi.mock("../thumbnail/service", () => ({
  importPhoto: vi.fn(),
  commitCrop: vi.fn(),
  releasePhoto: vi.fn(),
}));
vi.mock("./batch", () => ({
  imageBatch: {
    run: vi.fn(),
    control: vi.fn(async () => undefined),
    progress: vi.fn(async () => () => undefined),
  },
}));
const result = (
  items: BatchItem[],
  statuses: BatchResult["results"][number]["status"][],
): BatchResult => ({
  workers: 12,
  elapsedMs: 100,
  results: items.map((item, index) => ({
    key: item.key,
    status: statuses[index],
    id: statuses[index] === "saved" ? item.key : null,
    error: statuses[index] === "error" ? "Invalid image content" : null,
  })),
});
it("retries only unsaved images with stable IDs after partial native failure", async () => {
  vi.mocked(imageBatch.run).mockReset();
  vi.mocked(imageBatch.run)
    .mockImplementationOnce(async (_, items) =>
      result(items, ["saved", "error", "pending"]),
    )
    .mockImplementationOnce(async (_, items) =>
      result(items, ["saved", "saved"]),
    );
  const closed = vi.fn(),
    saved = vi.fn(async () => undefined);
  render(
    <ImageImportDialog
      sources={[
        "C:\\fixtures\\One.jpg",
        "C:\\fixtures\\Two.WEBP",
        "C:\\fixtures\\Three.png",
      ]}
      sectionId="powder"
      sections={defaultSections}
      onClose={closed}
      onSaved={saved}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Import 3 portraits" }));
  await screen.findByText(/1 of 3 saved.*Invalid image content/);
  const first = vi.mocked(imageBatch.run).mock.calls[0][1];
  fireEvent.click(screen.getByRole("button", { name: "Import 2 portraits" }));
  await waitFor(() => expect(closed).toHaveBeenCalledOnce());
  const retry = vi.mocked(imageBatch.run).mock.calls[1][1];
  expect(retry.map((item) => item.key)).toEqual(
    first.slice(1).map((item) => item.key),
  );
  expect(retry.map((item) => item.input.displayName)).toEqual(["Two", "Three"]);
  expect(retry.every((item) => item.input.sectionId === "powder")).toBe(true);
});
it("pause/resume and Stop retain the close barrier until native completion", async () => {
  vi.mocked(imageBatch.run).mockReset();
  vi.mocked(imageBatch.control).mockClear();
  let finish: (result: BatchResult) => void = () => undefined;
  let accepted: BatchItem[] = [];
  vi.mocked(imageBatch.run).mockImplementation((_, items) => {
    accepted = items;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  const closed = vi.fn();
  render(
    <ImageImportDialog
      sources={["C:\\fixtures\\One.jpg", "C:\\fixtures\\Two.WEBP"]}
      sectionId="blush"
      sections={defaultSections}
      onClose={closed}
      onSaved={async () => undefined}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Import 2 portraits" }));
  await waitFor(() => expect(imageBatch.run).toHaveBeenCalledOnce());
  let flushed = false;
  const closing = flushWorkspaceTasks().then(() => {
    flushed = true;
  });
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  await screen.findByRole("button", { name: "Resume" });
  expect(flushed).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Resume" }));
  await screen.findByRole("button", { name: "Pause" });
  fireEvent.click(screen.getByRole("button", { name: "Stop import" }));
  await waitFor(() =>
    expect(imageBatch.control).toHaveBeenCalledWith(
      expect.any(String),
      "cancel",
    ),
  );
  expect(flushed).toBe(false);
  finish(result(accepted, ["saved", "cancelled"]));
  await screen.findByText(/Import stopped/);
  await closing;
  expect(flushed).toBe(true);
  expect(closed).not.toHaveBeenCalled();
  expect(
    screen.getByRole("button", { name: "Import 1 portrait" }),
  ).toBeEnabled();
});

it("retries only the missing album photo and releases every prepared draft", async () => {
  const portrait = makeFixtures(1)[0];
  vi.mocked(importPhoto).mockResolvedValue({
    token: "draft",
    width: 1,
    height: 1,
    source: "source",
    preview: "preview",
    transform: null,
  });
  vi.mocked(commitCrop)
    .mockResolvedValueOnce("one")
    .mockRejectedValueOnce(new Error("Write failed"))
    .mockResolvedValueOnce("two");
  const closed = vi.fn();
  render(
    <ImageImportDialog
      sources={["a.png", "b.jpg"]}
      portrait={portrait}
      sectionId={portrait.sectionId}
      sections={defaultSections}
      onClose={closed}
      onSaved={async () => {}}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Add 2 photos to album" }),
  );
  await screen.findByText(/1 of 2 saved.*Write failed/);
  fireEvent.click(screen.getByRole("button", { name: "Add 1 photo to album" }));
  await waitFor(() => expect(closed).toHaveBeenCalledOnce());
  expect(vi.mocked(importPhoto).mock.calls.map(([request]) => request)).toEqual(
    ["a.png", "b.jpg", "b.jpg"].map((path) => ({ kind: "file", path })),
  );
  const targets = vi.mocked(commitCrop).mock.calls.map(([, target]) => target);
  expect(targets[0]).toEqual({
    id: portrait.id,
    album: true,
    photoId: expect.any(String),
  });
  expect(targets[1]).toEqual(targets[2]);
  expect(targets[0]).not.toEqual(targets[1]);
  expect(releasePhoto).toHaveBeenCalledTimes(3);
});

it("names portraits from HEIC, AVIF, JPEG XL and camera RAW files", () => {
  expect(imageName(String.raw`C:\Phone\IMG_0042.HEIC`)).toBe("IMG_0042");
  expect(imageName("Sky.avif")).toBe("Sky");
  expect(imageName("Anna Novak.jxl")).toBe("Anna Novak");
  expect(imageName("D:/Shoot/_DSC1234.ARW")).toBe("_DSC1234");
  expect(imageName("scan.cr3")).toBe("scan");
  expect(imageName("Portrait.jpeg")).toBe("Portrait");
  expect(imageName("animation.gif")).toBeNull();
  expect(imageName("notes.txt")).toBeNull();
  expect(imageName(".heic")).toBeNull();
});
