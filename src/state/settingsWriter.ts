import { userMessage } from "../services/errors";
import type { Section } from "../types/domain";

type SettingsValues = Record<string, unknown>;
const SETTINGS_DEBOUNCE_MS = 300;

/** Owns pending preferences until native acknowledgement; one drain writes in order. */
export class SettingsWriter {
  private values: SettingsValues = {};
  private sections: Section[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private active: Promise<void> | null = null;
  constructor(
    private save: (
      values: SettingsValues,
      sections: Section[],
    ) => Promise<void>,
    private failed: (message: string) => void,
  ) {}
  update(values: SettingsValues, sections: Section[] = [], debounce = false) {
    Object.assign(this.values, values);
    if (sections.length) this.sections = sections;
    clearTimeout(this.timer);
    if (debounce)
      this.timer = setTimeout(this.saveInBackground, SETTINGS_DEBOUNCE_MS);
    else this.saveInBackground();
  }
  private saveInBackground = () => {
    // drain reports the failure and retains the edits. Automatic saves have no
    // caller to reject to; explicit flush still rejects so close/navigation stops.
    void this.flush().catch(() => {
      /* The writer reports failures and retains pending settings for retry. */
    });
  };
  flush = (): Promise<void> => {
    clearTimeout(this.timer);
    if (!this.active) {
      if (!Object.keys(this.values).length && !this.sections.length)
        return Promise.resolve();
      this.active = this.drain().finally(() => {
        this.active = null;
      });
    }
    return this.active.then(() => {
      // Edits can arrive in a save-acknowledgement microtask after drain's last
      // iteration. A flush still waits for those accepted edits before closing.
      if (
        this.active ||
        Object.keys(this.values).length ||
        this.sections.length
      )
        return this.flush();
    });
  };
  private async drain() {
    while (Object.keys(this.values).length || this.sections.length) {
      const values = this.values;
      const sections = this.sections;
      this.values = {};
      this.sections = [];
      try {
        await this.save(values, sections);
      } catch (error) {
        // A later edit wins per key; unchanged failed keys and category edits
        // remain retryable even if no further user input arrives.
        this.values = { ...values, ...this.values };
        if (!this.sections.length) this.sections = sections;
        this.failed(
          `Appearance/settings could not be saved: ${userMessage(error)}. Your changes remain pending; retry saving or closing the window.`,
        );
        throw error;
      }
    }
  }
}
