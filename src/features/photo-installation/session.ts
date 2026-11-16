import type { Notify } from "../../state/notifications";
import { userMessage } from "../../services/errors";
import type { PhotoTarget } from "./service";

const editable =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]';
const modal = 'dialog[open], [role="dialog"], [role="menu"]';

interface Options {
  gate: { busy: boolean };
  install: (target: PhotoTarget) => Promise<void>;
  onInstalled: (target: PhotoTarget) => Promise<void>;
  onStatus: Notify;
  onNotice: Notify;
  onExit: () => void;
}

export const INSTALL_HINT =
  "Hover a thumbnail, then Ctrl+V to paste · Esc to exit";

// Hit-test at paste time: selection and the last rendered virtual row are not
// reliable paste destinations after scrolling, filtering or switching pages.
export function startPhotoInstallation(options: Options) {
  let point: { x: number; y: number } | null = null;
  let highlighted: HTMLElement | null = null;
  let disposed = false;
  let frame = 0;
  let dragging = false;
  const visibleModal = () =>
    [...document.querySelectorAll<HTMLElement>(modal)].some(
      (el) => el.getClientRects().length > 0,
    );
  function targetAtPointer(): HTMLElement | null {
    if (
      !point ||
      dragging ||
      visibleModal() ||
      document.activeElement?.closest(editable)
    )
      return null;
    const hit = document.elementFromPoint(point.x, point.y);
    if (hit?.closest("button, a, input, textarea, select")) return null;
    const element = hit?.closest<HTMLElement>(
      "[data-photo-id][data-photo-kind]",
    );
    return element && !element.closest("[hidden]") ? element : null;
  }
  function update() {
    if (disposed) return;
    const next = targetAtPointer();
    if (highlighted !== next) {
      highlighted?.removeAttribute("data-photo-highlight");
      highlighted = next;
      highlighted?.setAttribute("data-photo-highlight", "true");
    }
    if (!options.gate.busy) {
      options.onStatus(
        next
          ? `Ctrl+V → ${next.dataset.photoName} · Esc to exit`
          : INSTALL_HINT,
      );
    }
  }
  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  }
  const pointer = (e: PointerEvent) => {
    point = { x: e.clientX, y: e.clientY };
    update();
  };
  const leave = () => {
    point = null;
    update();
  };
  const dragStart = () => {
    dragging = true;
    update();
  };
  const dragEnd = () => {
    dragging = false;
    schedule();
  };

  async function install(element: HTMLElement, target: PhotoTarget) {
    options.gate.busy = true;
    element.setAttribute("data-photo-saving", "true");
    options.onStatus(`Saving photo for ${target.name}…`);
    try {
      await options.install(target);
      // Refresh even if the mode was switched off while the save was finishing.
      try {
        await options.onInstalled(target);
        options.onNotice(`Photo saved for ${target.name}.`);
      } catch (error) {
        options.onNotice(
          `Photo saved. Reopen the page to refresh the thumbnail. ${userMessage(error)}`,
          "error",
        );
      }
    } catch (error) {
      options.onNotice(`Photo not changed. ${userMessage(error)}`, "error");
    } finally {
      options.gate.busy = false;
      element.removeAttribute("data-photo-saving");
      update();
    }
  }
  const keydown = (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      visibleModal() ||
      (event.target instanceof Element && event.target.closest(editable))
    )
      return;
    if (event.key === "Escape") {
      event.preventDefault();
      options.onExit();
      return;
    }
    if (!(
      event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === "v"
    ))
      return;
    update();
    const element = targetAtPointer();
    if (!element) return;
    event.preventDefault();
    if (event.repeat || options.gate.busy) return;
    const { photoId: id, photoKind: kind, photoName: name } = element.dataset;
    if (!id || !name || (kind !== "portrait" && kind !== "board")) return;
    // Capture the ID before any asynchronous clipboard work starts.
    void install(element, { id, kind, name });
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["hidden", "open", "data-photo-id"],
  });
  document.addEventListener("pointermove", pointer);
  document.documentElement.addEventListener("pointerleave", leave);
  document.addEventListener("scroll", schedule, true);
  document.addEventListener("focusin", schedule);
  document.addEventListener("focusout", schedule);
  document.addEventListener("dragstart", dragStart);
  document.addEventListener("dragend", dragEnd);
  document.addEventListener("keydown", keydown);
  window.addEventListener("blur", leave);
  window.addEventListener("resize", schedule);
  options.onStatus(INSTALL_HINT);
  return () => {
    disposed = true;
    highlighted?.removeAttribute("data-photo-highlight");
    observer.disconnect();
    cancelAnimationFrame(frame);
    document.removeEventListener("pointermove", pointer);
    document.documentElement.removeEventListener("pointerleave", leave);
    document.removeEventListener("scroll", schedule, true);
    document.removeEventListener("focusin", schedule);
    document.removeEventListener("focusout", schedule);
    document.removeEventListener("dragstart", dragStart);
    document.removeEventListener("dragend", dragEnd);
    document.removeEventListener("keydown", keydown);
    window.removeEventListener("blur", leave);
    window.removeEventListener("resize", schedule);
  };
}
