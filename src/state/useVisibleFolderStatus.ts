import { useEffect } from "react";
import type { Portrait, FolderStatus } from "../types/domain";
import { folders } from "../services/folders";
const checked = new Map<string, number>();
export function useVisibleFolderStatus(
  p: Portrait,
  onStatus?: (id: string, path: string, status: FolderStatus) => void,
  folderService: typeof folders = folders,
) {
  useEffect(() => {
    if (!p.linkedFolderPath || !onStatus) return;
    const path = p.linkedFolderPath;
    const key = `${p.id}:${path}`;
    if (Date.now() - (checked.get(key) ?? 0) < 60000) return;
    checked.set(key, Date.now());
    if (checked.size > 20000) checked.clear();
    folderService
      .refresh(p.id)
      .then((info) => onStatus(p.id, path, info.status))
      .catch(() => {
        // Background probes are best-effort; allow retry without interrupting browsing.
        checked.delete(key);
      });
  }, [p.id, p.linkedFolderPath, onStatus, folderService]);
}
