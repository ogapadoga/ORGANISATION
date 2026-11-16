import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startFolderLinking } from "./session";
import type { FolderLinkTarget } from "./service";

let hit: Element | null;
let stop: (() => void) | undefined;
const choose = vi.fn<(target: FolderLinkTarget) => Promise<boolean>>();
const linked = vi.fn(async () => {});
const notice = vi.fn();
const exit = vi.fn();
const gate = { busy: false };
function start() {
  stop = startFolderLinking({
    gate,
    choose,
    onLinked: linked,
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
function click() {
  const event = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    clientX: 50,
    clientY: 50,
  });
  hit?.dispatchEvent(event);
  return event;
}
beforeEach(() => {
  vi.clearAllMocks();
  gate.busy = false;
  choose.mockResolvedValue(true);
  linked.mockResolvedValue(undefined);
  document.body.innerHTML = `<div id="a" data-folder-id="a" data-folder-kind="portrait" data-folder-name="Amelia" data-folder-path=""><button id="action">Actions</button></div><div id="b" data-folder-id="b" data-folder-kind="board" data-folder-name="Brand" data-folder-path="D:\\Old folder"></div><input id="text">`;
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

it("highlights a thumbnail and captures its stable ID before the picker resolves", async () => {
  let finish!: (selected: boolean) => void;
  choose.mockImplementationOnce(
    () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  );
  hover();
  expect(document.getElementById("a")).toHaveAttribute("data-folder-highlight");
  expect(click().defaultPrevented).toBe(true);
  hover("b");
  click();
  expect(choose).toHaveBeenCalledExactlyOnceWith({
    id: "a",
    kind: "portrait",
    name: "Amelia",
    previous: null,
  });
  finish(true);
  await vi.waitFor(() => expect(linked).toHaveBeenCalledOnce());
  click();
  await vi.waitFor(() => expect(linked).toHaveBeenCalledTimes(2));
  expect(choose).toHaveBeenLastCalledWith({
    id: "b",
    kind: "board",
    name: "Brand",
    previous: "D:\\Old folder",
  });
});
it("cancellation and a failed link leave the card untouched and allow retry", async () => {
  choose
    .mockResolvedValueOnce(false)
    .mockRejectedValueOnce(new Error("stale link"));
  hover();
  click();
  await vi.waitFor(() => expect(gate.busy).toBe(false));
  expect(linked).not.toHaveBeenCalled();
  click();
  await vi.waitFor(() =>
    expect(notice).toHaveBeenCalledWith(
      expect.stringContaining("Folder not changed"),
      "error",
    ),
  );
  click();
  await vi.waitFor(() => expect(linked).toHaveBeenCalledOnce());
});
it("ignores card actions, text fields, dialogs and hidden pages", () => {
  hover("action");
  expect(click().defaultPrevented).toBe(false);
  hover();
  const input = document.getElementById("text")!;
  input.focus();
  expect(click().defaultPrevented).toBe(false);
  input.blur();
  document.getElementById("a")!.hidden = true;
  expect(click().defaultPrevented).toBe(false);
  document.getElementById("a")!.hidden = false;
  const dialog = document.createElement("dialog");
  dialog.open = true;
  Object.defineProperty(dialog, "getClientRects", {
    value: () => [new DOMRect(0, 0, 100, 100)],
  });
  document.body.append(dialog);
  expect(click().defaultPrevented).toBe(false);
  expect(choose).not.toHaveBeenCalled();
});
it("clears highlight on blur or disabling and supports Escape", () => {
  hover();
  window.dispatchEvent(new Event("blur"));
  expect(document.getElementById("a")).not.toHaveAttribute(
    "data-folder-highlight",
  );
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(exit).toHaveBeenCalledOnce();
  hover();
  stop?.();
  expect(document.getElementById("a")).not.toHaveAttribute(
    "data-folder-highlight",
  );
  click();
  expect(choose).not.toHaveBeenCalled();
});
