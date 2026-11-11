import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { installClipboardPhoto } from "./service";
import {
  importPhoto,
  commitCrop,
  releasePhoto,
  type Imported,
} from "../thumbnail/service";
import { flushWorkspaceTasks } from "../workspace/pending";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../thumbnail/service", () => ({
  importPhoto: vi.fn(),
  commitCrop: vi.fn(),
  releasePhoto: vi.fn(),
}));
const image: Imported = {
  token: "draft",
  source: "source.png",
  preview: "preview.png",
  width: 7680,
  height: 4320,
  transform: null,
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(importPhoto).mockResolvedValue(image);
  vi.mocked(commitCrop).mockResolvedValue("photo");
  vi.mocked(releasePhoto).mockResolvedValue();
});

it("normal shutdown waits for accepted paste import, commit and draft release", async () => {
  const importing = deferred<Imported>(),
    committing = deferred<string>(),
    releasing = deferred<void>();
  vi.mocked(importPhoto).mockReturnValue(importing.promise);
  vi.mocked(commitCrop).mockReturnValue(committing.promise);
  vi.mocked(releasePhoto).mockReturnValue(releasing.promise);
  const paste = installClipboardPhoto({
    kind: "portrait",
    id: "person",
    name: "Name",
  });
  let closed = false;
  const closing = flushWorkspaceTasks().then(() => {
    closed = true;
  });
  await Promise.resolve();
  expect(closed).toBe(false);
  importing.resolve(image);
  await Promise.resolve();
  expect(closed).toBe(false);
  expect(commitCrop).toHaveBeenCalledOnce();
  committing.resolve("photo");
  await Promise.resolve();
  expect(closed).toBe(false);
  releasing.resolve();
  await paste;
  await closing;
  expect(closed).toBe(true);
});
it("a rejected import cannot leave shutdown permanently waiting", async () => {
  vi.mocked(importPhoto).mockRejectedValue(new Error("Invalid image"));
  await expect(
    installClipboardPhoto({ kind: "portrait", id: "person", name: "Name" }),
  ).rejects.toThrow("Invalid image");
  await flushWorkspaceTasks();
  expect(releasePhoto).not.toHaveBeenCalled();
});
it("failed commits release the draft, retain the original error and unblock shutdown", async () => {
  vi.mocked(commitCrop).mockRejectedValue(new Error("Save refused"));
  await expect(
    installClipboardPhoto({ kind: "portrait", id: "person", name: "Name" }),
  ).rejects.toThrow("Save refused");
  expect(releasePhoto).toHaveBeenCalledExactlyOnceWith("draft");
  await flushWorkspaceTasks();
});
it("board pastes participate in the same shutdown wait until their native save completes", async () => {
  const saving = deferred<string>();
  vi.mocked(invoke).mockReturnValue(saving.promise);
  const paste = installClipboardPhoto({
    kind: "board",
    id: "board",
    name: "Board",
  });
  let closed = false;
  const closing = flushWorkspaceTasks().then(() => {
    closed = true;
  });
  await Promise.resolve();
  expect(invoke).toHaveBeenCalledWith("install_board_photo", {
    id: "board",
    token: "draft",
  });
  expect(closed).toBe(false);
  saving.resolve("saved");
  await paste;
  await closing;
  expect(closed).toBe(true);
});
