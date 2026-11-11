import { getCurrentWindow } from "@tauri-apps/api/window";

export function setZenFullscreen(enabled: boolean) {
  return getCurrentWindow().setFullscreen(enabled);
}
