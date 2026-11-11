import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import type { FolderStatus } from "../types/domain";
export const folders = {
  pick: () =>
    open({ directory: true, multiple: false, title: "Link a folder" }),
  link: (id: string, previous: string | null, path: string) =>
    invoke<void>("link_folder", { kind: "portrait", id, previous, path }),
  open: (id: string) => invoke<void>("open_folder", { id }),
  refresh: (id: string) =>
    invoke<{ status: FolderStatus; canonicalPath: string | null }>(
      "refresh_folder",
      { id },
    ),
  copy: (path: string) => writeText(path),
};
export const boardFolders: typeof folders = {
  ...folders,
  link: (id, previous, path) =>
    invoke<void>("link_folder", { kind: "board", id, previous, path }),
  open: (id) => invoke<void>("open_folder", { id, kind: "board" }),
  refresh: (id) => invoke("refresh_folder", { id, kind: "board" }),
};
