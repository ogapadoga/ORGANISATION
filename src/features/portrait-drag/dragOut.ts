import { invoke } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";
import { userMessage } from "../../services/errors";
import { reportError } from "../../state/notifications";

/** A portrait to drag out; `path` picks one of its app-managed photos instead of the cover. */
export type DragOutItem = { id: string; path?: string };

/** Our own window must not import the copies if they are dropped back onto it. */
const QUIET_AFTER_DRAG_MS = 1500;
let active = false;
let quietUntil = 0;

/** True during a drag out of the app and briefly afterwards. */
export function draggingOut() {
  return active || Date.now() < quietUntil;
}

/**
 * Drags named copies of the photos to Explorer or another app. Windows runs the drag while
 * the mouse button stays down; the promise settles when it ends.
 */
export async function dragOut(items: DragOutItem[]) {
  if (active || !items.length) return;
  active = true;
  try {
    await invoke<boolean>("drag_out_portraits", { items });
  } catch (error) {
    reportError(userMessage(error));
  } finally {
    active = false;
    quietUntil = Date.now() + QUIET_AFTER_DRAG_MS;
  }
}

let altHeld = false;
const listeners = new Set<() => void>();
function setAlt(next: boolean) {
  if (next === altHeld) return;
  altHeld = next;
  for (const listener of listeners) listener();
}
const fromEvent = (event: KeyboardEvent | PointerEvent) => setAlt(event.altKey);
const release = () => setAlt(false);
function subscribe(listener: () => void) {
  if (!listeners.size) {
    window.addEventListener("keydown", fromEvent, true);
    window.addEventListener("keyup", fromEvent, true);
    window.addEventListener("pointerdown", fromEvent, true);
    window.addEventListener("blur", release);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    window.removeEventListener("keydown", fromEvent, true);
    window.removeEventListener("keyup", fromEvent, true);
    window.removeEventListener("pointerdown", fromEvent, true);
    window.removeEventListener("blur", release);
  };
}
/** Whether Alt is held, so cards can become draggable to other apps. */
export function useAltKey() {
  return useSyncExternalStore(
    subscribe,
    () => altHeld,
    () => false,
  );
}
