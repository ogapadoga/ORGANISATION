import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useSyncExternalStore } from "react";
import { runWorkspaceTask } from "../workspace/pending";
import { userMessage } from "../../services/errors";
interface Status {
  destination: string | null;
  pending: number;
  localVerifiedAt: number | null;
  copyVerifiedAt: number | null;
  problem: string | null;
}
interface CopyState {
  status: Status | null;
  busy: boolean;
  error: string;
}
let state: CopyState = { status: null, busy: false, error: "" };
const listeners = new Set<() => void>();
function update(next: CopyState) {
  state = next;
  for (const f of listeners) f();
}
function subscribe(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
export function useBackupCopyStatus() {
  return useSyncExternalStore(subscribe, () => state);
}
let pending: Promise<void> | undefined;
function perform(command: string, args?: Record<string, unknown>) {
  update({ ...state, busy: true, error: "" });
  const task = runWorkspaceTask(() => invoke<Status>(command, args))
    .then((status) => update({ status, busy: false, error: "" }))
    .catch((e) => update({ ...state, busy: false, error: userMessage(e) }))
    .finally(() => {
      if (pending === task) pending = undefined;
    });
  pending = task;
  return task;
}
export function syncBackupCopies() {
  if (!isTauri()) return Promise.resolve();
  return pending ?? perform("sync_backup_copies");
}
export async function configureBackupCopy(folder: string | null) {
  if (pending) await pending;
  return perform("configure_backup_copy", { folder });
}
export function useBackupCopyWorker(ready: boolean) {
  useEffect(() => {
    if (!ready || !isTauri()) return;
    void syncBackupCopies();
    const timer = setInterval(() => {
      if (state.status?.destination || state.error) void syncBackupCopies();
    }, 30000);
    return () => clearInterval(timer);
  }, [ready]);
}
export function backupCreated() {
  if (state.status?.destination) void syncBackupCopies();
}
