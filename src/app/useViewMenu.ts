import { useState, type KeyboardEvent, type MouseEvent } from "react";
import type { MenuPosition } from "../components/ActionsMenu";

const NATIVE_MENU_TARGETS =
  'input, textarea, select, [contenteditable="true"], dialog, .menu-backdrop, [role="menu"]';

function acceptsViewMenu(target: EventTarget): target is Element {
  return target instanceof Element && !target.closest(NATIVE_MENU_TARGETS);
}

/** Preserve native text/control menus and share pointer/keyboard exclusions. */
export function useViewMenu(beforeOpen: () => void) {
  const [position, setPosition] = useState<MenuPosition | null>(null);

  function onContextMenu(event: MouseEvent) {
    if (event.defaultPrevented || !acceptsViewMenu(event.target)) return;
    event.preventDefault();
    beforeOpen();
    setPosition({ x: event.clientX, y: event.clientY });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (
      event.defaultPrevented ||
      !(
        event.key === "ContextMenu" ||
        (event.shiftKey && event.key === "F10")
      ) ||
      !acceptsViewMenu(event.target)
    )
      return;
    event.preventDefault();
    beforeOpen();
    const rect = event.target.getBoundingClientRect();
    setPosition({ x: rect.left, y: rect.bottom });
  }

  return { position, close: () => setPosition(null), onContextMenu, onKeyDown };
}
