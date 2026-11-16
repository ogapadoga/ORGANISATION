import type { Notify } from "../../state/notifications";
import { userMessage } from "../../services/errors";
import type { FolderLinkTarget } from "./service";

const editable =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]';
const modal = 'dialog[open], [role="dialog"], [role="menu"]';
export const FOLDER_HINT =
  "Hover a thumbnail, then click to link a folder · Esc to exit";

interface Options {
  gate: { busy: boolean };
  choose: (target: FolderLinkTarget) => Promise<boolean>;
  onLinked: (target: FolderLinkTarget) => Promise<void>;
  onStatus: Notify;
  onNotice: Notify;
  onExit: () => void;
}

export function startFolderLinking(options: Options) {
  let point: { x: number; y: number } | null = null;
  let highlighted: HTMLElement | null = null;
  let disposed = false;
  let frame = 0;
  let dragging = false;
  const visibleModal = () =>
    [...document.querySelectorAll<HTMLElement>(modal)].some(
      (el) => el.getClientRects().length > 0,
    );
  function targetAt(x: number, y: number): HTMLElement | null {
    if (dragging || visibleModal() || document.activeElement?.closest(editable))
      return null;
    const hit = document.elementFromPoint(x, y);
    if (hit?.closest("button, a, input, textarea, select")) return null;
    const element = hit?.closest<HTMLElement>(
      "[data-folder-id][data-folder-kind]",
    );
    return element && !element.closest("[hidden]") ? element : null;
  }
  function update() {
    if (disposed) return;
    const next = point ? targetAt(point.x, point.y) : null;
    if (highlighted !== next) {
      highlighted?.removeAttribute("data-folder-highlight");
      highlighted = next;
      highlighted?.setAttribute("data-folder-highlight", "true");
    }
    if (!options.gate.busy)
      options.onStatus(
        next
          ? `Click to ${next.dataset.folderPath ? "relink" : "link"} a folder for ${next.dataset.folderName} · Esc to exit`
          : FOLDER_HINT,
      );
  }
  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  }
  const pointer = (event: PointerEvent) => {
    point = { x: event.clientX, y: event.clientY };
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
  async function link(element: HTMLElement, target: FolderLinkTarget) {
    options.gate.busy = true;
    element.setAttribute("data-folder-picking", "true");
    options.onStatus(`Choosing a folder for ${target.name}…`);
    try {
      const changed = await options.choose(target);
      if (changed) {
        try {
          await options.onLinked(target);
          options.onNotice(`Folder linked for ${target.name}.`);
        } catch (error) {
          options.onNotice(
            `Folder linked. Reopen the page to refresh it. ${userMessage(error)}`,
            "error",
          );
        }
      }
    } catch (error) {
      options.onNotice(`Folder not changed. ${userMessage(error)}`, "error");
    } finally {
      options.gate.busy = false;
      element.removeAttribute("data-folder-picking");
      update();
    }
  }
  const click = (event: MouseEvent) => {
    if (event.defaultPrevented) return;
    const element = targetAt(event.clientX, event.clientY);
    if (!element) return;
    event.preventDefault();
    event.stopPropagation();
    if (options.gate.busy) return;
    const {
      folderId: id,
      folderKind: kind,
      folderName: name,
      folderPath,
    } = element.dataset;
    if (!id || !name || (kind !== "portrait" && kind !== "board")) return;
    void link(element, { id, kind, name, previous: folderPath || null });
  };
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
    }
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["hidden", "open", "data-folder-id"],
  });
  document.addEventListener("pointermove", pointer);
  document.documentElement.addEventListener("pointerleave", leave);
  document.addEventListener("scroll", schedule, true);
  document.addEventListener("focusin", schedule);
  document.addEventListener("focusout", schedule);
  document.addEventListener("dragstart", dragStart);
  document.addEventListener("dragend", dragEnd);
  document.addEventListener("click", click, true);
  document.addEventListener("keydown", keydown);
  window.addEventListener("blur", leave);
  window.addEventListener("resize", schedule);
  options.onStatus(FOLDER_HINT);
  return () => {
    disposed = true;
    highlighted?.removeAttribute("data-folder-highlight");
    observer.disconnect();
    cancelAnimationFrame(frame);
    document.removeEventListener("pointermove", pointer);
    document.documentElement.removeEventListener("pointerleave", leave);
    document.removeEventListener("scroll", schedule, true);
    document.removeEventListener("focusin", schedule);
    document.removeEventListener("focusout", schedule);
    document.removeEventListener("dragstart", dragStart);
    document.removeEventListener("dragend", dragEnd);
    document.removeEventListener("click", click, true);
    document.removeEventListener("keydown", keydown);
    window.removeEventListener("blur", leave);
    window.removeEventListener("resize", schedule);
  };
}
