import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startPhotoInstallation } from "./session";
import type { PhotoTarget } from "./service";

let hit: Element | null;
let stop: (() => void) | undefined;
const install = vi.fn<(target: PhotoTarget) => Promise<void>>();
const installed = vi.fn(async () => {});
const notice = vi.fn();
const exit = vi.fn();
const gate = { busy: false };
function start() {
  stop = startPhotoInstallation({
    gate,
    install,
    onInstalled: installed,
    onNotice: notice,
    onStatus: vi.fn(),
    onExit: exit,
  });
}
function hover(id = "a") {
  hit = document.getElementById(id);
  document.dispatchEvent(
    new MouseEvent("pointermove", { clientX: 50, clientY: 50 }),
  );
}
function paste(target: EventTarget = document, repeat = false) {
  const event = new KeyboardEvent("keydown", {
    key: "v",
    ctrlKey: true,
    repeat,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}
beforeEach(() => {
  vi.clearAllMocks();
  gate.busy = false;
  install.mockResolvedValue(undefined);
  installed.mockResolvedValue(undefined);
  document.body.innerHTML = `<div id="a" data-photo-id="a" data-photo-kind="portrait" data-photo-name="Amelia"><button id="action">Actions</button></div><div id="b" data-photo-id="b" data-photo-kind="board" data-photo-name="Brand"></div><input id="text">`;
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    value: () => hit,
  });
  start();
});
afterEach(() => {
  stop?.();
  document.body.innerHTML = "";
});

it("freezes the hovered ID while saving and ignores repeats and rapid second pastes", async () => {
  let finish!: () => void;
  install.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  hover();
  expect(document.getElementById("a")).toHaveAttribute("data-photo-highlight");
  expect(paste().defaultPrevented).toBe(true);
  hover("b");
  paste();
  paste(document, true);
  expect(install).toHaveBeenCalledExactlyOnceWith({
    id: "a",
    kind: "portrait",
    name: "Amelia",
  });
  finish();
  await vi.waitFor(() => expect(gate.busy).toBe(false));
  expect(installed).toHaveBeenCalledExactlyOnceWith({
    id: "a",
    kind: "portrait",
    name: "Amelia",
  });
  paste();
  await vi.waitFor(() => expect(installed).toHaveBeenCalledTimes(2));
  expect(install).toHaveBeenLastCalledWith({
    id: "b",
    kind: "board",
    name: "Brand",
  });
});
it("hit-tests again after scrolling or recycled virtual rows without another mouse move", async () => {
  hover();
  hit = document.getElementById("b");
  document.dispatchEvent(new Event("scroll"));
  paste();
  await vi.waitFor(() => expect(installed).toHaveBeenCalledOnce());
  expect(install).toHaveBeenCalledWith({
    id: "b",
    kind: "board",
    name: "Brand",
  });
  expect(document.getElementById("a")).not.toHaveAttribute(
    "data-photo-highlight",
  );
});
it("leaves text paste, card buttons, hidden pages and visible dialogs alone", () => {
  hover("action");
  paste();
  hover();
  const input = document.getElementById("text")!;
  input.focus();
  expect(paste(input).defaultPrevented).toBe(false);
  input.blur();
  document.getElementById("a")!.hidden = true;
  paste();
  document.getElementById("a")!.hidden = false;
  const dialog = document.createElement("dialog");
  dialog.open = true;
  Object.defineProperty(dialog, "getClientRects", {
    value: () => [new DOMRect(0, 0, 100, 100)],
  });
  document.body.append(dialog);
  expect(paste().defaultPrevented).toBe(false);
  expect(install).not.toHaveBeenCalled();
});
it("clears stale hover on blur or disabling the mode and supports Escape", () => {
  hover();
  window.dispatchEvent(new Event("blur"));
  paste();
  expect(install).not.toHaveBeenCalled();
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(exit).toHaveBeenCalledOnce();
  hover();
  stop?.();
  expect(document.getElementById("a")).not.toHaveAttribute(
    "data-photo-highlight",
  );
  paste();
  expect(install).not.toHaveBeenCalled();
});
it("reports a failed clipboard import and allows a successful retry", async () => {
  install.mockRejectedValueOnce(new Error("No usable clipboard image"));
  hover();
  paste();
  await vi.waitFor(() => expect(gate.busy).toBe(false));
  expect(notice).toHaveBeenCalledWith(
    expect.stringContaining("Photo not changed."),
    "error",
  );
  expect(installed).not.toHaveBeenCalled();
  paste();
  await vi.waitFor(() => expect(installed).toHaveBeenCalledOnce());
});
it("finishes an accepted save after disabling and blocks a concurrent session", async () => {
  let finish!: () => void;
  install.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  hover();
  paste();
  stop?.();
  start();
  hover("b");
  paste();
  expect(install).toHaveBeenCalledOnce();
  finish();
  await vi.waitFor(() => expect(installed).toHaveBeenCalledOnce());
  expect(gate.busy).toBe(false);
  expect(document.getElementById("a")).not.toHaveAttribute("data-photo-saving");
});
