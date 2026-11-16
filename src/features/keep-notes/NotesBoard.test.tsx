import { flushPageLeave } from "../../app/pageLeave";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NotesBoard } from "./NotesBoard";
import { filterNotes, newNote, notes } from "./service";
import { recoveryDrafts, flushKeepNotes } from "./draft";
import { flushFeedback } from "../feedback/draft";
afterEach(() => vi.restoreAllMocks());
vi.mock("./service", async (original) => {
  const actual = await original<typeof import("./service")>();
  return {
    ...actual,
    notes: { load: vi.fn(), save: vi.fn(), delete: vi.fn() },
  };
});
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  recoveryDrafts.configure("project-test");
});
it("keeps a failed note draft open and recoverable until retry acknowledges it", async () => {
  vi.mocked(notes.load).mockResolvedValue([]);
  vi.mocked(notes.save)
    .mockRejectedValueOnce("Disk full")
    .mockImplementation(async (v) => ({
      ...v,
      revision: v.revision + 1,
      updatedAt: 100,
    }));
  const busy = vi.fn();
  render(<NotesBoard projectName="A" onClose={vi.fn()} onBusy={busy} />);
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Take a note…" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Take a note…" }));
  fireEvent.change(screen.getByLabelText("Note title"), {
    target: { value: "Keep my draft" },
  });
  fireEvent.change(screen.getByLabelText("Note text"), {
    target: { value: "Do not lose this text" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Close note" }));
  await screen.findByText(
    "There is not enough free space. Free some space and try again.",
  );
  expect(screen.getByLabelText("Note text")).toHaveValue(
    "Do not lose this text",
  );
  expect(recoveryDrafts.list()[0]?.kind).toBe("project_note");
  expect(busy).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByRole("button", { name: "Close note" }));
  await waitFor(() =>
    expect(screen.queryByLabelText("Note text")).not.toBeInTheDocument(),
  );
  expect(recoveryDrafts.list()).toHaveLength(0);
  expect(
    screen.getByRole("button", { name: "Edit Keep my draft" }),
  ).toBeVisible();
});
it("searches checklist text and labels without exposing archived or trashed notes in the active view", () => {
  const a = {
    ...newNote(),
    title: "Brief",
    labels: ["Campaign"],
    items: [
      { id: crypto.randomUUID(), text: "Choose locations", checked: true },
    ],
  };
  const b = {
    ...newNote(),
    title: "Archived locations",
    state: "archived" as const,
  };
  const c = {
    ...newNote(),
    title: "Deleted locations",
    state: "trash" as const,
  };
  expect(
    filterNotes([a, b, c], "notes", "campaign locations", "Campaign"),
  ).toEqual([a]);
  expect(filterNotes([a, b, c], "archive", "locations", "")).toEqual([b]);
  expect(filterNotes([a, b, c], "trash", "locations", "")).toEqual([c]);
});
it("recovers a conflicting draft as a new copy instead of overwriting a newer saved note", async () => {
  const base = { ...newNote(), title: "Original", revision: 1 };
  recoveryDrafts.put(
    "project_note",
    base.id,
    base,
    { ...base, body: "Unsaved thought" },
    base.title,
  );
  vi.mocked(notes.load).mockResolvedValue([
    { ...base, revision: 2, body: "Newer saved text" },
  ]);
  vi.mocked(notes.save).mockImplementation(async (value) => ({
    ...value,
    revision: value.revision + 1,
    updatedAt: 100,
  }));
  render(<NotesBoard projectName="A" onClose={vi.fn()} onBusy={vi.fn()} />);
  expect(await screen.findByLabelText("Note title")).toHaveValue(
    "Original (recovered copy)",
  );
  expect(screen.getByLabelText("Note text")).toHaveValue("Unsaved thought");
  fireEvent.change(screen.getByLabelText("Note text"), {
    target: { value: "Retained recovered thought" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Close note" }));
  await waitFor(() => expect(notes.save).toHaveBeenCalled());
  const sent = vi.mocked(notes.save).mock.calls[0][0];
  expect(sent.id).not.toBe(base.id);
  expect(sent.revision).toBe(0);
});
it("renders a valid recovered draft and its invalid-sibling warning together, without clearing unreadable data", async () => {
  const draft = { ...newNote(), title: "Valid recovery", body: "kept" };
  const invalid = {
    kind: "project_note",
    base: null,
    draft: { ...draft, id: crypto.randomUUID(), items: "broken" },
  };
  const raw = JSON.stringify(
    [invalid, { kind: "project_note", base: null, draft }],
    null,
    2,
  );
  localStorage.setItem("project-test", raw);
  vi.mocked(notes.load).mockResolvedValue([]);
  vi.mocked(notes.save).mockRejectedValue("native unavailable");
  render(<NotesBoard projectName="A" onClose={vi.fn()} onBusy={vi.fn()} />);
  expect(await screen.findByLabelText("Note title")).toHaveValue(
    "Valid recovery",
  );
  expect(screen.getByRole("alert")).toHaveTextContent("valid sibling drafts");
  fireEvent.click(screen.getByRole("button", { name: "Close note" }));
  await screen.findByText("native unavailable");
  expect(localStorage.getItem("project-test")).toBe(raw);
  expect(screen.getByLabelText("Note text")).toHaveValue("kept");
});
it("shows malformed whole-store warning without promising recoverable siblings", async () => {
  const raw = "[ { invalid whole JSON";
  localStorage.setItem("project-test", raw);
  vi.mocked(notes.load).mockResolvedValue([]);
  render(<NotesBoard projectName="A" onClose={vi.fn()} onBusy={vi.fn()} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "automatic recovery is unavailable",
  );
  expect(screen.queryByLabelText("Note title")).not.toBeInTheDocument();
  expect(localStorage.getItem("project-test")).toBe(raw);
});
it("saves an opened conflicting recovery without extra typing and retains its sole source until durable acknowledgement", async () => {
  const base = { ...newNote(), title: "Source", body: "saved", revision: 1 };
  const draft = { ...base, body: "recover me" };
  recoveryDrafts.put("project_note", base.id, base, draft, "");
  vi.mocked(notes.load).mockResolvedValue([
    { ...base, revision: 2, body: "newer saved" },
  ]);
  let resolve!: (v: typeof base) => void;
  vi.mocked(notes.save).mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  render(<NotesBoard projectName="A" onClose={vi.fn()} onBusy={vi.fn()} />);
  await screen.findByLabelText("Note text");
  expect(recoveryDrafts.list()[0].draft).toEqual(draft);
  fireEvent.click(screen.getByRole("button", { name: "Close note" }));
  await waitFor(() => expect(notes.save).toHaveBeenCalledTimes(1));
  expect(recoveryDrafts.list()[0].draft).toEqual(draft);
  const sent = vi.mocked(notes.save).mock.calls[0][0];
  expect(sent.id).not.toBe(base.id);
  expect(sent.revision).toBe(0);
  await act(async () => resolve({ ...sent, revision: 1 }));
  await waitFor(() =>
    expect(screen.queryByLabelText("Note text")).not.toBeInTheDocument(),
  );
  expect(recoveryDrafts.list()).toEqual([]);
  expect(screen.getByText("newer saved")).toBeVisible();
  expect(screen.getByText("recover me")).toBeVisible();
});
it("a conflicting recovery failed save leaves the original recoverable even with no typing", async () => {
  const base = { ...newNote(), revision: 1 };
  recoveryDrafts.put(
    "project_note",
    base.id,
    base,
    { ...base, body: "sole thought" },
    "",
  );
  const original = localStorage.getItem("project-test");
  vi.mocked(notes.load).mockResolvedValue([{ ...base, revision: 2 }]);
  vi.mocked(notes.save).mockRejectedValue("disk full");
  render(<NotesBoard projectName="A" onClose={vi.fn()} onBusy={vi.fn()} />);
  await screen.findByLabelText("Note text");
  await expect(flushFeedback()).rejects.toBe("disk full");
  expect(localStorage.getItem("project-test")).toBe(original);
  expect(screen.getByLabelText("Note text")).toHaveValue("sole thought");
});
it("holds newer empty typing across an older pending acknowledgement and flushes it at close", async () => {
  vi.mocked(notes.load).mockResolvedValue([]);
  const resolves: Array<(v: ReturnType<typeof newNote>) => void> = [];
  vi.mocked(notes.save).mockImplementation(
    () => new Promise((r) => resolves.push(r)),
  );
  render(<NotesBoard projectName="A" onClose={vi.fn()} onBusy={vi.fn()} />);
  await screen.findByRole("button", { name: "Take a note…" });
  fireEvent.click(screen.getByRole("button", { name: "Take a note…" }));
  fireEvent.change(screen.getByLabelText("Note text"), {
    target: { value: "first write" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Close note" }));
  await waitFor(() => expect(resolves).toHaveLength(1));
  fireEvent.change(screen.getByLabelText("Note text"), {
    target: { value: "" },
  });
  const first = vi.mocked(notes.save).mock.calls[0][0];
  await act(async () => resolves[0]({ ...first, revision: 1, updatedAt: 1 }));
  await waitFor(() => expect(resolves).toHaveLength(2));
  expect(screen.getByLabelText("Note text")).toHaveValue("");
  expect(recoveryDrafts.list()[0].draft.body).toBe("");
  const second = vi.mocked(notes.save).mock.calls[1][0];
  expect(second.revision).toBe(1);
  expect(second.body).toBe("");
  await act(async () => resolves[1]({ ...second, revision: 2, updatedAt: 2 }));
  await waitFor(() =>
    expect(screen.queryByLabelText("Note text")).not.toBeInTheDocument(),
  );
  expect(recoveryDrafts.list()).toEqual([]);
});
it("failed removal keeps the editor open; retry cleans recovery without resaving an already committed note", async () => {
  vi.mocked(notes.load).mockResolvedValue([]);
  vi.mocked(notes.save).mockImplementation(async (v) => ({
    ...v,
    revision: v.revision + 1,
    updatedAt: 1,
  }));
  render(<NotesBoard projectName="A" onClose={vi.fn()} onBusy={vi.fn()} />);
  await screen.findByRole("button", { name: "Take a note…" });
  fireEvent.click(screen.getByRole("button", { name: "Take a note…" }));
  fireEvent.change(screen.getByLabelText("Note text"), {
    target: { value: "durably saved" },
  });
  const remove = vi
    .spyOn(Storage.prototype, "removeItem")
    .mockImplementation(() => {
      throw Error("remove denied");
    });
  fireEvent.click(screen.getByRole("button", { name: "Close note" }));
  await screen.findByText(
    /Saved to Notes, but recovery storage cleanup failed/,
  );
  expect(screen.getByLabelText("Note text")).toHaveValue("durably saved");
  expect(notes.save).toHaveBeenCalledTimes(1);
  remove.mockRestore();
  fireEvent.click(screen.getByRole("button", { name: "Close note" }));
  await waitFor(() =>
    expect(screen.queryByLabelText("Note text")).not.toBeInTheDocument(),
  );
  expect(notes.save).toHaveBeenCalledTimes(1);
  expect(recoveryDrafts.list()).toEqual([]);
});
it("quota failure is explicit and close flushing does not hide failed persistence", async () => {
  vi.mocked(notes.load).mockResolvedValue([]);
  vi.mocked(notes.save).mockRejectedValue("native failed");
  render(<NotesBoard projectName="A" onClose={vi.fn()} onBusy={vi.fn()} />);
  await screen.findByRole("button", { name: "Take a note…" });
  fireEvent.click(screen.getByRole("button", { name: "Take a note…" }));
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  fireEvent.change(screen.getByLabelText("Note text"), {
    target: { value: "in memory" },
  });
  expect(screen.getAllByRole("alert")[0]).toHaveTextContent(
    "may be unavailable or full",
  );
  await act(async () => {
    await expect(flushKeepNotes()).rejects.toBe("native failed");
  });
  expect(screen.getByLabelText("Note text")).toHaveValue("in memory");
});
it("retains the source when conflict-copy cleanup fails, then retries without another native save", async () => {
  const base = { ...newNote(), title: "Original", revision: 1 };
  recoveryDrafts.put(
    "project_note",
    base.id,
    base,
    { ...base, body: "only copy" },
    "",
  );
  vi.mocked(notes.load).mockResolvedValue([{ ...base, revision: 2 }]);
  vi.mocked(notes.save).mockImplementation(async (v) => ({
    ...v,
    revision: v.revision + 1,
    updatedAt: 1,
  }));
  render(<NotesBoard projectName="A" onClose={vi.fn()} onBusy={vi.fn()} />);
  await screen.findByLabelText("Note text");
  const remove = vi
    .spyOn(Storage.prototype, "removeItem")
    .mockImplementation(() => {
      throw Error("denied discard");
    });
  fireEvent.click(screen.getByRole("button", { name: "Close note" }));
  await screen.findByText(/source recovery draft could not be cleared/);
  expect(recoveryDrafts.list().some((v) => v.draft.id === base.id)).toBe(true);
  expect(notes.save).toHaveBeenCalledTimes(1);
  remove.mockRestore();
  fireEvent.click(screen.getByRole("button", { name: "Close note" }));
  await waitFor(() =>
    expect(screen.queryByLabelText("Note text")).not.toBeInTheDocument(),
  );
  expect(notes.save).toHaveBeenCalledTimes(1);
  expect(recoveryDrafts.list()).toEqual([]);
});

it("focuses the Notes page without making the shell inert and leaves on Escape", async () => {
  vi.mocked(notes.load).mockResolvedValue([]);
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  const close = vi.fn();
  const view = render(
    <NotesBoard projectName="A" onClose={close} onBusy={vi.fn()} />,
  );
  await screen.findByRole("button", { name: "Take a note…" });
  expect(opener.inert).toBeFalsy();
  const page = document.querySelector(".keep-notes-page")!;
  expect(page).toHaveFocus();
  fireEvent.keyDown(page, { key: "Escape" });
  expect(close).toHaveBeenCalledOnce();
  view.unmount();
  expect(opener.inert).toBeFalsy();
  opener.remove();
});

it("flushes the latest Notes draft through shell navigation and retains failures", async () => {
  vi.mocked(notes.load).mockResolvedValue([]);
  vi.mocked(notes.save).mockRejectedValueOnce(new Error("Disk unavailable"));
  render(
    <NotesBoard projectName="Local notes" onClose={vi.fn()} onBusy={vi.fn()} />,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Take a note…" }));
  fireEvent.change(screen.getByLabelText("Note title"), {
    target: { value: "Keep on leave" },
  });
  await act(async () => {
    await expect(flushPageLeave()).rejects.toThrow("Disk unavailable");
  });
  expect(screen.getByLabelText("Note title")).toHaveValue("Keep on leave");
  vi.mocked(notes.save).mockImplementation(async (v) => ({
    ...v,
    revision: v.revision + 1,
    updatedAt: 1,
  }));
  await act(async () => {
    await flushPageLeave();
  });
  expect(notes.save).toHaveBeenLastCalledWith(
    expect.objectContaining({ title: "Keep on leave" }),
  );
  expect(recoveryDrafts.list()).toEqual([]);
});
