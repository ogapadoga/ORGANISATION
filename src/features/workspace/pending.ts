const tasks = new Set<Promise<void>>();
/** Native window close waits for accepted database batches and exports. */
export function beginWorkspaceTask() {
  let finish: () => void = () => undefined;
  const task = new Promise<void>((resolve) => {
    finish = resolve;
  });
  tasks.add(task);
  let finished = false;
  return () => {
    if (!finished) {
      finished = true;
      tasks.delete(task);
      finish();
    }
  };
}
export async function flushWorkspaceTasks() {
  while (tasks.size) await Promise.all([...tasks]);
}

/** Track the complete operation lifetime while preserving its result or error. */
export async function runWorkspaceTask<T>(
  operation: () => T | Promise<T>,
): Promise<T> {
  const finish = beginWorkspaceTask();
  try {
    return await operation();
  } finally {
    finish();
  }
}
