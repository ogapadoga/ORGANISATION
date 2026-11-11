import { invoke } from "@tauri-apps/api/core";
import { folders } from "../../services/folders";

export interface FolderLinkTarget {
  id: string;
  kind: "portrait" | "board";
  name: string;
  previous: string | null;
}

export async function chooseFolder(target: FolderLinkTarget): Promise<boolean> {
  const path = await folders.pick();
  if (!path) return false;
  await invoke<void>("link_folder", {
    kind: target.kind,
    id: target.id,
    previous: target.previous,
    path,
  });
  return true;
}
