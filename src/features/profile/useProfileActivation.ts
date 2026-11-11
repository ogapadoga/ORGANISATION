import { useCallback, useEffect, useMemo, useRef } from "react";

export interface ProfileActivation {
  request: (id: string, element: HTMLElement) => void;
  open: (id: string) => void;
  cancel: () => void;
}

// A shared timer prevents a quick click on another card from opening the old one.
export function useProfileActivation(
  enabled: boolean,
  delay: number,
  onOpen: (id: string) => void,
): ProfileActivation | undefined {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => {
    document.addEventListener("pointerdown", cancel, true);
    document.addEventListener("keydown", cancel, true);
    // Cancel user scrolling, not the browser's automatic focus/scroll anchoring.
    document.addEventListener("wheel", cancel, true);
    document.addEventListener("touchmove", cancel, true);
    window.addEventListener("blur", cancel);
    return () => {
      cancel();
      document.removeEventListener("pointerdown", cancel, true);
      document.removeEventListener("keydown", cancel, true);
      document.removeEventListener("wheel", cancel, true);
      document.removeEventListener("touchmove", cancel, true);
      window.removeEventListener("blur", cancel);
    };
  }, [cancel]);
  useEffect(() => cancel, [enabled, delay, cancel]);
  const activation = useMemo<ProfileActivation>(
    () => ({
      cancel,
      open: (id) => {
        cancel();
        if (enabled) onOpen(id);
      },
      request: (id, element) => {
        cancel();
        if (!enabled) return;
        timer.current = setTimeout(() => {
          timer.current = null;
          if (
            element.isConnected &&
            element.getClientRects().length &&
            !document.querySelector('dialog[open], [role="menu"]')
          ) {
            element.focus({ preventScroll: true });
            onOpen(id);
          }
        }, delay + 30);
      },
    }),
    [enabled, delay, onOpen, cancel],
  );
  return enabled ? activation : undefined;
}
