import { invoke } from "@tauri-apps/api/core";
import { backupCreated } from "./secondCopy";
import { open, save } from "@tauri-apps/plugin-dialog";
import { runWorkspaceTask } from "../workspace/pending";

export interface BackupSummary {
  lastVerifiedAt?: number | null;
  id: string;
  path: string;
  fileName: string;
  createdAt: number;
  size: number;
  kind: "manual" | "automatic" | "safety";
  portraitCount: number;
  boardCount: number;
  tagCount: number;
  feedbackCount: number;
  linkedFolderCount: number;
  imageCount: number;
  missingManagedFiles: number;
  formatVersion: number;
  integrity: "verified" | "not checked";
}
export interface RestoreResult {
  mode: "replace" | "merge" | "roster";
  safetyBackup: BackupSummary;
  portraitsAdded: number;
  portraitsSkipped: number;
  portraitsUpdated?: number;
  boardsAdded: number;
  feedbackAdded: number;
}
const filter = [
  { name: "ORGANISATION backup", extensions: ["organisation-backup"] },
];
export const backups = {
  verify: (id: string) =>
    invoke<BackupSummary>("verify_managed_backup", { id }),
  list: () => invoke<BackupSummary[]>("list_backups"),
  create: () =>
    runWorkspaceTask(async () => {
      const item = await invoke<BackupSummary>("create_backup");
      backupCreated();
      return item;
    }),
  inspect: (path: string) => invoke<BackupSummary>("inspect_backup", { path }),
  restore: (path: string, mode: "replace" | "merge" | "roster") =>
    runWorkspaceTask(() =>
      invoke<RestoreResult>("restore_backup", { path, mode }),
    ),
  remove: (id: string) => invoke<void>("delete_backup", { id }),
  ensureAutomatic: (schedule: string, retention: number) =>
    runWorkspaceTask(async () => {
      const item = await invoke<BackupSummary | null>(
        "ensure_automatic_backup",
        { schedule, retention },
      );
      if (item) backupCreated();
      return item;
    }),
  chooseImport: () =>
    open({ multiple: false, directory: false, filters: filter }),
  export: async (item: BackupSummary) => {
    const destination = await save({
      filters: filter,
      defaultPath: item.fileName,
    });
    if (!destination) return false;
    const path = destination.endsWith(".organisation-backup")
      ? destination
      : `${destination}.organisation-backup`;
    await runWorkspaceTask(() =>
      invoke<void>("export_backup", { id: item.id, destination: path }),
    );
    return true;
  },
};
