import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Snapshot } from "../../services/catalogue";
import { backups } from "./service";
import { useAutomaticBackup } from "./useAutomaticBackup";
import { flushWorkspaceTasks } from "../workspace/pending";

vi.mock("./service", () => ({ backups: { ensureAutomatic: vi.fn() } }));

function snapshot(schedule = "changes", retention: unknown = 7): Snapshot {
  return {
    sections: [],
    portraits: [],
    settings: { backup_schedule: schedule, backup_retention: retention },
  };
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(backups.ensureAutomatic).mockReset().mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("automatic backup lifecycle", () => {
  it("does not schedule unopened libraries or disabled automatic backups", async () => {
    const flush = vi.fn(async () => {}),
      notify = vi.fn();
    const { rerender } = renderHook(
      ({ data }) => useAutomaticBackup(data, flush, notify),
      { initialProps: { data: null as Snapshot | null } },
    );
    rerender({ data: snapshot("off") });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_600_000);
    });
    expect(flush).not.toHaveBeenCalled();
    expect(backups.ensureAutomatic).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("debounces changes and waits for pending settings before taking a backup", async () => {
    const pending = deferred(),
      flush = vi.fn(() => pending.promise);
    const { rerender } = renderHook(
      ({ data }) => useAutomaticBackup(data, flush, vi.fn()),
      { initialProps: { data: snapshot() } },
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    rerender({ data: snapshot() });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_799);
    });
    expect(flush).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(flush).toHaveBeenCalledTimes(1);
    expect(backups.ensureAutomatic).not.toHaveBeenCalled();
    const closed = vi.fn();
    const closing = flushWorkspaceTasks().then(closed);
    await act(async () => {});
    expect(closed).not.toHaveBeenCalled();
    await act(async () => {
      pending.resolve();
      await closing;
    });
    expect(backups.ensureAutomatic).toHaveBeenCalledWith("changes", 7);
    expect(closed).toHaveBeenCalledOnce();
  });

  it("prevents overlapping checks and clamps retention without losing later retries", async () => {
    const pending = deferred(),
      flush = vi.fn(() => pending.promise),
      notify = vi.fn();
    renderHook(() =>
      useAutomaticBackup(snapshot("changes", 99), flush, notify),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(flush).toHaveBeenCalledTimes(1);
    expect(backups.ensureAutomatic).not.toHaveBeenCalled();
    await act(async () => {
      pending.resolve();
    });
    expect(backups.ensureAutomatic).toHaveBeenCalledWith("changes", 30);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(backups.ensureAutomatic).toHaveBeenCalledTimes(2);
  });

  it("reports failed settings and native backup calls and releases its in-flight guard", async () => {
    const flush = vi
        .fn<() => Promise<void>>()
        .mockRejectedValueOnce(new Error("settings unavailable"))
        .mockResolvedValue(undefined),
      notify = vi.fn();
    vi.mocked(backups.ensureAutomatic)
      .mockRejectedValueOnce(new Error("backup unavailable"))
      .mockResolvedValue(null);
    renderHook(() => useAutomaticBackup(snapshot("daily", -8), flush, notify));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(notify).toHaveBeenLastCalledWith("settings unavailable", "error");
    expect(backups.ensureAutomatic).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_600_000);
    });
    expect(notify).toHaveBeenLastCalledWith("backup unavailable", "error");
    expect(backups.ensureAutomatic).toHaveBeenLastCalledWith("daily", 1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_600_000);
    });
    expect(backups.ensureAutomatic).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("cancels both startup and interval checks when the workspace unmounts", async () => {
    const flush = vi.fn(async () => {}),
      notify = vi.fn();
    const { unmount } = renderHook(() =>
      useAutomaticBackup(snapshot("daily"), flush, notify),
    );
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(7_200_000);
    });
    expect(flush).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
