import { useCallback, useEffect, useRef, useState } from "react";
import { setZenFullscreen } from "./native";

interface Options {
  page: string;
  editingMode: "photo" | "names" | "folders" | null;
  colourSection: string | null;
  zoomTool: boolean;
  exitZoomTool: () => void;
  momentumOpen: boolean;
  closeMomentum: () => void;
  reviewOpen: boolean;
  notify: (message: string) => void;
}

/** Keeps native fullscreen acknowledgement, local state and keyboard priority together. */
export function useZenMode({
  page,
  editingMode,
  colourSection,
  zoomTool,
  exitZoomTool,
  momentumOpen,
  closeMomentum,
  reviewOpen,
  notify,
}: Options) {
  const [enabled, setEnabled] = useState(false);
  const enabledRef = useRef(false);
  const changing = useRef(false);
  const change = useCallback(
    async (next: boolean) => {
      if (changing.current || next === enabledRef.current) return;
      changing.current = true;
      try {
        await setZenFullscreen(next);
        enabledRef.current = next;
        setEnabled(next);
      } catch (error) {
        notify(`Could not ${next ? "enter" : "leave"} Zen Mode: ${error}`);
      } finally {
        changing.current = false;
      }
    },
    [notify],
  );

  // Review callers retain their explicit error handling and restoration sequencing.
  const reviewFullscreen = useCallback(async (next: boolean) => {
    await setZenFullscreen(next);
    enabledRef.current = next;
    setEnabled(next);
  }, []);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        momentumOpen &&
        !document.querySelector("dialog[open], .menu-backdrop")
      ) {
        event.preventDefault();
        closeMomentum();
        return;
      }
      if (event.key === "F11" && (page === "portraits" || enabled)) {
        event.preventDefault();
        void change(!enabledRef.current);
        return;
      }
      if (
        event.key === "Escape" &&
        zoomTool &&
        !document.querySelector("dialog[open], .menu-backdrop")
      ) {
        event.preventDefault();
        exitZoomTool();
        return;
      }
      if (
        event.key === "Escape" &&
        enabledRef.current &&
        editingMode === null &&
        colourSection === null &&
        !document.querySelector("dialog[open], .menu-backdrop")
      ) {
        event.preventDefault();
        void change(false);
      }
    };
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [
    change,
    colourSection,
    editingMode,
    page,
    enabled,
    zoomTool,
    exitZoomTool,
    momentumOpen,
    closeMomentum,
  ]);
  useEffect(() => {
    if (page !== "portraits" && enabled && !reviewOpen) void change(false);
  }, [change, page, enabled, reviewOpen]);
  return { enabled, enabledRef, change, reviewFullscreen };
}
