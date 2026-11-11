import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { PortraitInput } from "../../services/catalogue";
export interface BatchItem {
  key: string;
  input: PortraitInput;
  source: { kind: "path"; path: string } | { kind: "bytes"; bytes: number[] };
}
export interface BatchResult {
  results: {
    key: string;
    status: "saved" | "error" | "pending" | "cancelled";
    id: string | null;
    error: string | null;
  }[];
  workers: number;
  elapsedMs: number;
}
export interface ImportProgress {
  jobId: string;
  completed: number;
  total: number;
  workers: number;
}
export const imageBatch = {
  run: (jobId: string, items: BatchItem[]) =>
    invoke<BatchResult>("import_portrait_batch", { jobId, items }),
  control: (jobId: string, action: "pause" | "resume" | "cancel" | "finish") =>
    invoke<void>("control_image_import", { jobId, action }),
  progress: (jobId: string, update: (completed: number) => void) =>
    listen<ImportProgress>("image-import-progress", (event) => {
      if (event.payload.jobId === jobId) update(event.payload.completed);
    }),
};
