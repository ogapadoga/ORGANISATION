import { useEffect, useRef, useState } from "react";
import { installClipboardPhoto, type PhotoTarget } from "./service";
import { INSTALL_HINT, startPhotoInstallation } from "./session";

export interface PhotoInstallationMode {
  enabled: boolean;
  toggle: () => void;
  status: string;
}

export function usePhotoInstallation(
  available: boolean,
  onInstalled: (target: PhotoTarget) => Promise<void>,
  onNotice: (message: string) => void,
  enabled: boolean,
  toggle: () => void,
): PhotoInstallationMode {
  const [status, setStatus] = useState(INSTALL_HINT);
  const gate = useRef({ busy: false });
  useEffect(() => {
    if (!available || !enabled) return;
    return startPhotoInstallation({
      gate: gate.current,
      install: installClipboardPhoto,
      onInstalled,
      onStatus: setStatus,
      onNotice,
      onExit: toggle,
    });
  }, [available, enabled, onInstalled, onNotice, toggle]);
  return { enabled, toggle, status };
}
