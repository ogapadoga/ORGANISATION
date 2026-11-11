import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { useCatalogue } from "../../state/useCatalogue";
import { NotesBoard } from "./NotesBoard";
import { notes } from "./service";
import { recoveryDrafts } from "./draft";
const native = vi.hoisted(() => ({
  close: null as null | ((e: { preventDefault: () => void }) => Promise<void>),
  destroy: vi.fn(async () => {}),
  busy: vi.fn(),
  back: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: vi.fn(),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onCloseRequested: async (fn: typeof native.close) => {
      native.close = fn;
      return () => {};
    },
    destroy: native.destroy,
  }),
}));
vi.mock("../../services/catalogue", () => ({
  catalogue: {
    load: async () => ({ sections: [], portraits: [], settings: {} }),
    settings: async () => {},
  },
}));
vi.mock("./service", async (original) => ({
  ...(await original<typeof import("./service")>()),
  notes: { load: vi.fn(async () => []), save: vi.fn(), delete: vi.fn() },
}));
function Harness() {
  useCatalogue();
  return (
    <NotesBoard
      projectName="Fixture"
      onClose={native.back}
      onBusy={native.busy}
    />
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  recoveryDrafts.configure("close-fixture");
});
afterEach(() => vi.restoreAllMocks());
async function edit() {
  render(<Harness />);
  const compose = await screen.findByRole("button", { name: "Take a note…" });
  await waitFor(() => expect(compose).toBeEnabled());
  fireEvent.click(compose);
  fireEvent.change(await screen.findByLabelText("Note text"), {
    target: { value: "pending close text" },
  });
  await waitFor(() => expect(native.close).not.toBeNull());
}
it("the actual native-close hook waits for Notes acknowledgement before destroying the window", async () => {
  let finish!: (v: Awaited<ReturnType<typeof notes.save>>) => void;
  vi.mocked(notes.save).mockImplementation(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  await edit();
  const preventDefault = vi.fn();
  const closing = native.close!({ preventDefault });
  await waitFor(() => expect(notes.save).toHaveBeenCalledTimes(1));
  expect(preventDefault).toHaveBeenCalled();
  expect(native.destroy).not.toHaveBeenCalled();
  const sent = vi.mocked(notes.save).mock.calls[0][0];
  await act(async () => {
    finish({ ...sent, revision: 1, updatedAt: 1 });
    await closing;
  });
  expect(native.destroy).toHaveBeenCalledTimes(1);
  expect(recoveryDrafts.list()).toEqual([]);
});
it("the actual close hook refuses destruction on native failure or failed recovery cleanup and supports retry", async () => {
  vi.mocked(notes.save)
    .mockRejectedValueOnce("native disk failure")
    .mockImplementation(async (v) => ({
      ...v,
      revision: v.revision + 1,
      updatedAt: 1,
    }));
  await edit();
  await act(async () => {
    await native.close!({ preventDefault: vi.fn() });
  });
  expect(native.destroy).not.toHaveBeenCalled();
  expect(recoveryDrafts.list()[0].draft.body).toBe("pending close text");
  const remove = vi
    .spyOn(Storage.prototype, "removeItem")
    .mockImplementation(() => {
      throw Error("remove failure");
    });
  await act(async () => {
    await native.close!({ preventDefault: vi.fn() });
  });
  expect(native.destroy).not.toHaveBeenCalled();
  expect(notes.save).toHaveBeenCalledTimes(2);
  remove.mockRestore();
  await act(async () => {
    await native.close!({ preventDefault: vi.fn() });
  });
  expect(native.destroy).toHaveBeenCalledTimes(1);
  expect(notes.save).toHaveBeenCalledTimes(2);
});
