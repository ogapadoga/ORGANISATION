import { StrictMode } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ImageViewer } from "./ImageViewer";
import { viewer, type ViewerListing } from "./service";
const native = vi.hoisted(() => ({
  setFullscreen: vi.fn<(enabled: boolean) => Promise<void>>(),
}));
vi.mock("./service", () => ({
  viewer: {
    load: vi.fn(),
    folder: vi.fn(),
    folderRoots: vi.fn(),
    subfolders: vi.fn(),
    thumbnails: vi.fn(),
    image: vi.fn(),
    copyFiles: vi.fn(),
    pasteFiles: vi.fn(),
    deleteReview: vi.fn(),
    recycle: vi.fn(),
  },
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => native }));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => `asset://${path}`,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
const listing: ViewerListing = {
  folder: "C:\\Photos O'Neil 空间",
  parent: "C:\\",
  breadcrumbs: [
    { name: "C:", path: "C:\\" },
    { name: "Photos O'Neil 空间", path: "C:\\Photos O'Neil 空间" },
  ],
  generation: 7,
  selected: "a",
  entries: [
    {
      id: "a",
      name: "Photo 1.jpg",
      extension: "JPG",
      kind: "image",
      bytes: 1024,
      modified: 2,
    },
    {
      id: "b",
      name: "Photo 2.png",
      extension: "PNG",
      kind: "image",
      bytes: 2048,
      modified: 3,
    },
    {
      id: "c",
      name: "reference.eps",
      extension: "EPS",
      kind: "file",
      bytes: 99,
      modified: 1,
    },
    {
      id: "d",
      name: "Subfolder",
      extension: "",
      kind: "folder",
      bytes: 0,
      modified: 1,
    },
  ],
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(viewer.load).mockResolvedValue(listing);
  vi.mocked(viewer.folderRoots).mockResolvedValue({
    desktop: null,
    libraries: [],
    oneDrive: null,
    drives: [],
  });
  vi.mocked(viewer.subfolders).mockResolvedValue([]);
  vi.mocked(viewer.thumbnails).mockResolvedValue(undefined);
  vi.mocked(viewer.image).mockImplementation(async (id) => ({
    path: `C:\\Photos\\${id}.jpg`,
    name: id === "a" ? "Photo 1.jpg" : "Photo 2.png",
    width: 800,
    height: 1000,
    bytes: 1024,
  }));
  native.setFullscreen.mockResolvedValue();
  vi.mocked(viewer.deleteReview).mockResolvedValue({
    token: "confirmed-a",
    name: "Photo 1.jpg",
    path: "C:\\Photos\\a.jpg",
    bytes: 1024,
  });
  vi.mocked(viewer.recycle).mockResolvedValue({
    listing: {
      ...listing,
      generation: 8,
      entries: listing.entries.filter((entry) => entry.id !== "a"),
      selected: null,
    },
    name: "Photo 1.jpg",
    count: 1,
    deleteWarning: null,
    refreshWarning: null,
  });
});
it("toggles thumbnails with Ctrl+click and enables deletion for selected pictures", async () => {
  render(<ImageViewer />);
  const first = await screen.findByRole("button", { name: "Photo 1.jpg" });
  const second = screen.getByRole("button", { name: "Photo 2.png" });
  fireEvent.click(second, { ctrlKey: true });
  expect(first).toHaveAttribute("aria-pressed", "true");
  expect(second).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText(/2 selected/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Delete pictures" })).toBeEnabled();
  fireEvent.doubleClick(second, { ctrlKey: true });
  expect(viewer.deleteReview).not.toHaveBeenCalled();
  expect(viewer.image).not.toHaveBeenCalled();

  fireEvent.click(second, { ctrlKey: true });
  expect(first).toHaveAttribute("aria-pressed", "true");
  expect(second).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(second, { ctrlKey: true });
  fireEvent.click(second);
  expect(first).toHaveAttribute("aria-pressed", "false");
  expect(second).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Delete picture" })).toBeEnabled();
});
it("ignores Delete while typing and explains when the selection is hidden", async () => {
  render(<ImageViewer />);
  await screen.findByRole("button", { name: "Photo 1.jpg" });
  fireEvent.keyDown(screen.getByLabelText("Search folder"), { key: "Delete" });
  expect(viewer.deleteReview).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Search folder"), {
    target: { value: "Photo 2" },
  });
  expect(screen.getByRole("button", { name: "Delete picture" })).toBeDisabled();
  fireEvent.keyDown(window, { key: "Delete" });
  expect(viewer.deleteReview).not.toHaveBeenCalled();
  expect(viewer.recycle).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("hidden items");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("copies selected files with Ctrl+C while preserving text copy", async () => {
  vi.mocked(viewer.copyFiles).mockResolvedValue(undefined);
  render(<ImageViewer />);
  const picture = await screen.findByRole("button", { name: "Photo 1.jpg" });
  fireEvent.keyDown(screen.getByLabelText("Search folder"), {
    key: "c",
    ctrlKey: true,
  });
  expect(viewer.copyFiles).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "reference.eps" }), {
    ctrlKey: true,
  });
  await act(async () => fireEvent.keyDown(window, { key: "c", ctrlKey: true }));
  expect(viewer.copyFiles).toHaveBeenNthCalledWith(1, ["a", "c"], 7);
  fireEvent.click(picture);
  fireEvent.keyDown(picture, { key: "c", ctrlKey: true });
  expect(await screen.findByRole("status")).toHaveTextContent(
    "“Photo 1.jpg” copied to the clipboard.",
  );
  expect(viewer.copyFiles).toHaveBeenNthCalledWith(2, ["a"], 7);
});

it("pastes files into the displayed folder and reveals the first copy", async () => {
  const firstPath = listing.folder + "\\New.psd";
  vi.mocked(viewer.pasteFiles).mockResolvedValue({
    count: 1,
    skipped: 0,
    firstPath,
    firstError: null,
  });
  vi.mocked(viewer.load).mockImplementation(async (path) =>
    path === firstPath
      ? {
          ...listing,
          generation: 8,
          selected: "new",
          entries: [
            ...listing.entries,
            {
              ...listing.entries[0],
              id: "new",
              name: "New.psd",
              kind: "psd",
              extension: "PSD",
            },
          ],
        }
      : listing,
  );
  render(<ImageViewer />);
  await screen.findByRole("button", { name: "Photo 1.jpg" });
  fireEvent.keyDown(screen.getByLabelText("Search folder"), {
    key: "v",
    ctrlKey: true,
  });
  expect(viewer.pasteFiles).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: "v", ctrlKey: true });
  expect(
    await screen.findByRole("button", { name: "New.psd" }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(viewer.pasteFiles).toHaveBeenCalledExactlyOnceWith(7);
  expect(viewer.load).toHaveBeenLastCalledWith(firstPath);
  expect(await screen.findByRole("status")).toHaveTextContent("1 file pasted.");
});
it("copies visible files from a mixed selection and queues Ctrl+V until the copy finishes", async () => {
  let finishCopy!: () => void;
  vi.mocked(viewer.copyFiles)
    .mockResolvedValueOnce(undefined)
    .mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishCopy = resolve)),
    );
  vi.mocked(viewer.pasteFiles).mockResolvedValueOnce({
    count: 1,
    skipped: 0,
    firstPath: null,
    firstError: null,
  });
  render(<ImageViewer />);
  const photo = await screen.findByRole("button", { name: "Photo 1.jpg" });
  fireEvent.click(screen.getByRole("button", { name: "Subfolder" }), {
    ctrlKey: true,
  });
  fireEvent.keyDown(photo, { key: "c", ctrlKey: true });
  expect(await screen.findByText(/1 selected item skipped/)).toBeVisible();
  expect(viewer.copyFiles).toHaveBeenCalledExactlyOnceWith(["a"], 7);

  fireEvent.keyDown(photo, { key: "c", ctrlKey: true });
  fireEvent.keyDown(photo, { key: "v", ctrlKey: true });
  expect(screen.getByRole("status")).toHaveTextContent("Paste queued");
  expect(viewer.pasteFiles).not.toHaveBeenCalled();
  await act(async () => finishCopy());
  expect(viewer.pasteFiles).toHaveBeenCalledExactlyOnceWith(7);
  expect(screen.getByRole("status")).toHaveTextContent("1 file pasted.");
});

it("refreshes a pasted file even if Refresh was clicked while the paste was running", async () => {
  let finishPaste!: (
    value: Awaited<ReturnType<typeof viewer.pasteFiles>>,
  ) => void;
  vi.mocked(viewer.pasteFiles).mockImplementationOnce(
    () => new Promise((resolve) => (finishPaste = resolve)),
  );
  const firstPath = `${listing.folder}\\New.jpg`;
  vi.mocked(viewer.load).mockImplementation(async (path) =>
    path === firstPath
      ? {
          ...listing,
          generation: 9,
          entries: [
            ...listing.entries,
            { ...listing.entries[0], id: "new", name: "New.jpg" },
          ],
        }
      : listing,
  );
  render(<ImageViewer />);
  const tile = await screen.findByRole("button", { name: "Photo 1.jpg" });
  fireEvent.keyDown(tile, { key: "v", ctrlKey: true });
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Refresh folder" })),
  );
  await act(async () =>
    finishPaste({ count: 1, skipped: 0, firstPath, firstError: null }),
  );
  expect(await screen.findByRole("button", { name: "New.jpg" })).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("1 file pasted.");
});
it("Delete after Ctrl+C recycles the visible selection without a dialog", async () => {
  let finishCopy!: () => void;
  vi.mocked(viewer.copyFiles).mockImplementationOnce(
    () => new Promise<void>((resolve) => (finishCopy = resolve)),
  );
  const thumbnail = "data:image/png;base64,thumb";
  vi.mocked(viewer.thumbnails).mockImplementation(
    async (ids, generation, emit) => {
      if (generation !== 7) return new Promise(() => {});
      if (ids.includes("b")) emit({ id: "b", data: thumbnail, error: null });
    },
  );
  vi.mocked(viewer.recycle).mockResolvedValueOnce({
    listing: {
      ...listing,
      generation: 8,
      entries: [
        { ...listing.entries[1], id: "a" },
        ...listing.entries.slice(2),
      ],
      selected: null,
    },
    name: "Photo 1.jpg",
    count: 1,
    deleteWarning: null,
    refreshWarning: null,
  });
  render(<ImageViewer />);
  const survivor = await screen.findByRole("img", { name: "Photo 2.png" });
  fireEvent.keyDown(window, { key: "c", ctrlKey: true });
  expect(viewer.copyFiles).toHaveBeenCalledExactlyOnceWith(["a"], 7);
  await act(async () => {
    fireEvent.keyDown(window, { key: "Delete" });
  });
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "Photo 1.jpg" }),
    ).not.toBeInTheDocument(),
  );
  expect(viewer.recycle).toHaveBeenCalledExactlyOnceWith("confirmed-a");
  expect(viewer.deleteReview).toHaveBeenCalledExactlyOnceWith(["a"], 7);
  expect(screen.getByRole("img", { name: "Photo 2.png" })).toBe(survivor);
  expect(survivor).toHaveAttribute("src", thumbnail);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Photo 2.png" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByRole("status")).toHaveTextContent(
    "moved to the Recycle Bin",
  );
  fireEvent.keyDown(window, { key: "Delete", repeat: true });
  expect(viewer.deleteReview).toHaveBeenCalledTimes(1);
  await act(async () => finishCopy());
  expect(screen.getByRole("status")).toHaveTextContent(
    "moved to the Recycle Bin",
  );
});
it("recycling from fullscreen advances to the next image and preserves fullscreen", async () => {
  let finishDecoding!: () => void;
  const decoded = new Promise<void>((resolve) => {
    finishDecoding = resolve;
  });
  const decode = vi.fn(() => decoded);
  vi.stubGlobal(
    "Image",
    class {
      decode = decode;
    },
  );
  try {
    render(<ImageViewer />);
    const tile = await screen.findByRole("button", { name: "Photo 1.jpg" });
    await act(async () => {
      fireEvent.doubleClick(tile);
    });
    fireEvent.click(screen.getByRole("button", { name: "Delete picture" }));
    await waitFor(() => expect(decode).toHaveBeenCalledOnce());
    expect(screen.getByAltText("Photo 1.jpg")).toBeVisible();
    await act(async () => finishDecoding());
    await waitFor(() =>
      expect(screen.getByAltText("Photo 2.png")).toHaveAttribute(
        "src",
        "asset://C:\\Photos\\b.jpg",
      ),
    );
    expect(viewer.image).toHaveBeenLastCalledWith("b", 8);
    expect(native.setFullscreen).not.toHaveBeenCalledWith(false);
  } finally {
    vi.unstubAllGlobals();
  }
});
it("returns to the folder when the final fullscreen picture is recycled", async () => {
  vi.mocked(viewer.load).mockResolvedValue({
    ...listing,
    entries: [listing.entries[0]],
  });
  vi.mocked(viewer.recycle).mockResolvedValue({
    listing: { ...listing, entries: [], selected: null, generation: 8 },
    name: "Photo 1.jpg",
    count: 1,
    deleteWarning: null,
    refreshWarning: null,
  });
  render(<ImageViewer />);
  const tile = await screen.findByRole("button", { name: "Photo 1.jpg" });
  await act(async () => {
    fireEvent.doubleClick(tile);
  });
  fireEvent.click(screen.getByRole("button", { name: "Delete picture" }));
  await screen.findByText("This folder is empty.");
  expect(native.setFullscreen).toHaveBeenLastCalledWith(false);
  expect(screen.queryByLabelText("Fullscreen image")).not.toBeInTheDocument();
});
it("disables deletion for folders and other files, and reports recycle failure without losing the image", async () => {
  render(<ImageViewer />);
  fireEvent.click(await screen.findByRole("button", { name: "Subfolder" }));
  expect(screen.getByRole("button", { name: "Delete picture" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "reference.eps" }));
  expect(screen.getByRole("button", { name: "Delete picture" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Photo 1.jpg" }));
  vi.mocked(viewer.recycle).mockRejectedValueOnce("Recycle Bin unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Delete picture" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Recycle Bin unavailable",
  );
  expect(screen.getByRole("button", { name: "Photo 1.jpg" })).toBeVisible();
});
it("opens double-clicked images in native black fullscreen and returns with Escape", async () => {
  render(<ImageViewer />);
  const tile = await screen.findByRole("button", { name: "Photo 1.jpg" });
  await act(async () => {
    fireEvent.doubleClick(tile);
  });
  await screen.findByLabelText("Fullscreen image");
  expect(native.setFullscreen).toHaveBeenCalledWith(true);
  fireEvent.keyDown(window, { key: "ArrowRight" });
  await waitFor(() => expect(viewer.image).toHaveBeenLastCalledWith("b", 7));
  await waitFor(() =>
    expect(screen.getByAltText("Photo 2.png")).toHaveAttribute(
      "src",
      "asset://C:\\Photos\\b.jpg",
    ),
  );
  fireEvent.keyDown(window, { key: "Escape" });
  await waitFor(() =>
    expect(screen.queryByLabelText("Fullscreen image")).not.toBeInTheDocument(),
  );
  expect(native.setFullscreen).toHaveBeenLastCalledWith(false);
  expect(screen.getByRole("button", { name: "Photo 2.png" })).toBeVisible();
});
it("searches filenames and shows unsupported file tiles for reference", async () => {
  render(<ImageViewer />);
  fireEvent.doubleClick(
    await screen.findByRole("button", { name: "reference.eps" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "listed for reference",
  );
  expect(viewer.image).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Search folder"), {
    target: { value: "Photo 2" },
  });
  expect(screen.getByRole("button", { name: "Photo 2.png" })).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Photo 1.jpg" }),
  ).not.toBeInTheDocument();
});
it("navigates a scoped subfolder and can go back", async () => {
  vi.mocked(viewer.folder).mockResolvedValue({
    ...listing,
    folder: listing.folder + "\\Subfolder",
    parent: listing.folder,
    entries: [],
    generation: 8,
    selected: null,
  });
  render(<ImageViewer />);
  fireEvent.doubleClick(
    await screen.findByRole("button", { name: "Subfolder" }),
  );
  await screen.findByText("This folder is empty.");
  expect(viewer.folder).toHaveBeenCalledWith("d", 7);
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await screen.findByRole("button", { name: "Photo 1.jpg" });
  expect(viewer.load).toHaveBeenLastCalledWith(listing.folder);
});
it("loads bounded preview batches and mounts only rows near the viewport", async () => {
  vi.mocked(viewer.load).mockResolvedValue({
    ...listing,
    entries: Array.from({ length: 101 }, (_, i) => ({
      ...listing.entries[0],
      id: String(i),
      name: `Photo ${String(i).padStart(3, "0")}.jpg`,
    })),
  });
  render(<ImageViewer />);
  await screen.findByRole("button", { name: "Photo 000.jpg" });
  await waitFor(() => expect(viewer.thumbnails).toHaveBeenCalled());
  expect(vi.mocked(viewer.thumbnails).mock.calls.at(-1)?.[0]).toHaveLength(12);
  fireEvent.scroll(screen.getByRole("main", { name: "Image folder browser" }), {
    target: { scrollTop: 3200 },
  });
  await screen.findByRole("button", { name: "Photo 060.jpg" });
  expect(
    screen.queryByRole("button", { name: "Photo 000.jpg" }),
  ).not.toBeInTheDocument();
});
it("reveals an Explorer-selected image in a large folder", async () => {
  vi.mocked(viewer.load).mockResolvedValue({
    ...listing,
    selected: "60",
    entries: Array.from({ length: 65 }, (_, i) => ({
      ...listing.entries[0],
      id: String(i),
      name: `Photo ${String(i).padStart(3, "0")}.jpg`,
    })),
  });
  render(<ImageViewer />);
  expect(
    await screen.findByRole("button", { name: "Photo 060.jpg" }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    screen.queryByRole("button", { name: "Photo 000.jpg" }),
  ).not.toBeInTheDocument();
});
it("ignores the first StrictMode startup response when it arrives late", async () => {
  let resolveFirst: (value: ViewerListing) => void = () => {};
  vi.mocked(viewer.load).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
  );
  render(
    <StrictMode>
      <ImageViewer />
    </StrictMode>,
  );
  await screen.findByRole("button", { name: "Photo 1.jpg" });
  await act(async () =>
    resolveFirst({ ...listing, folder: "C:\\Late", entries: [] }),
  );
  expect(screen.getByLabelText("Folder address")).toHaveValue(listing.folder);
});
it("keeps the folder visible when native fullscreen fails", async () => {
  native.setFullscreen.mockRejectedValueOnce(new Error("Window unavailable"));
  render(<ImageViewer />);
  fireEvent.doubleClick(
    await screen.findByRole("button", { name: "Photo 1.jpg" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Window unavailable",
  );
  expect(screen.queryByLabelText("Fullscreen image")).not.toBeInTheDocument();
});
it("Escape cancels a delayed image response without entering fullscreen later", async () => {
  let finish: (image: {
    path: string;
    name: string;
    width: number;
    height: number;
    bytes: number;
  }) => void = () => {};
  vi.mocked(viewer.image).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render(<ImageViewer />);
  fireEvent.doubleClick(
    await screen.findByRole("button", { name: "Photo 1.jpg" }),
  );
  fireEvent.keyDown(window, { key: "Escape" });
  await act(async () =>
    finish({
      path: "C:\\late.jpg",
      name: "Late",
      width: 10,
      height: 10,
      bytes: 10,
    }),
  );
  expect(native.setFullscreen).not.toHaveBeenCalledWith(true);
  expect(screen.queryByLabelText("Fullscreen image")).not.toBeInTheDocument();
});

it("rolls back delayed fullscreen entry when another folder becomes current", async () => {
  let finishFullscreen!: () => void;
  native.setFullscreen.mockImplementationOnce(
    () => new Promise<void>((resolve) => (finishFullscreen = resolve)),
  );
  vi.mocked(viewer.folder).mockResolvedValue({
    ...listing,
    folder: `${listing.folder}\\Subfolder`,
    generation: 8,
    selected: null,
    entries: [{ ...listing.entries[0], name: "Different photo.jpg" }],
  });
  render(<ImageViewer />);
  fireEvent.doubleClick(
    await screen.findByRole("button", { name: "Photo 1.jpg" }),
  );
  await waitFor(() => expect(native.setFullscreen).toHaveBeenCalledWith(true));
  fireEvent.doubleClick(screen.getByRole("button", { name: "Subfolder" }));
  await screen.findByRole("button", { name: "Different photo.jpg" });
  await act(async () => finishFullscreen());
  expect(native.setFullscreen).toHaveBeenLastCalledWith(false);
  expect(screen.queryByLabelText("Fullscreen image")).not.toBeInTheDocument();
  fireEvent.keyDown(window, { key: "Delete" });
  expect(viewer.deleteReview).not.toHaveBeenCalled();
});

it("blocks fullscreen recycling when the native review path differs from the displayed path", async () => {
  vi.mocked(viewer.deleteReview).mockResolvedValueOnce({
    token: "wrong-path",
    name: "Different photo.jpg",
    path: "C:\\Photos\\different.jpg",
    bytes: 1024,
  });
  render(<ImageViewer />);
  fireEvent.doubleClick(
    await screen.findByRole("button", { name: "Photo 1.jpg" }),
  );
  await screen.findByLabelText("Fullscreen image");
  fireEvent.keyDown(window, { key: "Delete" });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "displayed picture changed",
  );
  expect(viewer.recycle).not.toHaveBeenCalled();
});

it("paints previews before the batch ends and ignores them after folder navigation", async () => {
  let emitOld!: Parameters<typeof viewer.thumbnails>[2];
  let finishOld!: () => void;
  let finishFolder!: (next: ViewerListing) => void;
  const oldBatch = new Promise<void>((resolve) => {
    finishOld = resolve;
  });
  vi.mocked(viewer.thumbnails).mockImplementation((ids, generation, emit) => {
    if (generation === 7 && ids.includes("a")) {
      emitOld = emit;
      return oldBatch;
    }
    return Promise.resolve();
  });
  vi.mocked(viewer.folder).mockReturnValue(
    new Promise((resolve) => {
      finishFolder = resolve;
    }),
  );

  render(<ImageViewer />);
  const subfolder = await screen.findByRole("button", { name: "Subfolder" });
  const preview = { id: "a", data: "data:image/png;base64,first", error: null };
  act(() => emitOld(preview));
  expect(screen.getByRole("img", { name: "Photo 1.jpg" })).toBeVisible();

  fireEvent.doubleClick(subfolder);
  await act(async () => {
    emitOld({ ...preview, id: "b" });
    finishOld();
  });
  expect(screen.queryByRole("img", { name: "Photo 2.png" })).toBeNull();
  expect(viewer.thumbnails).toHaveBeenCalledTimes(1);

  await act(async () =>
    finishFolder({
      ...listing,
      folder: listing.folder + "\\Subfolder",
      parent: listing.folder,
      generation: 8,
      entries: [listing.entries[1]],
    }),
  );
  expect(screen.getByRole("button", { name: "Photo 2.png" })).toBeVisible();
  expect(screen.queryByRole("img", { name: "Photo 2.png" })).toBeNull();
});

it("keeps the fullscreen preview visible until the original is decoded for zoom", async () => {
  let enterFullscreen!: () => void;
  native.setFullscreen.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        enterFullscreen = resolve;
      }),
  );
  const path = "C:\\Photos\\a.jpg";
  const preview = "data:image/jpeg;base64,preview";
  vi.mocked(viewer.image).mockResolvedValueOnce({
    path,
    name: "Photo 1.jpg",
    width: 6000,
    height: 4000,
    bytes: 1024,
    preview: { data: preview, width: 2400, height: 1600 },
  });
  const originalDecode = Object.getOwnPropertyDescriptor(
    HTMLImageElement.prototype,
    "decode",
  );
  let finishOriginal!: () => void;
  const original = new Promise<void>((resolve) => {
    finishOriginal = resolve;
  });
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true,
    value: () => original,
  });
  try {
    render(<ImageViewer />);
    fireEvent.doubleClick(
      await screen.findByRole("button", { name: "Photo 1.jpg" }),
    );
    await waitFor(() => expect(enterFullscreen).toBeDefined());
    await act(async () => enterFullscreen());
    const photo = await screen.findByRole("img", { name: "Photo 1.jpg" });
    expect(photo).toHaveAttribute("src", preview);
    fireEvent.keyDown(window, { key: "+" });
    expect(photo.style.transform).toContain("scale(1.25)");
    expect(photo).toHaveAttribute("src", preview);
    await act(async () => finishOriginal());
    await waitFor(() =>
      expect(photo).toHaveAttribute("src", "asset://" + path),
    );
    fireEvent.click(screen.getByRole("button", { name: "Fit" }));
    expect(photo).toHaveAttribute("src", preview);
  } finally {
    if (originalDecode) {
      Object.defineProperty(
        HTMLImageElement.prototype,
        "decode",
        originalDecode,
      );
    } else {
      Reflect.deleteProperty(HTMLImageElement.prototype, "decode");
    }
  }
});

it("blocks picture changes while leaving fullscreen and allows reopening after exit", async () => {
  render(<ImageViewer />);
  fireEvent.doubleClick(
    await screen.findByRole("button", { name: "Photo 1.jpg" }),
  );
  await screen.findByRole("img", { name: "Photo 1.jpg" });
  let finishExit!: () => void;
  native.setFullscreen.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishExit = resolve;
      }),
  );
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.keyDown(window, { key: "ArrowRight" });
  await act(async () => {});
  fireEvent.keyDown(window, { key: "Escape" });
  expect(
    screen.queryByRole("img", { name: "Photo 2.png" }),
  ).not.toBeInTheDocument();
  expect(
    native.setFullscreen.mock.calls.filter(([enabled]) => !enabled),
  ).toHaveLength(1);
  expect(screen.getByText(/leaving fullscreen/i)).toBeInTheDocument();
  await act(async () => finishExit());
  fireEvent.doubleClick(
    await screen.findByRole("button", { name: "Photo 2.png" }),
  );
  expect(await screen.findByRole("img", { name: "Photo 2.png" })).toBeVisible();
});
