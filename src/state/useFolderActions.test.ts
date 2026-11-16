import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useFolderActions } from "./useFolderActions";
import { folders } from "../services/folders";
import { catalogue } from "../services/catalogue";
import type { Portrait } from "../types/domain";
vi.mock("../services/catalogue", () => ({ catalogue: { save: vi.fn() } }));
vi.mock("../services/folders", () => ({
  folders: {
    pick: vi.fn(),
    link: vi.fn(),
    refresh: vi.fn(),
    open: vi.fn(),
    copy: vi.fn(),
  },
}));
const person: Portrait = {
  id: "p",
  displayName: "Old name",
  notes: "Old notes",
  sectionId: "s",
  tagIds: ["old"],
  linkedFolderPath: null,
  thumbnailPath: null,
  sortOrder: 0,
  lastFolderStatus: null,
  lastOpenedAt: null,
  createdAt: "",
  updatedAt: "",
};
beforeEach(() => vi.clearAllMocks());
it("does not reopen an older failed folder after a newer folder action or unmount", async () => {
  let fail!: (e: Error) => void;
  vi.mocked(folders.open).mockReturnValueOnce(
    new Promise((_, reject) => {
      fail = reject;
    }),
  );
  const edit = vi.fn(),
    notify = vi.fn(),
    reload = vi.fn(async () => [person]);
  const { result, unmount } = renderHook(() =>
    useFolderActions(reload, notify, edit),
  );
  let first!: Promise<void>;
  act(() => {
    first = result.current.open({ ...person, linkedFolderPath: "C:\\fixture" });
  });
  await act(async () =>
    result.current.open({ ...person, id: "new", linkedFolderPath: "C:\\new" }),
  );
  unmount();
  await act(async () => {
    fail(new Error("Old folder unavailable"));
    await first;
  });
  expect(edit).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
  expect(reload).toHaveBeenCalledOnce();
});
it("reports a failed recovery read without falling back to the captured record", async () => {
  vi.mocked(folders.open).mockRejectedValueOnce(new Error("Folder missing"));
  const edit = vi.fn(),
    notify = vi.fn();
  const { result } = renderHook(() =>
    useFolderActions(
      vi.fn(async () => {
        throw new Error("Read failed");
      }),
      notify,
      edit,
    ),
  );
  await act(async () =>
    result.current.open({ ...person, linkedFolderPath: "C:\\fixture" }),
  );
  expect(edit).not.toHaveBeenCalled();
  expect(notify).toHaveBeenLastCalledWith(
    expect.stringContaining("Read failed"),
    "error",
  );
});
it("opens only the freshly loaded portrait after a failed folder open", async () => {
  const linked = { ...person, linkedFolderPath: "C:\\fixture" };
  const fresh = { ...linked, displayName: "New name", notes: "New notes" };
  vi.mocked(folders.open).mockRejectedValueOnce(new Error("Folder missing"));
  const edit = vi.fn();
  const { result } = renderHook(() =>
    useFolderActions(
      vi.fn(async () => ({ portraits: [fresh] })),
      vi.fn(),
      edit,
    ),
  );
  await act(async () => result.current.open(linked));
  expect(edit).toHaveBeenCalledExactlyOnceWith(fresh);
});
it("does not recreate an editor for a portrait deleted while its folder open failed", async () => {
  vi.mocked(folders.open).mockRejectedValueOnce(new Error("Folder missing"));
  const edit = vi.fn(),
    notify = vi.fn();
  const { result } = renderHook(() =>
    useFolderActions(
      vi.fn(async () => ({ portraits: [] })),
      notify,
      edit,
    ),
  );
  await act(async () =>
    result.current.open({ ...person, linkedFolderPath: "C:\\fixture" }),
  );
  expect(edit).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalledWith(
    expect.stringMatching(/no longer|removed/i),
  );
});
it("does not open a stale editor when opening a folder succeeded but reloading failed", async () => {
  const edit = vi.fn(),
    notify = vi.fn();
  const { result } = renderHook(() =>
    useFolderActions(
      vi.fn(async () => {
        throw new Error("Read unavailable");
      }),
      notify,
      edit,
    ),
  );
  await act(async () =>
    result.current.open({ ...person, linkedFolderPath: "C:\\fixture" }),
  );
  expect(folders.open).toHaveBeenCalledWith("p");
  expect(edit).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalledWith(
    expect.stringMatching(/opened.*refresh/i),
    "error",
  );
});
it("relinks only the folder after a delayed picker instead of overwriting newer portrait fields", async () => {
  let choose!: (path: string) => void;
  vi.mocked(folders.pick).mockReturnValueOnce(
    new Promise((resolve) => {
      choose = resolve;
    }),
  );
  const reload = vi.fn(async () => undefined),
    notify = vi.fn();
  const { result } = renderHook(() =>
    useFolderActions(reload, notify, vi.fn()),
  );
  let operation!: Promise<void>;
  act(() => {
    operation = result.current.relink(person);
  });
  await act(async () => {
    choose("C:\\fixture");
    await operation;
  });
  expect(catalogue.save).not.toHaveBeenCalled();
  expect(folders).toHaveProperty("link");
  expect(
    (folders as unknown as { link: ReturnType<typeof vi.fn> }).link,
  ).toHaveBeenCalledWith("p", null, "C:\\fixture");
  expect(reload).toHaveBeenCalledOnce();
});
it("reports overlapping picker requests and becomes usable after cancellation", async () => {
  let cancel!: (path: null) => void;
  vi.mocked(folders.pick)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        cancel = resolve;
      }),
    )
    .mockResolvedValue(null);
  const notify = vi.fn();
  const { result } = renderHook(() =>
    useFolderActions(vi.fn(), notify, vi.fn()),
  );
  let first!: Promise<void>;
  act(() => {
    first = result.current.relink(person);
  });
  await act(async () => result.current.relink({ ...person, id: "other" }));
  expect(folders.pick).toHaveBeenCalledOnce();
  expect(notify).toHaveBeenCalledWith(
    expect.stringMatching(/finish|already|wait/i),
  );
  await act(async () => {
    cancel(null);
    await first;
    await result.current.relink(person);
  });
  expect(folders.pick).toHaveBeenCalledTimes(2);
});
