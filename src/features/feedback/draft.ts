import { userMessage } from "../../services/errors";
import type { FeedbackNote } from "./service";

/** Serialises autosave, preserving edits made while an earlier write is in flight. */
export class FeedbackDraft {
  private pending: FeedbackNote | null = null;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private revision: number;
  constructor(
    note: FeedbackNote,
    private save: (note: FeedbackNote) => Promise<FeedbackNote>,
    private onSaved: (note: FeedbackNote) => void,
    private onState: (state: string) => void,
  ) {
    this.revision = note.revision;
  }
  update(note: FeedbackNote) {
    this.pending = note;
    this.onState("Unsaved changes");
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.flush().catch(() => {
        /* drain reports the save failure and retains the draft for retry. */
      });
    }, 500);
  }
  flush = async (): Promise<void> => {
    clearTimeout(this.timer);
    if (this.running) {
      await this.running;
      if (this.pending) await this.flush();
      return;
    }
    if (!this.pending) return;
    this.running = this.drain();
    try {
      await this.running;
    } finally {
      this.running = null;
    }
  };
  private async drain() {
    while (this.pending) {
      const draft = this.pending;
      this.pending = null;
      this.onState("Saving…");
      try {
        const saved = await this.save({ ...draft, revision: this.revision });
        this.revision = saved.revision;
        this.onSaved(saved);
      } catch (error) {
        this.pending ??= draft;
        this.onState(`Not saved: ${userMessage(error)}`);
        throw error;
      }
    }
    this.onState("All changes saved");
  }
}
let active: FeedbackDraft | null = null;
export const setActiveFeedbackDraft = (draft: FeedbackDraft | null) => {
  active = draft;
};
export const flushFeedback = async () => {
  await (await import("../keep-notes/draft")).flushKeepNotes();
  await active?.flush();
};
