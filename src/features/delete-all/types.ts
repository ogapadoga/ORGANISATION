import type { BackupSummary } from "../backups/service";

export type DeleteScope = { kind: "category" | "collection"; id: string };
export interface DeleteReview {
  scope: DeleteScope;
  name: string;
  expectedIds: string[];
}
export interface DeleteAllResult {
  deletedCount: number;
  safetyBackup: BackupSummary;
}
