import type { Portrait } from "../types/domain";

export function hasUnavailableFolder(portrait: Portrait): boolean {
  return (
    !!portrait.linkedFolderPath &&
    !!portrait.lastFolderStatus &&
    !["available", "unknown"].includes(portrait.lastFolderStatus)
  );
}
