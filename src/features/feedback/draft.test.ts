import { describe, expect, it, vi } from "vitest";
import { FeedbackDraft } from "./draft";
import type { FeedbackNote } from "./service";
const note: FeedbackNote = {
  id: "test",
  title: "Idea",
  body: "",
  category: "ideas",
  priority: 1,
  status: "open",
  archived: false,
  sortOrder: 0,
  revision: 1,
  createdAt: "",
  updatedAt: "",
};
describe("Feedback autosave", () => {
  it("serializes overlapping edits and uses the revision returned by the previous save", async () => {
    let complete: (value: FeedbackNote) => void = () => undefined;
    const save = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<FeedbackNote>((resolve) => {
            complete = resolve;
          }),
      )
      .mockImplementationOnce(async (value: FeedbackNote) => ({
        ...value,
        revision: 3,
      }));
    const saved = vi.fn();
    const state = vi.fn();
    const writer = new FeedbackDraft(note, save, saved, state);
    writer.update({ ...note, title: "First" });
    const flush = writer.flush();
    writer.update({ ...note, title: "Latest", body: "Typed during saving" });
    complete({ ...note, title: "First", revision: 2 });
    await flush;
    await writer.flush();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0]).toMatchObject({
      title: "Latest",
      body: "Typed during saving",
      revision: 2,
    });
    expect(state).toHaveBeenLastCalledWith("All changes saved");
  });
  it("retains a failed draft and retries without claiming it was saved", async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error("Disk unavailable"))
      .mockImplementationOnce(async (value: FeedbackNote) => ({
        ...value,
        revision: 2,
      }));
    const state = vi.fn();
    const writer = new FeedbackDraft(note, save, vi.fn(), state);
    writer.update({ ...note, body: "Keep this draft" });
    await expect(writer.flush()).rejects.toThrow("Disk unavailable");
    expect(state).toHaveBeenLastCalledWith(
      "Not saved: Error: Disk unavailable",
    );
    await writer.flush();
    expect(save.mock.calls[1][0]).toMatchObject({
      body: "Keep this draft",
      revision: 1,
    });
    expect(state).toHaveBeenLastCalledWith("All changes saved");
  });
});
