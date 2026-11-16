import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
afterEach(cleanup);
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};
// jsdom has no native Popover API or popovertarget activation yet.
HTMLElement.prototype.showPopover = function () {
  for (const open of document.querySelectorAll<HTMLElement>("[popover]")) {
    if (open !== this) open.hidePopover();
  }
  this.style.display = "block";
};
HTMLElement.prototype.hidePopover = function () {
  this.style.display = "none";
};
document.addEventListener("click", (event) => {
  const trigger = (event.target as HTMLElement).closest("[popovertarget]");
  const id = trigger?.getAttribute("popovertarget");
  const panel = id && document.getElementById(id);
  if (panel) {
    if (panel.style.display === "block") panel.hidePopover();
    else panel.showPopover();
  }
});
globalThis.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};
