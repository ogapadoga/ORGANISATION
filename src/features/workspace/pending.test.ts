import { expect, it, vi } from "vitest";
import {
  beginWorkspaceTask,
  flushWorkspaceTasks,
  runWorkspaceTask,
} from "./pending";
it("holds close until every accepted batch/export completes, including work queued during the wait", async () => {
  const first = beginWorkspaceTask(),
    finished = vi.fn();
  const waiting = flushWorkspaceTasks().then(finished);
  await Promise.resolve();
  expect(finished).not.toHaveBeenCalled();
  const second = beginWorkspaceTask();
  first();
  await Promise.resolve();
  expect(finished).not.toHaveBeenCalled();
  second();
  await waiting;
  expect(finished).toHaveBeenCalledOnce();
  first();
  await flushWorkspaceTasks();
});

it("a rejected tracked operation preserves its error and does not release another accepted task", async () => {
  const finishOther = beginWorkspaceTask();
  const error = new Error("Native write refused");
  const failing = runWorkspaceTask(async () => {
    throw error;
  });
  await expect(failing).rejects.toBe(error);
  const closed = vi.fn();
  const waiting = flushWorkspaceTasks().then(closed);
  await Promise.resolve();
  expect(closed).not.toHaveBeenCalled();
  finishOther();
  await waiting;
  expect(closed).toHaveBeenCalledOnce();
});
it("synchronous setup failures cannot leave window close waiting forever", async () => {
  const error = new Error("Unable to prepare export");
  await expect(
    runWorkspaceTask(() => {
      throw error;
    }),
  ).rejects.toBe(error);
  await flushWorkspaceTasks();
});
it("tracked results are returned only after asynchronous cleanup releases close", async () => {
  let release!: () => void;
  const cleanup = new Promise<void>((resolve) => {
    release = resolve;
  });
  const saved = { revision: 2 };
  const saving = runWorkspaceTask(async () => {
    try {
      return saved;
    } finally {
      await cleanup;
    }
  });
  const closed = vi.fn();
  const closing = flushWorkspaceTasks().then(closed);
  await Promise.resolve();
  expect(closed).not.toHaveBeenCalled();
  release();
  await expect(saving).resolves.toBe(saved);
  await closing;
  expect(closed).toHaveBeenCalledOnce();
});
