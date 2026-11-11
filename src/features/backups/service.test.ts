import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { backups } from "./service";
import { flushWorkspaceTasks } from "../workspace/pending";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));
beforeEach(() => vi.mocked(invoke).mockReset());

it.each(["success", "failure"])(
  "automatic backup keeps native close waiting through %s and permits retry",
  async (outcome) => {
    let complete!: () => void;
    let fail!: (error: Error) => void;
    vi.mocked(invoke).mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          complete = () => resolve(null);
          fail = reject;
        }),
    );
    const backup = backups.ensureAutomatic("daily", 7);
    const failed =
      outcome === "failure"
        ? expect(backup).rejects.toThrow("backup write refused")
        : null;
    const closed = vi.fn();
    const closing = flushWorkspaceTasks().then(closed);
    await Promise.resolve();
    expect(closed).not.toHaveBeenCalled();
    if (failed) {
      fail(new Error("backup write refused"));
      await failed;
    } else {
      complete();
      await expect(backup).resolves.toBeNull();
    }
    await closing;
    expect(closed).toHaveBeenCalledOnce();
    vi.mocked(invoke).mockResolvedValueOnce(null);
    await expect(backups.ensureAutomatic("daily", 7)).resolves.toBeNull();
    expect(invoke).toHaveBeenLastCalledWith("ensure_automatic_backup", {
      schedule: "daily",
      retention: 7,
    });
  },
);
