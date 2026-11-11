import { useEffect, useRef, useState } from "react";
import { chooseFolder, type FolderLinkTarget } from "./service";
import { FOLDER_HINT, startFolderLinking } from "./session";
import "./folder-linking.css";

export interface FolderLinkingMode {
  enabled: boolean;
  toggle: () => void;
  status: string;
}

export function useFolderLinking(
  available: boolean,
  enabled: boolean,
  toggle: () => void,
  onLinked: (target: FolderLinkTarget) => Promise<void>,
  onNotice: (message: string) => void,
): FolderLinkingMode {
  const [status, setStatus] = useState(FOLDER_HINT);
  const gate = useRef({ busy: false });
  useEffect(() => {
    if (!available || !enabled) return;
    return startFolderLinking({
      gate: gate.current,
      choose: chooseFolder,
      onLinked,
      onStatus: setStatus,
      onNotice,
      onExit: toggle,
    });
  }, [available, enabled, toggle, onLinked, onNotice]);
  return { enabled: available && enabled, toggle, status };
}
