import { useLayoutEffect, useRef, type RefObject } from "react";

// Inert sibling branches, including the rail, without making the overlay inert.
export function useOverlayIsolation(ref: RefObject<HTMLElement | null>) {
  const opener = useRef(document.activeElement);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const previous = new Map<HTMLElement, boolean>();
    let branch: HTMLElement = root;
    while (branch.parentElement) {
      for (const sibling of branch.parentElement.children) {
        if (sibling !== branch && sibling instanceof HTMLElement) {
          previous.set(sibling, sibling.inert);
          sibling.inert = true;
        }
      }
      branch = branch.parentElement;
      if (branch === document.body) break;
    }
    root.focus({ preventScroll: true });
    return () => {
      for (const [element, inert] of previous) element.inert = inert;
      // Release the native modal focus barrier before restoring the opener.
      if (root instanceof HTMLDialogElement && root.open) root.close();
      if (opener.current instanceof HTMLElement && opener.current.isConnected)
        opener.current.focus({ preventScroll: true });
    };
  }, [ref]);
}
