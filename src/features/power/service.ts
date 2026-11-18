import { invoke } from "@tauri-apps/api/core";
import type {
  PowerAction,
  PowerData,
  RoundMember,
  StorageReport,
  MissingImage,
} from "./types";
export const powerApi = {
  load: () => invoke<PowerData>("power_load"),
  roundMembers: (projectId: string, id: string) =>
    invoke<RoundMember[]>("project_round_members", { projectId, id }),
  edit: (action: PowerAction) => invoke<string>("power_edit", { action }),
  scan: (root: string, sectionId: string, batchId: string | null) =>
    invoke<string>("power_scan", { root, sectionId, batchId }),
  intake: (id: string, skip = false, allowDuplicate = false) =>
    invoke<string>("power_intake", { id, skip, allowDuplicate }),
  repairImage: (
    row: MissingImage,
    replacement: string | null,
    png: number[] | null,
  ) =>
    invoke<void>("repair_missing_image", {
      input: { entry: row.entry, part: row.part, replacement, png },
    }),
  storage: (cleanup: string[] | null = null) =>
    invoke<StorageReport>("power_storage", { cleanup }),
  colours: (ids: string[]) =>
    invoke<{ id: string; colour?: string; error?: string }[]>("power_colours", {
      ids,
    }),
  csv: (path: string, text: string | null = null) =>
    invoke<string>("power_sheet_io", { path, text }),
};
