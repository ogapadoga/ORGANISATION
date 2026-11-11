import { invoke } from "@tauri-apps/api/core";
import type { ToolsAction, LinkChange, DuplicateReport } from "./types";
export const workspaceApi = {
  run: (action: ToolsAction) => invoke<string>("catalogue_tools", { action }),
  repairPreview: (oldRoot: string, newRoot: string) =>
    invoke<LinkChange[]>("preview_folder_repair", { oldRoot, newRoot }),
  duplicates: (similar: boolean) =>
    invoke<DuplicateReport>("find_duplicates", { similar }),
  photoSources: (ids: string[], originals: boolean) =>
    invoke<{ id: string; path: string | null }[]>("contact_sheet_sources", {
      ids,
      originals,
    }),
  exportSheet: (input: {
    path: string;
    format: "pdf" | "png";
    paper: "a4" | "letter";
    pages: number[][];
  }) => invoke<void>("export_contact_sheet", { input }),
};
